# guard-ok: [tool.mypy].files is in pyproject.toml, Sapir's; mypy --strict run by hand
"""
Module:   people_photos_move
Purpose:  Move the photos of people stored before MEH-4837 (every column in
          people_photo_columns.PEOPLE) from Cloudinary into our own R2 bucket (Sapir,
          25/12/2026). Part of the nightly image job, production only, so a
          photo that failed one night is tried again the next. With nothing
          left to move it is one short query per column.
Touches:  the PEOPLE columns; Cloudinary (reads); R2 (writes);
          Sentry (a report when some failed).
Does NOT: delete anything from Cloudinary: that waits for Sapir. The address of
          the original is kept on the R2 object, so the move can be undone, and
          so deleting the photo deletes the original too (people_photos.destroy).
Related:  backend/app/services/image_mirror.py (run_image_mirror_sweep),
          backend/app/services/people_photos.py.
History:  MEH-4837 (creation); MEH-4839 (the columns come from a list).
"""

import logging
import random
from typing import Any, NamedTuple
from uuid import UUID

import httpx

from app.cloudinary_utils import destroy_image
from app.config import settings
from app.services import image_mirror, people_photos, review_photos
from app.services.image_ownership import owner_key
from app.services.image_refs import jsonb_urls
from app.services.people_photo_columns import PEOPLE, Source

log = logging.getLogger("app.people_photos")

# One night's work. Far above what exists; a bound all the same.
MAX_PER_RUN = 200
# So many failures in a row mean a service is down, not a bad photo.
STOP_AFTER = 5


class OriginalGone(Exception):
    """Cloudinary no longer has the photo, so there is nothing to move."""


class Move(NamedTuple):
    source: Source
    row: Any  # the primary key of the row that shows it
    url: str
    whose: UUID


def _to_move() -> list[Move]:
    """Every photo of a person still on Cloudinary."""
    from app.database import SessionLocal

    moves: list[Move] = []
    with SessionLocal() as db:
        for source in PEOPLE:
            pk = source.column.class_.id
            query = db.query(pk, source.column, source.whose)
            for row, value, whose in query.filter(source.column.isnot(None)):
                urls = jsonb_urls(value) if isinstance(value, list) else [value]
                moves += [Move(source, row, str(url), whose) for url in urls if url]
    # mirror_path: only a plain upload of our own cloud.
    ready = [move for move in moves if image_mirror.mirror_path(move.url)]
    ours = f"https://res.cloudinary.com/{settings.cloudinary_cloud_name}/"
    odd = sum(m.url.startswith(ours) for m in moves) - len(ready)
    if odd > 0:
        image_mirror._report_sweep(
            f"{odd} photos of people have an address the move cannot read"
        )
    return ready


def _clean_photo(kind: str, url: str) -> bytes:
    source = httpx.get(
        image_mirror.source_url(url), timeout=image_mirror.DOWNLOAD_TIMEOUT_S
    )
    if source.status_code in (404, 410):
        raise OriginalGone
    source.raise_for_status()
    jpeg = people_photos.clean_photo(source.content, "stored", kind)
    if jpeg is None:
        raise review_photos.Unreadable("stored")
    return jpeg


def _swapped(value: object, old: str, new: str) -> object:
    """The column's value with the new address, or None when `old` is not there."""
    if isinstance(value, list):
        if old not in jsonb_urls(value):
            return None
        return [{**e, "url": new} if e.get("url") == old else e for e in value]
    return new if value == old else None


def _point_at(move: Move, new: str) -> bool:
    """Change the address in the row; False when it no longer had the old one."""
    from app.database import SessionLocal

    model = move.source.column.class_
    with SessionLocal() as db:
        row = db.query(model).filter(model.id == move.row)
        locked = db.query(move.source.column).filter(model.id == move.row)
        value = _swapped(locked.with_for_update().scalar(), move.url, new)
        if value is None:
            return False
        changes = {move.source.column.key: value}
        if hasattr(model, "updated_at"):
            # Nobody edited the page or the order: its date stays.
            changes["updated_at"] = model.updated_at
        row.update(changes, synchronize_session=False)
        db.commit()
    return True


def _move_one(move: Move) -> bool:
    """True when moved, False when the photo was replaced meanwhile. Raises on
    a failure. A copy that a failure left behind is not deleted here: after a
    lost answer to the commit a row may already use it. The next night writes
    the same address again, or the cleanup deletes it."""
    from app.database import SessionLocal

    kind, url = move.source.kind, move.url
    jpeg = _clean_photo(kind, url)
    pid = people_photos.moved_id(kind, owner_key(move.whose), url)
    new = people_photos.store(pid, jpeg, original=url)
    # The way a visitor gets it, so an old Worker or a wrong address stops the
    # move here and not on the site.
    served = httpx.get(new, timeout=image_mirror.DOWNLOAD_TIMEOUT_S)
    served.raise_for_status()
    if served.content != jpeg:
        raise people_photos.StoreFailed("read back differs")
    if _point_at(move, new):
        return True
    # She replaced or removed it while we copied: the copy goes too, unless
    # another run has just moved it and a row uses it.
    with SessionLocal() as db:
        destroy_image(new, context="people-photo-move", db=db)
    return False


def move_people_photos() -> tuple[int, int]:
    """(moved, failed). Never raises; failures go to Sentry."""
    if not image_mirror.r2_configured():
        return (0, 0)
    try:
        rows = _to_move()
    except Exception as exc:
        image_mirror._report_sweep(f"people photos listing: {type(exc).__name__}")
        return (0, 0)
    # Another order every night, so photos that always fail never block the rest.
    random.shuffle(rows)
    moved = failed = in_a_row = gone = 0
    for move in rows[:MAX_PER_RUN]:
        try:
            moved += _move_one(move)
            in_a_row = 0
        except OriginalGone:
            # No later night can move it, so it is no failure: one missing
            # picture was an error every night (Sentry MEHAMAKOR-BACKEND-41).
            gone += 1
            log.warning(
                "[PEOPLE-PHOTOS] the %s photo in row %s is no longer on Cloudinary",
                move.source.kind,
                move.row,
            )
        except Exception as exc:
            failed += 1
            in_a_row += 1
            log.warning(
                "[PEOPLE-PHOTOS] a %s photo in row %s was not moved: %s",
                move.source.kind,
                move.row,
                type(exc).__name__,
            )
            if in_a_row == STOP_AFTER:
                break
    if rows:
        log.info("[PEOPLE-PHOTOS] moved %d, failed %d", moved, failed)
    if failed:
        image_mirror._report_sweep(f"{failed} photos of people were not moved")
    if gone >= STOP_AFTER:
        # A few are old deletions; many at once is an account or a folder lost.
        image_mirror._report_sweep(f"{gone} photos of people are gone from Cloudinary")
    return (moved, failed)
