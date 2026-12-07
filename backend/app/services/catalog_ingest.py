# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4425 PR)
"""
Module:   catalog_ingest
Purpose:  The one pipeline of ADR-044: apply a snapshot of a catalog source
          (a sheet, a CSV, a store) to a business's products under the change
          policy of ADR-044 §4, and log the run. Every door calls this.
Touches:  products (insert drafts; price, stock and text of synced rows),
          catalog_sync_runs (one row per run), catalog_connections (run
          times, status on the shrink guard).
Does NOT: Fetch anything (each door reads its source and builds the items),
          route, schedule, or commit a partial run (one commit at the end).
          Never writes kashrut, allergens, diet flags, alcohol or other
          claims (admin-approved facts). Never deletes or hides a product.
          Holds no proposals: a change that needs review is skipped and
          counted until the proposals table of phase 3.
Related:  models/catalog_sync.py · models/catalog.py Product.connection_id ·
          services/product_import.py (the price, unit and name parsing it
          reuses) · services/owner_products.py apply_product_update (marks
          owner edits through mark_owner_edits) ·
          docs/decisions/ADR-044-catalog-sync-open-api.md §4.
History:  MEH-4425 (creation, 08/12/2026).
"""

import hashlib
import json
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any, cast

from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.limits import MAX_PRODUCTS
from app.models import Product
from app.models.catalog_sync import CatalogConnection, CatalogSyncRun
from app.schemas.catalog import ProductCreate
from app.services.product_import import _name_key, _parse_price, _unit

# The columns a source may write. Everything else on a product (claims,
# allergens, kashrut, photos, groups) belongs to the owner and the admin.
SYNCED_FIELDS = frozenset(
    {"name", "description", "price_min", "price_max", "price_unit", "in_stock"}
)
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


@dataclass
class _Checked:
    item: SourceItem
    name: str
    description: str | None
    price: Decimal | None
    unit: str


@dataclass
class _Counts:
    seen: int = 0
    created: int = 0
    updated: int = 0
    skipped: int = 0
    truncated: bool = False
    notes: list[str] = field(default_factory=list)


def mark_owner_edits(product: Product, payload: dict[str, Any]) -> None:
    """Record which synced fields a person changed on Mehamakor, so a sync
    never overwrites them (ADR-044 §4, «owner edits win»). Only for a product
    that came from a source; only fields whose value really changes."""
    if product.connection_id is None:
        return
    changed = {
        f for f in SYNCED_FIELDS if f in payload and payload[f] != getattr(product, f)
    }
    if not changed:
        return
    before = set(cast(list[str] | None, product.owner_edited_fields) or [])
    product.owner_edited_fields = sorted(before | changed)  # type: ignore[assignment]


def _check(item: SourceItem) -> _Checked | None:
    """The owner's own product rules (ProductCreate), or None."""
    price = _parse_price(item.price)
    fields: dict[str, Any] = {"name": item.name or "", "description": item.description}
    if price is not None:
        fields["price_min"] = price
    try:
        ok = ProductCreate(**fields)
    except ValidationError:
        return None
    unit, _ = _unit(item.unit)
    return _Checked(item, ok.name, ok.description, ok.price_min, unit)


def _item_hash(c: _Checked) -> str:
    raw = json.dumps(
        [c.name, c.description, str(c.price), c.unit, c.item.in_stock],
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
    db.add(run)
    try:
        db.flush()
    except IntegrityError as err:  # uq_catalog_sync_runs_one_open
        db.rollback()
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


def _price_ok(old: Any, new: Decimal | None) -> bool:
    """Auto-apply only a move under PRICE_MOVE_LIMIT from a known price."""
    if new is None or old is None:
        return False
    old_d = Decimal(str(old))
    if old_d <= 0:
        return False
    return abs(new - old_d) / old_d < PRICE_MOVE_LIMIT


def _locked(product: Product) -> set[str]:
    return set(cast(list[str] | None, product.owner_edited_fields) or [])


def _apply_to_draft(product: Product, c: _Checked) -> None:
    """A draft still awaits review, so the source may rewrite it fully,
    except what a person edited."""
    locked = _locked(product)
    new: dict[str, Any] = {
        "name": c.name,
        "description": c.description,
        "price_min": c.price,
        "price_max": c.price,
        "price_unit": c.unit,
    }
    if c.item.in_stock is not None:
        new["in_stock"] = c.item.in_stock
    for f, v in new.items():
        if f not in locked:
            setattr(product, f, v)


def _apply_to_live(product: Product, c: _Checked) -> bool:
    """An approved product: price and stock only, inside the policy.
    Returns False when the change needs review (a rename or a big move)."""
    locked = _locked(product)
    if "name" not in locked and _name_key(c.name) != _name_key(str(product.name)):
        return False
    price_differs = c.price is not None and (
        product.price_min is None or Decimal(str(product.price_min)) != c.price
    )
    if price_differs and "price_min" not in locked:
        if not _price_ok(product.price_min, c.price):
            return False
        product.price_min = c.price  # type: ignore[assignment]
        product.price_max = c.price  # type: ignore[assignment]
    if c.item.in_stock is not None and "in_stock" not in locked:
        product.in_stock = c.item.in_stock  # type: ignore[assignment]
    return True


def _update(product: Product, c: _Checked, now: datetime, counts: _Counts) -> None:
    product.source_seen_at = now  # type: ignore[assignment]
    digest = _item_hash(c)
    if product.source_hash == digest:
        return
    if product.is_draft:
        _apply_to_draft(product, c)
    elif not _apply_to_live(product, c):
        counts.skipped += 1
        return  # the hash stays, so the change is tried again next run
    product.source_hash = digest  # type: ignore[assignment]
    counts.updated += 1


def _create(
    db: Session, conn: CatalogConnection, c: _Checked, now: datetime
) -> Product:
    product = Product(
        producer_id=conn.producer_id,
        name=c.name,
        description=c.description,
        price_min=c.price,
        price_max=c.price,
        price_unit=c.unit,
        in_stock=True if c.item.in_stock is None else c.item.in_stock,
        is_draft=True,
        connection_id=conn.id,
        external_id=c.item.external_id,
        source_hash=_item_hash(c),
        source_seen_at=now,
    )
    db.add(product)
    return product


def _apply(
    db: Session,
    conn: CatalogConnection,
    items: list[SourceItem],
    now: datetime,
    counts: _Counts,
) -> None:
    synced = {
        str(p.external_id): p
        for p in db.query(Product).filter(Product.connection_id == conn.id).all()
    }
    taken = {
        _name_key(str(n))
        for (n,) in db.query(Product.name)
        .filter(Product.producer_id == conn.producer_id)
        .all()
    }
    room = (
        MAX_PRODUCTS
        - db.query(Product).filter(Product.producer_id == conn.producer_id).count()
    )
    present: set[str] = set()
    for item in items:
        if item.external_id in present:
            counts.skipped += 1  # the source repeats an id: first one wins
            continue
        present.add(item.external_id)
        checked = _check(item)
        if checked is None:
            counts.skipped += 1
            continue
        existing = synced.get(item.external_id)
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
        _create(db, conn, checked, now)
        taken.add(key)
        room -= 1
        counts.created += 1
    for ext, product in synced.items():
        # ADR-044 §4: missing from the snapshot = out of stock, never removed.
        if (
            ext not in present
            and product.in_stock
            and "in_stock" not in _locked(product)
        ):
            product.in_stock = False  # type: ignore[assignment]
            counts.updated += 1


def _finish(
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


def ingest_snapshot(
    db: Session,
    conn: CatalogConnection,
    items: list[SourceItem],
    now: datetime,
) -> CatalogSyncRun:
    """Apply one snapshot of `conn`'s source. Commits once, at the end.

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
    if _shrunk(db, conn, len(items)):
        conn.status = "paused"  # type: ignore[assignment]
        run.error = (
            "shrink guard: the snapshot is empty or much smaller than the last good one"  # type: ignore[assignment]
        )
        _finish(conn, run, counts, "aborted", now)
        db.commit()
        return run
    if conn.is_primary:
        _apply(db, conn, items, now, counts)
    else:
        counts.skipped = len(items)
    _finish(conn, run, counts, "ok", now)
    conn.last_ok_at = now  # type: ignore[assignment]
    conn.failure_count = 0  # type: ignore[assignment]
    conn.last_error = None  # type: ignore[assignment]
    db.commit()
    return run
