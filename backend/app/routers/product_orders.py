"""
Module:   product_orders
Purpose:  A business's on-site ordering settings: the owner reads and saves
          them, and an admin marks a business as licensed to sell alcohol.
Touches:  DB table producer_order_settings (one row per business, created on
          the first save). No outbound message.
Does NOT: create, list or change an order — no route here touches
          product_orders. Those arrive in the next stages of MEH-3216; the
          status rules they will use already exist in
          services/product_order_state.py. Does NOT let the owner set
          `alcohol_licensed`.
Related:  app/schemas/product_orders.py (the shapes),
          app/models/product_orders.py (the table)
History:  MEH-3218 (creation; stage 1 of MEH-3216); MEH-3524 (admin GET, so the
          admin screen can show the alcohol mark it sets)

REUSES: backend/app/services/product_order_guards.py — the flag read through getattr
and the 404 gate, so a switched-off feature looks like a route that was never
deployed.
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.auth import require_admin, require_producer
from app.database import get_db
from app.models.models import Producer, User
from app.rate_limit import limiter
from app.schemas.product_orders import (
    ProducerOrderAlcoholIn,
    ProducerOrderSettingsIn,
    ProducerOrderSettingsOut,
)
from app.services import product_order_slot_alerts as slot_alerts
from app.services.product_order_guards import (
    NO_BUSINESS_DETAIL,
    apply_order_settings,
    default_order_settings,
    order_settings,
    order_settings_for_write,
    require_product_orders_enabled,
)
from app.services.edit_conflict import (  # MEH-3625
    ORDER_SETTINGS_LINKED,
    merge_row_edit,
)
from app.services.seller_details import check_seller_address
from app.services import product_restock  # «לעדכן אותי» (MEH-4000 follow-up)

me_router = APIRouter(tags=["product-orders"])
admin_router = APIRouter(prefix="/admin", tags=["product-orders"])


def _with_waiting(db: Session, settings_row: Any) -> dict[str, Any]:
    """The settings as the owner reads them, with how many buyers wait for a
    full time of hers (MEH-3216 follow-up)."""
    out = ProducerOrderSettingsOut.model_validate(settings_row).model_dump()
    out["slot_alerts_waiting"] = slot_alerts.waiting_count(db, out["producer_id"])
    return out


def _own_producer_id(user: User) -> Any:
    """The caller's own business. There is no producer id in the path, so there
    is no other business's row to reach — the ownership check is structural."""
    if not user.producer_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NO_BUSINESS_DETAIL
        )
    return user.producer_id


@me_router.get(
    "/producers/me/order-settings",
    response_model=ProducerOrderSettingsOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("120/minute")
def get_my_order_settings(
    request: Request,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """The business's ordering settings; the defaults (off) if never saved."""
    producer_id = _own_producer_id(user)
    return _with_waiting(
        db, order_settings(db, producer_id) or default_order_settings(db, producer_id)
    )


@me_router.put(
    "/producers/me/order-settings",
    response_model=ProducerOrderSettingsOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("30/hour")
def put_my_order_settings(
    request: Request,
    body: ProducerOrderSettingsIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """Save the whole settings form. `alcohol_licensed` is not in the body and
    is never touched here — only the admin route writes it."""
    producer_id = _own_producer_id(user)
    check_seller_address(
        db, background_tasks, db.get_one(Producer, producer_id), user, body
    )
    row = order_settings_for_write(db, producer_id)
    body = merge_row_edit(
        db, row, body, ProducerOrderSettingsOut, linked=ORDER_SETTINGS_LINKED
    )  # MEH-3625
    # MEH-4012: exclude_unset, so a form from before time_mode/horizon_days
    # leaves them as saved (every other field is required in the body).
    apply_order_settings(db, row, body.model_dump(exclude_unset=True))
    db.commit()
    # MEH-4000 follow-up: ordering may have just reopened — requests kept
    # while it was off go out now (services/product_restock.take_due).
    product_restock.take_due_for_producer(db, producer_id)
    db.refresh(row)
    return _with_waiting(db, row)


@admin_router.get(
    "/producers/{producer_id}/order-settings",
    response_model=ProducerOrderSettingsOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("60/minute")
def get_order_settings_as_admin(
    request: Request,
    producer_id: UUID,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-3524: what the admin's alcohol switch reads before it writes. Read
    only, and it creates no row: a business that never saved gets the defaults,
    the same shape the owner's GET returns."""
    if not db.query(Producer.id).filter(Producer.id == producer_id).first():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NO_BUSINESS_DETAIL
        )
    return order_settings(db, producer_id) or default_order_settings(db, producer_id)


@admin_router.put(
    "/producers/{producer_id}/order-settings/alcohol",
    response_model=ProducerOrderSettingsOut,
    dependencies=[Depends(require_product_orders_enabled)],
)
@limiter.limit("60/minute")
def set_alcohol_licensed(
    request: Request,
    producer_id: UUID,
    body: ProducerOrderAlcoholIn,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Any:
    """Mark a business as licensed to sell alcohol (or take the mark away).

    Sapir's decision of 14/11: alcohol can be ordered only from a business an
    admin has marked. The mark does not switch ordering on — `enabled` is the
    owner's own choice and a row created here starts with it off.
    """
    if not db.query(Producer.id).filter(Producer.id == producer_id).first():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NO_BUSINESS_DETAIL
        )
    row = order_settings_for_write(db, producer_id)
    row.alcohol_licensed = body.alcohol_licensed  # type: ignore[assignment]
    db.commit()
    db.refresh(row)
    return row
