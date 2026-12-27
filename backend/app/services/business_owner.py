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
          lock_as_owner / forget_owner_access  the way out: when a business
          loses its owner, what she let in goes with her (order staff, unused
          invites, order copies, the product sheet, where the money goes). No
          commit and no mail: routers/producer_owner_detach.py does both.
Related:  tests/test_business_owner_lookup.py keeps new copies out;
          booking_cancellations.owner_emails mails EVERY linked account.
History:  MEH-4467 (creation: twenty-odd copies, most without an order)
"""

from typing import Any

from fastapi import HTTPException
from sqlalchemy import delete, update
from sqlalchemy.orm import Session

from app.models.catalog_sync import CatalogConnection
from app.models.models import Producer, User
from app.models.order_destinations import ProducerOrderDestination
from app.models.producer_staff import ProducerStaff
from app.models.product_orders import ProducerOrderSettings
from app.utils.clock import utc_now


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


def lock_as_owner(db: Session, user: User, not_found: Any) -> None:
    """Hold the business row, then ask again whose it is: a request that was on
    its way while the admin detached her would let someone in after the clean-up
    below. The detach holds the same row until it commits."""
    producer_id = user.producer_id
    db.query(Producer.id).filter(Producer.id == producer_id).with_for_update().first()
    now = db.query(User.producer_id).filter(User.id == user.id).scalar()
    if now is None or now != producer_id:
        raise HTTPException(status_code=404, detail=not_found)


def forget_owner_access(db: Session, producer_id: object) -> None:
    """Without this her staff were back the day the next owner joined
    (order_access.py `active_staff_row` refuses them only while there is no
    owner). A copy already waiting stops too: `removed_at` is read again at
    send time (order_destination_outbox.py)."""
    now = utc_now()
    # The same two ends as routers/producer_staff.remove: a used invite is kept
    # as revoked, an unused one leaves nothing behind.
    db.execute(
        delete(ProducerStaff).where(
            ProducerStaff.producer_id == producer_id, ProducerStaff.status == "pending"
        )
    )
    db.execute(
        update(ProducerStaff)
        .where(
            ProducerStaff.producer_id == producer_id, ProducerStaff.status == "active"
        )
        .values(status="revoked", token_hash=None, revoked_at=now)
    )
    # Soft, never deleted: who already heard of an order is on record (ADR-045 §2).
    db.execute(
        update(ProducerOrderDestination)
        .where(
            ProducerOrderDestination.producer_id == producer_id,
            ProducerOrderDestination.removed_at.is_(None),
        )
        .values(removed_at=now)
    )
    # Still her file: the next owner saw its link, and one press of «read again»
    # took whatever prices she had put in it since. The products stay.
    db.execute(
        update(CatalogConnection)
        .where(
            CatalogConnection.producer_id == producer_id,
            CatalogConnection.status != "revoked",
        )
        .values(status="revoked", is_primary=False)
    )
    _forget_where_the_money_goes(db, producer_id)


def _forget_where_the_money_goes(db: Session, producer_id: object) -> None:
    """A buyer was sent to pay the old owner, under her business number. Taking
    orders is each owner's own choice, so the next one switches it on herself.
    Orders already placed go on."""
    db.execute(
        update(ProducerOrderSettings)
        .where(ProducerOrderSettings.producer_id == producer_id)
        .values(enabled=False, business_id_number=None)
    )
    producer = db.get(Producer, producer_id)
    info = producer.payment_info if producer else None
    if producer is not None and isinstance(info, dict):
        # The note is free text beside the link («ביט ל-050…»). Which ways of
        # paying the shop takes, and when, stay on the page.
        kept = {k: v for k, v in info.items() if k in ("methods", "timing")}
        kept["note"] = None
        said = kept.get("methods") or kept.get("timing")
        producer.payment_info = kept if said else None
