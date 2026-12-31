# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   email_one_a_day
Purpose:  At most one email that can wait, per address, per Israel day, from
          all of them together (Sapir 30/12/2026). Orders, codes, reminders of
          a pickup and alerts she asked for are never held.
Touches:  reads email_log and product_order_notifications; moves `send_after`
          of the outbox row it is given (put_off), never committed.
Does NOT: send, or skip an email by itself: each sender asks and decides what
          waiting means for it. Does NOT count WhatsApp messages.
          Does NOT promise the cap under a race: email_log is written right
          after the send, best-effort, so two processes that send to one
          address in the same second, or a lost row, can let a second one out.
Related:  docs/email-one-a-day.tsv (every kind, waits or always; a new kind
          fails tests/test_meh4069_one_email_a_day.py until it has a row) ·
          email_log.py (EMAIL_KINDS, address_hash) · the senders that ask:
          product_order_outbox.py, cart_reminder.py, holiday_campaigns.py.
History:  MEH-4069 (creation)
"""

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.models.email_events import EmailLog
from app.models.models import User
from app.models.product_orders import ProductOrder, ProductOrderNotification
from app.models.utc_datetime import as_utc
from app.services.email_log import address_hash
from app.utils.clock import ISRAEL_TZ, israel_day_start

# Most important first, among those that can still come tomorrow: a review
# request moves to the next day, and a cart reminder waits for a later run and
# gives way to a review request due today. A holiday email has one date, so it
# never waits: it is skipped when one of the others already went out today, and
# when it leaves first (10:00) the others come tomorrow. Nothing is lost by it.
CAN_WAIT = (
    "review_request",
    "registration_review_request",
    "cart_reminder",
    "campaign",
)


def _israel_day(now: datetime) -> tuple[datetime, datetime]:
    """The Israel day `now` falls in: its start, and the start of the next."""
    day = as_utc(now).astimezone(ISRAEL_TZ).date()
    return israel_day_start(day), israel_day_start(day + timedelta(days=1))


def got_one_today(db: Session, address: str, now: datetime) -> bool:
    """An email that can wait already went to this address today."""
    start, end = _israel_day(now)
    return (
        db.query(EmailLog.id)
        .filter(
            EmailLog.recipient_hash == address_hash(address),
            EmailLog.kind.in_(CAN_WAIT),
            EmailLog.outcome != "failed",
            EmailLog.created_at >= start,
            EmailLog.created_at < end,
        )
        .first()
        is not None
    )


def review_request_due_today(db: Session, user_id: Any, now: datetime) -> bool:
    """«איך היה?» about one of her orders is still to go out today."""
    _, end = _israel_day(now)
    return (
        db.query(ProductOrderNotification.id)
        .join(ProductOrder, ProductOrder.id == ProductOrderNotification.order_id)
        .filter(
            ProductOrder.user_id == user_id,
            ProductOrderNotification.kind == "review_request",
            ProductOrderNotification.outcome == "pending",
            ProductOrderNotification.send_after < end,
        )
        .first()
        is not None
    )


# Under the 24 hours Resend remembers an idempotency key: a process that died
# between the send and its commit leaves a pending row whose own log row holds
# it here, and the retry must still be seen as the same email. Counted from when
# the row was due, not from now: the retry can come hours after the first try.
# And near 24, so that one due at 9:00 stays near it; the review request is then
# held until its own hours (product_order_outbox._held_for_the_morning).
PUT_OFF_BY = timedelta(hours=23, minutes=30)


def put_off(
    db: Session, row: ProductOrderNotification, order: ProductOrder, now: datetime
) -> bool:
    """True when `row` can wait and was moved to about its hour tomorrow. Not
    an attempt; a message about the order itself is never moved."""
    if row.kind not in CAN_WAIT:
        return False
    buyer = db.get(User, order.user_id) if order.user_id else None
    if buyer is None or not buyer.email:
        return False
    if not got_one_today(db, str(buyer.email), now):
        return False
    row.send_after = row.send_after + PUT_OFF_BY  # type: ignore[assignment]
    return True
