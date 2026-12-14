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
          לעשות ידנית זה לא טוב»)

Once a day: the run holds an advisory lock and skips when an email of this
kind was already queued since midnight Israel. A document is due only on the
exact day 30 or 7 days before its date, so no column is needed to remember a
sent reminder, and a day the job did not run sends nothing late.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.config import settings
from app.models.models import Producer
from app.services.email_outbox import enqueue_email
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

# The run is due at this Israel hour on any day but Saturday.
SEND_HOUR = 9
SATURDAY = 5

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
    "אחרי התאריך הזה, {badge} יורד מהעמוד מעצמו. "
    "כדי שיישאר, העלו כאן את {new}:\n{link}\n\n"
    "צוות מהמקור"
)


def _date_text(day: date) -> str:
    return day.strftime("%d/%m/%Y")


def build_email(kind: str, business: str, expires: date) -> tuple[str, str]:
    """(subject, body) for one document of one business."""
    doc = DOCS[kind]
    link = f"{settings.frontend_url}/he/producer/dashboard/edit#{doc['anchor']}"
    subject = SUBJECT.format(doc=doc["name"], business=business, date=_date_text(expires))
    body = BODY.format(
        business=business,
        doc=doc["name"],
        date=_date_text(expires),
        badge=doc["badge"],
        new=doc["new"],
        link=link,
    )
    return subject, body


def _kashrut_day(value: datetime | None) -> date | None:
    """The Israel date of a kashrut expiry (stored as naive UTC)."""
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc).astimezone(ISRAEL_TZ).date()


def due_documents(producer: Any, today: date) -> list[tuple[str, date]]:
    """The documents of one business that are due a reminder today."""
    targets = {today + timedelta(days=n) for n in DAYS_BEFORE}
    found: list[tuple[str, date]] = []
    licence = producer.license_expires_at
    if licence in targets:
        found.append(("license", licence))
    kashrut = _kashrut_day(producer.kashrut_expires_at)
    if kashrut in targets and producer.kashrut_badges:
        found.append(("kashrut", kashrut))
    return found


def send_document_expiry_emails(db: Session, now: datetime | None = None) -> int:
    """Queue today's reminders. Returns how many were queued."""
    at = now or utc_now()
    local = at.replace(tzinfo=timezone.utc).astimezone(ISRAEL_TZ)
    if local.hour != SEND_HOUR or local.weekday() == SATURDAY:
        return 0
    today = local.date()
    if _already_ran(db, KIND, today):
        db.rollback()
        logger.info("[DOC-EXPIRY] already queued today — skipped")
        return 0
    last = today + timedelta(days=max(DAYS_BEFORE) + 1)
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
                & (Producer.kashrut_expires_at <= at.replace(tzinfo=None) + timedelta(days=max(DAYS_BEFORE) + 2))
            ),
        )
        .all()
    )
    queued = 0
    for producer in producers:
        documents = due_documents(producer, today)
        if not documents:
            continue
        owner = _owner(db, producer.id)  # type: ignore[arg-type]
        if owner is None:
            continue
        for kind, expires in documents:
            subject, body = build_email(kind, str(producer.name), expires)
            enqueue_email(db, KIND, str(owner.email), subject, body, test_cause=bool(owner.is_test))
            queued += 1
    db.commit()
    logger.info("[DOC-EXPIRY] queued %d email(s) for %s", queued, today)
    return queued
