# guard-ok: backend/pyproject.toml is edit-denied for this session; Sapir adds this file to [tool.mypy].files (MEH-4406 PR body).
"""
Module:   document_expiry_email
Purpose:  MEH-4406 — the owner hears from the site, by itself, that her
          business licence or kashrut certificate is about to run out: one
          email 30 days before the date on file and one 7 days before, with a
          link to the card where she uploads the new document.
Touches:  reads producers and users; queues emails through
          services/email_outbox.enqueue_email (Resend, durable). No column is
          written.
Does NOT: send WhatsApp (a reminder is email only, .claude/rules/
          notifications.md; the admin-triggered WhatsApp stays in
          routers/admin_kashrut.py). Does NOT drop a badge: the «מאומת» and
          kashrut badges already lapse on their own date
          (services/verification_status.py, services/kashrut_status.py).
          Does NOT hold the schedule (app/startup.py).
Related:  services/owner_tomorrow_email.py (the once-a-day shape),
          services/admin_producer_reads.py:277 (the admin's licence list)
History:  MEH-4406 (creation, 14/12/2026: Sapir, «כל דבר שאני צריכה לזכור או
          לעשות ידנית זה לא טוב»); MEH-4406 review: festivals, catch-up after
          a rest day, only a badge that is on the page, one row never stops
          the run.

Once a day: the run holds an advisory lock and skips when an email of this
kind was already queued since midnight Israel. A document is due on the day
30 or 7 days before its date; when that day is Shabbat or a festival, the next
sending day covers it (previous_sending_day), so no column is needed to
remember a sent reminder. A sending day the job missed altogether (a deploy
at 09:00, a server down) is covered by the next run: the newest queued email
of this kind marks the last run that sent, and nothing older than
MAX_GAP_DAYS goes out late (catch_up_since). The job heartbeat
(job_heartbeat.DOCUMENT_EXPIRY_CRON) still reports the missed day.

An account notice, not a reminder she can stop (owner_email_prefs: «account
notices … cannot be stopped»): it is about a badge on her own page, and
stopping it would let the badge drop without a word. It still keeps the
owner gate's rest days (hebrew_calendar.is_rest_day).
"""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.models.models import Producer
from app.models.utc_datetime import as_utc
from app.sentry import capture_background_exception
from app.services.email_outbox import enqueue_email
from app.services.hebrew_calendar import is_rest_day
from app.services.job_heartbeat import (
    DOCUMENT_EXPIRY_CRON,
    DOCUMENT_EXPIRY_TZ,
    cron_monitor_config,
    heartbeat,
)
from app.services.producer_listing import is_business
from app.services.rescue_reminders import (
    _already_ran,  # noqa: PLC2701 — one run per kind per Israel day
)
from app.services.weekly_owner_summary import (
    _owner,  # noqa: PLC2701 — the verified, unblocked owner, one definition
)
from app.utils.clock import ISRAEL_TZ, utc_now

logger = logging.getLogger(__name__)

KIND = "owner_document_expiry"
DAYS_BEFORE = (30, 7)

# The run is due at this Israel hour on any day that is not Shabbat or a
# festival (hebrew_calendar.is_rest_day, the gate owner_email_prefs uses).
SEND_HOUR = 9
# A rest day sends nothing, so the next sending day also covers the days
# since the last one; no festival run is longer than this.
MAX_GAP_DAYS = 7

DOCS = {
    "license": {
        "name": "רישיון העסק",
        "badge": "התג «מאומת»",
        "new": "הרישיון החדש",
        "anchor": "license",
    },
    "kashrut": {
        "name": "תעודת הכשרות",
        "badge": "תג הכשרות",
        "new": "התעודה החדשה",
        "anchor": "kashrut",
    },
}
SUBJECT = "{doc} של {business} בתוקף עד {date}"
BODY = (
    "שלום {business},\n\n"
    "לפי מה שרשום אצלנו, {doc} בתוקף עד {date}.\n"
    "אחרי התאריך הזה, {badge} יורד מהחנות שלכם מעצמו. "
    "כדי שיישאר, צריך להעלות את {new}.\n\n"
    "להעלאת {new}:\n{link}\n\n"
    "צוות מהמקור"
)


def _expiry_date_text(day: date) -> str:
    return f"{day:%d.%m.%Y}"


def build_expiry_email(kind: str, business: str, expires: date) -> tuple[str, str]:
    """(subject, body) for one document of one business."""
    doc = DOCS[kind]
    link = f"{settings.frontend_url}/he/producer/dashboard/edit#{doc['anchor']}"
    subject = SUBJECT.format(
        doc=doc["name"], business=business, date=_expiry_date_text(expires)
    )
    body = BODY.format(
        business=business,
        doc=doc["name"],
        date=_expiry_date_text(expires),
        badge=doc["badge"],
        new=doc["new"],
        link=link,
    )
    return subject, body


def _kashrut_day(value: datetime | None) -> date | None:
    """The Israel date of a kashrut expiry (stored as naive UTC)."""
    if value is None:
        return None
    return as_utc(value).astimezone(ISRAEL_TZ).date()


def previous_sending_day(today: date) -> date:
    """The last day before today on which the run sends (not a rest day)."""
    day = today - timedelta(days=1)
    for _ in range(MAX_GAP_DAYS):
        if not is_rest_day(day):
            return day
        day -= timedelta(days=1)
    return day


def catch_up_since(db: Session, today: date, kind: str = KIND) -> date:
    """MEH-4406 review: the day after which today's run covers reminders.
    Usually the previous sending day; earlier when the job missed sending days
    since its last email of this kind (one queued on day D covered up to D),
    but never more than MAX_GAP_DAYS back. Outbox rows live 30 days
    (retention_purge), longer than that window."""
    usual = previous_sending_day(today)
    floor = today - timedelta(days=MAX_GAP_DAYS)
    newest = (
        db.query(func.max(EmailOutbox.created_at))
        .filter(EmailOutbox.kind == kind)
        .scalar()
    )
    last = floor if newest is None else max(floor, _kashrut_day(newest) or floor)
    return min(usual, last)


def _covered(expires: date | None, today: date, since: date) -> bool:
    """MEH-4406 (review): a reminder whose day N-before fell on a rest day
    goes out on the next sending day, not never. Today covers the targets
    after the previous sending day, up to today."""
    if expires is None:
        return False
    return any(since < expires - timedelta(days=n) <= today for n in DAYS_BEFORE)


def due_documents(
    producer: Any, today: date, since: date | None = None
) -> list[tuple[str, date]]:
    """The documents of one business that are due a reminder today. Only a
    document whose badge is on the page: «מאומת» needs a checked document
    (verified_at), the kashrut badge a checked certificate
    (kashrut_verified_at), or the email would promise a badge that is not
    there. `since` defaults to the previous sending day."""
    since = since or previous_sending_day(today)
    found: list[tuple[str, date]] = []
    licence = producer.license_expires_at
    if producer.verified_at is not None and _covered(licence, today, since):
        found.append(("license", licence))
    kashrut = _kashrut_day(producer.kashrut_expires_at)
    if producer.kashrut_verified_at is not None and _covered(kashrut, today, since):
        assert kashrut is not None
        found.append(("kashrut", kashrut))
    return found


def _queue_for(db: Session, producer: Any, today: date, since: date) -> int:
    documents = due_documents(producer, today, since)
    if not documents:
        return 0
    owner = _owner(db, producer.id)
    if owner is None:
        return 0
    for kind, expires in documents:
        subject, body = build_expiry_email(kind, str(producer.name), expires)
        enqueue_email(
            db,
            KIND,
            str(owner.email),
            subject,
            body,
            test_cause=bool(owner.is_test or producer.is_test),
        )
    return len(documents)


def send_document_expiry_emails(db: Session, now: datetime | None = None) -> int:
    """Queue today's reminders. Returns how many were queued."""
    at = now or utc_now()
    local = as_utc(at).astimezone(ISRAEL_TZ)
    today = local.date()
    if local.hour != SEND_HOUR or is_rest_day(today):
        return 0
    if _already_ran(db, KIND, today):
        db.rollback()
        logger.info("[DOC-EXPIRY] already queued today — skipped")
        return 0
    since = catch_up_since(db, today)
    last = today + timedelta(days=max(DAYS_BEFORE) + MAX_GAP_DAYS + 1)
    producers = (
        db.query(Producer)
        .filter(
            is_business(),
            Producer.is_test.is_(False),
            (
                (Producer.license_expires_at.isnot(None))
                & (Producer.license_expires_at >= today)
                & (Producer.license_expires_at <= last)
            )
            | (
                (Producer.kashrut_expires_at.isnot(None))
                & (Producer.kashrut_expires_at >= at.replace(tzinfo=None))
                & (
                    Producer.kashrut_expires_at
                    <= at.replace(tzinfo=None)
                    + timedelta(days=max(DAYS_BEFORE) + MAX_GAP_DAYS + 2)
                )
            ),
        )
        .all()
    )
    queued = 0
    for producer in producers:
        # One bad row must not cost every other owner her reminder.
        try:
            with db.begin_nested():
                queued += _queue_for(db, producer, today, since)
        except Exception as exc:  # noqa: BLE001 — isolate one business
            capture_background_exception(exc, task="document_expiry.producer")
    db.commit()
    logger.info("[DOC-EXPIRY] queued %d email(s) for %s", queued, today)
    return queued


# REUSES: app/services/holiday_campaigns_job.py — heartbeat + register here,
# so app/startup.py (at its 1,500-line cap) holds one call.
@heartbeat(
    "document-expiry-daily",
    cron_monitor_config(DOCUMENT_EXPIRY_CRON, timezone=DOCUMENT_EXPIRY_TZ),
)
def run_document_expiry_job() -> None:
    """MEH-4406: email the owner 30 and 7 days before a licence or kashrut
    certificate expires. A fresh session per run; any exception is swallowed
    so the scheduler thread never dies."""
    from app.database import SessionLocal
    from app.sentry import capture_background_exception

    db = SessionLocal()
    try:
        count = send_document_expiry_emails(db)
        logger.info("[DOC-EXPIRY] run complete queued=%s", count)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="document_expiry")
        logger.error("[DOC-EXPIRY] run crashed", exc_info=True)
    finally:
        db.close()


def register_document_expiry(scheduler: Any) -> None:
    """Daily at 09:00 Israel. A fire past 09:00 sends nothing (the hour
    check), so the grace stays under an hour."""
    from apscheduler.triggers.cron import CronTrigger

    scheduler.add_job(
        run_document_expiry_job,
        CronTrigger.from_crontab(DOCUMENT_EXPIRY_CRON, timezone=DOCUMENT_EXPIRY_TZ),
        id="meh_4406_document_expiry_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=50 * 60,
    )
