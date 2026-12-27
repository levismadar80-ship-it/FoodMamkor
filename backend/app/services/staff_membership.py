"""
Module:   staff_membership
Purpose:  When an account becomes a business owner, end its active order-staff
          membership and the pending staff invites sent to its address, so no
          team list or 5-seat count keeps someone who now runs a business.
          And when a business changes hands, end everyone the old owner let
          into its orders (end_business_access).
Touches:  producer_staff (UPDATE active → revoked, DELETE pending),
          producer_order_destinations (removed_at),
          business_push_subscriptions (DELETE); caller commits.
Does NOT: decide who may handle orders (services/order_access.py), or invite
          and remove staff (routers/producer_staff.py). Does not commit.
Related:  routers/producer_claim.py, routers/producer_owner_invite_existing.py,
          routers/auth_register_producer.py (an existing account becomes an
          owner), routers/producer_owner_invite.py (a new owner account),
          routers/auth.py verify_email (an owner proves the address later),
          routers/producer_owner_detach.py (the business changes hands).
History:  MEH-3526 (rule-5a review finding: the reverse of the accept-time
          owner refusal); MEH-4138 (pending invites to the new owner's address
          end too).
"""

import logging
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.business_push import BusinessPushSubscription
from app.models.order_destinations import ProducerOrderDestination
from app.models.producer_staff import ProducerStaff

logger = logging.getLogger(__name__)


def end_staff_membership(db: Session, user_id: Any, email: str | None = None) -> int:
    """Revoke the account's active membership, if any, and delete the pending
    invites sent to its address (MEH-4138: they held a seat in the inviter's
    team and could only answer 409 now). Deleted, not revoked, like an owner's
    own withdrawal (MEH-3022: no row growth). Returns rows changed.

    `email` must be an address the account has PROVED (verified, a code, an
    OAuth provider): an unproven one would let anyone sign up with someone
    else's address and wipe that person's invites. `user_id=None` (an account
    not flushed yet) ends only the invites."""
    # DO NOT pass an unverified address here — MEH-4138 rule-5a finding 2.
    ended = 0
    address = (email or "").strip().lower()
    if address:
        ended += (
            db.query(ProducerStaff)
            .filter(
                func.lower(ProducerStaff.invited_email) == address,
                ProducerStaff.status == "pending",
            )
            .delete(synchronize_session=False)
        )
        if ended:
            logger.info("producer_staff.pending_ended count=%s", ended)
    if user_id is None:
        return ended
    return ended + (
        db.query(ProducerStaff)
        .filter(ProducerStaff.user_id == user_id, ProducerStaff.status == "active")
        .update(
            {
                ProducerStaff.status: "revoked",
                ProducerStaff.token_hash: None,
                ProducerStaff.revoked_at: datetime.now(timezone.utc),
            },
            synchronize_session=False,
        )
    )


def end_business_access(db: Session, producer_id: Any) -> None:
    """The owner is detached: the staff she added, her open invites, the inboxes
    and phones that got a copy of every order, and the browsers that heard new
    orders all end here. While the business has no owner they are refused anyway
    (order_access), but the next owner would have inherited them, and her
    customers' names and phones with them.

    Pending first: an invite accepted in between is then an active row, which
    the second statement ends. The caller commits."""
    now = datetime.now(timezone.utc)
    staff = db.query(ProducerStaff).filter(ProducerStaff.producer_id == producer_id)
    invites = staff.filter(ProducerStaff.status == "pending").delete(
        synchronize_session=False
    )
    members = staff.filter(ProducerStaff.status == "active").update(
        {
            ProducerStaff.status: "revoked",
            ProducerStaff.token_hash: None,
            ProducerStaff.revoked_at: now,
        },
        synchronize_session=False,
    )
    destinations = (
        db.query(ProducerOrderDestination)
        .filter(
            ProducerOrderDestination.producer_id == producer_id,
            ProducerOrderDestination.removed_at.is_(None),
        )
        .update({ProducerOrderDestination.removed_at: now}, synchronize_session=False)
    )
    db.query(BusinessPushSubscription).filter(
        BusinessPushSubscription.producer_id == producer_id
    ).delete(synchronize_session=False)
    logger.info(
        "business_access.ended members=%s invites=%s destinations=%s",
        members,
        invites,
        destinations,
    )
