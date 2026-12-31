# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_unreached_alert
Purpose:  One immediate email to the admin when no message about a new order
          reached the business: neither its email nor its WhatsApp, and no
          extra destination either. The buyer is waiting and the business does
          not know, so a person has to call it (Sapir 23/12/2026).
Touches:  reads product_order_notifications, product_order_destination_deliveries,
          product_order_events, email_events, users, producers; writes one row
          to email_outbox, and one Sentry warning (ops_alert) with the order id.
Does NOT: retry or change an order's messages (product_order_outbox.py). Does
          NOT alert while one channel is still being tried, or when one of them
          got through. Does NOT see a WhatsApp that Meta accepted and could not
          deliver: the order's row does not keep Meta's message id, nor whether
          a Web Push arrived. Does NOT put
          the buyer's name, phone or note in the email.
Related:  app/startup.py _run_product_order_jobs (last step of the order tick),
          app/services/email_failure_digest.py (a bounce with a WhatsApp that
          did arrive: a line in the morning digest),
          .claude/rules/notifications.md (what earns the admin its own email)
History:  Refs MEH-4467 (creation, 23/12/2026)
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models.email_events import EmailEvent
from app.models.email_outbox import EmailOutbox
from app.models.models import Producer, User
from app.models.order_destinations import (
    ProducerOrderDestination,
    ProductOrderDestinationDelivery,
)
from app.models.product_orders import (
    ProductOrder,
    ProductOrderEvent,
    ProductOrderNotification,
)
from app.sentry import capture_background_exception
from app.services.email_failure_digest import (
    _same_address_ids,  # noqa: PLC2701 — one definition of «her address»
)
from app.services.email_outbox import enqueue_email
from app.services.ops_alert import report_ops_alert
from app.services.outbound_guard import scheduled_send_blocked
from app.services.product_order_copy import (
    _no_links,  # noqa: PLC2701 — a name cannot become a button in the email
)
from app.services.product_order_facts import (
    _day,  # noqa: PLC2701 — an order's day and hour, written one way
    _hhmm,  # noqa: PLC2701
)
from app.services.product_order_outbox import order_people
from app.utils.clock import utc_now

log = logging.getLogger(__name__)

KIND = "admin_order_unreached"
# The email row's id is made from the order's, so the primary key itself keeps
# it to one email per order. DO NOT change the value: every order of the last
# day would be reported again.
_ROW_NAMESPACE = uuid.UUID("6f0c6c1e-52d5-4f0b-9b0e-0c4d6a3f7e21")
# Counted from the message's last due time, which a retry and a Shabbat hold
# both move. Well under the 30 days email_outbox rows live (retention_purge).
LOOKBACK = timedelta(hours=24)

# What Resend says when an email it accepted never got to the inbox. Not
# «complained»: that one arrived, and was marked as spam.
_NOT_DELIVERED = ("email.bounced", "email.suppressed", "email.failed")
# An order the business still has to do something about.
_OPEN = ("pending", "confirmed")
_REASONS = {
    "no_address": {"email": "אין כתובת", "whatsapp": "אין מספר נייד"},
    "opted_out": "ביקשו לא לקבל הודעות",
    "unconfigured": "השליחה לא מוגדרת באתר",
    "stale": "השליחה התעכבה יותר מדי",
    "bounced": "לא הגיע לתיבה שלהם",
    "provider": "השליחה נכשלה",
    "error": "השליחה נכשלה",
}
# Not a failure, and not proof that the business heard either: no WhatsApp went
# out for an order that did not wait for approval, because the business approved
# it by hand first (or AUTO_APPROVED_LIVE is off).
_NOT_SENT_BY_DESIGN = "auto_confirmed"

SUBJECT = "מהמקור: {business} לא קיבלו הודעה על הזמנה חדשה"
OPENING = "יש הזמנה חדשה ל{business}, וההודעות עליה לא הגיעו אליהם. כדאי ליצור איתם קשר ולספר להם."
PHONE_LINE = "טלפון של בית העסק: {phone}"
NO_PHONE = "אין מספר טלפון בעמוד שלהם."
ANSWER_BY = "ההזמנה מחכה לתשובה שלהם עד {deadline}. בלי תשובה היא תתבטל."
WAITING = "ההזמנה מחכה לתשובה שלהם."
CONFIRMED = "ההזמנה אושרה אוטומטית ל{day}."
WHERE = 'בית העסק יראה אותה בלוח הבקרה שלו, תחת "הזמנות".'
CHANNELS = {"email": "מייל: {reason}", "whatsapp": "וואטסאפ: {reason}"}
LINK = "לעמוד בית העסק בניהול: {link}"


def _bounced(db: Session, owner: User | None, sent_at: datetime | None) -> bool:
    """The new-order email went out and came back: the first thing Resend told
    us about such an email to this address after the send is a failure."""
    if owner is None or sent_at is None:
        return False
    first = (
        db.query(EmailEvent.event_type)
        .filter(
            EmailEvent.user_id.in_(_same_address_ids(db, owner.id)),  # type: ignore[arg-type]
            EmailEvent.kind == "order_new_order",
            EmailEvent.event_type.in_((*_NOT_DELIVERED, "email.delivered")),
            EmailEvent.created_at >= sent_at,
        )
        .order_by(EmailEvent.created_at)
        .first()
    )
    return first is not None and first.event_type in _NOT_DELIVERED


def _why_unreached(
    db: Session, order: ProductOrder, owner: User | None
) -> dict[str, str] | None:
    """{channel: code} when every channel ended without reaching the business;
    None when one got through, is still being tried, or was not a real send."""
    codes: dict[str, str] = {}
    for row in db.query(ProductOrderNotification).filter_by(
        order_id=order.id, kind="new_order"
    ):
        channel, code = str(row.channel), str(row.last_error or "")
        if row.outcome == "sent":
            if channel != "email" or not _bounced(db, owner, row.sent_at):  # type: ignore[arg-type]
                return None
            codes[channel] = "bounced"
        elif row.outcome != "pending" and code in _REASONS:
            codes[channel] = code
        elif code != _NOT_SENT_BY_DESIGN:
            # Pending, a test or non-production skip, or an order that closed.
            return None
    # After a long outage the first message is too old to send, and the
    # reminder about the same order still goes out.
    reminded = db.query(ProductOrderNotification.channel).filter_by(
        order_id=order.id, kind="business_reminder", outcome="sent"
    )
    if any(codes.get(str(r.channel)) != "bounced" for r in reminded):
        return None
    return codes or None


def _heard_another_way(db: Session, order: ProductOrder, now: datetime) -> bool:
    """The business acted on the order (its dashboard, or by its AI app), or
    one of its extra destinations (MEH-4424) got the message or is about to. A
    backup copy (step 2) is due hours later, so that one is not waited for."""
    acted = (
        db.query(ProductOrderEvent.id)
        .filter(
            ProductOrderEvent.order_id == order.id,
            ProductOrderEvent.actor.in_(("business", "admin")),
        )
        .first()
    )
    if acted is not None:
        return True
    copied = (
        db.query(ProductOrderDestinationDelivery.id)
        .join(
            ProducerOrderDestination,
            ProducerOrderDestination.id
            == ProductOrderDestinationDelivery.destination_id,
        )
        .filter(
            ProductOrderDestinationDelivery.order_id == order.id,
            ProductOrderDestinationDelivery.kind == "new_order",
            or_(
                ProductOrderDestinationDelivery.outcome == "sent",
                (ProductOrderDestinationDelivery.outcome == "pending")
                & or_(
                    ProducerOrderDestination.step == 1,
                    ProductOrderDestinationDelivery.attempts > 0,
                    ProductOrderDestinationDelivery.send_after <= now,
                ),
            ),
        )
        .first()
    )
    return copied is not None


def _no_line_or_link(text: object) -> str:
    # Typed by the business: it cannot add a line or a link to the email.
    from app.services.auth_notifications import _sanitize_wa_param

    return _no_links(_sanitize_wa_param(str(text or "")))


def _unreached_email(
    order: ProductOrder, producer: Producer, codes: dict[str, str], has_owner: bool
) -> tuple[str, str]:
    """(subject, body). Names the business, never the buyer."""
    business = _no_line_or_link(producer.name) or "בית עסק ללא שם"
    phone = _no_line_or_link(producer.phone)
    if str(order.status) == "confirmed":
        state = CONFIRMED.format(day=_day(order.slot_start))
    elif isinstance(order.expires_at, datetime):
        state = ANSWER_BY.format(
            deadline=f"{_day(order.expires_at)} {_hhmm(order.expires_at)}"
        )
    else:
        state = WAITING
    reasons = []
    for channel, line in CHANNELS.items():
        if channel in codes:
            reason = _REASONS[codes[channel]]
            text = reason[channel] if isinstance(reason, dict) else reason
            reasons.append(line.format(reason=text))
    link = f"{settings.frontend_url.rstrip('/')}/he/admin/producers/{producer.id}/edit"
    parts = [
        OPENING.format(business=business),
        PHONE_LINE.format(phone=phone) if phone else NO_PHONE,
        f"{state}\n{WHERE}" if has_owner else state,
        "למה לא הגיע:\n" + "\n".join(reasons),
        LINK.format(link=link),
    ]
    return SUBJECT.format(business=business), "\n\n".join(parts)


def _alert_one(db: Session, order: ProductOrder, now: datetime) -> bool:
    row_id = uuid.uuid5(_ROW_NAMESPACE, str(order.id))
    if db.query(EmailOutbox.id).filter_by(id=row_id).first() is not None:
        return False
    producer = db.query(Producer).filter(Producer.id == order.producer_id).one()
    owner, _buyer, test = order_people(db, producer, order)
    if test or _heard_another_way(db, order, now):
        return False
    codes = _why_unreached(db, order, owner)
    if codes is None:
        return False
    subject, body = _unreached_email(order, producer, codes, owner is not None)
    enqueue_email(
        db,
        KIND,
        settings.admin_email,
        subject,
        body,
        test_cause=test,
        row_id=row_id,
    )
    db.commit()
    # A long Resend outage would lose this email too; Sentry is another road.
    report_ops_alert(
        "order_unreached",
        str(order.id),
        "A new order reached its business on no channel",
        {"order_id": str(order.id), "channels": codes},
    )
    return True


def alert_unreached(db: Session, now: datetime | None = None) -> int:
    """Queue one email per open order whose business heard nothing. Runs after
    the two lanes of the order tick; returns how many were queued."""
    if not settings.admin_email or scheduled_send_blocked():
        return 0
    at = now or utc_now()
    row = ProductOrderNotification
    recent = select(row.order_id).where(
        row.kind == "new_order", row.send_after >= at - LOOKBACK
    )
    # Most orders end here: a WhatsApp went out, or something is still due.
    settled = select(row.order_id).where(
        row.kind == "new_order",
        (row.outcome == "pending")
        | ((row.channel == "whatsapp") & (row.outcome == "sent")),
    )
    ids = [
        found.id
        for found in db.query(ProductOrder.id).filter(
            ProductOrder.id.in_(recent),
            ProductOrder.id.notin_(settled),
            ProductOrder.status.in_(_OPEN),
        )
    ]
    queued = 0
    for order_id in ids:
        # One bad order must not hide the others.
        try:
            order = db.query(ProductOrder).filter(ProductOrder.id == order_id).one()
            queued += _alert_one(db, order, at)
        except Exception as exc:  # noqa: BLE001 — isolate one order
            db.rollback()
            capture_background_exception(exc, task="product_orders.unreached")
            log.error("[PRODUCT-ORDERS] unreached alert failed (id=%s)", order_id)
    return queued
