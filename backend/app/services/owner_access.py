"""
Module:   owner_access
Purpose:  When a business loses its owner, what she let in goes with her: her
          order staff, the invites not used yet, the addresses that get a copy
          of every order, the sheet or shop the products are read from, and
          where the money goes: ordering is switched off, and her payment link
          and business number are taken out.
Touches:  producer_staff, producer_order_destinations, catalog_connections,
          producer_order_settings, producers.payment_info. No commit: the
          caller's transaction carries it.
Does NOT: tell anyone. A new owner invites her own staff and adds her own
          addresses; the partial unique indexes free every one of them.
Related:  app/routers/producer_owner_detach.py (the caller; it also ends the
          calendar feed and the hand-over links) · app/services/order_access.py
          (`active_staff_row`: staff are refused only while there is no owner,
          so without this they were back the day the next one joined) ·
          app/services/order_destination_outbox.py (`removed_at` is read again
          at send time, so a copy already waiting stops too).
History:  MEH-4467 (creation, 26/12/2026).
"""

from typing import Any

from fastapi import HTTPException
from sqlalchemy import delete, update
from sqlalchemy.orm import Session

from app.models import Producer, User
from app.models.catalog_sync import CatalogConnection
from app.models.order_destinations import ProducerOrderDestination
from app.models.producer_staff import ProducerStaff
from app.models.product_orders import ProducerOrderSettings
from app.utils.clock import utc_now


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
        producer.payment_info = kept if said else None  # type: ignore[assignment]
