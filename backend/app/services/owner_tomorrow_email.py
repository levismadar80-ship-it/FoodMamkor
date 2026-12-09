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
Does NOT: message the buyer (product_order_outbox.py owes her the day-before
          WhatsApp). Does NOT send WhatsApp to the owner: a summary is email
          only (.claude/rules/notifications.md). Does NOT hold the schedule
          (app/startup.py, job_heartbeat.OWNER_TOMORROW_CRON).
Related:  services/admin_digest.py:128 (the advisory-lock shape),
          services/product_order_outbox.py:399 (_hours_text, the same hours),
          frontend/app/[locale]/producer/dashboard/orders/day (the day sheet)
History:  MEH-3962 (creation, 09/12/2026)

Once a day: the run holds an advisory lock while it queues, and skips when an
email of this kind was already queued since midnight Israel, so a second
replica or a rerun sends nothing twice. A run that found no orders queues
nothing, so a rerun of it is harmless too.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.models.models import Producer, User
from app.models.product_orders import ProductOrder
from app.services.email_outbox import enqueue_email
from app.services.product_order_outbox import (
    _hours_text,  # noqa: PLC2701 — the same hours the buyer's email shows
    _no_links,  # noqa: PLC2701
    _to_pay,  # noqa: PLC2701
)
from app.services.product_order_paid import is_owed
from app.services.producer_listing import is_business
from app.utils.clock import ISRAEL_TZ, utc_now
from app.utils.money import shekels_text

logger = logging.getLogger(__name__)

KIND = "owner_orders_tomorrow"
_LOCK_KEY = 3962
LISTED = ("confirmed", "ready")
WAITING = ("pending", "change_proposed")
_DAYS = ("שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת", "ראשון")

SUBJECT_ONE = "מחר אצלכם: הזמנה אחת"
SUBJECT_MANY = "מחר אצלכם: {count} הזמנות"
SUBJECT_WAITING_ONE = "מחר: הזמנה אחת מחכה לאישור שלכם"
SUBJECT_WAITING = "מחר: {count} הזמנות מחכות לאישור שלכם"
GREETING = "שלום {business},"
INTRO = "אלה ההזמנות שאישרתם ל{day}:"
LINE = "{hours} · {name} · {items}"
TOTAL = "סכום ההזמנות: {total} ₪"
OWED = "מתוכם עוד לא שולמו: {owed} ₪"
WAITING_ONE = "הזמנה אחת למחר עוד מחכה לאישור שלכם."
WAITING_MANY = "{count} הזמנות למחר עוד מחכות לאישור שלכם."
LINK = "כל ההזמנות של מחר ורשימת ההכנה: {link}"
SIGN = "צוות מהמקור"


def _israel_midnight_utc(day: date) -> datetime:
    local = datetime.combine(day, time(0), ISRAEL_TZ)
    return local.astimezone(timezone.utc).replace(tzinfo=None)


def _first_name(order: ProductOrder) -> str:
    name = _no_links(str(order.customer_name or "")).strip()
    return name.split()[0] if name else "—"


def _items(order: ProductOrder) -> str:
    # «2 × חלה», as the order card writes it (a number before a singular
    # noun reads wrong in Hebrew).
    parts = [f"{int(i.qty)} × {_no_links(str(i.name))}" for i in order.items]
    return ", ".join(parts) if parts else "בקשה אישית"


def _day(day: date) -> str:
    return f"יום {_DAYS[day.weekday()]} {day.day}.{day.month}"


def build_email(
    business: str, day: date, listed: list[ProductOrder], waiting: int
) -> tuple[str, str]:
    """(subject, body) for one business's tomorrow."""
    if listed:
        count = len(listed)
        subject = SUBJECT_ONE if count == 1 else SUBJECT_MANY.format(count=count)
    else:
        subject = (
            SUBJECT_WAITING_ONE
            if waiting == 1
            else SUBJECT_WAITING.format(count=waiting)
        )
    lines = [GREETING.format(business=_no_links(business))]
    if listed:
        lines += ["", INTRO.format(day=_day(day))]
        for order in sorted(listed, key=lambda o: o.handover_start or o.slot_start):
            lines.append(
                LINE.format(
                    hours=_hours_text(order),
                    name=_first_name(order),
                    items=_items(order),
                )
            )
        lines += ["", TOTAL.format(total=shekels_text(sum(_to_pay(o) for o in listed)))]
        owed = sum(_to_pay(o) for o in listed if is_owed(o))
        if owed:
            lines.append(OWED.format(owed=shekels_text(owed)))
    if waiting:
        lines += [
            "",
            WAITING_ONE if waiting == 1 else WAITING_MANY.format(count=waiting),
        ]
    link = (
        f"{settings.frontend_url}/he/producer/dashboard/orders/day?d={day.isoformat()}"
    )
    lines += ["", LINK.format(link=link), "", SIGN]
    return subject, "\n".join(lines)


# The hour of each Israel weekday (Monday = 0) the email goes out: Friday
# before Shabbat, Saturday after it, so none is sent on Shabbat.
SEND_HOUR = {0: 18, 1: 18, 2: 18, 3: 18, 4: 12, 5: 21, 6: 18}


def due(local: datetime) -> bool:
    """True at the send hour of that weekday on the Israel clock."""
    return local.hour == SEND_HOUR[local.weekday()]


def _already_ran(db: Session, today: date) -> bool:
    return (
        db.query(EmailOutbox.id)
        .filter(
            EmailOutbox.kind == KIND,
            EmailOutbox.created_at >= _israel_midnight_utc(today),
        )
        .first()
        is not None
    )


def send_tomorrow_emails(db: Session, now: datetime | None = None) -> int:
    """Queue tomorrow's email for every business that has orders then.
    Returns how many were queued."""
    at = now or utc_now()
    local = at.replace(tzinfo=timezone.utc).astimezone(ISRAEL_TZ)
    if not due(local):
        return 0
    today = local.date()
    tomorrow = today + timedelta(days=1)
    if not db.execute(
        text("SELECT pg_try_advisory_xact_lock(:k)"), {"k": _LOCK_KEY}
    ).scalar():
        db.rollback()
        logger.info("[OWNER-TOMORROW] another process is sending — skipped")
        return 0
    if _already_ran(db, today):
        db.rollback()
        logger.info("[OWNER-TOMORROW] already queued today — skipped")
        return 0
    orders = (
        db.query(ProductOrder)
        .join(Producer, Producer.id == ProductOrder.producer_id)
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
    queued = 0
    for producer_id, rows in by_business.items():
        owner = (
            db.query(User)
            .filter(User.producer_id == producer_id, User.email.isnot(None))
            .order_by(User.created_at)
            .first()
        )
        if owner is None:
            continue
        listed = [o for o in rows if o.status in LISTED]
        waiting = len(rows) - len(listed)
        subject, body = build_email(
            str(rows[0].producer.name), tomorrow, listed, waiting
        )
        enqueue_email(db, KIND, str(owner.email), subject, body)
        queued += 1
    db.commit()
    logger.info("[OWNER-TOMORROW] queued %d email(s) for %s", queued, tomorrow)
    return queued
