"""
Module:   business_push
Purpose:  MEH-4650 — tell a business about a new order by Web Push, on every
          browser its owner or order staff turned the notification on, even
          when the site is closed.
Touches:  DB table business_push_subscriptions (read; delete a browser the push
          service calls gone, and a user's other browsers on «sign out of all
          devices»); producer_staff, users, product_orders (read). Sends through
          services/push.send_push_notification (fail-open, production only).
Does NOT: decide when a new order is owed (product_order_outbox._owe_born).
          Does NOT retry: the push services keep the message for an offline
          device (TTL below), and the email and WhatsApp of the same order are
          the outbox's, with retries. Does NOT put the buyer's phone in the
          notification: it shows on a lock screen.
Related:  app/services/product_order_outbox.py (_handle calls push_new_order
          once, on the first attempt of the new order's email row),
          app/routers/business_push.py (the switch), app/models/business_push.py
History:  MEH-4650 (creation, 17/12/2026; 25/12: the push carries how many
          orders wait, for the number on the installed app's icon);
          MEH-4882 (27/12: push_test, a trial push to the browser in hand);
          27/12: end_push_elsewhere, for «sign out of all devices»
"""

from __future__ import annotations

import logging
import time
from typing import Any

from sqlalchemy import and_, exists, or_
from sqlalchemy.orm import Query, Session, aliased

from app.limits import MAX_PUSH_DEVICES
from app.models.business_push import BusinessPushSubscription
from app.models.models import Producer, User
from app.models.producer_staff import ProducerStaff
from app.models.product_orders import ProductOrder
from app.services.order_access import active_staff_row
from app.services.order_scope import ALL_ORDERS, OrderScope, scope_of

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

# «התראת ניסיון» (MEH-4882): the texts Sapir approved on 26/12/2026.
TEST_TITLE = "התראת ניסיון"
TEST_BODY = "כך תגיע אליכם התראה על הזמנה חדשה. זו לא הזמנה אמיתית."
# She is looking at the device now: a test that arrives later only confuses.
TEST_TTL_SECONDS = 60


def eligible_subscriptions(
    db: Session, producer_id: Any
) -> Query[BusinessPushSubscription]:
    """The business's saved browsers that currently qualify to receive push.

    Shared by device status and sending; neither treats a revoked assignment
    as active. The write routes still own the device cap and reassignment.
    """
    linked_owner = aliased(User)
    business_has_owner = exists().where(linked_owner.producer_id == producer_id)
    active_staff = exists().where(
        ProducerStaff.user_id == User.id,
        ProducerStaff.producer_id == producer_id,
        ProducerStaff.status == "active",
    )
    return (
        db.query(BusinessPushSubscription)
        .join(User, User.id == BusinessPushSubscription.user_id)
        .filter(
            BusinessPushSubscription.producer_id == producer_id,
            User.is_blocked.is_not(True),
            or_(
                and_(User.role == "producer", User.producer_id == producer_id),
                and_(
                    User.role.is_distinct_from("producer"),
                    active_staff,
                    business_has_owner,
                ),
            ),
        )
    )


def new_order_body(order: ProductOrder) -> str:
    """«דנה · 2 פריטים»: who ordered and how much, without her phone."""
    first = (str(order.customer_name or "").split() or [""])[0][:_NAME_MAX]
    count = sum(int(line.qty) for line in order.items)
    if count <= 0:
        return first
    items = "פריט אחד" if count == 1 else f"{count} פריטים"
    return f"{first} · {items}" if first else items


def _device_scope(db: Session, user_id: Any, producer_id: Any) -> OrderScope | None:
    """The orders this device's person gets: every one for the owner, staff by
    their row, None for someone removed since the device was read."""
    user = db.get(User, user_id, populate_existing=True)
    if user is not None and user.role == "producer" and user.producer_id == producer_id:
        return ALL_ORDERS
    row = active_staff_row(db, user_id)
    if row is None or row.producer_id != producer_id:
        return None
    return scope_of(row)


def waiting_orders(
    db: Session, producer_id: Any, scope: OrderScope = ALL_ORDERS
) -> int:
    """How many of the business's orders wait for an answer: the same count as
    the «הזמנות» tab's (GET /producers/me/product-orders?status=pending)."""
    return int(
        scope.narrow(
            db.query(ProductOrder).filter(
                ProductOrder.producer_id == producer_id,
                ProductOrder.status == "pending",
            )
        ).count()
    )


def _forget_if_unchanged(
    db: Session, device_id: Any, producer_id: Any, saved_user: Any, saved_at: Any
) -> None:
    """Delete a browser the push service calls gone, unless it was refreshed or
    reassigned while the push was on its way."""
    db.query(BusinessPushSubscription).filter(
        BusinessPushSubscription.id == device_id,
        BusinessPushSubscription.producer_id == producer_id,
        BusinessPushSubscription.user_id == saved_user,
        BusinessPushSubscription.updated_at == saved_at,
    ).delete(synchronize_session=False)


def push_test(db: Session, producer_id: Any, endpoint: str) -> str | None:
    """Push «התראת ניסיון» to one browser of this business, the one it was asked
    from. Returns the sender's outcome; None = the browser is not one of hers.
    Names no waiting count, so the number on the app icon stays as it is."""
    from app.services.push import PUSH_GONE, send_push_notification

    row = (
        eligible_subscriptions(db, producer_id)
        .filter(BusinessPushSubscription.endpoint == endpoint)
        .one_or_none()
    )
    if row is None:
        return None
    payload = dict(row.subscription)
    seen = (row.id, producer_id, row.user_id, row.updated_at)
    # No transaction stays open while a slow push service answers.
    db.commit()
    outcome = send_push_notification(
        payload,
        title=TEST_TITLE,
        body=TEST_BODY,
        url=ORDERS_URL,
        ttl=TEST_TTL_SECONDS,
        timeout=PUSH_TIMEOUT_SECONDS,
    )
    if outcome == PUSH_GONE:
        _forget_if_unchanged(db, *seen)
        db.commit()
    return outcome


def push_new_order(db: Session, order: ProductOrder, producer: Producer) -> int:
    """Push «הזמנה חדשה» to every live browser of the order's business.
    Returns how many pushes were attempted (all, unless PUSH_BUDGET_SECONDS ran
    out first). Gone subscriptions are deleted only if still unchanged.
    Provider errors do not stop the rest of the sends."""
    # Call-time import, as routers/alerts.py does: tests replace the sender.
    from app.services.push import PUSH_GONE, send_push_notification

    if producer.is_test:
        return 0
    producer_id = producer.id
    candidates = eligible_subscriptions(db, producer_id)
    ids = [
        device_id
        for (device_id,) in candidates.with_entities(BusinessPushSubscription.id)
        .order_by(BusinessPushSubscription.created_at)
        .limit(MAX_PUSH_DEVICES)
    ]
    if not ids:
        return 0
    body = new_order_body(order)
    started = time.monotonic()
    attempted = 0
    for device_id in ids:
        # Recheck membership and the endpoint just before each provider call.
        # A revocation after this read cannot recall an in-flight notification.
        row = (
            candidates.filter(BusinessPushSubscription.id == device_id)
            .populate_existing()
            .one_or_none()
        )
        if row is None:
            continue
        # MEH-4467: a branch's staff hear only of their own orders.
        scope = _device_scope(db, row.user_id, producer_id)
        if scope is None or not scope.covers_order(order):
            continue
        if time.monotonic() - started >= PUSH_BUDGET_SECONDS:
            log.warning(
                "[push] new-order push budget spent: %d of %d browsers",
                attempted,
                len(ids),
            )
            break
        attempted += 1
        payload = dict(row.subscription)
        saved_user, saved_at = row.user_id, row.updated_at
        try:
            outcome = send_push_notification(
                payload,
                title=NEW_ORDER_TITLE,
                body=body,
                url=ORDERS_URL,
                ttl=NEW_ORDER_TTL_SECONDS,
                timeout=PUSH_TIMEOUT_SECONDS,
                app_badge=waiting_orders(db, producer_id, scope),
            )
        except Exception:  # noqa: BLE001 — a push never costs the email
            log.warning("[push] new-order push raised (non-fatal)")
            continue
        if outcome == PUSH_GONE:
            _forget_if_unchanged(db, device_id, producer_id, saved_user, saved_at)
    return attempted


def end_push_elsewhere(db: Session, user: User, keep_endpoint: str | None) -> int:
    """She signed out of every other device: none of them hears her business's
    orders any more. The browser she did it from keeps its own (`keep_endpoint`,
    when it sent one). Does not commit. Returns how many browsers were ended."""
    q = db.query(BusinessPushSubscription).filter(
        BusinessPushSubscription.user_id == user.id
    )
    if keep_endpoint:
        q = q.filter(BusinessPushSubscription.endpoint != keep_endpoint)
    return q.delete(synchronize_session=False)
