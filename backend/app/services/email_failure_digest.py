"""
Module:   email_failure_digest
Purpose:  A business owner whose email bounced, was marked as spam or is on
          Resend's suppression list becomes one line in the admin's morning
          digest, so a business that silently stopped getting its orders and
          codes is seen by a person (MEH-4259).
Touches:  PostgreSQL email_events (one read), users and producers (one read),
          email_outbox (one digest row, via admin_digest.defer_in).
Does NOT: store the event (routers/resend_webhook.py does, then calls this)
          or send the digest now (admin_digest.send_morning_digest at 08:00).
          `tell_owner` sends the owner's WhatsApp; the webhook schedules it.
          Never writes the address into the line: the business name only.
Related:  app/services/admin_digest.py `defer_in`, CHECK ·
          app/services/draft_merge_emails.py `notify_admin_draft_twin` (the
          same flattened-name line).
History:  MEH-4259 (creation); Refs MEH-4259 09/12/2026 (returns the owner to
          tell; `tell_owner` sends one WhatsApp template).
"""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import NamedTuple
from uuid import UUID

from sqlalchemy import func, text
from sqlalchemy.orm import Session
from sqlalchemy.sql import ColumnElement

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

logger = logging.getLogger(__name__)


class OwnerToTell(NamedTuple):
    """Who gets the one WhatsApp message after a new digest line."""

    producer_name: str
    phone: str | None
    test_cause: bool = False  # MEH-2952: carried to send_template (False: note_failure skips test rows)


def note_failure(
    db: Session, *, event_id: UUID, event_type: str, user_id: UUID | None
) -> OwnerToTell | None:
    """Queue the digest line inside the caller's transaction (it commits).

    Returns the business to tell by WhatsApp when a NEW line was queued (the
    first failure of that business in 24 h), else None. Refs MEH-4259.
    """
    if event_type not in FAILURE_TYPES or user_id is None:
        return None
    owner = db.query(User.producer_id, User.is_test).filter(User.id == user_id).first()
    if owner is None or owner.producer_id is None:
        return None  # a customer account: her email problem is not a business at risk
    producer_id = owner.producer_id
    business = (
        db.query(Producer.name, Producer.is_test, Producer.phone)
        .filter(Producer.id == producer_id)
        .first()
    )
    # A QA or demo business is not one the admin should chase (the same skip
    # as admin_pending_reminder.find_overdue).
    if business is None or business.is_test or owner.is_test:
        return None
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
        return None
    name = business.name
    from app.services.auth_notifications import _sanitize_wa_param

    # The name was typed by the owner: flattened so it cannot add a line.
    safe = _sanitize_wa_param(name or "") or "בית עסק ללא שם"
    admin_digest.defer_in(
        db,
        admin_digest.CHECK,
        f"מיילים לא מגיעים ל{safe}. אפשר לבקש מהם כתובת מייל אחרת",
    )
    return OwnerToTell(
        producer_name=name or "",
        phone=business.phone,
        test_cause=bool(business.is_test or owner.is_test),
    )


def tell_owner(owner: OwnerToTell) -> bool:
    """One WhatsApp template to the business phone (Refs MEH-4259, Sapir's
    choice 09/12/2026). Runs after the webhook commits (BackgroundTasks), so a
    slow Meta call never holds the Resend delivery. Fail-open: False on skip.
    """
    from app.services.auth_notifications import (
        _normalize_il_phone,
        _producer_wa_preflight,
        _sanitize_wa_param,
    )
    from app.services.whatsapp import send_template
    from app.services.whatsapp_templates import OwnerEmailFailingV1

    name = _sanitize_wa_param(owner.producer_name) or "שלכם"
    if (
        not _producer_wa_preflight(name, owner.phone, "email_failing")
        or not owner.phone
    ):
        return False
    try:
        return send_template(
            _normalize_il_phone(owner.phone),
            OwnerEmailFailingV1(producer_name=name),
            test_cause=owner.test_cause,  # MEH-2952
        )
    except Exception:  # noqa: BLE001 — send_template is fail-open; belt and braces
        logger.warning("[EMAIL-FAILURE] owner WhatsApp failed")
        return False


# --- Is our mail reaching this address now? (Refs MEH-4259, 09/12/2026) ---
# Feeds GET /users/me/email-status and the owner dashboard banner. Derived from
# the events each time (no flag of its own, no schema change), so it clears by
# itself on the next delivered email (Drata clears its flag the same way).
# email_events rows are deleted after 30 days (MEH-3839); the window says so.
LOOKBACK = timedelta(days=30)


def _about_this_address() -> ColumnElement[bool]:
    """Only events since the account moved to its address (needs a join on User):
    a bounce from before is about the old one (Refs MEH-4467)."""
    return User.email_changed_at.is_(None) | (
        EmailEvent.created_at > User.email_changed_at
    )


def _same_address_ids(db: Session, user_id: UUID) -> list[UUID]:
    """Every account on this address, case ignored. Two accounts can differ
    only in case (09/12: the owner of «דבש הרמה» has two), and an event for
    her address can sit under the other one."""
    email = db.query(User.email).filter(User.id == user_id).scalar()
    if not email:
        return [user_id]
    rows = db.query(User.id).filter(func.lower(User.email) == email.lower()).all()
    return [r[0] for r in rows] or [user_id]


def undeliverable_addresses(db: Session) -> set[str]:
    """Every address (lowercased) that `email_undeliverable` answers True for,
    in one grouped read: the newest failure in the last 30 days has no
    delivery after it. For lists (the admin users page) that must not run one
    query per row. `test_the_batch_answer_matches_the_single_answer` keeps the
    two answers equal.
    """
    address = func.lower(User.email)
    failed = (
        db.query(
            address.label("address"),
            func.max(EmailEvent.created_at).label("last_failure"),
        )
        .join(User, User.id == EmailEvent.user_id)
        .filter(
            EmailEvent.event_type.in_(FAILURE_TYPES),
            EmailEvent.created_at >= utc_now() - LOOKBACK,
            _about_this_address(),
        )
        .group_by(address)
        .subquery()
    )
    delivered = (
        db.query(
            address.label("address"),
            func.max(EmailEvent.created_at).label("last_delivery"),
        )
        .join(User, User.id == EmailEvent.user_id)
        # Windowed like the failures: a delivery only matters when it is newer
        # than a failure inside the window, and this keeps the read off the
        # whole delivered history on every /admin/users load.
        .filter(
            EmailEvent.event_type == "email.delivered",
            EmailEvent.created_at >= utc_now() - LOOKBACK,
        )
        .group_by(address)
        .subquery()
    )
    rows = (
        db.query(failed.c.address)
        .outerjoin(delivered, delivered.c.address == failed.c.address)
        .filter(
            (delivered.c.last_delivery.is_(None))
            | (delivered.c.last_delivery <= failed.c.last_failure)
        )
        .all()
    )
    return {str(r[0]) for r in rows}


def email_undeliverable(db: Session, user_id: UUID) -> bool:
    """True when the newest failure (bounced / complained / suppressed) for this
    address in the last 30 days has no `email.delivered` after it.

    0 events → False. A delivery after the failure → False. After the owner
    moves to another address, failures from before the move do not count.
    """
    ids = _same_address_ids(db, user_id)
    since = utc_now() - LOOKBACK
    last_failure = (
        db.query(func.max(EmailEvent.created_at))
        .join(User, User.id == EmailEvent.user_id)
        .filter(
            EmailEvent.user_id.in_(ids),
            EmailEvent.event_type.in_(FAILURE_TYPES),
            EmailEvent.created_at >= since,
            _about_this_address(),
        )
        .scalar()
    )
    if last_failure is None:
        return False
    delivered_after = (
        db.query(EmailEvent.id)
        .filter(
            EmailEvent.user_id.in_(ids),
            EmailEvent.event_type == "email.delivered",
            EmailEvent.created_at > last_failure,
        )
        .first()
    )
    return delivered_after is None
