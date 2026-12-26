# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   email_quota_wait
Purpose:  When the email plan's quota is used up, a queued email waits for it
          to come back (the next day) instead of spending its retries in the
          next hour and closing as failed.
Touches:  the queue row it is given (send_after, last_error). Never commits.
Does NOT: detect the refusal (email.quota_was_reached does), or cover an email
          sent directly with send_email: nothing keeps that one.
Related:  email_outbox.py (its own limit: STALE_AFTER) ·
          product_order_outbox.py and order_destination_outbox.py.
History:  MEH-4467 (creation)
"""

from datetime import datetime, timedelta
from typing import Any

from app.services import email as email_service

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
