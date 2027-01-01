# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-2312 PR)
"""
Module:   admin_product_import
Purpose:  The admin imports a business's catalog as DRAFTS, reviews them, and
          approves them (in the owner's place, Sapir 16.11) or deletes them.
Touches:  products (insert drafts, flip is_draft, delete drafts).
Does NOT: Parse a third-party store (rows arrive ready; see
          services/product_import.py), touch published products, or publish
          a single draft as a side effect of anything else.
Related:  services/product_import.py:import_drafts; models.Producer.products
          (the relationship hides drafts from every public reader).
History:  MEH-2312 (creation); MEH-4415 (GET catalog-platform, ADR-044 phase 1).
"""

import logging
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.auth import require_admin
from app.database import get_db
from app.models import Product, User
from app.rate_limit import limiter
from app.schemas.catalog import (
    CatalogPlatformOut,
    ProductDraftApproveRequest,
    ProductDraftApproveResult,
    ProductDraftOut,
    ProductImportRequest,
    ProductImportResult,
)
from app.services.catalog_platform import detect_platform
from app.services.owner_products import (  # ADR-044 §7
    not_owner_removed,
    remove_synced_product,
)
from app.services.product_import import import_drafts
from app.services.producer_queries import get_producer_or_404
from app.api_errors import ITEM_DECIDED, api_error_detail
from app.services.approval_queue import sheet_fingerprint

router = APIRouter(prefix="/admin/producers", tags=["admin-product-import"])
logger = logging.getLogger(__name__)


@router.post("/{producer_id}/product-import", response_model=ProductImportResult)
@limiter.limit("30/hour")
def admin_import_products(
    request: Request,
    producer_id: UUID,
    body: ProductImportRequest,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ProductImportResult:
    get_producer_or_404(db, producer_id)
    return import_drafts(db, producer_id, body.rows)


# MEH-4415: ADR-044 phase 1. Which import door fits this business, from its
# website link alone; nothing is fetched.
@router.get("/{producer_id}/catalog-platform", response_model=CatalogPlatformOut)
def admin_catalog_platform(
    producer_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> CatalogPlatformOut:
    producer = get_producer_or_404(db, producer_id)
    website = str(producer.website) if producer.website else None
    guess = detect_platform(website)
    return CatalogPlatformOut(
        website=website,
        platform=guess.platform,
        source_key=guess.source_key,
        import_path=guess.import_path,
    )


@router.get("/{producer_id}/product-drafts", response_model=list[ProductDraftOut])
def admin_list_product_drafts(
    producer_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[Product]:
    get_producer_or_404(db, producer_id)
    return (
        db.query(Product)
        .filter(
            Product.producer_id == producer_id,
            Product.is_draft.is_(True),
            not_owner_removed(),
        )
        .order_by(Product.name.asc())
        .all()
    )


@router.post(
    "/{producer_id}/product-drafts/approve",
    response_model=ProductDraftApproveResult,
)
@limiter.limit("60/hour")
def admin_approve_product_drafts(
    request: Request,
    producer_id: UUID,
    body: ProductDraftApproveRequest,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ProductDraftApproveResult:
    """Publish drafts of THIS business: the listed ids, or all of them.

    An id that is not a draft of this business (another business's product,
    an already-published one, a typo) is simply not matched — the filter is on
    producer_id AND is_draft, so nothing outside the business can be touched.
    """
    get_producer_or_404(db, producer_id)
    q = db.query(Product).filter(
        Product.producer_id == producer_id,
        Product.is_draft.is_(True),
        not_owner_removed(),  # the owner deleted it; never republish
    )
    if body.product_ids is not None:
        q = q.filter(Product.id.in_(body.product_ids))
    if body.seen:
        # Locked: the sheet is read again every hour, and what goes up is the
        # words and the price she read.
        for draft in q.order_by(Product.id).with_for_update():
            expected = body.seen.get(draft.id)  # type: ignore[call-overload]  # body.seen is keyed by product UUID and draft.id is one; mypy sees Column[UUID] as the key
            if expected is not None and expected != sheet_fingerprint(draft):
                raise HTTPException(status_code=409, detail=ITEM_DECIDED)
    approved = q.update({Product.is_draft: False}, synchronize_session=False)
    db.commit()
    # Publishing a catalog in the owner's place leaves a trail.
    logger.info(
        "product drafts approved: producer=%s count=%s admin=%s",
        producer_id,
        approved,
        user.id,
    )
    return ProductDraftApproveResult(approved=approved)


@router.delete("/{producer_id}/product-drafts/{product_id}", status_code=204)
@limiter.limit("250/hour")
def admin_delete_product_draft(
    request: Request,
    producer_id: UUID,
    product_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    draft = (
        db.query(Product)
        .filter(
            Product.id == product_id,
            Product.producer_id == producer_id,
            Product.is_draft.is_(True),
            not_owner_removed(),  # ADR-044 §7: deleting it would let a sync re-create it
        )
        .with_for_update()  # it may be going live right now
        .first()
    )
    if draft is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("admin_import_draft_not_found", "טיוטה לא נמצאה"),
        )
    if draft.connection_id is not None:
        # Her no holds: a deleted row would come back with the next read of the
        # sheet (or once the owner connects it again) and could go live without
        # her (publish_approved_drafts).
        remove_synced_product(draft)
    else:
        db.delete(draft)
    db.commit()
    logger.info(
        "product draft deleted: producer=%s product=%s admin=%s",
        producer_id,
        product_id,
        user.id,
    )
