"""
Module:   admin_pending_reminder
Purpose:  The businesses that have waited for approval 2 business days or
          more, for the admin's morning digest (MEH-4148; one email of its
          own until then). The owner was told
          «תשובה בדרך כלל תוך 3 ימי עסקים»; this is the nudge before that promise breaks.
Touches:  reads producers + users; sends one email via
          app.services.email.send_email (Resend, fail-open). Writes nothing.
Does NOT: decide aging (that is app.utils.clock.business_days_waiting, the same
          function the admin queue badge uses); hold the scheduler (that is
          app.startup); WhatsApp (no reminder template — email only).
Related:  backend/app/services/admin_producer_reads.py:attach_aging (same anchor COALESCE),
          backend/app/services/pending_nudge.py (the owner-side sibling).
History:  MEH-3147 (creation, 14/11/2026 — copy approved by Sapir that day).
          MEH-4148 (02/12/2026 — folded into admin_digest's morning email).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime
from typing import cast

from sqlalchemy import exists
from sqlalchemy.orm import Session

from app.models.models import Producer, User
from app.services.changes_reminder import owner_owes_changes
from app.utils.clock import business_days_waiting

logger = logging.getLogger(__name__)

# The owner is promised an answer within 3 business days; remind at 2, so the
# admin still has a day in hand.
REMINDER_THRESHOLD_DAYS = 2


@dataclass(frozen=True)
class WaitingBusiness:
    name: str
    city: str | None
    days: int
    owners_turn: bool = False  # MEH-4467: we asked for changes, she has not answered


def find_overdue(db: Session, *, now: datetime | None = None) -> list[WaitingBusiness]:
    """Pending, non-test businesses waiting >= REMINDER_THRESHOLD_DAYS.

    Oldest first. The anchor is `resubmitted_at or submitted_for_review_at or
    created_at`, exactly as `admin_producer_reads.attach_aging` computes the admin badge, so the
    email and the queue never disagree about a number. The one exception: a
    business that owes us changes has a line of its own here, counted from the
    day we asked (MEH-4467); the badge still counts from the submission.
    """
    test_owner = exists().where(User.producer_id == Producer.id, User.is_test.is_(True))
    rows = (
        db.query(Producer)
        .filter(Producer.status == "pending")
        .filter(Producer.is_test.is_(False))
        .filter(~test_owner)
        .all()
    )
    # Producer is a legacy Column-typed model; mypy sees Column[...] on the
    # instance, so the values are cast to what SQLAlchemy actually returns.
    waiting = [
        WaitingBusiness(
            name=cast(str, p.name),
            city=cast("str | None", p.city),
            days=business_days_waiting(
                cast(
                    "datetime | None",
                    (owner_owes_changes(p) and p.changes_requested_at)
                    or p.resubmitted_at
                    or p.submitted_for_review_at
                    or p.created_at,
                ),
                now=now,
            ),
            owners_turn=owner_owes_changes(p),
        )
        for p in rows
    ]
    overdue = [w for w in waiting if w.days >= REMINDER_THRESHOLD_DAYS]
    overdue.sort(key=lambda w: (-w.days, w.name))
    return overdue


def send_admin_pending_reminder(db: Session, *, now: datetime | None = None) -> int:
    """MEH-4148: the overdue list is now a section of the admin's morning
    digest (admin_digest.send_morning_digest), not an email of its own.
    Kept under this name because the MEH-3147 job and its Sentry monitor call
    it. Returns how many lines the digest listed."""
    from app.services.admin_digest import send_morning_digest
    from app.services.social_post_queue import israel_date_of, slide_overdue

    # MEH-3327: a brand post nobody said «כן» to moves on before the digest
    # lists today's post. A failure here never stops the digest.
    try:
        slide_overdue(db, today=israel_date_of(now))
    except Exception:  # noqa: BLE001 — fail-open, logged with the trace
        db.rollback()
        logger.exception("[SOCIAL] sliding overdue posts failed")
    return send_morning_digest(db, now=now)
