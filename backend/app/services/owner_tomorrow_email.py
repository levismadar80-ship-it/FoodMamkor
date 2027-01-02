# guard-ok: backend/pyproject.toml is edit-denied for this session; Sapir adds this file to [tool.mypy].files (MEH-3962 PR body). It passes mypy --strict.
"""
Module:   owner_tomorrow_email
Purpose:  MEH-3962 — the evening before, each business with orders for
          tomorrow gets one email «מחר אצלכם»: every accepted order with its
          hour, first name and items, the sum, what is still owed, how many
          still wait for an answer, and a link to tomorrow's day sheet.
          After Cake it's reminder to the baker.
Touches:  reads product_orders (+ items), producers, users; queues one email
          per owner through services/email_outbox.enqueue_email (Resend,
          durable). No column is written.
Does NOT: write inside Shabbat or a festival, but for the second of two rest
          days that touch (hebrew_calendar.evening_hour, MEH-4467).
          Does NOT message the buyer (product_order_outbox.py owes her the
          day-before WhatsApp). Does NOT send WhatsApp to the owner: a summary is email
          only (.claude/rules/notifications.md). Does NOT hold the schedule
          (app/startup.py, job_heartbeat.OWNER_TOMORROW_CRON).
Related:  services/admin_digest.py:128 (the advisory-lock shape),
          services/product_order_outbox.py:399 (_hours_text, the same hours),
          frontend/app/[locale]/producer/dashboard/orders/day (the day sheet)
History:  MEH-3962 (creation, 09/12/2026); MEH-4467 (a logged deposit comes
          off what is still owed)

Once a day: the run holds an advisory lock while it queues, and skips when an
email of this kind was already queued since midnight Israel, so a second
replica or a rerun sends nothing twice. A run that found no orders queues
nothing, so a rerun of it is harmless too.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from collections.abc import Mapping
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.market import MARKET  # MEH-4444: the currency sign is the market's
from app.models.models import Producer
from app.models.product_orders import (
    PRODUCT_ORDER_ACCEPTED_STATUSES,
    PRODUCT_ORDER_WAITING_STATUSES,
    ProductOrder,
)
from app.services.product_order_gift import for_recipient  # MEH-4876
from app.services.business_owner import verified_owner
from app.services.email_outbox import enqueue_email
from app.services.hebrew_calendar import is_evening_hour
from app.services.product_order_copy import _no_links, order_item_text
from app.services.product_order_facts import (
    _day,  # noqa: PLC2701 — «יום שישי 11.12», as the buyer's email writes it
    _hours_text,  # noqa: PLC2701 — the same hours the buyer's email shows
)
from app.services.product_order_handover import agreed_start
from app.services.product_order_paid import is_owed
from app.services.product_order_payments import left_agorot, paid_by_order
from app.services.product_order_paid import to_pay_agorot
from app.services.rescue_reminders import (
    _already_ran,  # noqa: PLC2701 — one run per kind per Israel day, one owner
)
from app.services.producer_listing import is_business
from app.utils.clock import ISRAEL_TZ, utc_now
from app.utils.money import shekels_text
from app.models.utc_datetime import as_utc

logger = logging.getLogger(__name__)

KIND = "owner_orders_tomorrow"
LISTED = PRODUCT_ORDER_ACCEPTED_STATUSES
WAITING = PRODUCT_ORDER_WAITING_STATUSES

SUBJECT_ONE = "מחר אצלכם: הזמנה אחת"
SUBJECT_MANY = "מחר אצלכם: {count} הזמנות"
SUBJECT_WAITING_ONE = "מחר: הזמנה אחת מחכה לאישור שלכם"
SUBJECT_WAITING = "מחר: {count} הזמנות מחכות לאישור שלכם"
GREETING = "שלום {business},"
INTRO = "אלה ההזמנות שאישרתם ל{day}:"
LINE = "{hours} · {name} · {items}"
TOTAL = "סכום ההזמנות: {total} " + MARKET.currency_symbol
OWED = "עוד לא שולם: {owed} " + MARKET.currency_symbol
WAITING_ONE = "הזמנה אחת למחר עוד מחכה לאישור שלכם."
WAITING_MANY = "{count} הזמנות למחר עוד מחכות לאישור שלכם."
LINK = "להזמנות ולרשימת ההכנה: {link}"
SIGN = "צוות מהמקור"


def _many(count: int) -> str:
    """«שתי הזמנות», from three on the digits."""
    return "שתי" if count == 2 else str(count)


def _israel_midnight_utc(day: date) -> datetime:
    local = datetime.combine(day, time(0), ISRAEL_TZ)
    return local.astimezone(timezone.utc)


def _buyer_first_name(order: ProductOrder) -> str:
    name = _no_links(str(order.customer_name or "")).strip()
    return name.split()[0] if name else "—"


def _order_items_text(order: ProductOrder) -> str:
    return (
        ", ".join(order_item_text(i, with_note=True) for i in order.items)
        or "בקשה אישית"
    )


def build_tomorrow_email(
    business: str,
    day: date,
    listed: list[ProductOrder],
    waiting: int,
    paid: Mapping[str, int],
) -> tuple[str, str]:
    """(subject, body) for one business's tomorrow. `paid`: what was already
    logged on each order (product_order_payments.paid_by_order)."""
    if listed:
        count = len(listed)
        subject = SUBJECT_ONE if count == 1 else SUBJECT_MANY.format(count=_many(count))
    else:
        subject = (
            SUBJECT_WAITING_ONE
            if waiting == 1
            else SUBJECT_WAITING.format(count=_many(waiting))
        )
    lines = [GREETING.format(business=_no_links(business))]
    if listed:
        ordered = sorted(listed, key=agreed_start)
        lines += ["", INTRO.format(day=_day(ordered[0].slot_start))]
        for order in ordered:
            lines.append(
                LINE.format(
                    hours=_hours_text(order),
                    name=_buyer_first_name(order) + for_recipient(order, _no_links),
                    items=_order_items_text(order),
                )
            )
        total = sum(to_pay_agorot(o) for o in listed)
        lines += ["", TOTAL.format(total=shekels_text(total))]
        # A logged deposit is not owed any more (MEH-4467).
        owed = sum(left_agorot(o, paid.get(str(o.id), 0)) for o in listed if is_owed(o))
        if owed:
            lines.append(OWED.format(owed=shekels_text(owed)))
    if waiting:
        lines += [
            "",
            WAITING_ONE if waiting == 1 else WAITING_MANY.format(count=_many(waiting)),
        ]
    link = (
        f"{settings.frontend_url}/he/producer/dashboard/orders/day?d={day.isoformat()}"
    )
    lines += ["", LINK.format(link=link), "", SIGN]
    return subject, "\n".join(lines)


# The hour of a working day; the eve of a rest day and the day itself have
# their own (hebrew_calendar.evening_hour).
SEND_HOUR = 18


def due(local: datetime) -> bool:
    """True at the send hour of that day on the Israel clock."""
    return is_evening_hour(local, SEND_HOUR)


def send_tomorrow_emails(db: Session, now: datetime | None = None) -> int:
    """Queue tomorrow's email for every business that has orders then.
    Returns how many were queued."""
    at = now or utc_now()
    local = as_utc(at).astimezone(ISRAEL_TZ)
    if not due(local):
        return 0
    today = local.date()
    tomorrow = today + timedelta(days=1)
    # Waits for a second replica's run, then sees the day is done.
    if _already_ran(db, KIND, today):
        db.rollback()
        logger.info("[OWNER-TOMORROW] already queued today — skipped")
        return 0
    orders = (
        db.query(ProductOrder)
        .join(Producer, Producer.id == ProductOrder.producer_id)
        .options(joinedload(ProductOrder.producer))
        .filter(
            is_business(),
            ProductOrder.status.in_(LISTED + WAITING),
            ProductOrder.slot_start >= _israel_midnight_utc(tomorrow),
            ProductOrder.slot_start
            < _israel_midnight_utc(tomorrow + timedelta(days=1)),
        )
        .all()
    )
    by_business: dict[object, list[ProductOrder]] = defaultdict(list)
    for order in orders:
        by_business[order.producer_id].append(order)
    paid = paid_by_order(db, (o.id for o in orders))
    queued = 0
    for producer_id, rows in by_business.items():
        owner = verified_owner(db, producer_id)
        if owner is None:
            continue
        listed = [o for o in rows if o.status in LISTED]
        waiting = len(rows) - len(listed)
        subject, body = build_tomorrow_email(
            str(rows[0].producer.name), tomorrow, listed, waiting, paid
        )
        enqueue_email(
            db,
            KIND,
            str(owner.email),
            subject,
            body,
            test_cause=bool(owner.is_test),
        )
        queued += 1
    db.commit()
    logger.info("[OWNER-TOMORROW] queued %d email(s) for %s", queued, tomorrow)
    return queued
