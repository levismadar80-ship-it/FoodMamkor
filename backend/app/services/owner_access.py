"""
Module:   owner_access
Purpose:  When a business loses its owner, what she let in goes with her: her
          order staff, the invites not used yet, the addresses that get a copy
          of every order, and the sheet or shop the products are read from.
Touches:  producer_staff, producer_order_destinations, catalog_connections. No
          commit: the caller's transaction carries it.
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

from sqlalchemy import delete, update
from sqlalchemy.orm import Session

from app.models.catalog_sync import CatalogConnection
from app.models.order_destinations import ProducerOrderDestination
from app.models.producer_staff import ProducerStaff
from app.utils.clock import utc_now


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
