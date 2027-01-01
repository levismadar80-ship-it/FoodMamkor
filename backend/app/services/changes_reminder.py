# guard-ok: typed, but pyproject.toml (the mypy list) is closed to threads
"""
Module:   changes_reminder
Purpose:  A business that was asked for changes and has not said it is done:
          whose turn it is, and the two reminders (day 3 and day 10).
Touches:  reads producers + users; writes `changes_reminder_sent_at`; sends
          through app.services.email.send_email (Resend, fail-open).
Does NOT: send the request itself (routers/admin_decisions.py), record «done»
          (routers/producer_me_review.py request_producer_review), or chase a
          draft (pending_nudge.py).
Related:  services/admin_pending_reminder.py (the digest reads owner_owes_changes),
          app/startup.py _run_followup_job (calls run_changes_reminders).
History:  MEH-4467 (creation; copy approved by Sapir 30/12/2026).
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.config import settings
from app.models.models import Producer
from app.models.utc_datetime import as_utc
from app.sentry import capture_background_exception
from app.services import owner_email_prefs as prefs
from app.services.business_owner import owner_account
from app.services.email import send_email
from app.services.submission_gate import is_host_page

logger = logging.getLogger(__name__)

MARK_DAYS = (3, 10)
# A mark that a rest day or a failed run held back still goes out within a week.
# Older than that, the request is history and a reminder would come from nowhere.
_LATE_BY = timedelta(days=7)
# The day-3 reminder that went out late replaces the day-10 one: two copies of
# one email on following days are a nuisance.
_APART = timedelta(days=3)

# LOCKED: approved word for word by Sapir, 30/12/2026 (MEH-4467).
_SUBJECT = 'הבקשה של "{name}" מחכה לכמה פרטים'
_BODY = """\
שלום,

כדי שנאשר את "{name}" נשאר להשלים:

{feedback}

משלימים בלוח הבקרה ולוחצים על «שליחה לבדיקה»: {link}

כבר השלמתם? לחצו על הכפתור, כדי שנדע לבדוק.

יש שאלה? אפשר להשיב למייל הזה.

בברכה,
צוות מהמקור
"""


def owner_owes_changes(p: Producer) -> bool:
    """The admin asked for changes and the owner has not said they are done.
    A newer request opens the question again, so nothing has to be cleared."""
    if p.status != "pending" or not p.requested_changes:
        return False
    done, asked = p.changes_done_at, p.changes_requested_at
    if done is None:
        return True
    return asked is not None and as_utc(done) < as_utc(asked)  # type: ignore[arg-type]  # `done is None` returned above and `asked is not None` comes first; mypy cannot narrow a Column[datetime]


def _reminder_due(p: Producer, now: datetime) -> bool:
    if p.changes_requested_at is None or not owner_owes_changes(p):
        return False
    asked = as_utc(p.changes_requested_at)  # type: ignore[arg-type]  # the line above returned when changes_requested_at is None; mypy cannot narrow a Column[datetime]
    reached = [
        asked + timedelta(days=d) for d in MARK_DAYS if now - asked >= timedelta(days=d)
    ]
    if not reached or now - reached[-1] >= _LATE_BY:
        return False
    sent = p.changes_reminder_sent_at
    return sent is None or as_utc(sent) < reached[-1] - _APART  # type: ignore[arg-type]  # `sent is None or` comes first; mypy cannot narrow a Column[datetime]


def build_changes_email(name: str, feedback: str) -> tuple[str, str]:
    """(subject, body)."""
    name = " ".join(name.split())
    link = f"{settings.frontend_url}/producer/dashboard"
    return _SUBJECT.format(name=name), _BODY.format(
        name=name, feedback=feedback, link=link
    )


def send_changes_reminders(db: Session) -> int:
    """The daily run. One bad row never stops the others."""
    if prefs.rest_day_today():
        return 0
    now = datetime.now(timezone.utc)
    sent = 0
    rows = (
        db.query(Producer)
        .filter(Producer.status == "pending", Producer.requested_changes.isnot(None))
        .all()
    )
    for p in rows:
        try:
            if not _reminder_due(p, now) or prefs.send_block_reason(p, prefs.TIPS, now):
                continue
            owner = owner_account(db, p.id)
            # Not verified_owner: she may be asked to confirm that very address.
            if not owner or not owner.email or owner.is_blocked:
                continue
            subject, body = build_changes_email(str(p.name), str(p.requested_changes))
            stop_line, stop_headers = prefs.stop_footer(
                p.id,  # type: ignore[arg-type]  # producers.id is the primary key, a UUID at run time; mypy sees Column[UUID]
                prefs.TIPS,
                host_page=is_host_page(p),
            )
            send_email(
                owner.email,  # type: ignore[arg-type]  # users.email is NOT NULL; mypy reads the Column() field as Column[str]
                subject,
                f"{body.rstrip()}\n\n{stop_line}\n",
                test_cause=bool(p.is_test or owner.is_test),
                headers=stop_headers,
                kind="changes_reminder",
            )
            p.changes_reminder_sent_at = now  # type: ignore[assignment]  # changes_reminder_sent_at is a Column() datetime; mypy types the field as Column[datetime]
            db.commit()
            sent += 1
        except Exception:  # noqa: BLE001 — fail-open per business
            db.rollback()
            logger.warning("[CHANGES-REMINDER] one business failed", exc_info=True)
    return sent


def run_changes_reminders(db: Session) -> None:
    """The daily job's step: a crash is reported and never stops the next one."""
    try:
        logger.info("[CHANGES-REMINDER] sent=%s", send_changes_reminders(db))
    except Exception as exc:  # noqa: BLE001 — see the docstring
        db.rollback()
        capture_background_exception(exc, task="changes_reminder")
        logger.exception("[CHANGES-REMINDER] daily run crashed")
