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
          link_still_hers whether an emailed link still belongs to the account
                          it was mailed to (MEH-3256: ends with a detach).
          own_business_id the caller's own business, or 404.
          lock_as_owner / forget_owner_access  the way out: when a business
          loses its owner, what she let in goes with her (order staff, unused
          invites, order copies, the product sheet, where the money goes). No
          commit and no mail: routers/producer_owner_detach.py does both.
          Staff, copies and browsers: staff_membership.end_business_access.
Related:  tests/test_business_owner_lookup.py keeps new copies out;
          booking_cancellations.owner_emails mails EVERY linked account.
History:  MEH-4467 (creation: twenty-odd copies, most without an order)
"""

from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models.catalog_sync import CatalogConnection
from app.models.models import Producer, User
from app.models.product_orders import ProducerOrderSettings
from app.services.product_order_guards import NO_BUSINESS_DETAIL
from app.services.staff_membership import end_business_access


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


def _can_be_written_to() -> tuple[Any, ...]:
    return (
        User.email.isnot(None),
        User.email_verified.is_(True),
        User.is_blocked.isnot(True),
    )


def verified_owner(db: Session, producer_id: Any) -> Any:
    """Typed Any: models.py is untyped, so its Column attributes would read as
    Column[...] instead of their values."""
    return _linked(db, producer_id).filter(*_can_be_written_to()).first()


def verified_owners(db: Session) -> dict[Any, Any]:
    """verified_owner() of every business that has one, in one read."""
    rows = (
        db.query(User)
        .filter(User.producer_id.isnot(None), *_can_be_written_to())
        .order_by(User.producer_id, User.created_at, User.id)
        .distinct(User.producer_id)
    )
    return {user.producer_id: user for user in rows}


def link_still_hers(db: Session, producer_id: Any, owner_id: Any) -> bool:
    """MEH-3256: a link mailed to the owner names her account; once the business
    is detached from her (or handed to someone else) it stops working. A link
    made before 27/12/2026 names nobody and lives to its expiry (30 days at most)."""
    if owner_id is None:
        return True
    # Membership, not «the oldest»: the mail went to verified_owner, which can
    # be a newer account than owner_account on a legacy two-owner row.
    return (
        db.query(User.id)
        .filter(
            User.id == owner_id,
            User.producer_id == producer_id,
            User.is_blocked.isnot(True),
        )
        .first()
        is not None
    )


def own_business_id(user: User) -> UUID:
    """The caller's own business; no business id is taken from the request. 404
    for an account the admin detached, before anything is written for it."""
    if user.producer_id is None:
        raise HTTPException(status_code=404, detail=NO_BUSINESS_DETAIL)
    return user.producer_id


def lock_as_owner(db: Session, user: User, not_found: Any) -> UUID:
    """Hold the business row, then ask again whose it is: a request that was on
    its way while the admin detached her would let someone in after the clean-up
    below. The detach holds the same row until it commits. Returns the business
    id."""
    producer_id = user.producer_id
    db.query(Producer.id).filter(Producer.id == producer_id).with_for_update().first()
    now = db.query(User.producer_id).filter(User.id == user.id).scalar()
    if producer_id is None or now != producer_id:
        raise HTTPException(status_code=404, detail=not_found)
    return producer_id


def forget_owner_access(db: Session, producer_id: object) -> None:
    """Without this her staff were back the day the next owner joined
    (order_access.py `active_staff_row` refuses them only while there is no
    owner). A copy already waiting stops too: `removed_at` is read again at
    send time (order_destination_outbox.py)."""
    end_business_access(db, producer_id)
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
