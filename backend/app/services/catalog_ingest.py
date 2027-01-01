# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4425 PR)
"""
Module:   catalog_ingest
Purpose:  The one pipeline of ADR-044: apply a snapshot of a catalog source
          (a sheet, a CSV, a store) to a business's products under the change
          policy of ADR-044 §4, and log the run. Every door calls this.
Touches:  products (insert drafts; price, stock and text of synced rows),
          catalog_sync_runs (one row per run), catalog_connections (run
          times, status on the shrink guard); Anthropic and a line in the
          admin's morning email (publish_approved_drafts).
Does NOT: Fetch anything (each door reads its source and builds the items),
          route, schedule, or commit a partial run (one commit at the end).
          A door whose read fails calls record_failure instead.
          Never writes kashrut, allergens, diet flags, alcohol or other
          claims (admin-approved facts). Never deletes or hides a product.
          A draft goes live only through publish_approved_drafts (or the admin).
          Holds no proposals: a change that needs review is skipped and
          counted until the proposals table of phase 3.
Related:  models/catalog_sync.py · models/catalog.py Product.connection_id ·
          services/product_import.py (the price, unit and name parsing it
          reuses) · services/product_restock.py (the «back in stock» emails
          owed after a run) · services/owner_products.py mark_owner_edits (the
          locks it reads, written on a person's edit) ·
          docs/decisions/ADR-044-catalog-sync-open-api.md §4.
History:  MEH-4425 (creation, 08/12/2026); new products go live once the AI
          approves them (Sapir 30/12/2026, publish_approved_drafts).
"""

import hashlib
from collections.abc import Collection
import json
import logging
import re
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any, cast
from uuid import UUID

from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Query, Session

from app.config import settings
from app.limits import MAX_PRODUCTS
from app.models import Producer, Product
from app.services import admin_digest, approved_edit_moderation
from app.services.auth_notifications import _sanitize_wa_param
from app.services.kashrut_claim_words import kashrut_gated, text_claims
from app.services.owner_products import OWNER_REMOVED, not_owner_removed  # ADR-044 §7
from app.models.catalog_sync import CatalogConnection, CatalogSyncRun
from app.schemas.catalog import ProductCreate
from app.services.product_restock import take_due_for_producer
from app.services.product_import import _name_key, _parse_price, _unit
from app.utils.clock import utc_now

log = logging.getLogger(__name__)

# Product.external_id is String(200).
EXTERNAL_ID_MAX = 200
# ADR-044 §4: a price move of this share or more needs review.
PRICE_MOVE_LIMIT = Decimal("0.5")
# ADR-044 §4: a snapshot under this share of the last good one aborts.
SHRINK_FLOOR = Decimal("0.7")


class IngestRefused(Exception):
    """The run cannot start: the connection is not active, or a run of the
    same connection is still open."""


@dataclass(frozen=True)
class SourceItem:
    """One item as a door read it. `price` and `unit` stay raw: the parsing
    is the product import's (one parser for every source)."""

    external_id: str
    name: str
    price: str | float | None = None
    unit: str | None = None
    in_stock: bool | None = None
    description: str | None = None
    # The source has a stock cell for it that could not be read: unlike
    # «no stock column», it never puts the product on sale (MEH-4425).
    stock_unread: bool = False


# Product.publish_hold: the draft waits because this cell was not understood.
HOLD_UNIT = "unit"
HOLD_PRICE = "price"
CELL_HOLDS = (HOLD_UNIT, HOLD_PRICE)
# How long a draft belongs to the task that sent it to the AI. A reading is a
# few calls of seconds; a task that died gives the draft back after this.
_READING_S = 15 * 60
# A drink that may be alcoholic. The sheet cannot mark it, and an unmarked one
# is ordered with no age question, so it waits for the admin. Too wide is fine:
# «חומץ יין» only waits.
_ALCOHOL = re.compile(
    r"(?<![א-ת])[והבלמש]{0,2}(?:יין|יינות|בירה|בירות|ליקר|ליקרים|וודקה|ערק|ויסקי"
    r"|וויסקי|ג['׳]ין|טקילה|ברנדי|קוניאק|אלכוהול\w*|לימונצ['׳]לו|שמפניה|קאווה)(?![א-ת])"
    r"|\b(?:wine|beer|liqueur|vodka|whisk(?:e)?y|gin|rum|arak|tequila|brandy)s?\b",
    re.IGNORECASE,
)


@dataclass
class _Checked:
    item: SourceItem
    name: str
    description: str | None
    price: Decimal | None
    unit: str
    unread: str | None  # HOLD_UNIT / HOLD_PRICE: a cell we could not read


@dataclass
class _Counts:
    seen: int = 0
    created: int = 0
    updated: int = 0
    skipped: int = 0
    truncated: bool = False
    notes: list[str] = field(default_factory=list)


def _validated_item(item: SourceItem) -> _Checked | None:
    """The owner's own product rules (ProductCreate), or None. An item with
    no usable source id is refused too (the column is 200 characters)."""
    ext = (item.external_id or "").strip()
    if not ext or len(ext) > EXTERNAL_ID_MAX:
        return None
    price = _parse_price(item.price)
    fields: dict[str, Any] = {"name": item.name or "", "description": item.description}
    if price is not None:
        fields["price_min"] = price
    try:
        ok = ProductCreate(**fields)
    except ValidationError:
        return None
    unit, unit_read = _unit(item.unit)
    unread = None if unit_read else HOLD_UNIT
    if price is None and str(item.price or "").strip():
        unread = HOLD_PRICE
    return _Checked(item, ok.name, ok.description, ok.price_min, unit, unread)


def _amount_key(value: Any) -> str:
    """One spelling per amount: 10, 10.0 and 10.00 hash and compare alike."""
    return "" if value is None else str(Decimal(str(value)).quantize(Decimal("0.01")))


def _item_hash(c: _Checked) -> str:
    raw = json.dumps(
        [c.name, c.description, _amount_key(c.price), c.unit, c.item.in_stock],
        ensure_ascii=False,
    )
    return hashlib.sha256(raw.encode()).hexdigest()


def _snapshot_hash(items: list[SourceItem]) -> str:
    raw = json.dumps(
        sorted(
            [i.external_id, i.name, str(i.price), i.unit, i.in_stock, i.description]
            for i in items
        ),
        ensure_ascii=False,
        default=str,
    )
    return hashlib.sha256(raw.encode()).hexdigest()


def _open_run(db: Session, conn: CatalogConnection, now: datetime) -> CatalogSyncRun:
    if conn.status != "active":
        raise IngestRefused(f"connection is {conn.status}")
    run = CatalogSyncRun(connection_id=conn.id, started_at=now)
    try:
        # A savepoint: a refusal rolls back only this insert, never the
        # caller's own pending work.
        with db.begin_nested():
            db.add(run)
            db.flush()
    except IntegrityError as err:  # uq_catalog_sync_runs_one_open
        raise IngestRefused("a run of this connection is still open") from err
    return run


def _last_good_size(db: Session, conn: CatalogConnection) -> int | None:
    row = (
        db.query(CatalogSyncRun.items_seen)
        .filter(
            CatalogSyncRun.connection_id == conn.id,
            CatalogSyncRun.outcome == "ok",
        )
        .order_by(CatalogSyncRun.started_at.desc())
        .first()
    )
    return int(row[0]) if row else None


def _shrunk(db: Session, conn: CatalogConnection, size: int) -> bool:
    if size == 0:
        return True
    last = _last_good_size(db, conn)
    return last is not None and Decimal(size) < SHRINK_FLOOR * last


def _price_ok(old: Any, new: Decimal) -> bool:
    """Auto-apply only a move under PRICE_MOVE_LIMIT from a known price."""
    if old is None:
        return False
    old_d = Decimal(str(old))
    if old_d <= 0:
        return False
    return abs(new - old_d) / old_d < PRICE_MOVE_LIMIT


def _edit_locks(product: Product) -> set[str]:
    return set(cast(list[str] | None, product.owner_edited_fields) or [])


def _set(product: Product, f: str, value: Any) -> bool:
    """Write one field unless a person locked it; True when it changed."""
    if f in _edit_locks(product) or getattr(product, f) == value:
        return False
    setattr(product, f, value)
    return True


def _stock(product: Product, c: _Checked) -> bool:
    """Stock follows the source on its own, whatever happens to the price.
    A source that says nothing about stock changes nothing: only an item that
    went missing (_mark_gone forgot its hash) is in stock again when it is
    back. Otherwise a new price would undo the owner's «אזל»."""
    if c.item.in_stock is None and (
        product.source_hash is not None or c.item.stock_unread
    ):
        return False
    wanted = _wanted_stock(c)
    _follow_again_when_agreed(product, wanted)
    return _set(product, "in_stock", wanted)


def _wanted_stock(c: _Checked) -> bool:
    return True if c.item.in_stock is None else c.item.in_stock


def _follow_again_when_agreed(product: Product, wanted: bool) -> None:
    """MEH-4467: a person's stock switch holds while the sheet says otherwise.
    Once the sheet says the same (she wrote «נגמר» there too, or put it back
    on sale on the site), stock follows the sheet again, so one «נגמר» does
    not cut the product off the sheet for good."""
    locks = _edit_locks(product)
    if "in_stock" in locks and bool(product.in_stock) == wanted:
        product.owner_edited_fields = sorted(locks - {"in_stock"}) or None  # type: ignore[assignment]


def _price_pair_locked(product: Product) -> bool:
    return bool({"price_min", "price_max"} & _edit_locks(product))


def _apply_to_draft(product: Product, c: _Checked) -> bool:
    """A draft still awaits review, so the source may rewrite it, except
    what a person edited. A missing source price keeps the draft's price."""
    changed = _stock(product, c)
    for f, v in (
        ("name", c.name),
        ("description", c.description),
        ("price_unit", c.unit),
    ):
        changed = _set(product, f, v) or changed
    if c.price is not None and not _price_pair_locked(product):
        changed = _set(product, "price_min", c.price) or changed
        changed = _set(product, "price_max", c.price) or changed
    return changed


def _live_needs_review(product: Product, c: _Checked) -> bool:
    """A rename, a unit change, a price range, or a 50%+ move on an approved
    product waits for the proposals of phase 3."""
    locked = _edit_locks(product)
    if "name" not in locked and _name_key(c.name) != _name_key(str(product.name)):
        return True
    if c.price is None or _price_pair_locked(product):
        return False
    if _amount_key(c.price) == _amount_key(product.price_min) and _amount_key(
        product.price_min
    ) == _amount_key(product.price_max):
        return False
    if "price_unit" not in locked and c.unit != product.price_unit:
        return True
    if _amount_key(product.price_min) != _amount_key(product.price_max):
        return True  # a real range collapses only by review
    return not _price_ok(product.price_min, c.price)


def _apply_to_live(product: Product, c: _Checked) -> tuple[bool, bool]:
    """(changed, waits for review). Stock always; the price only inside the
    policy and only when no bound is locked."""
    changed = _stock(product, c)
    if _live_needs_review(product, c):
        return changed, True
    if c.price is not None and not _price_pair_locked(product):
        changed = _set(product, "price_min", c.price) or changed
        changed = _set(product, "price_max", c.price) or changed
    return changed, False


def _hold_for_cell(product: Product, c: _Checked) -> None:
    """A unit we could not read is stored as «ליחידה», next to the price of a
    weight a wrong price; a price we could not read is stored as none. The
    admin sees both before they are public."""
    if c.unread:
        product.publish_hold = c.unread  # type: ignore[assignment]  # publish_hold is a nullable Column() string; the unread cells are its value
    elif product.publish_hold in CELL_HOLDS:
        product.publish_hold = None  # type: ignore[assignment]  # publish_hold is a nullable Column() string; None lifts the hold


def _update(product: Product, c: _Checked, now: datetime, counts: _Counts) -> None:
    product.source_seen_at = now  # type: ignore[assignment]
    # MEH-4467: before the hash, so an unchanged row still frees a stock
    # switch the site and the sheet agree on again.
    if not c.item.stock_unread:
        _follow_again_when_agreed(product, _wanted_stock(c))
    if product.is_draft:
        _hold_for_cell(product, c)
    digest = _item_hash(c)
    if product.source_hash == digest:
        return
    if product.is_draft:
        changed, waits = _apply_to_draft(product, c), False
    else:
        changed, waits = _apply_to_live(product, c)
    if waits:
        counts.skipped += 1
        # The hash stays old, so the change is tried again next run.
    else:
        product.source_hash = digest  # type: ignore[assignment]
    if changed:
        counts.updated += 1


def _create_draft_product(
    db: Session, conn: CatalogConnection, c: _Checked, now: datetime
) -> Product:
    product = Product(
        producer_id=conn.producer_id,
        name=c.name,
        description=c.description,
        price_min=c.price,
        price_max=c.price,
        price_unit=c.unit,
        in_stock=(not c.item.stock_unread)
        if c.item.in_stock is None
        else c.item.in_stock,
        is_draft=True,
        connection_id=conn.id,
        external_id=c.item.external_id,
        source_hash=_item_hash(c),
        source_seen_at=now,
    )
    _hold_for_cell(product, c)
    db.add(product)
    return product


def _rekey(
    synced: dict[str, Product],
    by_name: dict[str, Product],
    sent: set[str],
    new_id: str,
    name: str,
) -> Product | None:
    """The synced product of this name whose old id the snapshot no longer
    sends, moved to `new_id`; or None."""
    product = by_name.get(_name_key(name))
    if product is None or str(product.external_id) in sent:
        return None
    del synced[str(product.external_id)]
    product.external_id = new_id  # type: ignore[assignment]
    synced[new_id] = product
    return product


def _adopt_same_names(
    db: Session, conn: CatalogConnection, items: list[SourceItem], now: datetime
) -> None:
    """MEH-4821: products she imported from this very sheet, before it was
    connected, become its products. Only a product of this business that no
    source owns, by the one name rule. One sold in sizes stays hers: a row
    holds one price. A price or a unit that differs from the sheet is hers
    (she changed it in the review), so the sheet does not write over it."""
    # A sheet connected before and then disconnected still owns its products.
    owned = {
        str(ext)
        for (ext,) in db.query(Product.external_id)
        .filter(Product.connection_id == conn.id)
        .all()
    }
    by_name: dict[str, Product] = {}
    for product in (
        db.query(Product)
        .filter(
            Product.producer_id == conn.producer_id,
            Product.connection_id.is_(None),
            not_owner_removed(),
        )
        .order_by(Product.id)
        .with_for_update()
        .all()
    ):
        by_name.setdefault(_name_key(str(product.name)), product)
    for item in items:
        checked = None if item.external_id in owned else _validated_item(item)
        match = by_name.pop(_name_key(checked.name), None) if checked else None
        if checked is None or match is None or match.variants:
            continue
        owned.add(item.external_id)
        match.connection_id = conn.id
        match.external_id = item.external_id  # type: ignore[assignment]  # a Column to mypy, a value at run time
        match.source_seen_at = now  # type: ignore[assignment]  # a Column to mypy, a value at run time
        # Not empty: «no stock column» then leaves her own stock switch alone.
        match.source_hash = "adopted"  # type: ignore[assignment]  # a Column to mypy, a value at run time
        locks = _edit_locks(match)
        same = checked.price is not None and (
            # guard-ok: the regular price, as the file gives it
            _amount_key(checked.price) == _amount_key(match.price_min)  # guard-ok: same
            and _amount_key(match.price_max)  # guard-ok: same
            in ("", _amount_key(checked.price))
        )
        if same:
            # One price is stored as both bounds, as for every synced product:
            # a pair that differs reads as a range and waits for review.
            match.price_max = match.price_min  # guard-ok: saving the regular price
        else:
            locks |= {"price_min", "price_max"}  # guard-ok: field names
        if checked.unit != match.price_unit:
            locks.add("price_unit")
        match.owner_edited_fields = sorted(locks) or None  # type: ignore[assignment]  # a Column to mypy, a value at run time
    db.flush()


def _mark_gone(
    synced: dict[str, Product],
    present: set[str],
    counts: _Counts,
    last_ok_at: datetime | None,
) -> None:
    """What the snapshot no longer holds is out of stock.

    A product the owner put back on sale by hand still leaves with its row
    when the row was there in the last good run: the row going away is newer
    than her «חזר למלאי», so her lock on stock ends with it. One whose row
    was already gone then, and that she put on sale afterwards, is hers."""
    for ext, product in synced.items():
        # ADR-044 §4: missing from the snapshot = out of stock, never removed.
        if ext in present or not product.in_stock:
            continue
        locks = _edit_locks(product)
        if "in_stock" in locks:
            seen = product.source_seen_at
            if last_ok_at is None or seen is None or seen < last_ok_at:
                continue
            locks.discard("in_stock")
            product.owner_edited_fields = sorted(locks) or None  # type: ignore[assignment]
        product.in_stock = False  # type: ignore[assignment]
        # Forget the hash, so the same item coming back restores stock.
        product.source_hash = None  # type: ignore[assignment]
        counts.updated += 1


def _apply_snapshot(  # noqa: PLR0913 — MEH-4467: the unread rows are one more input of the run
    db: Session,
    conn: CatalogConnection,
    items: list[SourceItem],
    now: datetime,
    counts: _Counts,
    unread: Collection[str] | None = (),
) -> None:
    # Locked, and as the table holds them now: publish_approved_drafts of the
    # run before may be putting a draft live, and new text belongs only on a draft.
    synced = {
        str(p.external_id): p
        for p in db.query(Product)
        .filter(Product.connection_id == conn.id)
        .order_by(Product.id)
        .populate_existing()
        .with_for_update()
        .all()
    }
    taken = {
        _name_key(str(n))
        for (n,) in db.query(Product.name)
        .filter(Product.producer_id == conn.producer_id)
        .all()
    }
    room = (
        MAX_PRODUCTS
        - db.query(Product)
        .filter(Product.producer_id == conn.producer_id, not_owner_removed())
        .count()
    )
    # A product synced under one id and sent under another with the same
    # name (the owner added a SKU column, ids went from the name to the SKU)
    # is the same product: re-key it instead of a «gone» plus a twin.
    by_name = {_name_key(str(p.name)): p for p in synced.values()}
    # An unread row's id is still sent: its product is not free to move.
    sent = {i.external_id for i in items} | set(unread or ())
    present: set[str] = set()
    for item in items:
        if item.external_id in present:
            counts.skipped += 1  # the source repeats an id: first one wins
            continue
        present.add(item.external_id)
        checked = _validated_item(item)
        if checked is None:
            counts.skipped += 1
            continue
        existing = synced.get(item.external_id)
        if existing is None:
            existing = _rekey(synced, by_name, sent, item.external_id, checked.name)
        if existing is not None:
            _update(existing, checked, now, counts)
            continue
        key = _name_key(checked.name)
        if key in taken:
            counts.skipped += 1  # «already exists»: never a twin
            continue
        if room <= 0:
            counts.truncated = True
            counts.skipped += 1
            continue
        _create_draft_product(db, conn, checked, now)
        taken.add(key)
        room -= 1
        counts.created += 1
    # MEH-4467: a row the reader could not read is still in the sheet; with
    # too many of them to list, nothing is marked gone this run.
    # last_ok_at is still the previous good run: _close_run moves it after this.
    if unread is not None:
        _mark_gone(synced, present | set(unread), counts, conn.last_ok_at)  # type: ignore[arg-type]


def _close_run(
    conn: CatalogConnection,
    run: CatalogSyncRun,
    counts: _Counts,
    outcome: str,
    now: datetime,
) -> CatalogSyncRun:
    run.finished_at = now  # type: ignore[assignment]
    run.outcome = outcome  # type: ignore[assignment]
    run.items_seen = counts.seen  # type: ignore[assignment]
    run.items_created = counts.created  # type: ignore[assignment]
    run.items_updated = counts.updated  # type: ignore[assignment]
    run.items_skipped = counts.skipped  # type: ignore[assignment]
    run.truncated = counts.truncated  # type: ignore[assignment]
    conn.last_run_at = now  # type: ignore[assignment]
    return run


def ingest_snapshot(  # noqa: PLR0913 — MEH-4467: the unread rows are one more input of the run
    db: Session,
    conn: CatalogConnection,
    items: list[SourceItem],
    now: datetime,
    *,
    allow_shrink: bool = False,
    unread: Collection[str] | None = (),
    adopt: bool = False,
    tell_buyers: bool = True,
) -> CatalogSyncRun:
    """Apply one snapshot of `conn`'s source. Commits once, at the end; the
    «back in stock» emails it makes due are owed right after, on their own.

    `allow_shrink`: the owner confirmed that the list really got shorter, so
    the 70% guard is skipped for this run (an empty snapshot still aborts).
    `unread`: source ids of rows the reader saw but could not read
    (ParsedSource.unread_ids); their products are not marked out of stock.
    None: too many unread rows to list (ParsedSource.unread_overflow), so no
    product is marked out of stock for being missing this run.
    `adopt`: products of the same name that no source owns join this one first.
    `tell_buyers`: False on a rest day's automatic run; the «back in stock»
    requests stay and go out with the next run or owner save.

    Raises IngestRefused before writing anything when the connection is not
    active or another run of it is open. The shrink guard (an empty snapshot,
    or under 70% of the last good run) aborts the run and pauses the
    connection without touching a product. Only the primary source writes
    products; another connection's run is logged and changes nothing
    (proposals are phase 3).
    """
    run = _open_run(db, conn, now)
    counts = _Counts(seen=len(items))
    run.snapshot_hash = _snapshot_hash(items)  # type: ignore[assignment]
    if (not items) or (not allow_shrink and _shrunk(db, conn, len(items))):
        conn.status = "paused"  # type: ignore[assignment]
        run.error = (
            "shrink guard: the snapshot is empty or much smaller than the last good one"  # type: ignore[assignment]
        )
        _close_run(conn, run, counts, "aborted", now)
        db.commit()
        return run
    if conn.is_primary:
        if adopt:
            _adopt_same_names(db, conn, items, now)
        _apply_snapshot(db, conn, items, now, counts, unread)
    else:
        counts.skipped = len(items)
    _close_run(conn, run, counts, "ok", now)
    conn.last_ok_at = now  # type: ignore[assignment]
    conn.failure_count = 0  # type: ignore[assignment]
    conn.last_error = None  # type: ignore[assignment]
    db.commit()
    if conn.is_primary and tell_buyers:
        # A product the source brought back is back for the buyers who asked
        # to hear, as after any owner save (product_restock.take_due). The run
        # is already saved, so a failure here is not a failed sync.
        try:
            take_due_for_producer(db, conn.producer_id)
        except Exception:  # noqa: BLE001 — the requests wait for the next run
            db.rollback()
            log.exception("[RESTOCK] after a catalog sync")
    return run


# MEH-4425: after this many failed reads in a row the connection shows as
# broken (status error) until a read succeeds.
FAILURES_BEFORE_ERROR = 3


def record_failure(
    db: Session, conn: CatalogConnection, error: str, now: datetime
) -> None:
    """A door could not read its source (or ingest_snapshot raised and the
    door rolled back). Count it on the connection; commit."""
    conn.failure_count = (conn.failure_count or 0) + 1  # type: ignore[assignment]
    conn.last_error = error[:1000]  # type: ignore[assignment]
    conn.last_run_at = now  # type: ignore[assignment]
    if conn.failure_count >= FAILURES_BEFORE_ERROR and conn.status == "active":
        conn.status = "error"  # type: ignore[assignment]
    db.commit()


def _waiting_drafts(db: Session, conn: CatalogConnection) -> Query[Product]:
    return db.query(Product).filter(
        Product.connection_id == conn.id,
        Product.producer_id == conn.producer_id,
        Product.is_draft.is_(True),
        not_owner_removed(),
    )


def _locked_drafts(drafts: Query[Product]) -> list[Product]:
    return drafts.order_by(Product.id).populate_existing().with_for_update().all()


def _public_text(product: Product) -> str:
    return f"{product.name}\n{product.description or ''}".strip()


def _admin_reads_first(text: str, gated: bool) -> bool:
    """Words only a person may let through: kashrut with no certificate behind
    it, or a drink that may need an age question."""
    return bool((gated and text_claims(text)) or _ALCOHOL.search(text))


def _text_hold(text: str) -> str:
    return "text:" + hashlib.sha256(text.encode()).hexdigest()


def _reading_mark(text: str, now: datetime) -> str:
    """This text is being read now, by the task that wrote this."""
    digest = hashlib.sha256(text.encode()).hexdigest()[:60]
    return f"reading:{int(now.timestamp())}:{digest}"


def _being_read(product: Product, text: str, now: datetime) -> bool:
    kind, _, rest = str(product.publish_hold or "").partition(":")
    if kind != "reading":
        return False
    since, _, digest = rest.partition(":")
    fresh = now.timestamp() - int(since) < _READING_S
    return fresh and digest == _reading_mark(text, now).rpartition(":")[2]


def _source_of_a_live_page(
    db: Session, connection_id: UUID
) -> tuple[CatalogConnection, Producer] | None:
    """The connection and its business, when its new products may go live. A
    page not approved yet waits whole for the admin; a paused one was."""
    conn = db.get(CatalogConnection, connection_id)
    if conn is None or conn.status != "active" or not conn.is_primary:
        return None
    producer = db.get(Producer, conn.producer_id)
    if producer is None or not approved_edit_moderation._is_checked(producer):
        return None
    return conn, producer


def _claim_for_reading(
    db: Session, drafts: Query[Product], gated: bool, now: datetime
) -> dict[str, str]:
    """The texts to send, by product id, each marked as being read. Commits: the
    AI takes seconds, and no connection and no lock is held meanwhile."""
    texts: dict[str, str] = {}
    for product in _locked_drafts(drafts):
        text = _public_text(product)
        if (
            text
            and product.publish_hold not in (*CELL_HOLDS, _text_hold(text))
            and not _being_read(product, text, now)
            and not _admin_reads_first(text, gated)
        ):
            texts[str(product.id)] = text
            product.publish_hold = _reading_mark(text, now)  # type: ignore[assignment]  # publish_hold is a nullable Column() string; the reading mark is its value
    db.commit()
    return texts


def publish_approved_drafts(db: Session, connection_id: UUID) -> int:
    """Put this source's new products on the page once the AI approved their
    name and description (Sapir 30/12/2026), with one line in the admin's
    morning email. Runs after a run was saved; commits.

    Everything else stays a draft for the admin: a doubt, a no, no answer, a
    kashrut claim with no certificate behind it, a drink that may be alcoholic,
    a unit or a price we could not read, a text that changed while the AI read it. A text the AI did not approve is
    remembered and not asked about again, or reading the sheet over and over
    would get it a yes in the end; one that got no answer is read again on the
    next run. Two runs that overlap never read one text twice: each draft is
    claimed before the call, and only its claimant writes the answer."""
    found = _source_of_a_live_page(db, connection_id)
    if found is None:
        return 0
    conn, producer = found
    gated = kashrut_gated(producer)
    now = utc_now()
    texts = _claim_for_reading(db, _waiting_drafts(db, conn), gated, now)
    if not texts:
        return 0
    yes, no = approved_edit_moderation.approved_entries(texts, "product_content")
    found = _source_of_a_live_page(db, connection_id)  # it may have changed
    gated = found is None or kashrut_gated(found[1])  # so may a certificate
    claimed = db.query(Product).filter(Product.id.in_([UUID(k) for k in texts]))
    live = []
    for product in _locked_drafts(claimed):
        key, text = str(product.id), _public_text(product)
        if product.publish_hold != _reading_mark(texts[key], now):
            continue  # its unit or price changed, or it is another task's by now
        product.publish_hold = None  # type: ignore[assignment]  # publish_hold is a nullable Column() string; None lifts the hold
        removed = OWNER_REMOVED in (product.owner_edited_fields or [])
        if text != texts[key] or removed or not product.is_draft:
            continue
        if key in no:
            product.publish_hold = _text_hold(text)  # type: ignore[assignment]  # publish_hold is a nullable Column() string; the text hold is its value
        elif key in yes and found and not _admin_reads_first(text, gated):
            product.is_draft = False  # type: ignore[assignment]  # is_draft is a Column() bool on products; False publishes it
            live.append(product)
    if found and live and not found[1].is_test:
        producer = found[1]
        edit = f"{settings.frontend_url.rstrip('/')}/admin/producers/{producer.id}/edit"
        # Wording: Sapir 30/12/2026, word for word.
        name = _sanitize_wa_param(str(producer.name)).replace("{n}", "")
        admin_digest.defer_count_in(
            db,
            admin_digest.AUTO,
            len(live),
            f"מוצרים חדשים מגיליון: {{n}} של {name}. להסתרה: {edit}",
        )
    db.commit()
    return len(live)


def publish_approved_drafts_task(connection_id: UUID) -> None:
    """`publish_approved_drafts` after the response, on its own session. A
    failure leaves the drafts waiting, as before; it never raises."""
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        publish_approved_drafts(db, connection_id)
    except Exception:  # noqa: BLE001 — the drafts wait for the admin
        db.rollback()
        log.exception("[CATALOG] publishing new products failed")
    finally:
        db.close()
