"""
Module:   product_options (router)
Purpose:  The owner (or an admin) replaces one dish's add-on and removal
          groups (MEH-4572), in the order the buyer sees them.
Touches:  DB column products.option_groups (whole-list replace).
Does NOT: price an order (services/product_options.py and
          services/product_order_create.py do). Does NOT read the groups:
          they ride on every ProductOut and on the order menu.
Related:  app/schemas/product_options.py, app/routers/product_variants.py
          (the same owner/admin gate)
History:  MEH-4572 (creation)
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models.catalog import Product
from app.models.models import Producer, User
from app.rate_limit import limiter
from app.routers.product_variants import _writable_product
from app.schemas.product_options import ProductOptionsIn, ProductOptionsOut
from app.services import approved_edit_moderation, product_options

router = APIRouter(tags=["product-options"])


def _check_new_names(
    db: Session,
    user: User,
    product_id: UUID,
    body: ProductOptionsIn,
    background_tasks: BackgroundTasks,
) -> None:
    """New option names are public text: the same AI check as a variant's
    name (MEH-4242), before the row lock. An admin's own edit is not checked."""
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
    after = [g.name for g in body.groups] + [o.name for g in body.groups for o in g.options]
    approved_edit_moderation.check_list(
        background_tasks,
        producer,
        product_options.option_names(product_options.groups_of(product)),
        after,
        "variants",  # the same surface: short public labels on one product
        test_cause,
    )


@router.put("/products/{product_id}/options", response_model=ProductOptionsOut)
@limiter.limit("60/hour")
def put_product_options(  # noqa: PLR0913 — FastAPI-injected parameters
    request: Request,
    product_id: UUID,
    body: ProductOptionsIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Any:
    """Replace the dish's whole list. Order lines already sent keep their
    own copy of the names and prices (product_order_items.options)."""
    _check_new_names(db, user, product_id, body, background_tasks)
    product = _writable_product(db, user, product_id)
    product.option_groups = product_options.stored_groups(  # type: ignore[assignment]
        body.groups, product_options.groups_of(product)
    )
    db.commit()
    db.refresh(product)
    return {"groups": product_options.groups_of(product)}
