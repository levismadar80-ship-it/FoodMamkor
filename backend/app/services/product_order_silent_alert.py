# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4821)
"""
Module:   product_order_silent_alert
Purpose:  One email to the admin when a business let its last two requests
          lapse with no answer. Its page still takes orders, so the next
          customer would wait for nothing too (MEH-4821).
Touches:  reads product_orders, product_order_events, producers, users; writes
          one row to email_outbox.
Does NOT: pause the business or write to it: a person decides. Does NOT count
          a request the customer took back, nor a change she did not answer.
          Does NOT put the customer's name, phone or note in the email.
Related:  services/product_order_unreached_alert.py (the message itself never
          arrived), services/product_order_sweeper.py (closes the requests),
          app/startup.py _run_product_order_jobs (a step of the order tick)
History:  MEH-4821 (creation, 01/01/2027)
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta
from typing import cast

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.models.models import Producer
from app.models.product_orders import ProductOrder, ProductOrderEvent
from app.sentry import capture_background_exception
from app.services.email_outbox import enqueue_email
from app.services.outbound_guard import scheduled_send_blocked
from app.services.product_order_outbox import order_people
from app.services.product_order_unreached_alert import (
    LINK,
    NO_PHONE,
    PHONE_LINE,
    _no_line_or_link,  # noqa: PLC2701 — one way to write a business's words in an admin email
)
from app.utils.clock import utc_now

log = logging.getLogger(__name__)

KIND = "admin_orders_unanswered"
# The email's id is made from the request that made it two, so the primary key
# keeps one silence to one email, however long it lasts. DO NOT change the value.
_ROW_NAMESPACE = uuid.UUID("0b6c1a52-7c1e-4a53-9f0a-5d2f4e8b3c17")
LOOKBACK = timedelta(hours=24)

SUBJECT = "מהמקור: {business} לא ענו לשתי הזמנות ברצף"
OPENING = "שתי ההזמנות האחרונות שחיכו לתשובה של {business} נסגרו, כי לא ענו להן בזמן."
STILL_OPEN = "העמוד שלהם עדיין מקבל הזמנות. כדאי לבדוק איתם אם הם רואים אותן."


def _second_lapse(db: Session, producer_id: object) -> uuid.UUID | None:
    """The request that made it two in a row: the second one whose time ran out
    since the business last answered any."""
    event = ProductOrderEvent
    waited = (
        db.query(event)
        .join(ProductOrder, ProductOrder.id == event.order_id)
        .filter(ProductOrder.producer_id == producer_id, event.from_status == "pending")
    )
    answered = waited.filter(event.actor.in_(("business", "admin")))
    last = answered.with_entities(func.max(event.created_at)).scalar()
    lapsed = waited.filter(event.to_status == "expired")
    if last is not None:
        lapsed = lapsed.filter(event.created_at > last)
    row = lapsed.order_by(event.created_at, event.id).offset(1).first()
    return None if row is None else cast("uuid.UUID", row.order_id)


def _alert_business(db: Session, producer_id: object) -> bool:
    order_id = _second_lapse(db, producer_id)
    if order_id is None:
        return False
    row_id = uuid.uuid5(_ROW_NAMESPACE, str(order_id))
    if db.query(EmailOutbox.id).filter_by(id=row_id).first() is not None:
        return False
    order = db.query(ProductOrder).filter(ProductOrder.id == order_id).one()
    producer = db.query(Producer).filter(Producer.id == producer_id).one()
    _owner, _buyer, test = order_people(db, producer, order)
    if test:
        return False
    business = _no_line_or_link(producer.name) or "בית עסק ללא שם"
    phone = _no_line_or_link(producer.phone)
    link = f"{settings.frontend_url.rstrip('/')}/he/admin/producers/{producer.id}/edit"
    body = "\n\n".join(
        [
            OPENING.format(business=business),
            STILL_OPEN,
            PHONE_LINE.format(phone=phone) if phone else NO_PHONE,
            LINK.format(link=link),
        ]
    )
    enqueue_email(
        db,
        KIND,
        settings.admin_email,
        SUBJECT.format(business=business),
        body,
        test_cause=test,
        row_id=row_id,
    )
    db.commit()
    return True


def alert_silent(db: Session, now: datetime | None = None) -> int:
    """Queue one email per business whose last two requests lapsed. Runs after
    the sweep of the order tick; returns how many were queued."""
    if not settings.admin_email or scheduled_send_blocked():
        return 0
    lapsed = (
        db.query(ProductOrder.producer_id)
        .join(ProductOrderEvent, ProductOrderEvent.order_id == ProductOrder.id)
        .filter(
            ProductOrderEvent.to_status == "expired",
            ProductOrderEvent.created_at >= (now or utc_now()) - LOOKBACK,
        )
        .distinct()
    )
    queued = 0
    for (producer_id,) in lapsed.all():
        # One bad business must not hide the others.
        try:
            queued += _alert_business(db, producer_id)
        except Exception as exc:  # noqa: BLE001 — isolate one business
            db.rollback()
            capture_background_exception(exc, task="product_orders.silent")
            log.error("[PRODUCT-ORDERS] silent alert failed (id=%s)", producer_id)
    return queued
