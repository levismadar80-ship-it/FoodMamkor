# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   email_stops
Purpose:  For the emails nobody is waiting for (a review request, a cart, a
          holiday): how many left in the last 30 days, how many people stopped
          them, and how many marked one as spam. Shown on /admin/emails, so a
          kind that drives people away is seen (Sapir 30/12/2026).
Touches:  reads email_log, email_events, cart_reminder_consents,
          newsletter_past_consents, newsletter_subscribers and
          review_request_stops. Writes nothing.
Does NOT: return an address or say who stopped, or claim that an email caused
          the stop: a switch in the settings counts the same as the link.
Related:  retention_purge.py (email_log and email_events live 30 days, so the
          window cannot be longer) · admin_emails.py (the route) ·
          email-one-a-day.tsv on feature/meh-4069-one-email-a-day (the daily cap).
History:  MEH-4069 (creation)
"""

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import distinct, func, select
from sqlalchemy.orm import Session

from app.models.email_events import EmailEvent, EmailLog
from app.models.engagement import (
    NewsletterPastConsent,
    NewsletterSubscriber,
    ReviewRequestStop,
)
from app.models.saved_carts import CartReminderConsent
from app.services.advertising_mail import NEWSLETTER_ADVERTISING_VERSIONS

WINDOW = timedelta(days=30)
KINDS = ("review_request", "cart_reminder", "campaign")


def _stopped_carts(db: Session, since: datetime) -> int:
    """Only who got one: a box unticked before any reminder says nothing about
    the email."""
    return (
        db.query(CartReminderConsent)
        .filter(
            CartReminderConsent.withdrawn_at >= since,
            CartReminderConsent.last_reminded_at.is_not(None),
        )
        .count()
    )


def _left_the_list(db: Session, since: datetime) -> int:
    """People, not rows: someone who agreed to two wordings leaves two. A row
    also ends when a newer wording replaces it, so whoever is on the list now
    did not leave. Only the wordings a holiday email goes to."""
    on_the_list = select(func.lower(NewsletterSubscriber.email))
    address = func.lower(NewsletterPastConsent.email)
    return int(
        db.query(func.count(distinct(address)))
        .filter(
            NewsletterPastConsent.ended_at >= since,
            NewsletterPastConsent.consent_version.in_(NEWSLETTER_ADVERTISING_VERSIONS),
            address.not_in(on_the_list),
        )
        .scalar()
        or 0
    )


def summary(db: Session, now: datetime) -> list[dict[str, Any]]:
    """One line per kind, zeros included."""
    since = now - WINDOW
    sent: dict[str, int] = {
        kind: n
        for kind, n in db.query(EmailLog.kind, func.count())
        .filter(
            EmailLog.kind.in_(KINDS),
            EmailLog.outcome == "sent",
            EmailLog.created_at >= since,
        )
        .group_by(EmailLog.kind)
    }
    spam: dict[str, int] = {
        kind: n
        for kind, n in db.query(EmailEvent.kind, func.count())
        .filter(
            EmailEvent.kind.in_(KINDS),
            EmailEvent.event_type == "email.complained",
            EmailEvent.created_at >= since,
        )
        .group_by(EmailEvent.kind)
    }
    stopped = {
        "review_request": db.query(ReviewRequestStop)
        .filter(ReviewRequestStop.created_at >= since)
        .count(),
        "cart_reminder": _stopped_carts(db, since),
        "campaign": _left_the_list(db, since),
    }
    return [
        {
            "kind": kind,
            "sent": sent.get(kind, 0),
            "stopped": stopped[kind],
            "spam": spam.get(kind, 0),
        }
        for kind in KINDS
    ]
