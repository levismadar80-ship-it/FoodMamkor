# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Role:     The one answer to «which account is this business's owner».
Contract: users.producer_id means «owner» (models/producer_staff.py), and no
          constraint stops two accounts sharing it, so a lookup with a bare
          .first() mails whichever row the database returns that day. Here the
          oldest account always wins.
          owner_account   the oldest linked account, or None.
          owner_email     its address, or None.
          verified_owner  the oldest one that can be mailed unasked: a verified
                          email, not blocked. For scheduled and billing mail.
Related:  tests/test_business_owner_lookup.py keeps new copies out;
          booking_cancellations.owner_emails mails EVERY linked account.
History:  MEH-4467 (creation: twenty-odd copies, most without an order)
"""

from typing import Any

from sqlalchemy.orm import Session

from app.models.models import User


def _linked(db: Session, producer_id: Any) -> Any:
    return (
        db.query(User)
        .filter(User.producer_id == producer_id)
        .order_by(User.created_at, User.id)
    )


def owner_account(db: Session, producer_id: Any) -> User | None:
    account: User | None = _linked(db, producer_id).first()
    return account


def owner_email(db: Session, producer_id: Any) -> str | None:
    account = owner_account(db, producer_id)
    return str(account.email) if account is not None and account.email else None


def verified_owner(db: Session, producer_id: Any) -> Any:
    """Typed Any: models.py is untyped, so its Column attributes would read as
    Column[...] instead of their values."""
    return (
        _linked(db, producer_id)
        .filter(
            User.email.isnot(None),
            User.email_verified.is_(True),
            User.is_blocked.isnot(True),
        )
        .first()
    )
