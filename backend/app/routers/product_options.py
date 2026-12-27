"""
Module:   product_options (router)
Purpose:  The owner manages her business's add-on groups (MEH-4572): lists,
          creates, edits and deletes a group, marks one option «אזל» in
          every dish at once, and chooses which dishes use a group (from the
          group's side or from the dish's side).
Touches:  DB product_option_groups, product_option_links.
Does NOT: price an order (services/product_options.py and
          services/product_order_create.py do). Does NOT serve the public
          read: a dish's groups ride on every ProductOut and the order menu.
Related:  app/schemas/product_options.py, app/services/product_options.py,
          app/routers/product_variants.py (the dish-side owner/admin gate)
History:  MEH-4572 (creation; groups moved from the dish to the business the
          same day, before release)
"""

from typing import Any
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Request,
    Response,
)
from sqlalchemy.orm import Session

from app.services.producer_queries import business_not_found
from app.auth import get_current_user, require_producer
from app.database import get_db
from app.models.catalog import Product, ProductOptionGroup
from app.models.models import Producer, User
from app.rate_limit import limiter
from app.routers.product_variants import _writable_product
from app.schemas.product_options import (
    OptionGroupProductsIn,
    OptionStockIn,
    OwnerOptionGroupOut,
    ProductOptionGroupIn,
    ProductOptionGroupOut,
    ProductOptionLinksIn,
)
from app.services import approved_edit_moderation, product_options
from app.services.edit_conflict import merge_with_newer  # MEH-3625

router = APIRouter(tags=["product-options"])


def _owner_business(user: User, db: Session) -> Producer:
    producer = db.get(Producer, user.producer_id) if user.producer_id else None
    if producer is None:
        raise business_not_found()
    return producer


def _refused(refused: product_options.OptionRefused) -> HTTPException:
    return HTTPException(status_code=refused.status_code, detail=refused.detail)


def _check_names(
    background_tasks: BackgroundTasks,
    producer: Producer,
    user: User,
    before: list[str],
    after: list[str],
) -> None:
    """New names are public text: the same AI check as a variant's name
    (MEH-4242), before any row lock."""
    test_cause = bool(producer.is_test or getattr(user, "is_test", False))
    approved_edit_moderation.check_list(
        background_tasks, producer, before, after, "option_groups", test_cause
    )


@router.get("/producers/me/option-groups", response_model=list[OwnerOptionGroupOut])
def list_option_groups(
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    return product_options.list_groups(db, _owner_business(user, db).id)  # type: ignore[arg-type]


@router.post(
    "/producers/me/option-groups", response_model=OwnerOptionGroupOut, status_code=201
)
@limiter.limit("60/hour")
def create_option_group(  # noqa: PLR0913 — FastAPI-injected parameters
    request: Request,
    body: ProductOptionGroupIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    producer = _owner_business(user, db)
    _check_names(
        background_tasks, producer, user, [], product_options.group_in_names(body)
    )
    group = product_options.create_group(db, producer.id, body)  # type: ignore[arg-type]
    db.commit()
    return product_options.owner_dict(db, group)


def _existing_names(db: Session, producer_id: Any, group_id: UUID) -> list[str]:
    group = (
        db.query(ProductOptionGroup)
        .filter(
            ProductOptionGroup.id == group_id,
            ProductOptionGroup.producer_id == producer_id,
        )
        .first()
    )
    return (
        product_options.option_names([product_options.group_dict(group)])
        if group
        else []
    )


@router.put(
    "/producers/me/option-groups/{group_id}", response_model=OwnerOptionGroupOut
)
@limiter.limit("120/hour")
def update_option_group(  # noqa: PLR0913 — FastAPI-injected parameters
    request: Request,
    group_id: UUID,
    body: ProductOptionGroupIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    producer = _owner_business(user, db)
    _check_names(
        background_tasks,
        producer,
        user,
        _existing_names(db, producer.id, group_id),
        product_options.group_in_names(body),
    )
    try:
        group = product_options.owned_group(db, producer.id, group_id)  # type: ignore[arg-type]
    except product_options.OptionRefused as refused:
        raise _refused(refused) from refused
    product_options.update_group(group, body)
    db.commit()
    return product_options.owner_dict(db, group)


@router.delete("/producers/me/option-groups/{group_id}", status_code=204)
@limiter.limit("60/hour")
def delete_option_group(
    request: Request,
    group_id: UUID,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Response:
    """The group leaves every dish that used it. Orders already sent keep
    their own copy of what was picked."""
    producer = _owner_business(user, db)
    try:
        group = product_options.owned_group(db, producer.id, group_id)  # type: ignore[arg-type]
    except product_options.OptionRefused as refused:
        raise _refused(refused) from refused
    db.delete(group)
    db.commit()
    return Response(status_code=204)


@router.put(
    "/producers/me/option-groups/{group_id}/options/{option_id}/stock",
    response_model=OwnerOptionGroupOut,
)
@limiter.limit("300/hour")
def put_option_stock(  # noqa: PLR0913 — FastAPI-injected parameters
    request: Request,
    group_id: UUID,
    option_id: UUID,
    body: OptionStockIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """«אזל» (or back) for one option, in every dish that uses the group."""
    producer = _owner_business(user, db)
    try:
        group = product_options.owned_group(db, producer.id, group_id)  # type: ignore[arg-type]
        product_options.set_option_stock(group, option_id, body.in_stock)
    except product_options.OptionRefused as refused:
        raise _refused(refused) from refused
    db.commit()
    return product_options.owner_dict(db, group)


@router.put(
    "/producers/me/option-groups/{group_id}/products",
    response_model=OwnerOptionGroupOut,
)
@limiter.limit("120/hour")
def set_option_group_products(  # noqa: PLR0913 — FastAPI-injected parameters
    request: Request,
    group_id: UUID,
    body: OptionGroupProductsIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """Every dish that uses the group («להחיל על…»), from the group's side."""
    producer = _owner_business(user, db)
    try:
        group = product_options.owned_group(db, producer.id, group_id)  # type: ignore[arg-type]
        body = product_options.without_linked_drafts(db, group, body)  # MEH-4467
        body = merge_with_newer(  # MEH-3625
            body,
            {"product_ids": product_options.owner_dict(db, group)["product_ids"]},
            unordered=("product_ids",),
        )
        if "product_ids" in body.model_fields_set or not body.seen:
            product_options.link_products(db, group, body.product_ids)
    except product_options.OptionRefused as refused:
        raise _refused(refused) from refused
    db.commit()
    return product_options.owner_dict(db, group)


@router.put(
    "/products/{product_id}/option-groups", response_model=list[ProductOptionGroupOut]
)
@limiter.limit("120/hour")
def set_product_option_groups(
    request: Request,
    product_id: UUID,
    body: ProductOptionLinksIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Any:
    """The groups one dish uses, in the order the buyer sees them. The owner
    or an admin (the same gate as the dish's sizes)."""
    product = _writable_product(db, user, product_id)
    try:
        if body.seen:  # MEH-3625
            db.refresh(product, with_for_update={"of": Product})
            now = [g["id"] for g in product_options.dish_groups(product)]
            # The form sends the library's order, the dish may hold another one.
            body = merge_with_newer(body, {"group_ids": now}, unordered=("group_ids",))
        if "group_ids" in body.model_fields_set or not body.seen:
            product_options.set_product_groups(db, product, body.group_ids)
    except product_options.OptionRefused as refused:
        raise _refused(refused) from refused
    db.commit()
    db.refresh(product)
    return product_options.dish_groups(product)
