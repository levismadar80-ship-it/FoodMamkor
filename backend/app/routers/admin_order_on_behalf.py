# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4022 PR)
"""
Module:   admin_order_on_behalf
Purpose:  An admin switches a business's site orders on (or off) for it, after
          the owner agreed: the switch, the pickup week and opening its priced
          products, in one save, with the consent confirmed on every save.
Touches:  producer_order_settings (enabled; the row is created if missing),
          producer_order_windows (whole-week replace, when sent), products
          (is_orderable on priced, non-draft products); the admin audit log
          (the consent and the switch are recorded on the audit row).
Does NOT: Change a saved business number, the lead time or any other
          setting — those stay the owner's (PUT /producers/me/order-settings).
          It writes the number the owner gave only when none is saved.
          Does NOT open a product without a price, nor touch a draft. Does NOT add a consent
          column: who and when are on the audit row (MEH-3306), as MEH-3873.
Related:  services/product_order_guards.py (flag gate, the settings row),
          routers/product_order_offer.py replace_week (the owner's week write),
          services/product_order_menu.py takes_orders (what "on" needs),
          schemas/admin_on_behalf.py AdminOrdersOnBehalfIn.
History:  MEH-4022 (creation — 29/11: Irit Avivi agreed by phone; the owner
          setup took 50 minutes on the phone and did not finish);
          follow-up 14/12 (the number the owner gave, when none is saved:
          5 of 34 live businesses took site orders).
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_admin
from app.database import get_db
from app.models.models import Producer, Product, User
from app.rate_limit import limiter
from app.routers.product_order_offer import replace_week
from app.services.product_order_guards import (
    NO_BUSINESS_DETAIL,
    order_settings,
    order_settings_for_write,
    refuse_mistyped_business_id,
    require_product_orders_enabled,
)
from app.schemas.admin_on_behalf import AdminOrdersOnBehalfIn, AdminOrdersOnBehalfOut
from app.services import admin_audit
from app.services import product_variants  # MEH-4467: is_priced
from app.services.delivery_zones import follow_order_hours
from app.services.product_order_menu import windows

router = APIRouter(prefix="/admin", tags=["product-orders"])

# MEH-3216: the order form shows the seller's number, so "on" needs one. The
# owner types it on her dashboard; the admin route takes one only while none
# is saved (14/12), and never changes a saved one.
NEEDS_BUSINESS_ID_DETAIL = api_error_detail(  # MEH-1943
    "orders_on_behalf_needs_business_id",
    "לבית העסק עוד אין מספר עוסק שמור, ולכן אי אפשר להדליק הזמנות. "
    "בעלת העסק מוסיפה אותו בלוח הבקרה, בלשונית «הזמנות».",
)


def _require_business(db: Session, producer_id: UUID) -> None:
    if not db.query(Producer.id).filter(Producer.id == producer_id).first():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NO_BUSINESS_DETAIL
        )


def _owned_products(db: Session, producer_id: UUID) -> list[Product]:
    # MEH-2312: a draft is not the business's product yet.
    return (
        db.query(Product)
        .filter(
            Product.producer_id == producer_id,
            Product.is_draft.is_(False),
            Product.hidden_by_admin_at.is_(None),  # MEH-3926
        )
        .all()
    )


def _state(db: Session, producer_id: UUID) -> dict[str, Any]:
    row = order_settings(db, producer_id)
    products = _owned_products(db, producer_id)
    priced = [p for p in products if product_variants.is_priced(p)]  # MEH-4467
    return {
        "enabled": bool(row is not None and row.enabled),
        "has_business_id_number": bool(row is not None and row.business_id_number),
        "windows": windows(db, producer_id),
        "priced_products": len(priced),
        "unpriced_products": len(products) - len(priced),
        "open_products": sum(1 for p in priced if p.is_orderable),
    }


@router.get(
    "/producers/{producer_id}/orders-on-behalf",
    response_model=AdminOrdersOnBehalfOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("60/minute")
def get_orders_on_behalf(
    request: Request,
    producer_id: UUID,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Any:
    """What the admin panel reads before it writes. Read only, creates no row."""
    _require_business(db, producer_id)
    return _state(db, producer_id)


@router.put(
    "/producers/{producer_id}/orders-on-behalf",
    response_model=AdminOrdersOnBehalfOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("60/hour")
def put_orders_on_behalf(
    request: Request,
    producer_id: UUID,
    body: AdminOrdersOnBehalfIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Any:
    """Switch the business's site orders on or off for it, in one commit:
    a refusal (no business number) writes nothing at all."""
    _require_business(db, producer_id)
    current = order_settings(db, producer_id)
    saved_number = current is not None and bool(current.business_id_number)
    # 14/12: the number the owner gave counts, but only fills an empty one.
    # DO NOT overwrite a saved number from here — it is shown to buyers as the
    # seller's (§14ג) and the owner owns it (PUT /producers/me/order-settings).
    new_number = None if saved_number else body.business_id_number
    if body.enabled and not (saved_number or new_number):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=NEEDS_BUSINESS_ID_DETAIL
        )
    refuse_mistyped_business_id(new_number, None)
    if body.week is not None:
        replace_week(db, producer_id, body.week)
    opened = 0
    if body.open_priced_products:
        for product in _owned_products(db, producer_id):
            if product_variants.is_priced(product) and not product.is_orderable:
                product.is_orderable = True  # type: ignore[assignment]
                opened += 1
    row = order_settings_for_write(db, producer_id)
    if new_number and not row.business_id_number:  # re-read: owner may have saved one
        row.business_id_number = new_number  # type: ignore[assignment]
    row.enabled = body.enabled  # type: ignore[assignment]
    follow_order_hours(db, db.query(Producer).filter(Producer.id == producer_id).one())
    db.commit()
    # MEH-3306 keeps only bools/ints/codes: who and when are the row itself.
    admin_audit.note(
        admin,
        after={
            "owner_consent": True,
            "enabled": body.enabled,
            "opened_products": opened,
            "business_id_set": bool(new_number),
        },
    )
    return _state(db, producer_id)
