# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_unmarked_orders
Purpose:  What the business never marked after its time passed: a confirmed
          product order, a surprise bag kept for a customer, a group buy that
          reached its goal. The owner is reminded by email; two active days
          after that email it is counted as if it was handed over (Sapir,
          24/12/2026; bags and groups 25/12/2026).
Touches:  reads product_orders, product_order_events, rescue_orders,
          group_buys, email_outbox; writes one email_outbox row per business
          and run, and billable_events rows through billing_ledger.
Does NOT: move the order, the bag or the group: it stays open, and the business
          can still mark it. «No-show» or «cancel» takes the ledger row back
          (product_order_actions.py, rescue_writes.py, group_buy_no_show.py,
          routers/group_buys.py). Does NOT count what nobody was reminded of,
          what is from before the business started paying, or anything while
          pricing.UNMARKED_ORDERS_COUNT is False.
Related:  app/services/billing_month.py (runs this before the summaries) ·
          app/services/product_order_clock.py (the days, without Shabbat).
History:  MEH-3180 (2026-12-24).
"""

from __future__ import annotations

import logging
import uuid
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from functools import partial
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app import pricing
from app.config import settings
from app.models.billing import BusinessBilling
from app.models.email_outbox import EmailOutbox
from app.models.models import (
    GroupBuy,
    GroupBuyCommit,
    Producer,
    ProducerLocation,
    RescueOffer,
    RescueOrder,
)
from app.models.product_orders import ProductOrder, ProductOrderEvent
from app.models.utc_datetime import as_utc
from app.sentry import capture_background_exception
from app.services import billing_ledger, billing_month
from app.services.billing_notice import (
    _notice_day,  # noqa: PLC2701 — one way to write a date in the billing emails
)
from app.services.billing_track import approved_on, price_list_for
from app.services.email_outbox import enqueue_email
from app.services.group_buy_pickup_text import is_delivery_only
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
# A group with a pickup window is over when the window is. One without a window,
# or with delivery only, has no such moment on the site, so the business is
# asked two weeks after joining closed: time to hand the orders over first.
GROUP_DAYS_TO_HAND_OVER = 14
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


@dataclass(frozen=True)
class _Open:
    """One thing the business never marked."""

    kind: str  # the ledger's kind
    row: Any
    ended: datetime  # its time passed
    since: datetime  # open since: its time, or its last move after it
    count: Callable[[Session], bool]  # locks it, counts it; False = not now


def _open_orders(db: Session, producer: Any, since: datetime, now: datetime) -> Any:
    """The business's site orders whose time passed, still not marked."""
    ends = func.coalesce(ProductOrder.handover_end, ProductOrder.slot_end)
    orders: Any = (
        db.query(ProductOrder)
        .filter(
            ProductOrder.producer_id == producer.id,
            ProductOrder.status.in_(ACCEPTED_ORDER_STATUSES),
            ProductOrder.source != "owner",
            ends >= since,
            ends <= now,
        )
        .order_by(ends, ProductOrder.id)
    )
    for order in orders.all():
        if billing_ledger.is_settled(db, "product_order", order.id):
            continue
        # Sent on a day with no approved track: no commission, nothing to ask.
        if not approved_on(db, producer.id, israel_day(order.created_at)):
            continue
        # A no-show taken back opens the order again.
        moved = (
            db.query(func.max(ProductOrderEvent.created_at))
            .filter(ProductOrderEvent.order_id == order.id)
            .scalar()
        )
        ended = as_utc(agreed_end(order))
        yield _Open(
            "product_order",
            order,
            ended,
            max(ended, as_utc(moved)) if moved is not None else ended,
            partial(_count_order, order_id=order.id),
        )


def _open_bags(db: Session, producer: Any, since: datetime, now: datetime) -> Any:
    """Bags still kept for a customer after the pickup ended."""
    orders: Any = (
        db.query(RescueOrder)
        .join(RescueOffer, RescueOffer.id == RescueOrder.offer_id)
        .join(ProducerLocation, ProducerLocation.id == RescueOffer.producer_location_id)
        .filter(
            ProducerLocation.producer_id == producer.id,
            RescueOrder.status == "reserved",
            RescueOffer.pickup_end >= since,
            RescueOffer.pickup_end <= now,
        )
        .order_by(RescueOffer.pickup_end, RescueOrder.id)
    )
    for order in orders.all():
        if billing_ledger.is_settled(db, "rescue_bag", order.id):
            continue
        if not approved_on(db, producer.id, israel_day(order.created_at)):
            continue
        ended = as_utc(order.offer.pickup_end)
        yield _Open(
            "rescue_bag",
            order,
            ended,
            ended,
            partial(_count_bag, order_id=order.id),
        )


def group_ended(group: Any) -> datetime:
    """When the business should know what happened with the whole group."""
    if group.pickup_ends_at is not None and not is_delivery_only(
        group.pickup_note, group.delivery_note, group.fulfillment_note
    ):
        return as_utc(group.pickup_ends_at)
    return as_utc(group.deadline) + timedelta(days=GROUP_DAYS_TO_HAND_OVER)


def _waiting(db: Session, commits: Any) -> list[Any]:
    """The group's orders that are not counted and did not end in a no-show."""
    return [
        c
        for c in commits
        if c.no_show_at is None
        and not billing_ledger.is_settled(db, "group_buy_order", c.id)
    ]


def _open_groups(db: Session, producer: Any, since: datetime, now: datetime) -> Any:
    """Groups that reached the goal, not marked as handed over or cancelled."""
    groups = (
        db.query(GroupBuy)
        .filter(GroupBuy.producer_id == producer.id, GroupBuy.status == "funded")
        .all()
    )
    for group in sorted(groups, key=lambda g: (group_ended(g), str(g.id))):
        ended = group_ended(group)
        if not as_utc(since) <= ended <= as_utc(now):
            continue
        if any(
            approved_on(db, producer.id, israel_day(c.created_at))
            for c in _waiting(db, group.commits)
        ):
            yield _Open(
                "group_buy_order",
                group,
                ended,
                ended,
                partial(_count_group, group_id=group.id),
            )


def _open_all(db: Session, producer: Any, now: datetime) -> list[_Open]:
    charged_from = billing_month.billed_from(db, producer.id)
    if charged_from is None or not approved_on(db, producer.id, israel_day(now)):
        return []  # counted today, it would be in no monthly sum
    first = max(charged_from, israel_day(now) - timedelta(days=LOOKBACK_DAYS))
    since = datetime.combine(first, time.min, tzinfo=ISRAEL_TZ)
    return [
        *_open_orders(db, producer, since, now),
        *_open_bags(db, producer, since, now),
        *_open_groups(db, producer, since, now),
    ]


def _locked_row(db: Session, model: Any, row_id: Any) -> Any:
    """The row, or None while the owner may be marking it at this very moment."""
    return (
        db.query(model)
        .filter(model.id == row_id)
        .populate_existing()
        .with_for_update(skip_locked=True)
        .first()
    )


def _count_order(db: Session, order_id: Any) -> bool:
    order = _locked_row(db, ProductOrder, order_id)
    if order is None or order.status not in ACCEPTED_ORDER_STATUSES:
        return False
    billing_ledger.record_product_order_handed(db, order)
    return True


def _count_bag(db: Session, order_id: Any) -> bool:
    order = _locked_row(db, RescueOrder, order_id)
    if order is None or order.status != "reserved":
        return False
    billing_ledger.record_bag(db, order)
    return True


def _count_group(db: Session, group_id: Any) -> bool:
    group = _locked_row(db, GroupBuy, group_id)
    if group is None or group.status != "funded":
        return False
    commits = (
        db.query(GroupBuyCommit)
        .filter(GroupBuyCommit.group_buy_id == group.id)
        .populate_existing()
        .all()
    )
    billing_ledger.record_group_buy_fulfilled(db, group, commits)
    return True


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


def _reminder_of(item: _Open, reminders: list[Any]) -> Any:
    """The reminder that named it: the first one after it was open, since a
    reminder names everything open that no earlier one named."""
    named = (r for r in reminders if as_utc(r.created_at) >= item.since)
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


def _bags_text(count: int) -> str:
    return {1: "סל הפתעה אחד", 2: "שני סלי הפתעה"}.get(count, f"{count} סלי הפתעה")


def _product_orders_text(count: int) -> str:
    return {1: "הזמנת מוצרים אחת", 2: "שתי הזמנות מוצרים"}.get(
        count, f"{count} הזמנות מוצרים"
    )


def _open_lines(items: list[_Open]) -> list[str]:
    """What is waiting, by day; a group by its title."""
    orders = Counter(israel_day(i.ended) for i in items if i.kind == "product_order")
    bags: Counter[date] = Counter()
    for item in items:
        if item.kind == "rescue_bag":
            bags[israel_day(item.ended)] += int(item.row.qty or 1)
    lines = [
        f"- {_notice_day(day)}: {_product_orders_text(n)}"
        for day, n in sorted(orders.items())
    ]
    lines += [
        f"- {_notice_day(day)}: {_bags_text(n)}" for day, n in sorted(bags.items())
    ]
    lines += [
        f"- קבוצת הרכישה «{item.row.title}», ההצטרפות נסגרה ב-"
        f"{_notice_day(israel_day(item.row.deadline))}"
        for item in items
        if item.kind == "group_buy_order"
    ]
    return lines


def build_unmarked_email(
    business: str, items: list[_Open], mark_by: datetime, dispute_days: int
) -> tuple[str, str]:
    """(subject, body) when a bag or a group is waiting too.

    DRAFT: Sapir has not read this text, and pricing.SWITCH_ON_BLOCKERS keeps
    UNMARKED_ORDERS_COUNT off until it is approved."""
    kinds = {item.kind for item in items}
    dashboard = f"{settings.frontend_url}/he/producer/dashboard"
    local = as_utc(mark_by).astimezone(ISRAEL_TZ)
    how = []
    if "product_order" in kinds:
        how.append(
            f"הזמנות מוצרים: {dashboard}/orders\n"
            "- מסרתם או שלחתם את ההזמנה? לוחצים «נמסרה ללקוח»\n"
            "- הלקוח לא בא לאסוף? לוחצים «הלקוח לא הגיע»\n"
            "- ההזמנה לא יצאה לפועל מסיבה אחרת? לוחצים «לבטל את ההזמנה»\n"
        )
    if "rescue_bag" in kinds:
        how.append(
            f"סלי הפתעה: {dashboard}/rescue\n"
            "- הלקוח אסף את הסל? לוחצים «אשר מסירה»\n"
            "- הלקוח לא בא לאסוף? לוחצים «לא הגיע»\n"
        )
    if "group_buy_order" in kinds:
        how.append(
            f"קבוצות רכישה: {dashboard}/group-buys\n"
            "- מסרתם את ההזמנות של הקבוצה? לוחצים «סימון שנמסר»\n"
            "- לקוח אחד לא בא לאסוף? לוחצים «לא הגיע» ליד ההזמנה שלו\n"
            "- הקבוצה לא יצאה לפועל? לוחצים «ביטול הקבוצה»\n"
        )
    listed = "\n".join(_open_lines(items))
    body = (
        f"שלום {business},\n\n"
        f"עוד לא עדכנתם מה קרה עם:\n{listed}\n\n"
        "איך מעדכנים:\n\n" + "\n".join(how) + "\n"
        "אין עמלה על מה שבוטל או שהלקוח לא בא לאסוף.\n\n"
        f"מה שלא יעודכן עד {_notice_day(local.date())} בשעה {local:%H:%M} "
        "ייחשב כאילו נמסר ללקוח, וייכלל בחישוב העמלה של החודש.\n\n"
        "אחרי המועד הזה אפשר עדיין לתקן באותם כפתורים, עד שהסיכום החודשי נסגר: "
        f"{dispute_days} ימים אחרי שהוא נשלח אליכם.\n\n"
        "צוות מהמקור"
    )
    return "מהמקור: יש הזמנות שמחכות לעדכון", body


def _email_of(
    business: str, items: list[_Open], mark_by: datetime, dispute_days: int
) -> tuple[str, str]:
    if any(item.kind != "product_order" for item in items):
        return build_unmarked_email(business, items, mark_by, dispute_days)
    days = Counter(israel_day(item.ended) for item in items)
    return build_unmarked_orders_email(business, days, mark_by, dispute_days)


def _follow_up(db: Session, producer: Any, now: datetime) -> tuple[int, int]:
    """(reminders queued, things counted) for one business. A group counts as
    one, whatever the number of its orders."""
    items = _open_all(db, producer, now)
    if not items:
        return 0, 0
    reminders = _reminders(db, producer.id, now)
    unnamed, counted = [], 0
    for item in items:
        reminder = _reminder_of(item, reminders)
        if reminder is None:
            unnamed.append(item)
        elif reminder.outcome == "sent" and now >= active_deadline(
            max(as_utc(reminder.created_at), as_utc(reminder.sent_at)), HOURS_TO_MARK
        ):
            counted += item.count(db)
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
    # Only what nobody was told about: the others keep the date they got.
    prices = price_list_for(db, producer.id, israel_day(now))
    subject, body = _email_of(
        str(producer.name),
        unnamed,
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
