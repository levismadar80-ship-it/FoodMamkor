# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   email_day_warning
Purpose:  One Sentry error a day when the emails sent today come near the
          plan's daily limit, while there is still room for the emails that
          cannot wait (address verification, password reset).
Touches:  PostgreSQL email_log (count, in the session it is given).
Does NOT: stop an email, or read the limit from Resend: DAILY_LIMIT is the
          free plan's. After an upgrade, change it here.
Related:  email_log.record_send (caller) · email_quota_wait.py (what happens
          past the limit) · ai_budget.py (the same alert for the AI calls).
History:  MEH-4467 (creation)
"""

import logging

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.email_events import EmailLog
from app.utils.clock import utc_now

logger = logging.getLogger(__name__)

DAILY_LIMIT = 100
WARN_AT = 70

# UTC days already warned about in this process (Resend's day is a UTC day).
_warned: set[str] = set()


def warn_if_near_limit(db: Session) -> None:
    """Called after each email that left."""
    start = utc_now().replace(hour=0, minute=0, second=0, microsecond=0)
    day = start.date().isoformat()
    if day in _warned:
        return
    sent = (
        db.query(func.count(EmailLog.id))
        .filter(EmailLog.created_at >= start, EmailLog.outcome != "failed")
        .scalar()
    )
    if sent >= WARN_AT:
        _warned.add(day)
        # error, not warning: only ERROR reaches Sentry (see ai_budget.py).
        logger.error(
            "[EMAIL-LIMIT] %d of %d emails sent today; past the limit, address "
            "verification and password reset emails are lost",
            sent,
            DAILY_LIMIT,
        )
