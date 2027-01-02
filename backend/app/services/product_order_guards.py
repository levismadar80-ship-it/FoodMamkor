"""
Module:   product_order_guards
Purpose:  What every part of the app asks before it touches ordering on the
          site: is ordering switched on (`product_orders_enabled`, and the 404
          gate the routes use), what are this business's order settings, and
          may it be hard-deleted (not with an open order).
Touches:  Reads product_orders and producer_order_settings.
          `order_settings_for_write` adds the settings row on a first save (the
          caller commits).
Does NOT: change an order — services/product_order_state.py is the only
          writer of a status. Does NOT keep closed orders alive: they hold a
          buyer's name, phone and address, and go with the business
          (ON DELETE CASCADE on product_orders.producer_id).
Related:  app/services/user_deletion.py (the owner deletes her account),
          app/routers/admin.py::admin_delete_producer (an admin deletes a
          business) — the two hard-delete paths that call this;
          routers/product_orders.py (the settings routes)
History:  MEH-3262 (creation; stage 2a of MEH-3216); MEH-3263 (locks the
          business row before the check); MEH-4467 (the switch and the
          settings row moved here from routers/product_orders.py, where only
          other routes could reach them without importing a route)
"""

from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.config import settings
from app.models.models import Producer, User
from app.models.product_orders import (
    CUSTOM_REQUEST_DEFAULT_LEAD_DAYS,
    PRODUCT_ORDER_DEFAULT_CUTOFF_HOURS,
    PRODUCT_ORDER_DEFAULT_SLOT_MINUTES,
    PRODUCT_ORDER_HORIZON_MIN_DAYS,
    PRODUCT_ORDER_OPEN_STATUSES,
    ProducerOrderSettings,
    ProductOrder,
)
from app.schemas.product_orders import BUSINESS_ID_CHECK_DETAIL, mistyped_business_id
from app.services import product_lead_days  # MEH-4145
from app.services.delivery_zones import follow_order_hours

NO_BUSINESS_DETAIL = "בית עסק לא נמצא"


def own_producer_id(user: User) -> Any:
    """The caller's own business. No business id is taken from the request, so
    there is no other business's row to reach: the ownership check is
    structural."""
    if not user.producer_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=api_error_detail("business_not_found", NO_BUSINESS_DETAIL),
        )
    return user.producer_id


def product_orders_enabled() -> bool:
    """Whether on-site ordering is switched on at all.

    `getattr` with a False default: `backend/app/config.py` is denied to Claude
    Code, so the `product_orders_enabled` field (env PRODUCT_ORDERS_ENABLED) is
    added by Sapir. Without it this returns False and every ordering route
    answers 404: the feature stays dark rather than opening without a switch.
    """
    return bool(getattr(settings, "product_orders_enabled", False))


def require_product_orders_enabled() -> None:
    """404, not 403, so the feature's existence is not advertised while off."""
    if not product_orders_enabled():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=api_error_detail("route_not_found", "לא נמצא"),
        )


def default_order_settings(db: Session, producer_id: Any) -> dict[str, Any]:
    """What a business that never saved settings has: ordering off. MEH-4145:
    the notice starts at the days ahead her page already states."""
    return {
        "producer_id": producer_id,
        "enabled": False,
        "auto_confirm": False,
        "auto_confirm_slot_cap": None,
        "auto_confirm_repeats": False,
        "cancel_cutoff_hours": PRODUCT_ORDER_DEFAULT_CUTOFF_HOURS,
        "shabbat_observant": False,
        "min_order_agorot": None,
        "slot_minutes": PRODUCT_ORDER_DEFAULT_SLOT_MINUTES,
        "lead_time_hours": product_lead_days.starting_lead_hours(db, producer_id),
        "time_mode": "slots",
        "horizon_days": PRODUCT_ORDER_HORIZON_MIN_DAYS,
        "alcohol_licensed": False,
        "business_id_number": None,
        "seller_address": None,
        "custom_requests": False,
        "custom_lead_days": CUSTOM_REQUEST_DEFAULT_LEAD_DAYS,
    }


def order_settings(db: Session, producer_id: Any) -> ProducerOrderSettings | None:
    return (
        db.query(ProducerOrderSettings)
        .filter(ProducerOrderSettings.producer_id == producer_id)
        .first()
    )


def order_settings_for_write(db: Session, producer_id: Any) -> ProducerOrderSettings:
    """The business's row, created if it is the first save.

    Two first saves can race — a double-tapped save, or the admin's alcohol
    mark landing with the owner's first save. The loser's INSERT hits the
    primary key; it then reads the winner's row and writes onto that, instead
    of answering 500. The savepoint keeps the outer transaction usable.
    """
    row = order_settings(db, producer_id)
    if row is not None:
        return row
    try:
        with db.begin_nested():
            row = ProducerOrderSettings(
                producer_id=producer_id,
                lead_time_hours=product_lead_days.starting_lead_hours(db, producer_id),
            )
            db.add(row)
            db.flush()
        return row
    except IntegrityError:
        existing = order_settings(db, producer_id)
        if existing is None:
            raise
        return existing


def refuse_mistyped_business_id(new: str | None, saved: str | None) -> None:
    """422 for a newly typed number whose check digit is wrong (MEH-3216)."""
    if mistyped_business_id(new, saved):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, detail=BUSINESS_ID_CHECK_DETAIL
        )


def apply_order_settings(
    db: Session, row: ProducerOrderSettings, values: dict[str, Any]
) -> None:
    """Write the owner's settings and what the business page says because of
    them. One home for the dashboard and the owner's AI app: each had its own
    copy, and the app's missed the delivery days (MEH-4467). The caller
    commits, then sends the restock requests ordering held back."""
    refuse_mistyped_business_id(
        values.get("business_id_number"),
        row.business_id_number,  # type: ignore[arg-type]
    )
    for field, value in values.items():
        setattr(row, field, value)
    product_lead_days.page_follows_order_settings(db, row)  # MEH-4145
    # Ordering may have just been switched on: the zones' days are the hours'.
    follow_order_hours(
        db, db.query(Producer).filter(Producer.id == row.producer_id).one()
    )


# An order someone is still waiting on. Deleting the business under it would
# leave a buyer with a confirmed order and nobody to hand it over.
OPEN_ORDER_STATUSES = PRODUCT_ORDER_OPEN_STATUSES

OPEN_ORDERS_BLOCK_DELETE_DETAIL = (
    "אי אפשר למחוק בית עסק שיש לו הזמנות פתוחות. צריך לסגור אותן קודם"
)


def has_open_orders(db: Session, producer_id: Any) -> bool:
    return (
        db.query(ProductOrder.id)
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.status.in_(OPEN_ORDER_STATUSES),
        )
        .first()
        is not None
    )


def refuse_delete_with_open_orders(db: Session, producer_id: Any) -> None:
    """409 when the business still has an open order. Call it BEFORE the
    first write of a delete flow, so a refusal leaves nothing half-done.

    Not behind the feature flag on purpose: with the flag off there are no
    orders, and if it is switched off while orders are open they still count.
    """
    if producer_id is None:
        return
    # MEH-3263: lock the business row first. The order route locks the same
    # row before it writes, so an order cannot slip in between this check and
    # the delete that follows it in the same transaction.
    db.query(Producer.id).filter(Producer.id == producer_id).with_for_update().first()
    if has_open_orders(db, producer_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=OPEN_ORDERS_BLOCK_DELETE_DETAIL,
        )
