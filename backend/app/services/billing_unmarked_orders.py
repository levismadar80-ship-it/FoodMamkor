# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_unmarked_orders
Purpose:  A confirmed product order whose time passed and that the business
          never marked. The owner is reminded by email; two active days after
          that email the order is counted as handed (Sapir, 24/12/2026).
Touches:  reads product_orders, product_order_events, email_outbox; writes one
          email_outbox row per business and run, and billable_events rows
          through billing_ledger.
Does NOT: move the order: it stays open, and the business can still mark it.
          «No-show» or «cancel» takes the ledger row back
          (product_order_actions.py). Does NOT count an order nobody was
          reminded of, one from before the business started paying, or anything
          while pricing.UNMARKED_ORDERS_COUNT is False.
Related:  app/services/billing_month.py (runs this before the summaries) ·
          app/services/product_order_clock.py (the days, without Shabbat).
History:  MEH-3180 (2026-12-24).
"""

from __future__ import annotations

import logging
import uuid
from collections import Counter
from datetime import date, datetime, time, timedelta
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app import pricing
from app.config import settings
from app.models.billing import BusinessBilling
from app.models.email_outbox import EmailOutbox
from app.models.models import Producer
from app.models.product_orders import ProductOrder, ProductOrderEvent
from app.models.utc_datetime import as_utc
from app.sentry import capture_background_exception
from app.services import billing_ledger, billing_month
from app.services.billing_notice import (
    _notice_day,  # noqa: PLC2701 — one way to write a date in the billing emails
)
from app.services.billing_track import approved_on, price_list_for
from app.services.email_outbox import enqueue_email
from app.services.product_daily_stock import israel_day
from app.services.product_order_actions import ACCEPTED_ORDER_STATUSES
from app.services.product_order_clock import active_deadline
from app.services.product_order_handover import agreed_end
from app.services.weekly_owner_summary import (
    _owner,  # noqa: PLC2701 — the verified, unblocked owner, one definition
)
from app.utils.clock import ISRAEL_TZ, utc_now

logger = logging.getLogger(__name__)

KIND = "billing_unmarked_orders"
HOURS_TO_MARK = 48
# How far back an open order is looked at. Under the 30 days a finished
# email_outbox row lives, since that row is the proof of the reminder.
LOOKBACK_DAYS = 21
# The row's id is made from the business and the day, so the primary key keeps
# it to one email a day. DO NOT change: every open order would be told again.
_ROW_NAMESPACE = uuid.UUID("0b6f2f0e-7a53-4c0e-9a55-3f1d5d1c8a42")


def _row_id(producer_id: Any, day: date) -> uuid.UUID:
    return uuid.uuid5(_ROW_NAMESPACE, f"{producer_id}:{day.isoformat()}")


def order_names(db: Session, order_ids: list[Any]) -> dict[Any, str]:
    """Order id → what a summary calls it. An order has no title: its day tells
    the business which one it was, also when it was counted two days after its
    reminder."""
    orders = db.query(ProductOrder).filter(ProductOrder.id.in_(order_ids))
    return {
        o.id: "הזמנת מוצרים ל-"
        + _notice_day(as_utc(agreed_end(o)).astimezone(ISRAEL_TZ).date())
        for o in orders
    }


def _open_orders(db: Session, producer: Any, now: datetime) -> list[Any]:
    """The business's site orders whose time passed, still not marked."""
    charged_from = billing_month.billed_from(db, producer.id)
    if charged_from is None or not approved_on(db, producer.id, israel_day(now)):
        return []  # counted today, it would be in no monthly sum
    first = max(charged_from, israel_day(now) - timedelta(days=LOOKBACK_DAYS))
    since = datetime.combine(first, time.min, tzinfo=ISRAEL_TZ)
    ends = func.coalesce(ProductOrder.handover_end, ProductOrder.slot_end)
    return (
        db.query(ProductOrder)
        .filter(
            ProductOrder.producer_id == producer.id,
            ProductOrder.status.in_(ACCEPTED_ORDER_STATUSES),
            ProductOrder.source != "owner",
            ends >= since,
            ends <= now,
        )
        .order_by(ends, ProductOrder.id)
        .all()
    )


def _reminders(db: Session, producer_id: Any, now: datetime) -> list[Any]:
    """The reminders this business was owed in the window, oldest first."""
    today = israel_day(now)
    ids = [
        _row_id(producer_id, today - timedelta(days=n))
        for n in range(LOOKBACK_DAYS + 1)
    ]
    return (
        db.query(EmailOutbox)
        .filter(EmailOutbox.id.in_(ids))
        .order_by(EmailOutbox.created_at)
        .all()
    )


def _reminder_of(db: Session, order: Any, reminders: list[Any]) -> Any:
    """The reminder that named this order: the first one after its time and
    after its last move (a no-show taken back opens it again), since a reminder
    names every open order that no earlier one named."""
    moved = (
        db.query(func.max(ProductOrderEvent.created_at))
        .filter(ProductOrderEvent.order_id == order.id)
        .scalar()
    )
    open_since = as_utc(agreed_end(order))
    if moved is not None:
        open_since = max(open_since, as_utc(moved))
    named = (r for r in reminders if as_utc(r.created_at) >= open_since)
    # One that did not leave tells nobody anything: the next run writes again.
    return next((r for r in named if r.outcome in ("pending", "sent")), None)


def _orders_text(count: int) -> str:
    return {1: "הזמנה אחת", 2: "שתי הזמנות"}.get(count, f"{count} הזמנות")


def build_unmarked_orders_email(
    business: str, days: Counter[date], mark_by: datetime, dispute_days: int
) -> tuple[str, str]:
    """(subject, body). `days`: how many open orders each day has."""
    total = sum(days.values())
    one = total == 1
    local = as_utc(mark_by).astimezone(ISRAEL_TZ)
    until = f"{_notice_day(local.date())} בשעה {local:%H:%M}"
    if one:
        opening = f"עוד לא עדכנתם מה קרה עם ההזמנה שנקבעה ל-{_notice_day(min(days))}."
        counted = f"בלי עדכון עד {until}, ההזמנה תיספר כהזמנה שנמסרה ותיכלל"
    else:
        rows = "\n".join(
            f"- {_notice_day(day)}: {_orders_text(count)}"
            for day, count in sorted(days.items())
        )
        opening = (
            f"עוד לא עדכנתם מה קרה עם {_orders_text(total)}, לפי היום שנקבע:\n{rows}"
        )
        counted = f"הזמנה שלא תעודכן עד {until} תיספר כהזמנה שנמסרה ותיכלל"
    body = (
        f"שלום {business},\n\n"
        f"{opening}\n\n"
        f"לעדכון ההזמנות: {settings.frontend_url}/he/producer/dashboard/orders\n\n"
        "איך מעדכנים (כל הזמנה בנפרד):\n"
        "- מסרתם או שלחתם את ההזמנה? לוחצים «נמסרה ללקוח»\n"
        "- הלקוח לא בא לאסוף? לוחצים «הלקוח לא הגיע»\n"
        "- ההזמנה לא יצאה לפועל מסיבה אחרת? לוחצים «לבטל את ההזמנה»\n"
        "על הזמנה שבוטלה או שהלקוח לא הגיע אליה אין עמלה.\n\n"
        f"{counted} בחישוב העמלה של החודש.\n\n"
        "אחרי המועד הזה אפשר עדיין לתקן באותם כפתורים, עד שהסיכום החודשי נסגר: "
        f"{dispute_days} ימים אחרי שהוא נשלח אליכם.\n\n"
        "צוות מהמקור"
    )
    waiting = "מחכה" if one else "מחכות"
    return f"מהמקור: {_orders_text(total)} {waiting} לעדכון", body


def _follow_up(db: Session, producer: Any, now: datetime) -> tuple[int, int]:
    """(reminders queued, orders counted) for one business."""
    orders = [
        order
        for order in _open_orders(db, producer, now)
        if not billing_ledger.product_order_is_settled(db, order.id)
        # Sent on a day with no approved track: no commission, nothing to ask.
        and approved_on(db, producer.id, israel_day(order.created_at))
    ]
    if not orders:
        return 0, 0
    reminders = _reminders(db, producer.id, now)
    unnamed, counted = [], 0
    for order in orders:
        reminder = _reminder_of(db, order, reminders)
        if reminder is None:
            unnamed.append(order)
        elif reminder.outcome == "sent" and now >= active_deadline(
            max(as_utc(reminder.created_at), as_utc(reminder.sent_at)), HOURS_TO_MARK
        ):
            # Locked: the owner may be marking it at this very moment.
            locked: Any = (
                db.query(ProductOrder)
                .filter(ProductOrder.id == order.id)
                .populate_existing()
                .with_for_update(skip_locked=True)
                .first()
            )
            if locked is None or locked.status not in ACCEPTED_ORDER_STATUSES:
                continue
            billing_ledger.record_product_order_handed(db, locked)
            counted += 1
    # One still waiting to leave may yet fail, and a later one would then pass
    # for the reminder of orders it does not name. Its end comes first.
    if not unnamed or any(r.outcome == "pending" for r in reminders):
        return 0, counted
    row_id = _row_id(producer.id, israel_day(now))
    if db.query(EmailOutbox.id).filter_by(id=row_id).first() is not None:
        return 0, counted  # told today already; tomorrow's names the rest
    owner = _owner(db, producer.id)
    if owner is None or owner.is_test:
        logger.error("[BILLING-UNMARKED] no owner email for a reminder")
        return 0, counted
    # Only the ones nobody was told about: the others keep the date they got.
    days = Counter(israel_day(agreed_end(o)) for o in unnamed)
    prices = price_list_for(db, producer.id, israel_day(now))
    subject, body = build_unmarked_orders_email(
        str(producer.name),
        days,
        active_deadline(now, HOURS_TO_MARK),
        prices.dispute_days,
    )
    enqueue_email(
        db,
        KIND,
        str(owner.email),
        subject,
        body,
        # Always False here: a test owner and a test business are refused above.
        test_cause=bool(owner.is_test or producer.is_test),
        row_id=row_id,
    )
    # The moment the orders were read, so one that ended since is not taken for
    # an order this email named.
    db.flush()
    db.query(EmailOutbox).filter_by(id=row_id).update({"created_at": now})
    return 1, counted


def follow_up_unmarked_orders(db: Session) -> tuple[int, int]:
    """Remind, then count. Safe to run twice: one reminder a day, one ledger
    row an order. Only a business that is charged is written to."""
    if not pricing.UNMARKED_ORDERS_COUNT:
        return 0, 0
    now = utc_now()
    producers = (
        db.query(Producer)
        .join(BusinessBilling, BusinessBilling.producer_id == Producer.id)
        .filter(
            BusinessBilling.state.in_(billing_month.BILLED_STATES),
            Producer.is_test.is_(False),
        )
        .order_by(Producer.id)
        .all()
    )
    reminded = counted = 0
    for producer in producers:
        try:
            told, added = _follow_up(db, producer, now)
            db.commit()
            reminded, counted = reminded + told, counted + added
        except Exception as exc:  # noqa: BLE001 — isolate one business
            db.rollback()
            capture_background_exception(exc, task="billing_unmarked_orders")
    return reminded, counted
