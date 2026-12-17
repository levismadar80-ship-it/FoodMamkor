"""
Module:   business_push
Purpose:  MEH-4650 — tell a business about a new order by Web Push, on every
          browser its owner or order staff turned the notification on, even
          when the site is closed.
Touches:  DB table business_push_subscriptions (read; delete a browser the push
          service calls gone); producer_staff, users (read). Sends through
          services/push.send_push_notification (fail-open, production only).
Does NOT: decide when a new order is owed (product_order_outbox._owe_born).
          Does NOT retry: the push services keep the message for an offline
          device (TTL below), and the email and WhatsApp of the same order are
          the outbox's, with retries. Does NOT put the buyer's phone in the
          notification: it shows on a lock screen.
Related:  app/services/product_order_outbox.py (_handle calls push_new_order
          once, on the first attempt of the new order's email row),
          app/routers/business_push.py (the switch), app/models/business_push.py
History:  MEH-4650 (creation, 17/12/2026)
"""

from __future__ import annotations

import logging
import time
from typing import Any

from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from app.models.business_push import BusinessPushSubscription
from app.models.models import Producer, User
from app.models.producer_staff import ProducerStaff
from app.models.product_orders import ProductOrder

log = logging.getLogger(__name__)

NEW_ORDER_TITLE = "הזמנה חדשה"
# The owner dashboard is Hebrew only, so the link names the Hebrew locale.
ORDERS_URL = "/he/producer/dashboard/orders"
# An order waits hours for an answer; a phone that is off for a while still
# hears about it when it comes back, but not about yesterday's order.
NEW_ORDER_TTL_SECONDS = 12 * 60 * 60
# The outbox sends one row at a time, inside the row's lock: a slow push
# service must not hold it. Each push waits at most PUSH_TIMEOUT_SECONDS, and
# all of an order's pushes together stop starting after PUSH_BUDGET_SECONDS
# (20 browsers x 5 s would otherwise hold the row for 100 s).
PUSH_TIMEOUT_SECONDS = 5
PUSH_BUDGET_SECONDS = 15
_NAME_MAX = 40


def live_subscriptions(db: Session, producer_id: Any) -> list[BusinessPushSubscription]:
    """The business's browsers whose user still handles its orders: the owner
    (users.producer_id), or a staff member whose membership is active."""
    rows: list[BusinessPushSubscription] = (
        db.query(BusinessPushSubscription)
        .join(User, User.id == BusinessPushSubscription.user_id)
        .outerjoin(
            ProducerStaff,
            and_(
                ProducerStaff.user_id == BusinessPushSubscription.user_id,
                ProducerStaff.producer_id == BusinessPushSubscription.producer_id,
                ProducerStaff.status == "active",
            ),
        )
        .filter(
            BusinessPushSubscription.producer_id == producer_id,
            or_(User.producer_id == producer_id, ProducerStaff.id.isnot(None)),
        )
        .order_by(BusinessPushSubscription.created_at)
        .all()
    )
    return rows


def new_order_body(order: ProductOrder) -> str:
    """«דנה · 2 פריטים»: who ordered and how much, without her phone."""
    first = (str(order.customer_name or "").split() or [""])[0][:_NAME_MAX]
    count = sum(int(line.qty) for line in order.items)
    if count <= 0:
        return first
    items = "פריט אחד" if count == 1 else f"{count} פריטים"
    return f"{first} · {items}" if first else items


def push_new_order(db: Session, order: ProductOrder, producer: Producer) -> int:
    """Push «הזמנה חדשה» to every live browser of the order's business.
    Returns how many pushes were attempted (all, unless PUSH_BUDGET_SECONDS ran
    out first). A browser the push service calls
    gone is deleted (in the caller's transaction). Never raises."""
    # Call-time import, as routers/alerts.py does: tests replace the sender.
    from app.services.push import PUSH_GONE, send_push_notification

    if producer.is_test:
        return 0
    rows = live_subscriptions(db, producer.id)
    if not rows:
        return 0
    body = new_order_body(order)
    started = time.monotonic()
    attempted = 0
    for row in rows:
        if time.monotonic() - started >= PUSH_BUDGET_SECONDS:
            log.warning(
                "[push] new-order push budget spent: %d of %d browsers",
                attempted,
                len(rows),
            )
            break
        attempted += 1
        try:
            outcome = send_push_notification(
                dict(row.subscription),
                title=NEW_ORDER_TITLE,
                body=body,
                url=ORDERS_URL,
                ttl=NEW_ORDER_TTL_SECONDS,
                timeout=PUSH_TIMEOUT_SECONDS,
            )
        except Exception:  # noqa: BLE001 — a push never costs the email
            log.warning("[push] new-order push raised (non-fatal)", exc_info=True)
            continue
        if outcome == PUSH_GONE:
            db.delete(row)
    return attempted
