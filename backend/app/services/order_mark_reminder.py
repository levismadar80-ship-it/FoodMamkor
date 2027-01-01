# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   order_mark_reminder
Purpose:  A confirmed order whose time passed a day ago and that the business
          never marked: one email asks it to mark «נמסרה ללקוח» or «הלקוח לא
          הגיע». Until it does, the order stays open and the buyer is never
          asked for a review (Sapir's card, 31/12/2026).
Touches:  reads product_orders, producers and email_outbox; writes one
          email_outbox row per order, sent by the outbox's own tick.
Does NOT: run while OPEN is False. Does NOT move the order. Does NOT write to a business
          that the billing reminder writes to (billing_unmarked_orders.py), nor
          about a parcel (it cannot be marked «הלקוח לא הגיע», and its day is
          the day it was sent) or an order the business typed in itself.
Related:  app/startup.py _run_order_mark_reminder (the daily tick) ·
          app/services/owner_email_prefs.py (the stop link, Shabbat, one a day)
          · tests/test_order_mark_reminder.py
History:  Refs MEH-4467 (creation). REUSES: billing_unmarked_orders.py (the row
          id is the proof that it was told).
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app import pricing
from app.models.billing import BusinessBilling
from app.models.email_outbox import EmailOutbox
from app.models.models import Producer
from app.models.product_orders import ProductOrder
from app.models.utc_datetime import as_utc
from app.sentry import capture_background_exception
from app.services import owner_email_prefs as prefs
from app.services.billing_month import BILLED_STATES
from app.services.booking_still_true import (
    _cause,  # noqa: PLC2701 — one way to read what an email is about
    cause_ref,
)
from app.services.business_owner import verified_owner
from app.services.email_outbox import enqueue_email
from app.services.product_order_actions import ACCEPTED_ORDER_STATUSES
from app.services.product_order_copy import (
    MARK_REMINDER_BODY,
    MARK_REMINDER_SUBJECT,
    _no_links,  # noqa: PLC2701 — one rule for links in every order message
)
from app.services.product_order_facts import (
    _day,  # noqa: PLC2701 — one way to write a day in every order message
    business_link,
    wa_param,
)
from app.utils.clock import ISRAEL_TZ, utc_now

logger = logging.getLogger(__name__)

# The switch. On by Sapir's word of 1/1/2027, before the pause on new order
# features (3-10/1/2027) ends. False stops it.
OPEN = True

WAIT = timedelta(hours=24)
# How far back an order is looked at. Under the 30 days a finished email_outbox
# row lives, since that row is the proof that the business was told; and short,
# so switching it on does not ask about old orders.
LOOKBACK = timedelta(days=7)
# DO NOT change: every open order would be told again.
_ROW_NAMESPACE = uuid.UUID("5c0a4b0e-3a0d-4f0c-9d2b-8f3f7a1c6e21")


def row_id(order_id: Any) -> uuid.UUID:
    return uuid.uuid5(_ROW_NAMESPACE, str(order_id))


def build_mark_reminder(order: Any) -> tuple[str, str]:
    """(subject, body), with the category's stop link as the last line."""
    customer = _no_links(wa_param(str(order.customer_name))) or "—"
    day = _day(order.handover_start or order.slot_start)
    stop, _headers = prefs.stop_footer(order.producer_id, prefs.ORDER_REMINDERS)
    return (
        MARK_REMINDER_SUBJECT.format(customer=customer),
        # The sign-off puts the stop link in the small print, not on a button.
        f"{MARK_REMINDER_BODY.format(day=day, link=business_link())}"
        f"\n\nצוות מהמקור\n\n{stop}",
    )


def still_unmarked(db: Session, row: Any, now: datetime) -> bool:
    """The email waited in the queue: nobody marked the order since, and the
    business did not press the stop link (email_still_true.CHECKS)."""
    if not row.about:
        return True
    order = _cause(db, row, "order", ProductOrder)
    if order is None or order.status not in ACCEPTED_ORDER_STATUSES:
        return False
    producer = db.get(Producer, order.producer_id)
    return producer is not None and not prefs.has_stopped(
        producer, prefs.ORDER_REMINDERS
    )


def _ended_lately(db: Session, producer_id: Any, now: datetime) -> list[Any]:
    """The business's orders whose time passed in the window, in every status."""
    ends = func.coalesce(ProductOrder.handover_end, ProductOrder.slot_end)
    rows: list[Any] = (
        db.query(ProductOrder)
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.source != "owner",
            ProductOrder.fulfilment != "shipping",
            ends >= now - LOOKBACK,
            ends <= now - WAIT,
        )
        .order_by(ends, ProductOrder.id)
        .all()
    )
    return rows


def _told(db: Session, orders: list[Any]) -> dict[Any, datetime]:
    """Row id → when it was queued, for the orders already asked about."""
    ids = [row_id(o.id) for o in orders]
    rows = db.query(EmailOutbox.id, EmailOutbox.created_at).filter(
        EmailOutbox.id.in_(ids)
    )
    return {r.id: as_utc(r.created_at) for r in rows}


def _remind(db: Session, producer: Any, now: datetime) -> bool:
    """Queue one email, about the oldest order nobody was asked about."""
    orders = _ended_lately(db, producer.id, now)
    if not any(o.status in ACCEPTED_ORDER_STATUSES for o in orders):
        return False
    if prefs.send_block_reason(producer, prefs.ORDER_REMINDERS, now) is not None:
        return False
    told = _told(db, orders)
    # An order marked since its email still counts for «one a day».
    if any(now - queued < prefs.DAILY_GAP for queued in told.values()):
        return False
    order = next(
        (
            o
            for o in orders
            if o.status in ACCEPTED_ORDER_STATUSES and row_id(o.id) not in told
        ),
        None,
    )
    owner = verified_owner(db, producer.id) if order is not None else None
    if order is None or owner is None or owner.is_test:
        return False
    subject, body = build_mark_reminder(order)
    enqueue_email(
        db,
        "order_mark_reminder",
        str(owner.email),
        subject,
        body,
        # Always False here: a test owner and a test business are refused above.
        test_cause=bool(owner.is_test or producer.is_test),
        row_id=row_id(order.id),
        about=cause_ref("order", order.id),
    )
    return True


def _businesses(db: Session, now: datetime) -> list[Any]:
    ends = func.coalesce(ProductOrder.handover_end, ProductOrder.slot_end)
    waiting = db.query(ProductOrder.producer_id).filter(
        ProductOrder.status.in_(ACCEPTED_ORDER_STATUSES),
        ends >= now - LOOKBACK,
        ends <= now - WAIT,
    )
    query = db.query(Producer).filter(
        Producer.id.in_(waiting), Producer.is_test.is_(False)
    )
    if pricing.UNMARKED_ORDERS_COUNT:
        # These get the billing reminder, which names every open order.
        billed = db.query(BusinessBilling.producer_id).filter(
            BusinessBilling.state.in_(BILLED_STATES)
        )
        query = query.filter(Producer.id.notin_(billed))
    rows: list[Any] = query.order_by(Producer.id).all()
    return rows


def send_mark_reminders(db: Session, now: datetime | None = None) -> int:
    """How many emails were queued. Safe to run twice: one per order, one a day
    per business. One business that fails does not stop the rest."""
    now = now or utc_now()
    if not OPEN or prefs.rest_day_today(now.astimezone(ISRAEL_TZ).date()):
        return 0
    queued = 0
    for producer in _businesses(db, now):
        try:
            reminded = _remind(db, producer, now)
            db.commit()
            queued += reminded
        except Exception as exc:  # noqa: BLE001 — isolate one business
            db.rollback()
            capture_background_exception(exc, task="order_mark_reminder")
            logger.error("[MARK-REMINDER] one business failed", exc_info=True)
    return queued
