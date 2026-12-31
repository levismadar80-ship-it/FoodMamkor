# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   email_quota_wait
Purpose:  When the email plan's quota is used up, a queued email waits for it
          to come back (the next day) instead of spending its retries in the
          next hour and closing as failed.
          An email sent directly whose one try failed joins the queue when it
          is still true later (keep_for_later).
Touches:  the queue row it is given (send_after, last_error), never committed;
          email_outbox in a session of its own (keep_for_later).
Does NOT: detect the refusal (email.quota_was_reached does), or keep an email
          with a link or a code that expires (password reset, address
          verification): email_day_warning.py warns before those are lost.
Related:  email_outbox.py (its own limit: STALE_AFTER) ·
          product_order_outbox.py and order_destination_outbox.py.
History:  MEH-4467 (creation)
"""

from datetime import datetime, timedelta
from typing import Any

from app.sentry import capture_background_exception
from app.services import email as email_service
from app.services.email_log import EMAIL_KINDS

# Ask again every hour, without spending an attempt.
QUOTA_WAIT = timedelta(hours=1)
# An order message is held for a day at most, then its normal retries apply.
ORDER_GIVE_UP = timedelta(days=1)


# True for the next half hour, which is how long the queue's own retries take
# (2, 4, 8 and 16 minutes), but not for the next day: a place that is offered
# for 24 hours, a bag to collect today. These join the queue when
# a send fails, and never wait there for the quota.
TRUE_FOR_MINUTES = frozenset(
    {
        "delivery_city_opened",  # she asked for it, and is stamped as told
        "group_buy_back_at_goal_business",
        "group_buy_below_goal",
        "group_buy_below_goal_business",
        # The evening reminders are stamped before the send, so nothing else
        # tries them again.
        "group_buy_pickup_reminder",
        "group_buy_units_changed",
        "group_buy_waitlist_place",
        "page_back",
        "page_hidden",
        "pickup_updated",
        "prepay_refund",
        "registration_reminder",
        "rescue_business",
        "rescue_cancelled",
        "rescue_reserved",
        "review_visibility",
        "staff_access",
        "staff_news",
        "testimonial_decided",
        "waitlist_offer",
    }
)


# What the business changed. Kept through the quota too: she has nothing else
# that says it, and booking_still_true puts the facts right before it leaves.
CHANGES = frozenset(
    {
        "group_buy_pickup_changed",
        "registration_moved",
        "registration_updated",
        # The page went down, or the waiting list will never move.
        "signup_page_down",
        "waitlist_closed",
    }
)


def hold(row: Any, now: datetime) -> bool:
    """Hold the row if the send just made on this thread met the quota."""
    if not email_service.quota_was_reached():
        return False
    if str(getattr(row, "kind", "")) in TRUE_FOR_MINUTES:
        return False
    row.last_error, row.send_after = "quota", now + QUOTA_WAIT
    return True


def hold_order_email(row: Any, outcome: str, now: datetime, channel: Any) -> bool:
    """`hold` for both order lanes, whose rows also carry WhatsApp messages."""
    if str(channel) != "email" or outcome != "failed":
        return False
    return row.created_at >= now - ORDER_GIVE_UP and hold(row, now)


def keep_for_later(  # noqa: PLR0913 — the same fields send_email takes
    kind: str | None,
    to: str,
    subject: str,
    body: str,
    html: str | None,
    reply_to: str | None,
    about: str | None = None,
) -> None:
    """Queue a directly sent email whose one try failed. A kind the admin may
    also send again (EMAIL_KINDS) or a change (CHANGES) always; one that is
    true for minutes only when the quota is not the reason. The rest are
    secrets, or mailings that can be missed. In its own session, and never raises: send_email's
    contract."""
    later = kind is not None and (EMAIL_KINDS.get(kind, False) or kind in CHANGES)
    soon = kind in TRUE_FOR_MINUTES and not email_service.quota_was_reached()
    if kind is None or not (later or soon):
        return
    try:
        # Lazy: email_outbox imports this module.
        from app.database import SessionLocal
        from app.services.email_outbox import enqueue_email

        with SessionLocal() as db:
            enqueue_email(db, kind, to, subject, body, html, reply_to, about=about)
            db.commit()
    except Exception as exc:  # noqa: BLE001 — the email is lost, as before
        capture_background_exception(exc, task="email_quota_wait")
