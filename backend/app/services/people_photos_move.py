# guard-ok: [tool.mypy].files is in pyproject.toml, Sapir's; mypy --strict run by hand
"""
Module:   people_photos_move
Purpose:  Move the photos of people stored before MEH-4837 (review photos and
          profile photos) from Cloudinary into our own R2 bucket (Sapir,
          25/12/2026). Part of the nightly image job, production only, so a
          photo that failed one night is tried again the next. With nothing
          left to move it is two short queries.
Touches:  review_photos.url, users.avatar_url; Cloudinary (reads); R2 (writes);
          Sentry (a report when some failed).
Does NOT: delete anything from Cloudinary: that waits for Sapir. The address of
          the original is kept on the R2 object, so the move can be undone, and
          so deleting the photo deletes the original too (people_photos.destroy).
Related:  backend/app/services/image_mirror.py (run_image_mirror_sweep),
          backend/app/services/people_photos.py.
History:  MEH-4837 (creation).
"""

import logging
from typing import Any
from uuid import UUID

import httpx

from app.models import ProducerReview, ReviewPhoto, User
from app.services import image_mirror, people_photos, review_photos
from app.services.image_ownership import owner_key

log = logging.getLogger("app.people_photos")

# One night's work. Far above what exists; a bound all the same.
MAX_PER_RUN = 200


def _to_move() -> list[tuple[str, str, UUID]]:
    """(kind, url, whose) of every photo of a person still on Cloudinary."""
    from app.database import SessionLocal

    with SessionLocal() as db:
        reviews = (
            db.query(ReviewPhoto.url, ProducerReview.user_id)
            .join(ProducerReview, ReviewPhoto.review_id == ProducerReview.id)
            .distinct()
            .all()
        )
        avatars = (
            db.query(User.avatar_url, User.id).filter(User.avatar_url.isnot(None)).all()
        )
    rows = [(people_photos.REVIEWS, *row) for row in reviews]
    rows += [(people_photos.AVATARS, *row) for row in avatars]
    # mirror_path: only a plain upload of our own cloud.
    return [row for row in rows if image_mirror.mirror_path(row[1])]


def _clean_photo(kind: str, url: str) -> bytes:
    path = image_mirror.mirror_path(url) or ""
    source = httpx.get(
        image_mirror._source_url(url, path), timeout=image_mirror.DOWNLOAD_TIMEOUT_S
    )
    source.raise_for_status()
    jpeg = review_photos.strip_metadata(source.content, "stored")
    if jpeg is None:
        raise review_photos.Unreadable("stored")
    return people_photos.avatar_jpeg(jpeg) if kind == people_photos.AVATARS else jpeg


def _point_at(kind: str, old: str, new: str, whose: UUID) -> int:
    """Change the address in the database; how many rows still had the old one."""
    from app.database import SessionLocal

    with SessionLocal() as db:
        if kind == people_photos.AVATARS:
            rows = db.query(User).filter(User.id == whose, User.avatar_url == old)
            changed = rows.update({"avatar_url": new}, synchronize_session=False)
        else:
            hers = db.query(ProducerReview.id).filter(ProducerReview.user_id == whose)
            photos = db.query(ReviewPhoto).filter(
                ReviewPhoto.url == old, ReviewPhoto.review_id.in_(hers)
            )
            changed = photos.update({"url": new}, synchronize_session=False)
        db.commit()
    return int(changed)


def _move_one(kind: str, url: str, whose: UUID, client: Any) -> bool:
    """True when moved, False when the photo was replaced meanwhile. Raises on
    a failure, with the database untouched."""
    jpeg = _clean_photo(kind, url)
    pid = people_photos.new_id(kind, owner_key(whose))
    new = people_photos.store(pid, jpeg, original=url)
    try:
        # The way a visitor gets it, so an old Worker or a wrong address stops
        # the move here and not on the site.
        served = httpx.get(new, timeout=image_mirror.DOWNLOAD_TIMEOUT_S)
        served.raise_for_status()
        if served.content != jpeg:
            raise people_photos.StoreFailed("read back differs")
        moved = _point_at(kind, url, new, whose) > 0
    except Exception:
        image_mirror._delete_keys(client, people_photos.keys_of(pid))
        raise
    if not moved:  # replaced or removed while we copied: no row, no copy
        image_mirror._delete_keys(client, people_photos.keys_of(pid))
    return moved


def move_people_photos() -> tuple[int, int]:
    """(moved, failed). Never raises; failures go to Sentry."""
    if not image_mirror.r2_configured():
        return (0, 0)
    try:
        rows = _to_move()[:MAX_PER_RUN]
        client = image_mirror._client() if rows else None
    except Exception as exc:
        image_mirror._report_sweep(f"people photos listing: {type(exc).__name__}")
        return (0, 0)
    moved = failed = 0
    for kind, url, whose in rows:
        try:
            moved += _move_one(kind, url, whose, client)
        except Exception as exc:
            failed += 1
            log.warning(
                "[PEOPLE-PHOTOS] a %s photo was not moved: %s", kind, type(exc).__name__
            )
    if rows:
        log.info("[PEOPLE-PHOTOS] moved %d, failed %d", moved, failed)
    if failed:
        image_mirror._report_sweep(f"{failed} photos of people were not moved")
    return (moved, failed)
