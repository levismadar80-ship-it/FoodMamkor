"""
Module:   people_count_alert
Purpose:  Once a week, count how many different people have an email address or
          a phone number in the database, and email the admin from 8,000 on. At
          10,000 people the privacy security regulations of 2017 put a private
          database on a higher level of duties, and preparing takes weeks.
Touches:  Postgres (reads the email and phone columns, writes nothing), Resend via
          services/email.py (one email to ADMIN_EMAIL), Sentry via
          services/ops_alert.py (one tagged warning).
Does NOT: keep, log or send any address or number: only the total leaves this
          module. It is an estimate that leans high: one person who gave a
          phone in one place and an email in another is counted twice. People
          who share one address, or one phone with no email of their own, are
          counted once, and a person known only by a name is not counted, so the
          alert starts well before the threshold. Not run outside production.
Related:  app/startup.py `register_scheduler_jobs`;
          app/services/cloudinary_usage_alert.py (the same shape);
          app/utils/phone.py (one form for one number).
History:  MEH-4467 (creation; Sapir plans for thousands of businesses and asked
          not to find out about the threshold after passing it).
"""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import Column, MetaData, String, select
from sqlalchemy.orm import Session

from app.config import settings
from app.database import Base, SessionLocal
from app.market import MARKET
from app.services.job_heartbeat import cron_monitor_config, heartbeat
from app.services.ops_alert import report_ops_alert
from app.utils.phone import international_digits

log = logging.getLogger(__name__)

JOB_ID = "meh_4467_people_count_alert"
COUNT_CRON = "20 9 * * mon"
COUNT_TZ = MARKET.time_zone
#: Privacy Protection (Data Security) Regulations 2017: 10,000 people.
THRESHOLD = 10_000
WARN_FROM = 8_000
#: Contact columns their name does not give away: an email or a WhatsApp number.
OTHER_CONTACT_COLUMNS = frozenset({"producer_order_destinations.address"})


def contact_columns(metadata: MetaData) -> list[Column[Any]]:
    """Every text column that holds an email or a phone, by its name, so a table
    added later is counted without a change here. The test names every other
    column that sounds like a contact, so a new one is not missed quietly."""
    return [
        column
        for table in metadata.sorted_tables
        for column in table.columns
        if isinstance(column.type, String)
        and (
            column.name.endswith(("email", "phone"))
            or f"{table.name}.{column.name}" in OTHER_CONTACT_COLUMNS
        )
    ]


def _identity(value: str | None) -> str | None:
    """One form for one address or number, or None for an empty cell."""
    text = (value or "").strip().lower()
    if not text or "@" in text:
        return text or None
    return international_digits(text) or text


def count_people(db: Session, metadata: MetaData = Base.metadata) -> int:
    """People by email, plus the phones that never came with an email. Two
    emails are two people even with one phone between them (a family, a shop).
    Only `email` and `phone` of one row are taken as one person: any other
    column (a gift's recipient, a second number) may be someone else."""
    emails: set[str] = set()
    phones: set[str] = set()
    phones_with_email: set[str] = set()
    by_table: dict[str, list[Column[Any]]] = {}
    columns_to_read = contact_columns(metadata)
    if not columns_to_read:
        # The models were not loaded: zero people would be a false «all is well».
        raise LookupError("no email or phone column found")
    for column in columns_to_read:
        by_table.setdefault(column.table.name, []).append(column)
    for columns in by_table.values():
        for row in db.execute(select(*columns).distinct()):
            found = {
                column.name: identity
                for column, value in zip(columns, row, strict=True)
                if (identity := _identity(value))
            }
            for identity in found.values():
                (emails if "@" in identity else phones).add(identity)
            if "email" in found and "phone" in found:
                phones_with_email.add(found["phone"])
    return len(emails) + len(phones - phones_with_email)


def _email_admin(subject: str, text: str) -> None:
    from app.services.email import send_email

    if not settings.admin_email:
        log.warning("[PEOPLE-COUNT] ADMIN_EMAIL not set, no email")
        return
    send_email(settings.admin_email, subject, text, kind="admin_ops_alert")


def _warn_near_threshold(people: int) -> None:
    report_ops_alert(
        "people-count",
        "threshold",
        "People in the database near the 10,000 threshold",
        {"people": people, "threshold": THRESHOLD},
    )
    _email_admin(
        f"מהמקור - יש במאגר {people:,} אנשים",
        f"יש עכשיו במאגר של האתר בערך {people:,} אנשים שונים, לפי מייל וטלפון.\n"
        f"מ-{THRESHOLD:,} אנשים תקנות אבטחת המידע דורשות מהאתר יותר, "
        "ולכן כדאי להתחיל להתכונן.\n\n"
        "מה לעשות: לבקש מ-Claude לעבור על מפת החוקים של האתר, "
        "בחלק «מה נכנס כשגדלים».\n"
        f"המייל הזה נשלח פעם בשבוע, מ-{WARN_FROM:,} אנשים ומעלה.",
    )


def _report_failure(error: str) -> None:
    """To Sentry, or by email when Sentry did not take it (ops_alert.py)."""
    if report_ops_alert(
        "people-count",
        "count-failed",
        "The weekly count of people failed",
        {"error": error},
    ):
        return
    _email_admin(
        "מהמקור - הספירה השבועית של האנשים במאגר נכשלה",
        f"הספירה של השבוע לא הצליחה ({error}). היא תרוץ שוב בשבוע הבא.\n"
        "מה לעשות: לבקש מ-Claude לבדוק למה.",
    )


def check_people_count() -> int | None:
    """One count. Never raises: the scheduler thread must not die. Only the type
    of a failure is reported, because a database error can quote a row."""
    try:
        with SessionLocal() as db:
            people = count_people(db)
    except Exception as exc:  # noqa: BLE001 — a check reports, never raises
        log.warning("[PEOPLE-COUNT] count failed: %s", type(exc).__name__)
        _report_failure(type(exc).__name__)
        return None
    log.info("[PEOPLE-COUNT] %d people", people)
    if people >= WARN_FROM:
        _warn_near_threshold(people)
    return people


@heartbeat("people-count-weekly", cron_monitor_config(COUNT_CRON, timezone=COUNT_TZ))
def run_people_count_check() -> None:
    """The weekly job."""
    check_people_count()


def register_people_count_check(scheduler: Any) -> bool:
    """Add the weekly job, production only: staging holds no real people."""
    from apscheduler.triggers.cron import CronTrigger

    from app.services.outbound_guard import is_production

    if not is_production():
        return False
    scheduler.add_job(
        run_people_count_check,
        CronTrigger.from_crontab(COUNT_CRON, timezone=COUNT_TZ),
        id=JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3600,
    )
    log.info("[PEOPLE-COUNT] job registered (%s %s)", COUNT_CRON, COUNT_TZ)
    return True
