# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3430 PR)
"""
Module:   menu_import
Purpose:  The owner sends a menu or a product list (photos, a PDF, Excel, a sheet), gets product rows back to
          review, and publishes the rows she approved. MEH-3430.
Touches:  Anthropic (read, via services/menu_reader.py); DB products (publish
          inserts the new rows and updates the products she picked «update» for).
Does NOT: save anything on read — the uploaded bytes live for the request
          only; fire "new product" alerts on publish (a whole menu would spam
          every follower, the same call MEH-2312 made for the admin import);
          delete or rename existing products (routers/producer_me.py).
Related:  app/schemas/menu_import.py · app/limits.py MAX_PRODUCTS ·
          app/routers/upload.py:_sniff_image_type ·
          app/services/approved_edit_moderation.py:check_product
History:  MEH-3430 (creation; review 18/11: read off the event loop, a daily
          budget per business, moderation before the lock, limits that match
          the proxy in front) · MEH-3751 follow-up, 04/12 (read_upload, shared
          with the form-fill photo) · MEH-4590 (Wolt and WhatsApp catalog
          screenshots; read says what the page already has and returns
          delivery rows apart; publish takes a photo, allergens and updates) ·
          MEH-4821 (an Excel or CSV list and a Google Sheets link)
"""

import asyncio
import logging
from dataclasses import dataclass
from typing import Any, Literal

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Request,
    UploadFile,
)
from limits import parse as parse_limit
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.body_limit import FORM_LIMITS
from app.auth import require_producer
from app.database import get_db
from app.limits import MAX_PRODUCT_GROUPS, enforce_cap
from app.models import Producer, Product, User
from app.models.catalog import ProductVariant
from app.rate_limit import limiter
from app.routers.catalog_connections import source_error
from app.routers.upload import _sniff_image_type
from app.schemas.menu_import import (
    MenuProductIn,
    MenuPublishIn,
    MenuPublishOut,
    MenuReadOut,
    MenuRow,
)
from app.services.product_organize import groups_of  # MEH-4242
from app.services import approved_edit_moderation as approved_edit
from app.services.catalog_sources import (
    SourceError,
    fetch_sheet_csv,
    parse_sheet_url,
)
from app.services.image_ownership import assert_own_new_images
from app.services.menu_match import mark_existing, split_delivery
from app.services.menu_reader import read_menu
from app.services.menu_table import (
    CSV,
    csv_or_none,
    is_xlsx,
    model_text,
    read_table,
    xlsx_to_csv,
)
from app.services.pdf_pages import count_pages
from app.services.owner_products import apply_product_update, own_product_or_404
from app.services.owner_products import (
    not_owner_removed,
    product_count,
)
from app.services.product_import import _Groups, _group_name, _name_key  # MEH-3478
from app.services.product_tags import sync_owner_tags
from app.services.producer_queries import get_producer_or_404

router = APIRouter(
    prefix="/producers/me/menu-import",
    tags=["producer-management"],
    form_limits=FORM_LIMITS,
)
logger = logging.getLogger(__name__)

MAX_FILES = 5
# The real ceiling is in front of us: Vercel refuses a body over ~4.5 MB
# (MEH-3399) and BodySizeLimitMiddleware one over 6 MB (body_limit.py). The
# browser shrinks photos to fit; these only refuse what got past it.
MAX_FILE_BYTES = 4 * 1024 * 1024
MAX_TOTAL_BYTES = 6 * 1024 * 1024
# The decorator limits key on the IP; a business gets its own daily budget
# too, so a new IP is not a new budget for the paid call (review, 18/11).
READS_PER_BUSINESS = parse_limit("30/day")
_READ_SCOPE = "menu-read"
MAX_PDF_PAGES = 10
_MEDIA = {
    "jpeg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
    "gif": "image/gif",
}

# Hebrew in `detail=` is required — backend/app/routers/CLAUDE.md.
_BAD_FILE = "אפשר להעלות תמונות JPG/PNG/WebP או קובץ PDF"
_BAD_MENU_FILE = api_error_detail(
    "menu_bad_file", "אפשר להעלות תמונות JPG/PNG/WebP, קובץ PDF או קובץ אקסל"
)
_TOO_BIG = "הקבצים גדולים מדי. אפשר עד 5 קבצים, עד 4MB כל אחד."
_TOO_MANY_PAGES = f"אפשר להעלות PDF של עד {MAX_PDF_PAGES} עמודים"
_UNAVAILABLE = "לא הצלחנו לקרוא את התפריט כרגע"
_DAILY = "הגעתם למספר הקריאות היומי של תפריטים. אפשר לנסות שוב מחר."


def _media_type(data: bytes) -> str:
    """Magic bytes, never the browser's Content-Type (security.md)."""
    if data.startswith(b"%PDF-"):
        pages = count_pages(data)
        if pages is not None and pages > MAX_PDF_PAGES:
            raise HTTPException(status_code=413, detail=_TOO_MANY_PAGES)
        if pages is not None:
            return "application/pdf"
        # Falls through: no image starts like this, so it is refused below.
        logger.info("menu file: a PDF whose pages cannot be counted")
    kind = _sniff_image_type(data[:16])
    if kind not in _MEDIA:  # HEIC included: the model cannot read it
        raise HTTPException(status_code=415, detail=_BAD_FILE)
    return _MEDIA[kind]


def _table(data: bytes, filename: str | None) -> bytes | None:
    """MEH-4821: an Excel or CSV product list as CSV, or None when the file is
    neither."""
    try:
        return xlsx_to_csv(data) if is_xlsx(data) else csv_or_none(data, filename)
    except SourceError as exc:
        logger.info("menu table refused: %s", exc)
        raise HTTPException(status_code=415, detail=_BAD_MENU_FILE)


async def _capped_bytes(upload: UploadFile, room: int) -> bytes:
    cap = min(MAX_FILE_BYTES, room)
    # Read one byte past the cap so an oversized file is refused without
    # holding all of it.
    data = await upload.read(cap + 1)
    if len(data) > cap:
        raise HTTPException(status_code=413, detail=_TOO_BIG)
    return data


async def read_upload(upload: UploadFile) -> tuple[str, bytes]:
    """One photo or PDF as (media type, bytes): 413 past MAX_FILE_BYTES,
    415/413 by its magic bytes (the form-fill photo, routers/form_fill.py)."""
    data = await _capped_bytes(upload, MAX_FILE_BYTES)
    return _media_type(data), data


async def read_uploads(
    files: list[UploadFile], too_big: str | dict[str, Any], tables: bool = False
) -> list[tuple[str, bytes]]:
    """Every file, sniffed and within the caps; 413 with `too_big` when there
    are none or too many. Shared with routers/signup_import.py (MEH-297).
    `tables`: an Excel or CSV list is taken too, and comes back as text/csv."""
    if not files or len(files) > MAX_FILES:
        raise HTTPException(status_code=413, detail=too_big)
    payload: list[tuple[str, bytes]] = []
    total = 0
    for upload in files:
        data = await _capped_bytes(upload, MAX_TOTAL_BYTES - total)
        total += len(data)
        # Unpacking is CPU work: off the event loop.
        table = (
            await asyncio.to_thread(_table, data, upload.filename) if tables else None
        )
        if table is not None:
            payload.append((CSV, table))
            continue
        try:
            payload.append((_media_type(data), data))
        except HTTPException as exc:
            if tables and exc.status_code == 415:
                raise HTTPException(status_code=415, detail=_BAD_MENU_FILE)
            raise
    return payload


@dataclass
class ListRead:
    """MEH-4821: what was read with no AI, and what is left for the model."""

    rows: list[MenuRow]
    for_model: list[tuple[str, bytes]]
    capped: bool = False


def read_tables(payload: list[tuple[str, bytes]]) -> ListRead:
    """Tables whose columns we know become rows here; photos, PDFs and every
    other table stay for the paid read."""
    out = ListRead(rows=[], for_model=[])
    for media, data in payload:
        if media != CSV:
            out.for_model.append((media, data))
            continue
        try:
            got = read_table(data)
            if got is not None:
                out.rows.extend(got.rows)
                out.capped = out.capped or got.capped
                continue
            text, cut = model_text(data)
        except SourceError:
            raise HTTPException(status_code=415, detail=_BAD_MENU_FILE)
        out.capped = out.capped or cut
        out.for_model.append((CSV, text.encode()))
    return out


def read_sheet_link(url: str) -> bytes:
    """The sheet behind a Google link, as CSV; Google's hosts only, and the
    owner's own sentence when it is not shared (catalog_connections.py)."""
    try:
        return fetch_sheet_csv(parse_sheet_url(url))
    except SourceError as exc:
        raise source_error(exc, sheet=True)


async def gather_list(
    files: list[UploadFile] | None,
    sheet_url: str | None,
    source: str | None,
    too_big: str | dict[str, Any],
) -> ListRead:
    """The files or the sheet link of one read, sorted by who reads them."""
    if sheet_url and not files:
        payload = [(CSV, await asyncio.to_thread(read_sheet_link, sheet_url))]
    else:
        # A screenshot of an ordering app or a catalog is never a table.
        payload = await read_uploads(files or [], too_big, tables=source is None)
    return await asyncio.to_thread(read_tables, payload)


@router.post("/read", response_model=MenuReadOut)
@limiter.limit("10/hour;30/day")  # each read is one paid Opus call
async def read_my_menu(  # noqa: PLR0913 — FastAPI params: two form fields + files
    request: Request,  # required by slowapi
    files: list[UploadFile] | None = File(None),
    # MEH-4821: a Google Sheets link instead of files.
    sheet_url: str | None = Form(None, max_length=2000),
    # MEH-4590: a closed list — an ordering app is read from screenshots only.
    source: Literal["wolt", "whatsapp"] | None = Form(None),
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> MenuReadOut:
    found = await gather_list(files, sheet_url, source, _TOO_BIG)
    rows = found.rows
    # The daily budget is for the paid read; a list we read ourselves is free.
    if found.for_model:
        if not limiter.limiter.hit(
            READS_PER_BUSINESS, _READ_SCOPE, str(user.producer_id)
        ):
            raise HTTPException(status_code=429, detail=_DAILY)
        # The SDK is sync and a read takes seconds: off the event loop, as
        # upload.py does for Cloudinary (MEH-2551).
        read = await asyncio.to_thread(read_menu, found.for_model, source)
        if read is None:
            raise HTTPException(status_code=503, detail=_UNAVAILABLE)
        rows = [*rows, *read]
    logger.info(
        "menu read: producer=%s source=%s files=%s rows=%s",
        user.producer_id,
        source or ("sheet" if sheet_url else "menu"),
        len(files or []),
        len(rows),
    )
    products, delivery = split_delivery(rows)
    # MEH-4590: what publish would skip is said on the review screen, before.
    await asyncio.to_thread(mark_existing, db, user.producer_id, products)
    return MenuReadOut(rows=products, delivery=delivery, rows_capped=found.capped)


def _new_items(
    db: Session, producer_id: object, items: list[MenuProductIn]
) -> tuple[list[MenuProductIn], list[str]]:
    """The items whose name the business does not have yet (nor earlier in
    the batch), and the names skipped."""
    rows = (
        db.query(Product.name)
        .filter(Product.producer_id == producer_id, not_owner_removed())
        .all()
    )
    seen = {_name_key(str(r.name)) for r in rows}
    kept: list[MenuProductIn] = []
    skipped: list[str] = []
    for item in items:
        key = _name_key(item.name)
        if key in seen:
            skipped.append(item.name)
            continue
        seen.add(key)
        kept.append(item)
    return kept, skipped


def _menu_texts(items: list[MenuProductIn]) -> dict[str, str]:
    """MEH-4242: every public text field of the new rows, one line per row, for
    the one AI call; a field no row filled is left out (nothing to check)."""
    joined = {
        f: "\n".join(str(getattr(p, f)) for p in items if getattr(p, f, None))
        for f in approved_edit.PRODUCT_TEXT_FIELDS
    }
    # MEH-4554: a size name is shown on the page too; it is checked with the
    # product names.
    sizes = "\n".join(v.name for p in items for v in p.variants)
    if sizes:
        joined["name"] = "\n".join(filter(None, (joined.get("name"), sizes)))
    return {f: text for f, text in joined.items() if text}


def _section_groups(producer: Producer, items: list[MenuProductIn]) -> list[str | None]:
    """MEH-3478: each item's group id from its menu heading, matched by name to
    the business's groups, new ones added in menu order. A heading the owner
    could not have typed, or one past MAX_PRODUCT_GROUPS, leaves the product
    ungrouped — a menu is never refused over its headings. Call under the
    producer row lock; sets producer.product_groups when groups were added."""
    # REUSES: backend/app/services/product_import.py:_Groups / _group_name — one
    # name rule and one match rule for every path that creates groups.
    groups = _Groups(producer)
    ids: list[str | None] = []
    for item in items:
        name, _ = _group_name(item.section)
        known = name is not None and name.strip().casefold() in groups.by_key
        room = len(groups.existing) + len(groups.new) < MAX_PRODUCT_GROUPS
        ids.append(groups.id_for(name) if name and (known or room) else None)
    if groups.new:
        producer.product_groups = [*groups.existing, *groups.new]  # type: ignore[assignment]
    return ids


def _add_products(
    db: Session, user: User, producer: Producer, kept: list[MenuProductIn]
) -> None:
    """Insert the new rows. Call under the producer row lock."""
    existing = product_count(db, producer.id)
    # MEH-3022: enforce_cap refuses at count >= cap for ONE insert; for n
    # inserts the last one lands at current + n - 1.
    enforce_cap(existing + len(kept) - 1, "products")
    group_ids = _section_groups(producer, kept)
    products = [
        Product(
            producer_id=producer.id,
            group_id=gid,
            **p.model_dump(exclude={"section", "variants", "update_id"}),
            # MEH-4554: each size of the menu row is a size the customer picks.
            variants=[
                ProductVariant(
                    name=v.name,
                    # decimal_places=2 on MenuSize.price: the product is exact.
                    price_agorot=None if v.price is None else int(v.price * 100),
                    position=i,
                )
                for i, v in enumerate(p.variants)
            ],
        )
        for p, gid in zip(kept, group_ids)
    ]
    for product in products:
        # MEH-4237: a diet label she ticked here is her declaration, as in the
        # product form; without the row it later reads as «unknown».
        sync_owner_tags(product, user.id)  # type: ignore[arg-type]
    db.add_all(products)


_SIZED = "המוצר «{name}» נמכר בכמה גדלים. מעדכנים את המחירים שלו ברשימת המוצרים."


def _apply_updates(
    db: Session, user: User, items: list[MenuProductIn]
) -> list[Product]:
    """MEH-4590: each picked product gets the row's price; a photo she attached
    replaces the old one, and a description fills an empty one only — the text
    she wrote on the page is not replaced by a cut-off catalog line. Call under
    the producer row lock; the caller commits."""
    done: list[Product] = []
    for item in items:
        product = own_product_or_404(db, user.producer_id, item.update_id)  # type: ignore[arg-type]
        if product.variants or item.variants:
            raise HTTPException(
                status_code=409, detail=_SIZED.format(name=product.name)
            )
        payload: dict[str, object] = {
            "price_min": item.price_min,
            "price_max": item.price_max,
        }
        # «unit» is also what the reader says when the catalog names no unit, so
        # it never turns her «40 ל-100 גרם» into 40 for one.
        if item.price_unit != "unit":
            payload["price_unit"] = item.price_unit
        if item.image_url:
            payload["image_url"] = item.image_url
        if item.description and not product.description:
            payload["description"] = item.description
        apply_product_update(product, payload)
        done.append(product)
    return done


def _moderate_menu(
    background_tasks: BackgroundTasks,
    producer: Producer,
    user: User,
    candidates: list[Any],
) -> None:
    is_test = bool(producer.is_test or getattr(user, "is_test", False))
    # One moderation call for the whole menu, not one per product
    # (MEH-3261): REJECTED refuses the publish, FLAGGED pings the admin once.
    approved_edit.check_product(
        background_tasks,
        producer,
        None,
        # MEH-4242: every public text field, not only name + description.
        _menu_texts(candidates),
        is_test,
    )
    # MEH-4242: a menu heading becomes a public product-group chip.
    approved_edit.check_list(
        background_tasks,
        producer,
        [g["name"] for g in groups_of(producer)],
        [p.section or "" for p in candidates],
        "product_groups",
        is_test,
    )


@router.post("/publish", response_model=MenuPublishOut, status_code=201)
@limiter.limit("10/hour")
def publish_my_menu(
    request: Request,  # required by slowapi
    body: MenuPublishIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> MenuPublishOut:
    # Moderate BEFORE taking the row lock: the AI call takes seconds and must
    # not hold a lock and a pool slot (approved_edit_moderation.py). Then the
    # duplicates and the cap are decided again under the lock.
    producer = get_producer_or_404(db, user.producer_id)
    for item in body.products:
        assert_own_new_images(user, item.image_url)  # MEH-3247
    updates = [p for p in body.products if p.update_id is not None]
    additions = [p for p in body.products if p.update_id is None]
    new, _ = _new_items(db, producer.id, additions)
    candidates = [*new, *updates]
    if candidates:
        _moderate_menu(background_tasks, producer, user, candidates)
    # Two publishes at once must not both pass the cap: lock the business row.
    # REUSES: backend/app/services/product_import.py:import_drafts
    # MEH-3478: refresh, not a bare query — the lock must also reload
    # product_groups, which _section_groups extends.
    db.refresh(producer, with_for_update=True)
    kept, skipped = _new_items(db, producer.id, additions)
    # MEH-4900: one that was a duplicate before the AI read the menu, and is not
    # any more, was not read. Let the lock go, read it, and look again.
    while late := [p for p in kept if not any(p is c for c in candidates)]:
        db.rollback()
        _moderate_menu(background_tasks, producer, user, late)
        candidates += late
        db.refresh(producer, with_for_update=True)
        kept, skipped = _new_items(db, producer.id, additions)
    if not kept and not updates:
        db.rollback()
        return MenuPublishOut(created=0, skipped_duplicates=skipped)
    updated = _apply_updates(db, user, updates)
    if kept:
        _add_products(db, user, producer, kept)
    db.commit()
    logger.info(
        "menu published: producer=%s created=%s updated=%s",
        producer.id,
        len(kept),
        len(updated),
    )
    return MenuPublishOut(
        created=len(kept), updated=len(updated), skipped_duplicates=skipped
    )
