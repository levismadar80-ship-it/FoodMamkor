# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   rescue_offer_writes
Purpose:  Open and cancel a surprise-bag offer, and mail about a reservation.
Does NOT: hold a route; routers/rescue.py does.
Related:  backend/app/routers/rescue.py.
History:  Moved out of routers/rescue.py, unchanged, because other files use it too (MEH-4467).
"""

import logging
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.database import rollback_or_log
from app.models.models import Producer, RescueOffer, RescueOrder, User
from app.schemas.rescue import RescueOfferCreate
from app.sentry import capture_background_exception
from app.services import approved_edit_moderation
from app.services.image_ownership import assert_own_new_images
from app.services.rescue_business_emails import queue_business_reservation_email
from app.services.rescue_notify import (
    RescueClock,
    queue_business_cancel_emails,
    queue_new_rescue_alert,
    queue_reservation_email,
)
from app.services.rescue_payment import paid_open_order_ids, queue_paid_refunds
from app.services.rescue_reads import city_in_pilot
from app.services.rescue_writes import cancel_whole_offer, publish_offer
from app.utils.clock import israel_today, utc_now

logger = logging.getLogger(__name__)


def _offer_for_update(db: Session, offer_id: UUID) -> RescueOffer:
    """Load the offer with its row locked.

    MEH-773, via group_buys.py:238-258: without the lock two reservations can
    both read `qty_left = 1` and both decrement, overselling the bag. The
    `0 <= qty_left <= qty_total` CHECK then turns the loser into a failed
    transaction instead of negative stock — the lock is what makes it a clean
    409 instead.

    populate_existing() (MEH-2865 review): the offer is usually already in the
    session — `_order_or_404` loaded `order.offer` before the lock — and
    without it the query takes the lock but hands back that cached object, so
    `qty_left` is the value from BEFORE the lock. cancel_order then put bags
    back on top of a stale count. Same trap as auth.py's "DO NOT drop
    populate_existing()".
    """
    offer = (
        db.query(RescueOffer)
        .filter(RescueOffer.id == offer_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not offer:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=api_error_detail("rescue_bag_not_found", "הסל לא נמצא"),
        )
    return offer


def create_offer_for(
    db: Session,
    current_user: User,
    body: RescueOfferCreate,
    background_tasks: BackgroundTasks,
    *,
    dry_run: bool = False,
) -> RescueOffer:
    """The create route's work after its gates, shared with the owner MCP tool
    (services/mcp_owner_rescue.py): image ownership, the AI check of an item's
    text, the insert and the new-bag alert. The caller runs the flag and
    capability gates first. `dry_run`: every check but the AI one, no commit;
    the caller rolls back (services/mcp_confirm_token.py)."""
    # MEH-4421: an item's photo must be the caller's own upload (MEH-3247),
    # as on every route that stores an image.
    assert_own_new_images(current_user, body.item_image_url)
    # MEH-4421 · MEH-4242: an item's name and description print on public
    # pages, so they get the AI check of every other public text, before
    # anything is written. A bag sends neither, so it costs no AI call.
    if not dry_run and (body.item_name or body.item_description):
        owner = db.get(Producer, current_user.producer_id)
        approved_edit_moderation.check_item(
            background_tasks,
            owner,
            None,
            body.model_dump(include={"item_name", "item_description"}),
            "rescue_item",
            bool(current_user.is_test or (owner is not None and owner.is_test)),
        )
    offer, producer = publish_offer(
        db,
        user=current_user,
        body=body,
        today=israel_today(),
        in_pilot=city_in_pilot,
        dry_run=dry_run,
    )
    if dry_run:
        return offer
    # MEH-3537: what gets queued lives in services/rescue_notify.py.
    queue_new_rescue_alert(
        background_tasks, db, producer, offer, RescueClock(israel_today(), utc_now())
    )
    return offer


def cancel_offer_for(
    db: Session, current_user: User, offer_id: UUID, background_tasks: BackgroundTasks
) -> RescueOffer:
    """The cancel route's work, shared with the owner MCP tool: cancel the
    offer and its open reservations, email the buyers, refund mail for paid."""
    paid_ids = paid_open_order_ids(db, offer_id)
    offer, buyer_ids = cancel_whole_offer(
        db, user=current_user, offer_id=offer_id, lock=_offer_for_update
    )
    try:
        queue_business_cancel_emails(
            background_tasks, db, offer, buyer_ids, israel_today()
        )
    except Exception as exc:  # the cancel is committed; a mail never undoes it
        capture_background_exception(exc, task="rescue_business_cancel_email")
        rollback_or_log(db, "rescue_business_cancel_email")
    _refund_paid_after_cancel(background_tasks, db, offer, paid_ids)
    return offer


def _refund_paid_after_cancel(
    background_tasks: BackgroundTasks, db: Session, offer: RescueOffer, ids: list[UUID]
) -> None:
    """MEH-3897: the orders read as paid before a whole-offer cancel that are
    now cancelled get the owners' refund email (queue_paid_refunds)."""
    if not ids:
        return
    orders = (
        db.query(RescueOrder)
        .filter(RescueOrder.id.in_(ids), RescueOrder.status == "cancelled")
        .all()
    )
    queue_paid_refunds(background_tasks, db, {offer.id: offer}, orders)


def mail_reservation(
    background_tasks: BackgroundTasks,
    db: Session,
    user: User,
    offer: RescueOffer,
    order: RescueOrder,
) -> None:
    """Queue the two emails of a committed reservation; never raises."""
    # The reservation is committed. Nothing about preparing the email may turn
    # it into a 500: the buyer would read that as "not reserved" and retry.
    try:
        queue_reservation_email(
            background_tasks,
            user,
            offer,
            order,
            RescueClock(israel_today(), utc_now()),
        )
    except Exception as exc:  # noqa: BLE001 — fail-open by design (MEH-2715)
        capture_background_exception(exc, task="rescue_reservation_email")
        rollback_or_log(db, "rescue_reservation_email")
        logger.error("rescue reservation email not queued: %s", type(exc).__name__)
    # Apart from the buyer's: one that failed must not cost the business its own.
    try:
        queue_business_reservation_email(  # MEH-3313
            background_tasks, db, offer, order, today=israel_today()
        )
    except Exception as exc:  # noqa: BLE001 — fail-open by design (MEH-2715)
        capture_background_exception(exc, task="rescue_business_reservation_email")
        rollback_or_log(db, "rescue_business_reservation_email")
        logger.error(
            "rescue business reservation email not queued: %s", type(exc).__name__
        )
