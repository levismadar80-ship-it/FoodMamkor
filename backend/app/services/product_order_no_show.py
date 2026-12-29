# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_no_show
Purpose:  Which «לא הגיע» marks count against a phone, and how many it has: the
          one authority of the order form's block (product_order_create).
          An order that loses its buyer's details leaves a hashed mark
          behind for as long as it would have counted (keep_no_shows).
Touches:  product_orders + product_order_events + users (read),
          product_order_no_show_tombstones (read, insert). Does not commit.
Does NOT: mark or undo a no-show (product_order_actions), refuse an order
          (product_order_create), or delete old rows (retention_purge).
Related:  services/rescue_no_show.py (the same rule for rescue bags, by email
          and 30 days), services/product_order_privacy.py (the caller)
History:  MEH-4467 (creation; the count moved from product_order_create)
"""

import hashlib
import hmac
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import exists, func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models.models import User
from app.models.order_no_show_tombstones import ProductOrderNoShowTombstone
from app.models.product_orders import ProductOrder, ProductOrderEvent
from app.services.product_order_buyer_answer import uncontested  # MEH-3180
from app.utils.clock import ISRAEL_TZ, israel_day_start

# Sapir's decision of 14/11: two no-shows in ninety days close ordering to
# that phone.
NO_SHOW_LIMIT = 2
NO_SHOW_WINDOW = timedelta(days=90)


def phone_hash(phone: str) -> str:
    """Keyed with the app secret: a list of every mobile number is short enough
    to hash whole, so a plain hash of a phone would hide nothing."""
    return hmac.new(
        settings.secret_key.encode(),
        b"order-no-show:" + phone.encode(),
        hashlib.sha256,
    ).hexdigest()


def _marked_by_the_owner() -> Any:
    """MEH-4467 (approved 24/12/2026): only a «לא הגיע» of the business's own
    account counts against a phone. The order staff may mark one too, and it
    closes the order, but two of them would shut a customer out of every
    business on the site. Read from the log's last mark, so an owner who
    undoes a staff mark and marks again is counted."""
    who = (
        select(ProductOrderEvent.actor_user_id)
        .where(
            ProductOrderEvent.order_id == ProductOrder.id,
            ProductOrderEvent.to_status == "no_show",
        )
        .order_by(ProductOrderEvent.created_at.desc())
        .limit(1)
        .correlate(ProductOrder)
        .scalar_subquery()
    )
    return exists().where(User.id == who, User.producer_id == ProductOrder.producer_id)


def _order_end() -> Any:
    return func.coalesce(ProductOrder.handover_end, ProductOrder.slot_end)


def _counts_now(now: datetime) -> tuple[Any, ...]:
    return (
        # MEH-4200 review: an order a business added carries a phone
        # nobody proved, so it never counts against that phone.
        ProductOrder.source == "site",
        ProductOrder.status == "no_show",
        # By the day of the order, not of the mark: a mark undone and made
        # again does not start the 90 days over (MEH-4900).
        _order_end() >= now - NO_SHOW_WINDOW,
        _marked_by_the_owner(),
        uncontested(),  # MEH-3180: she says she came
    )


def phone_no_shows(db: Session, phone: str, now: datetime) -> int:
    """How many no-shows count against ``phone`` (canonical MSISDN) now."""
    orders = (
        db.query(func.count(ProductOrder.id))
        .filter(ProductOrder.customer_phone == phone, *_counts_now(now))
        .scalar()
    )
    kept = (
        db.query(func.count(ProductOrderNoShowTombstone.id))
        .filter(
            ProductOrderNoShowTombstone.phone_hash == phone_hash(phone),
            ProductOrderNoShowTombstone.closed_at >= now - NO_SHOW_WINDOW,
        )
        .scalar()
    )
    return int(orders or 0) + int(kept or 0)


def keep_no_shows(db: Session, order_ids: list[UUID], now: datetime) -> int:
    """Before these orders lose their phone, keep each no-show that counts now
    as (phone hash, the day of the order) and nothing else. Only the day: the
    order's own row stays, and its exact hour would point from the hash
    back to it. Call it once per order: after the phone is blanked it finds
    nothing. Returns how many were added."""
    if not order_ids:
        return 0
    rows = (
        db.query(ProductOrder.customer_phone, _order_end())
        .filter(
            ProductOrder.id.in_(order_ids),
            ProductOrder.customer_phone != "",
            *_counts_now(now),
        )
        .all()
    )
    for phone, order_end in rows:
        day = israel_day_start(order_end.astimezone(ISRAEL_TZ).date())
        db.add(
            ProductOrderNoShowTombstone(
                phone_hash=phone_hash(phone),
                closed_at=day,
                # Not «now»: that is the moment she left.
                created_at=day,
                updated_at=day,
            )
        )
    return len(rows)
