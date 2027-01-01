"""
Module:   admin_product_stamps
Purpose:  Admin review of the kashrut stamp printed on a product's package
          (MEH-4254): list the stamps waiting, approve (optionally fixing the
          body's name to read as printed) or reject. Only 'approved' puts
          «על האריזה: בהשגחת X» on the business page.
Touches:  products.packaging_supervisor / packaging_stamp_status.
Does NOT: grant or touch the business's kashrut badge (routers/admin_kashrut.py,
          ADR-022) — a package stamp is a product fact, never «כשר» for the
          business. Does not read the photo with AI (MEH-4238 owns that reader).
Related:  backend/app/services/packaging_stamp.py (owner writes → 'pending') ·
          frontend/components/admin/AdminPackagingStamps.jsx.
History:  MEH-4254 (creation).
"""

from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Body, Depends, HTTPException, Request
from sqlalchemy.orm import Session, joinedload

from app.api_errors import api_error_detail
from app.auth import require_admin
from app.database import get_db
from app.models import Product, User
from app.rate_limit import limiter
from app.services import admin_audit
from app.services.packaging_stamp_auto import rejection_key
from app.schemas.packaging_stamp import (
    AdminPackagingStampApproveIn,
    AdminPackagingStampRejectIn,
    AdminPackagingStampRow,
)
from app.services.image_ownership import fixed_upload_pid
from app.services.owner_notices import stamp_approved, stamp_rejected, mail_owner_after
from app.services.producer_listing import is_live_owner_row

router = APIRouter(prefix="/admin", tags=["admin-kashrut"])

# A review list, not an archive: the waiting ones, grouped by business.
LIST_LIMIT = 200
_CHANGED = api_error_detail(
    "product_stamp_changed",
    "בית העסק שינה את פרטי המוצר בינתיים. טענו את הדף מחדש ובדקו שוב.",
)


def _row(product: Product) -> AdminPackagingStampRow:
    return AdminPackagingStampRow(
        product_id=str(product.id),
        product_name=str(product.name),
        producer_id=str(product.producer_id),
        producer_name=str(product.producer.name) if product.producer else "",
        supervisor=str(product.packaging_supervisor or ""),
        stamp_url=str(product.packaging_stamp_url or ""),
        status=product.packaging_stamp_status,
    )


def _pending_or_404(db: Session, product_id: UUID) -> Product:
    # Locked: an owner PUT between this read and the commit cannot slip an
    # unseen photo under the approval (rule-5a finding).
    product = (
        db.query(Product)
        .filter(Product.id == product_id, Product.packaging_stamp_status == "pending")
        .with_for_update()
        .first()
    )
    if product is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail(
                "product_stamp_not_pending",
                "החותמת הזאת כבר לא מחכה לבדיקה. רעננו את הדף.",
            ),
        )
    return product


@router.get("/product-stamps", response_model=list[AdminPackagingStampRow])
@limiter.limit("60/minute")
def list_pending_product_stamps(
    request: Request,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[AdminPackagingStampRow]:
    rows = (
        db.query(Product)
        .options(joinedload(Product.producer))
        .filter(
            Product.packaging_stamp_status == "pending", Product.is_draft.is_(False)
        )
        .order_by(Product.producer_id, Product.name)
        .limit(LIST_LIMIT)
        .all()
    )
    return [_row(p) for p in rows]


@router.post(
    "/product-stamps/{product_id}/approve", response_model=AdminPackagingStampRow
)
@limiter.limit("120/hour")
def approve_product_stamp(  # noqa: PLR0913 — FastAPI-injected args
    request: Request,
    product_id: UUID,
    body: AdminPackagingStampApproveIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminPackagingStampRow:
    product = _pending_or_404(db, product_id)
    if fixed_upload_pid(product.packaging_stamp_url) is None:  # MEH-4899
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "badge_approval_needs_photo",
                "אין צילום של התעודה, אז אי אפשר לאשר את הבקשה. אפשר לדחות אותה ולבקש צילום.",
            ),
        )
    # MEH-4254: approve the photo admin looked at, never one swapped in after.
    if (
        product.packaging_stamp_url != body.stamp_url
        or product.name != body.product_name
    ):
        raise HTTPException(
            status_code=409,
            detail=_CHANGED,
        )
    product.packaging_supervisor = body.supervisor  # type: ignore[assignment]
    product.packaging_stamp_status = "approved"  # type: ignore[assignment]
    db.commit()
    db.refresh(product)
    producer = product.producer
    on_page = (
        db.query(Product.id)
        .filter(Product.id == product_id, Product.on_public_page())
        .first()
    )
    path = f"/p/{producer.slug}" if producer.slug else f"/producer/{producer.id}"
    shown = on_page is not None and is_live_owner_row(producer)
    mail_owner_after(
        db,
        background_tasks,
        producer,
        stamp_approved(str(product.name), body.supervisor, path if shown else None),
    )
    return _row(product)


@router.post(
    "/product-stamps/{product_id}/reject", response_model=AdminPackagingStampRow
)
@limiter.limit("120/hour")
def reject_product_stamp(  # noqa: PLR0913 — FastAPI-injected args
    request: Request,
    product_id: UUID,
    background_tasks: BackgroundTasks,
    body: AdminPackagingStampRejectIn = Body(
        default_factory=AdminPackagingStampRejectIn
    ),
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminPackagingStampRow:
    product = _pending_or_404(db, product_id)
    # MEH-2359: a new photo the admin has not seen is not refused with the old one.
    if body.stamp_url is not None and product.packaging_stamp_url != body.stamp_url:
        raise HTTPException(status_code=409, detail=_CHANGED)
    product.packaging_stamp_status = "rejected"  # type: ignore[assignment]
    # Kept with the business, so it outlives a product the owner deletes.
    admin_audit.note(user, after={"business": rejection_key(product.producer_id)})
    db.commit()
    db.refresh(product)
    mail_owner_after(
        db, background_tasks, product.producer, stamp_rejected(str(product.name))
    )
    return _row(product)
