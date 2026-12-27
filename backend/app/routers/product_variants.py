"""
Module:   product_variants (router)
Purpose:  The owner (or an admin) replaces one product's list of sizes or
          flavours, in the order the page shows them.
Touches:  DB table product_variants (whole-list replace for one product).
Does NOT: price an order — services/product_variants.py and
          services/product_order_create.py do. Does NOT read the variants:
          they ride on every ProductOut (the editor and the business page).
Related:  app/schemas/product_variants.py, app/limits.py (the cap),
          app/models/catalog.py::ProductVariant
History:  MEH-3617 (creation); MEH-4242 (AI check on new variant names)

A file of its own because producer_me.py does not grow (code-execution §16).
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.limits import enforce_cap
from app.models.catalog import Product, ProductVariant
from app.models.models import Producer, User
from app.rate_limit import limiter
from app.schemas.product_variants import (
    OwnerVariantOut,
    ProductVariantsIn,
    ProductVariantsSavedOut,
)
from app.services import approved_edit_moderation  # MEH-4242
from app.services.edit_conflict import merge_with_newer, rows_of  # MEH-3625
from app.services import product_restock  # «לעדכן אותי» (MEH-4000 follow-up)

router = APIRouter(tags=["product-variants"])

PRODUCT_NOT_FOUND_DETAIL = "מוצר לא נמצא"


def _writable_product(db: Session, user: User, product_id: UUID) -> Product:
    """The product, locked, when the caller owns it or is an admin; else 404.

    404 and not 403 for someone else's product, so an id is not confirmed to
    exist (the same answer own_product_or_404 gives). A draft is the admin
    import's until approved (MEH-2312), so only an admin reaches it.
    """
    product = (
        db.query(Product)
        .filter(Product.id == product_id)
        .with_for_update(of=Product)
        .first()
    )
    is_admin = user.role == "admin"
    owns = (
        product is not None
        and user.role == "producer"
        and user.producer_id is not None
        and product.producer_id == user.producer_id
        and not product.is_draft
    )
    if product is None or not (owns or is_admin):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=PRODUCT_NOT_FOUND_DETAIL
        )
    return product


def _check_new_names(
    db: Session,
    user: User,
    product_id: UUID,
    body: ProductVariantsIn,
    background_tasks: BackgroundTasks,
) -> None:
    """MEH-4242: a new variant name is public text, so the owner's save goes
    through the same AI check as the product's own name. Runs BEFORE the row
    lock (a slow AI must not hold it); the ownership 404 still comes from
    `_writable_product` right after. The admin's own edits are not checked —
    she wrote them (approved_edit_moderation.check_item)."""
    if user.role != "producer" or user.producer_id is None:
        return
    product = (
        db.query(Product)
        .filter(Product.id == product_id, Product.producer_id == user.producer_id)
        .first()
    )
    if product is None:
        return
    producer = db.get(Producer, user.producer_id)
    test_cause = bool(
        producer is not None and (producer.is_test or getattr(user, "is_test", False))
    )
    approved_edit_moderation.check_list(
        background_tasks,
        producer,
        [v.name for v in product.variants],
        [v.name for v in body.variants],
        "variants",
        test_cause,
    )


def _knows_cost(seen: Any) -> bool:
    """Whether the form was opened by a client that reads the cost. One opened
    before the cost existed must not meet it as somebody else's edit."""
    return any("cost_agorot" in row for row in rows_of((seen or {}).get("variants")))


def _variants_read(product: Any, with_cost: bool) -> list[dict[str, Any]]:
    """The options as this caller may read them: the cost is the owner's alone,
    so the admin's editor neither gets it nor is compared with it."""
    hidden = set() if with_cost else {"cost_agorot"}
    return [
        OwnerVariantOut.model_validate(v).model_dump(exclude=hidden)
        for v in product.variants
    ]


def _variants_saved(product: Any, owner: bool) -> dict[str, Any]:
    return {
        "variants": _variants_read(product, owner),
        "sale": product.public_sale,
        "sale_opens_at": product.sale_opens_at,
        "multi_buy": product.public_multi_buy,
        "qty_discounts": product.public_qty_discounts,
    }


@router.put("/products/{product_id}/variants", response_model=ProductVariantsSavedOut)
@limiter.limit("60/hour")
def put_product_variants(  # noqa: PLR0913 — FastAPI-injected parameters
    request: Request,
    product_id: UUID,
    body: ProductVariantsIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Any:
    """Replace the product's whole list. An id of an existing variant keeps
    that row (renamed, repriced, moved); any other row is deleted. Order lines
    that named a deleted variant keep their copied name (SET NULL)."""
    _check_new_names(db, user, product_id, body, background_tasks)
    product = _writable_product(db, user, product_id)
    owner = bool(user.role == "producer")
    if body.seen:  # MEH-3625: `_writable_product` holds the row
        db.refresh(product)
        body = merge_with_newer(
            body,
            {"variants": _variants_read(product, owner and _knows_cost(body.seen))},
        )
        if "variants" not in body.model_fields_set:
            return _variants_saved(product, owner)
    # MEH-3022: the per-product cap, a 409 in Hebrew. The schema's own
    # max_length is the looser bound on the request body.
    if body.variants:
        enforce_cap(len(body.variants) - 1, "variants")
    existing = {v.id: v for v in product.variants}
    kept: list[ProductVariant] = []
    for position, item in enumerate(body.variants):
        row = existing.pop(item.id, None) if item.id is not None else None
        if row is None:
            row = ProductVariant(product_id=product.id)
            db.add(row)
        row.name = item.name
        row.price_agorot = item.price_agorot
        row.in_stock = item.in_stock
        if owner and "cost_agorot" in item.model_fields_set:
            row.cost_agorot = item.cost_agorot
        row.position = position
        kept.append(row)
    for gone in existing.values():
        db.delete(gone)
    db.commit()
    db.refresh(product)
    # MEH-4000 follow-up: in stock on an open menu → one email per waiting buyer.
    product_restock.take_due(db, product)
    return _variants_saved(product, owner)
