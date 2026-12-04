"""
Module:   email_failure_digest
Purpose:  A business owner whose email bounced, was marked as spam or is on
          Resend's suppression list becomes one line in the admin's morning
          digest, so a business that silently stopped getting its orders and
          codes is seen by a person (MEH-4259).
Touches:  PostgreSQL email_events (one read), users and producers (one read),
          email_outbox (one digest row, via admin_digest.defer_in).
Does NOT: store the event (routers/resend_webhook.py does, then calls this)
          or send anything now (admin_digest.send_morning_digest at 08:00).
          Never writes the address into the line: the business name only.
Related:  app/services/admin_digest.py `defer_in`, CHECK ·
          app/services/draft_merge_emails.py `notify_admin_draft_twin` (the
          same flattened-name line).
History:  MEH-4259 (creation).
"""

from __future__ import annotations

from datetime import timedelta
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models.email_events import EmailEvent
from app.models.models import Producer, User
from app.services import admin_digest
from app.utils.clock import utc_now

# Events that mean the owner is not getting our mail. "failed" is our own send
# error (a bad request to Resend), not the owner's address, so it is left out.
FAILURE_TYPES = ("email.bounced", "email.complained", "email.suppressed")
# One line per business per day: a bounce on every order email of a busy day
# is still one fact for the admin.
WINDOW = timedelta(hours=24)
# Advisory-lock namespace (first key of the two-int form), MEH-4259.
_LOCK_NS = 4259


def note_failure(
    db: Session, *, event_id: UUID, event_type: str, user_id: UUID | None
) -> None:
    """Queue the digest line inside the caller's transaction (it commits)."""
    if event_type not in FAILURE_TYPES or user_id is None:
        return
    owner = db.query(User.producer_id, User.is_test).filter(User.id == user_id).first()
    if owner is None or owner.producer_id is None:
        return  # a customer account: her email problem is not a business at risk
    producer_id = owner.producer_id
    business = (
        db.query(Producer.name, Producer.is_test)
        .filter(Producer.id == producer_id)
        .first()
    )
    # A QA or demo business is not one the admin should chase (the same skip
    # as admin_pending_reminder.find_overdue).
    if business is None or business.is_test or owner.is_test:
        return
    # Two bounces of one business arriving together would each see no earlier
    # event and queue two lines. This lock makes the second wait for the
    # first's commit, then see its row. Released at commit or rollback.
    db.execute(
        text("SELECT pg_advisory_xact_lock(:ns, hashtext(:pid))"),
        {"ns": _LOCK_NS, "pid": str(producer_id)},
    )
    owners = db.query(User.id).filter(User.producer_id == producer_id)
    earlier = (
        db.query(EmailEvent.id)
        .filter(
            EmailEvent.id != event_id,
            EmailEvent.user_id.in_(owners),
            EmailEvent.event_type.in_(FAILURE_TYPES),
            EmailEvent.created_at >= utc_now() - WINDOW,
        )
        .first()
    )
    if earlier is not None:
        return
    name = business.name
    from app.services.auth_notifications import _sanitize_wa_param

    # The name was typed by the owner: flattened so it cannot add a line.
    safe = _sanitize_wa_param(name or "") or "בית עסק ללא שם"
    admin_digest.defer_in(
        db, admin_digest.CHECK, f"מיילים לא מגיעים ל{safe}, כדאי לבדוק את כתובת המייל"
    )
