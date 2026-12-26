# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   email_quota_wait
Purpose:  When the email plan's quota is used up, a queued email waits for it
          to come back (the next day) instead of spending its retries in the
          next hour and closing as failed.
          An email sent directly joins the queue when it is still true later.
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


def hold(row: Any, now: datetime) -> bool:
    """Hold the row if the send just made on this thread met the quota."""
    if not email_service.quota_was_reached():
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
) -> None:
    """Queue a directly sent email that the quota refused. Only a kind the
    admin may also send again (EMAIL_KINDS): the rest are secrets or tied to
    their hour. In its own session, and never raises: send_email's contract."""
    if kind is None or not EMAIL_KINDS.get(kind, False):
        return
    try:
        # Lazy: email_outbox imports this module.
        from app.database import SessionLocal
        from app.services.email_outbox import enqueue_email

        with SessionLocal() as db:
            enqueue_email(db, kind, to, subject, body, html, reply_to)
            db.commit()
    except Exception as exc:  # noqa: BLE001 — the email is lost, as before
        capture_background_exception(exc, task="email_quota_wait")
