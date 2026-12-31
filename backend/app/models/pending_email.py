# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   pending_email
Purpose:  The columns of `users` that hold an address change until the link
          mailed to the new address is used (MEH-4467).
Touches:  users.pending_email, .pending_email_token, .pending_email_expires,
          .pending_email_version, .email_changed_at.
Does NOT: hold the rules; services/email_change.py does.
Related:  docs/SECURITY.md 17d. Apart from models.py, which is at its cap of
          1,500 lines.
"""

from sqlalchemy import Integer, String
from sqlalchemy.orm import mapped_column

from app.models.utc_datetime import UtcDateTime


class PendingEmail:
    """`_version` is the token_version of the moment the change was asked for."""

    pending_email = mapped_column(String(200), nullable=True)
    pending_email_token = mapped_column(String(64), nullable=True)
    pending_email_expires = mapped_column(UtcDateTime, nullable=True)
    pending_email_version = mapped_column(Integer, nullable=True)
    email_changed_at = mapped_column(UtcDateTime, nullable=True)  # NULL: never moved
