# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3472 PR)
"""
Module:   admin_product_organize
Purpose:  The admin sorts a business's products into groups and sets their
          order, drafts included, so a page built on the owner's behalf is
          complete before it is approved (Sapir 19/11, MEH-3472).
Touches:  producers.product_groups, products.position, products.group_id
          (through services/product_organize.py).
Does NOT: hold the rules — services/product_organize.py does, shared with the
          owner's routes (routers/product_organize.py). Does not publish
          drafts (routers/admin_product_import.py approves them).
Related:  routers/admin_producer_locations.py:52 (same admin route shape);
          routers/admin_product_import.py:38 (_require_producer_row).
History:  MEH-3472 (creation). MEH-3942: the admin sets or clears a
          product's price on any business (an approved page with no owner
          account had no way to drop its prices). MEH-3977: «מבית», the
          business on the site a product comes from, and the suggestions
          for it (services/product_source_match.py). MEH-3926: the admin
          hides a product from a live page (an owned one too) or shows it
          again (products.hidden_by_admin_at).
"""

from typing import Any
from uuid import UUID

import structlog

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.auth import require_admin
from app.database import get_db
from app.models import Producer, Product, User
from app.rate_limit import limiter
from app.schemas.product_organize import (
    GroupMovesIn,
    GroupSuggestionsOut,
    ProductGroupAssignIn,
    ProductGroupsIn,
    ProductOrderIn,
)
from app.schemas.catalog import (
    AdminProductHiddenIn,
    AdminProductOut,
    AdminProductSourceIn,
    ProductSourceSuggestionOut,
)
from app.schemas.schemas import AdminProductPriceIn, ProductGroupOut, ProductOut
from app.services.owner_products import apply_product_update
from app.services import product_organize as svc
from app.services.product_source import set_product_source
from app.services.product_source_match import suggestions_for
from app.api_errors import api_error_detail
from app.utils.clock import utc_now

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/admin/producers", tags=["admin-product-organize"])


def _producer(db: Session, producer_id: UUID) -> Producer:
    producer = db.query(Producer).filter(Producer.id == producer_id).first()
    if producer is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("business_not_found", "בית העסק לא נמצא"),
        )
    return producer


def _scoped_product(
    db: Session, producer_id: UUID, product_id: UUID, *, published_only: bool = False
) -> Product:
    _producer(db, producer_id)
    # IDOR: scoped to the business in the PATH — another business's product is a 404.
    q = db.query(Product).filter(
        Product.id == product_id, Product.producer_id == producer_id
    )
    if published_only:  # MEH-3926: a draft is the import's, not on any page
        q = q.filter(Product.is_draft.is_(False))
    product = q.first()
    if product is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("product_not_found", "מוצר לא נמצא"),
        )
    return product


@router.get("/{producer_id}/product-groups", response_model=list[ProductGroupOut])
def admin_list_product_groups(
    producer_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    return svc.groups_of(_producer(db, producer_id))


@router.put("/{producer_id}/product-groups", response_model=list[ProductGroupOut])
@limiter.limit("60/hour")  # MEH-3022
def admin_replace_product_groups(
    request: Request,  # required by slowapi
    producer_id: UUID,
    body: ProductGroupsIn,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    return svc.replace_groups(db, _producer(db, producer_id), body)


@router.put("/{producer_id}/product-order", response_model=list[ProductOut])
@limiter.limit("120/hour")  # MEH-3022
def admin_set_product_order(
    request: Request,  # required by slowapi
    producer_id: UUID,
    body: ProductOrderIn,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[Product]:
    """Every product of the business, published AND draft — the admin builds
    the page before approval. The exact-set 409 applies to that whole set."""
    _producer(db, producer_id)
    return svc.set_order(db, producer_id, body.product_ids, include_drafts=True)


@router.put("/{producer_id}/products/{product_id}/group", response_model=ProductOut)
@limiter.limit("120/hour")  # MEH-3022
def admin_set_product_group(  # noqa: PLR0913 — FastAPI-injected parameters
    request: Request,  # required by slowapi
    producer_id: UUID,
    product_id: UUID,
    body: ProductGroupAssignIn,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Product:
    # IDOR: the product must belong to the business in the PATH — the service
    # filters on producer_id, so another business's product answers 404.
    return svc.assign_group(
        db, _producer(db, producer_id), product_id, body.group_id, include_drafts=True
    )


# MEH-3477: «העברה לקבוצה» for many products, and a suggestion's approval /
# undo — one transaction, all or nothing.
@router.put("/{producer_id}/product-groups/assign", response_model=list[ProductOut])
@limiter.limit("120/hour")  # MEH-3022
def admin_move_products_between_groups(
    request: Request,  # required by slowapi
    producer_id: UUID,
    body: GroupMovesIn,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[Product]:
    moves = [(m.group_id, m.product_ids) for m in body.moves]
    return svc.assign_many(db, _producer(db, producer_id), moves, include_drafts=True)


# MEH-3478: an AI suggestion for the products in no group. Saves nothing; one
# model call per press, so it is limited tighter than the writes.
@router.post(
    "/{producer_id}/product-groups/suggest", response_model=GroupSuggestionsOut
)
@limiter.limit("30/hour")
def admin_suggest_product_groups(
    request: Request,  # required by slowapi
    producer_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    return svc.suggestion_for(db, _producer(db, producer_id), include_drafts=True)


# MEH-3942: the admin sets or clears any product's price (drafts included), also on an
# approved business with no owner account. Same rules as the owner's PUT
# (services/owner_products.apply_product_update); nothing but the price moves.
@router.put("/{producer_id}/products/{product_id}/price", response_model=ProductOut)
@limiter.limit("120/hour")  # MEH-3022
def admin_set_product_price(  # noqa: PLR0913 — FastAPI-injected parameters
    request: Request,  # required by slowapi
    producer_id: UUID,
    product_id: UUID,
    body: AdminProductPriceIn,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Product:
    product = _scoped_product(db, producer_id, product_id)
    payload = body.model_dump(exclude_unset=True)
    apply_product_update(product, payload)
    db.commit()
    db.refresh(product)
    return product


# MEH-3926: the admin hides a product from a live page, or shows it again,
# on ANY business, a page with an owner included (Fischgrund 27/11: a wrong
# product on a page that is hers, and no tool but asking her). Reversible on
# purpose: deleting a live owned product from the admin stays impossible
# (producer_claim._admin_products_editable). A draft has nothing to hide (it
# is not public); the import router owns it, so it answers 404 here.
@router.put(
    "/{producer_id}/products/{product_id}/hidden", response_model=AdminProductOut
)
@limiter.limit("120/hour")  # MEH-3022
def admin_set_product_hidden(  # noqa: PLR0913 — FastAPI-injected parameters
    request: Request,  # required by slowapi
    producer_id: UUID,
    product_id: UUID,
    body: AdminProductHiddenIn,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Product:
    product = _scoped_product(db, producer_id, product_id, published_only=True)
    if body.hidden and product.hidden_by_admin_at is None:
        product.hidden_by_admin_at = utc_now()
        # A hidden product is not the business's featured one any more; the
        # page would fall back to the stored name (producer_queries.py:179).
        producer = product.producer
        if producer is not None and producer.top_product_id == product.id:
            producer.top_product_id = None
            producer.top_product_name = None
    elif not body.hidden:
        product.hidden_by_admin_at = None  # type: ignore[assignment]
    db.commit()
    db.refresh(product)
    logger.info(
        "admin_product_organize.product_hidden",
        producer_id=str(producer_id),
        product_id=str(product_id),
        hidden=body.hidden,
        admin_id=str(user.id),
    )
    return product


# MEH-3977: «מבית» — the admin links a product (drafts included) to the
# business on the site that makes it, or clears it with null. The source must
# be a live business other than this one (services/product_source.py).
@router.put("/{producer_id}/products/{product_id}/source", response_model=ProductOut)
@limiter.limit("120/hour")  # MEH-3022
def admin_set_product_source(  # noqa: PLR0913 — FastAPI-injected parameters
    request: Request,  # required by slowapi
    producer_id: UUID,
    product_id: UUID,
    body: AdminProductSourceIn,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Product:
    product = _scoped_product(db, producer_id, product_id)
    set_product_source(db, product, body.source_producer_id)
    db.commit()
    db.refresh(product)
    return product


# MEH-3977: products of this business (drafts included) whose text names a
# live business on the site — the «אולי מבית» chips on the edit page.
@router.get(
    "/{producer_id}/product-source-suggestions",
    response_model=list[ProductSourceSuggestionOut],
)
def admin_product_source_suggestions(
    producer_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    _producer(db, producer_id)
    return [
        {
            "product_id": s.product_id,
            "source_id": s.source_id,
            "source_name": s.source_name,
            "source_slug": s.source_slug,
            "reasons": list(s.reasons),
        }
        for s in suggestions_for(db, producer_id)
    ]
