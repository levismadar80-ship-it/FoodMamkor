"""
Module:   owner_products
Purpose:  The owner's own product rows: the lookup that keeps a draft (the
          admin import's until approved) and another business's product out,
          and the rules a product PUT applies to the row as it will be; the
          whole list of sizes and the ordering fields, which the dashboard and
          the owner's AI tools save through one place (refs MEH-2109).
Touches:  products, product_variants.
Does NOT: route, authorize, run the AI check or commit — that stays in
          `routers/producer_me.py` (update_my_product / delete_my_product).
Related:  backend/app/routers/producer_me.py::update_my_product ·
          backend/app/allergens.py (DETAIL_COLUMNS, detail_if_declared,
          drop_contained).
History:  MEH-3569 (moved verbatim from routers/producer_me.py, no behaviour
          change); MEH-4425 (records owner edits of a synced product).
"""

from typing import Any, cast
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from app.api_errors import api_error_detail
from app.allergens import DETAIL_COLUMNS, detail_if_declared, drop_contained
from app.limits import enforce_cap
from app.models import Producer, Product
from app.models.catalog import ProductVariant
from app.models.catalog_sync import CatalogConnection
from app.services.product_daily_stock import refuse_quantity_rule
from app.schemas.product_variants import ProductVariantIn


# MEH-4425: the columns a catalog source may write (services/catalog_ingest.py).
# Everything else on a product (claims, allergens, kashrut, photos, groups)
# belongs to the owner and the admin.
SYNCED_FIELDS = frozenset(
    {"name", "description", "price_min", "price_max", "price_unit", "in_stock"}
)


def mark_owner_edits(product: Product, payload: dict[str, Any]) -> None:
    """Record which synced fields a person changed on Mehamakor (the owner,
    or an admin through admin_product_organize), so a sync never overwrites
    them (ADR-044 §4, «owner edits win»). Only for a product that came from a
    source, only fields whose value really changes. A lock is never cleared
    here; the sync frees a stock lock once the sheet says the same
    (`catalog_ingest._follow_again_when_agreed`, MEH-4467)."""
    if product.connection_id is None:
        return
    changed = {
        f for f in SYNCED_FIELDS if f in payload and payload[f] != getattr(product, f)
    }
    if not changed:
        return
    before = set(cast(list[str] | None, product.owner_edited_fields) or [])
    product.owner_edited_fields = sorted(before | changed)  # type: ignore[assignment]


# ADR-044 §7: the owner deleted a product that a source keeps sending. The row
# stays (as a draft, out of every public read) so the next sync finds it and
# does not create it again. «is_draft» in owner_edited_fields says the owner,
# not an import, made it a draft: the admin's draft queue never offers it.
OWNER_REMOVED = "is_draft"


def synced_from_live_source(db: Session, product: Product) -> bool:
    """The product came from a source that is still connected (not revoked).
    A disconnected source sends nothing, so its products delete as usual."""
    if product.connection_id is None:
        return False
    status = (
        db.query(CatalogConnection.status)
        .filter(CatalogConnection.id == product.connection_id)
        .scalar()
    )
    return status is not None and status != "revoked"


def remove_synced_product(product: Product) -> None:
    """The owner's delete of a synced product: hide it, keep the row."""
    product.is_draft = True  # type: ignore[assignment]
    before = set(cast(list[str] | None, product.owner_edited_fields) or [])
    product.owner_edited_fields = sorted(before | {OWNER_REMOVED})  # type: ignore[assignment]


def not_owner_removed() -> ColumnElement[bool]:
    """Filter for the admin's draft queue: drafts an import made, never a
    synced product its owner deleted."""
    return or_(
        Product.owner_edited_fields.is_(None),
        ~Product.owner_edited_fields.any(OWNER_REMOVED),
    )


def product_count(db: Session, producer_id: Any) -> int:
    """How many products the business has: the one count behind the products
    cap and «no products yet». Drafts count; a product the owner deleted, kept
    only so a sync does not bring it back, does not."""
    return int(
        db.query(Product)
        .filter(Product.producer_id == producer_id, not_owner_removed())
        .count()
    )


def clear_featured(producer: Producer | None, product: Product) -> None:
    """The product leaves the page, so it stops being «המוצר המוביל»: the id
    and the name go together (the page falls back to a name left behind,
    producer_queries._attach_top_product_name). An old vote has a name and no
    id (MEH-2137); it goes when this was the last product of that name."""
    if producer is None:
        return
    if producer.top_product_id is None:
        left = {p.name for p in producer.products if p.id != product.id}
        if producer.top_product_name != product.name or product.name in left:
            return
    elif producer.top_product_id != product.id:
        return
    producer.top_product_id = None  # type: ignore[assignment]
    producer.top_product_name = None  # type: ignore[assignment]


def own_product_or_404(db: Session, producer_id: UUID, product_id: UUID) -> Product:
    """A product of THIS producer that is not a draft, or 404."""
    product = (
        db.query(Product)
        .filter(
            Product.id == product_id,
            Product.producer_id == producer_id,
            Product.is_draft.is_(
                False
            ),  # MEH-2312: drafts are the admin's until approved
        )
        .first()
    )
    if not product:
        raise HTTPException(status_code=404, detail="מוצר לא נמצא")
    return product


def own_pairs(
    db: Session, product: Product, ids: list[UUID] | None
) -> list[UUID] | None:
    """The products offered beside this one («מתאים גם»), as stored: each once,
    in her order, NULL for none. 422 for the product itself or another
    business's. One already stored and deleted since is dropped quietly: a
    screen or an app that read it back must not be refused for it."""
    wanted = list(dict.fromkeys(ids or []))
    if not wanted:
        return None
    own = {
        row.id
        for row in db.query(Product.id).filter(
            Product.id.in_(wanted),
            Product.id != product.id,
            Product.producer_id == product.producer_id,
            Product.is_draft.is_(False),
        )
    }
    stored = set(cast(list[UUID] | None, product.pairs_with) or [])
    if any(i not in own and i not in stored for i in wanted):
        raise HTTPException(
            status_code=422,
            detail=api_error_detail(
                "product_pair_not_own", "אפשר לבחור רק מוצרים אחרים של בית העסק"
            ),
        )
    return [i for i in wanted if i in own] or None


def _alcohol_answer(product: Product, payload: dict[str, Any]) -> dict[str, Any]:
    """MEH-3218: null is «no answer», so it never overwrites the stored mark. An
    answer she did send holds through a rename (models/product_alcohol.py), and a
    product that is not a drink is not a strong one."""
    sent = {
        k: v
        for k, v in payload.items()
        if v is not None or k not in ("contains_alcohol", "alcohol_strong")
    }
    answered = {"contains_alcohol", "alcohol_strong"} & sent.keys()
    setattr(product, "alcohol_answered", answered)
    if sent.get("contains_alcohol") is False:
        sent["alcohol_strong"] = False
    return sent


def apply_product_update(product: Product, payload: dict[str, Any]) -> None:
    """Check the price pair, write the payload, then normalize the allergens
    against the stored row. The caller commits."""
    # MEH-2924: a price is optional now, but «עד» alone is not a price. The
    # schema can only see the fields sent, so check the row as it will be.
    new_min = payload.get("price_min", product.price_min)
    new_max = payload.get("price_max", product.price_max)
    if new_min is None and new_max is not None:
        # MEH-1943: the copy lives in messages/*.json error.api.<code>, next to the
        # «עד» / «מ-» labels it names.
        raise HTTPException(
            status_code=422,
            detail=api_error_detail(
                "product_price_max_needs_min", 'מחיר "עד" צריך גם מחיר "מ-"'
            ),
        )
    if new_min is not None and new_max is not None and new_max < new_min:
        raise HTTPException(
            status_code=422,
            detail=api_error_detail(
                "product_price_max_below_min",
                'מחיר "עד" צריך להיות גדול או שווה למחיר "מ-"',
            ),
        )
    # The season's two ends, checked as the row will be, like the price pair.
    first = payload.get("available_from", product.available_from)
    last = payload.get("available_until", product.available_until)
    if first is not None and last is not None and last < first:
        raise HTTPException(
            status_code=422,
            detail=api_error_detail(
                "product_season_order", "תאריך הסיום לא יכול להיות לפני תאריך ההתחלה"
            ),
        )
    refuse_quantity_rule(product, payload)
    # MEH-4425: a person's edit of a synced product wins over the source.
    mark_owner_edits(product, payload)
    for field, value in _alcohol_answer(product, payload).items():
        setattr(product, field, value)
    # MEH-3439: the schema only sees the body; a PUT carrying one of the two
    # lists can still overlap the other one stored on the row. «מכיל» wins.
    if "allergens" in payload or "may_contain" in payload:
        product.may_contain = drop_contained(  # type: ignore[assignment]
            cast(list[str] | None, product.allergens),
            cast(list[str] | None, product.may_contain),
        )
    # MEH-3442: against the stored row too — a PUT that unticks «גלוטן»
    # without sending gluten_detail must still drop the detail.
    for code, column in DETAIL_COLUMNS.items():
        setattr(
            product,
            column,
            detail_if_declared(
                code,
                cast(list[str] | None, product.allergens),
                cast(list[str] | None, product.may_contain),
                getattr(product, column),
            ),
        )
    # MEH-3445: «אין אלרגנים» never stands next to a ticked code — the code
    # is the stronger claim, whichever of the two this PUT sent.
    if product.allergens or product.may_contain:
        product.no_allergens = False  # type: ignore[assignment]


def replace_variants(
    db: Session,
    product: Product,
    items: list[ProductVariantIn],
    with_cost: bool = False,
) -> list[ProductVariant]:
    """Replace the product's whole list. An id of an existing variant keeps
    that row (renamed, repriced, moved); any other row is deleted. Order lines
    that named a deleted variant keep their copied name (SET NULL).
    ``with_cost``: the caller may write the cost (the owner; never an admin)."""
    # Here, not at the top: product_options reaches product_import through the
    # schemas, and that module imports this one.
    from app.services.product_options import carry_size_renames  # MEH-4467

    # MEH-3022: the per-product cap, a 409 in Hebrew. The schema's own
    # max_length is the looser bound on the request body.
    if items:
        enforce_cap(len(items) - 1, "variants")
    existing = {v.id: v for v in product.variants}
    kept: list[ProductVariant] = []
    renames: dict[str, str] = {}  # MEH-4467: old name → new, for add-on prices
    for position, item in enumerate(items):
        row = existing.pop(item.id, None) if item.id is not None else None
        if row is None:
            row = ProductVariant(product_id=product.id)
            db.add(row)
        elif row.name != item.name:
            renames[row.name] = item.name
        row.name = item.name
        row.price_agorot = item.price_agorot
        row.in_stock = item.in_stock
        if with_cost and "cost_agorot" in item.model_fields_set:
            row.cost_agorot = item.cost_agorot
        row.position = position
        kept.append(row)
    for gone in existing.values():
        db.delete(gone)
    db.flush()
    carry_size_renames(db, product, renames)
    return kept


def apply_ordering(product: Product, fields: dict[str, Any]) -> None:
    mark_owner_edits(product, fields)  # a catalog sync keeps her «אזל»
    for field, value in fields.items():
        setattr(product, field, value)
    # MEH-4293: alcohol never ships (no age check at the door).
    if product.contains_alcohol:
        setattr(product, "ships", False)
