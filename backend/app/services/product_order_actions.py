"""
Module:   product_order_actions
Purpose:  Everything that happens to an order after it was sent: the buyer
          cancels or accepts a proposed change; the business confirms,
          declines, proposes a change, marks ready, hands over, reports a
          no-show or cancels. Also the pickup code.
Touches:  DB table product_orders (the columns around a move: final total,
          pickup code, the proposal) and, through product_order_state, the
          status and the event log. Locks the order row; a move that assigns
          a pickup code locks the business row first. Does not commit.
Does NOT: assign `status` — product_order_state.apply_transition is the only
          writer (tests/test_meh3263_order_route.py scans for it).
          Does NOT check who is asking: the routes resolve the order for the
          caller (token, account or own business) before calling in.
          Does NOT notify anyone (stage 3 of MEH-3216).
Related:  app/services/product_order_state.py (the moves),
          app/services/product_order_create.py (creation),
          app/routers/product_order_buyer.py, product_order_business.py
History:  MEH-3263 (creation; stage 2b of MEH-3216); MEH-3768 (a business
          leaving the site: its unaccepted orders are closed by the system)
"""

import secrets
from datetime import datetime, time, timedelta
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.constants import PICKUP_CODE_DIGITS  # MEH-4443
from app.api_errors import api_error_detail
from app.models.models import Producer
from app.models.product_orders import (
    PRODUCT_ORDER_ACCEPTED_STATUSES,
    PRODUCT_ORDER_CODE_STATUSES,
    PRODUCT_ORDER_WAITING_STATUSES,
    ProducerOrderSettings,
    ProductOrder,
)
from app.services import billing_ledger, order_places, product_daily_stock
from app.services.product_order_clock import answer_deadline
from app.services.product_order_handover import (
    agreed_end,
    agreed_start,
    answer_by,
    change_answer_by,
    handover_window,
    set_handover,
)
from app.services.product_order_menu import offered_slots
from app.services.product_order_state import (
    Actor,
    GIFT_RECIPIENT_RETENTION,
    SYSTEM,
    InvalidTransition,
    apply_transition,
    reopen_no_show,
)
from app.utils.clock import utc_now

_ALL_CODES = 10**PICKUP_CODE_DIGITS
# How long the buyer has to answer a change the business proposed; the timer
# that enforces it is stage 3.
PROPOSAL_ANSWER_WINDOW = timedelta(hours=24)

NOT_FOUND_DETAIL = api_error_detail("order_not_found", "ההזמנה לא נמצאה")
CUTOFF_PASSED_DETAIL = api_error_detail(
    "order_cancel_cutoff_passed",
    "כבר אי אפשר לבטל את ההזמנה באתר. צריך לפנות ישירות לבית העסק",
)
# MEH-1943: the copy lives in he.json error.api.order_needs_final_total.
NEEDS_FINAL_TOTAL_DETAIL = api_error_detail(
    "order_needs_final_total",
    "בהזמנה יש מוצר במחיר משוער. צריך לקבוע סכום סופי לפני האישור",
)
NO_CODES_DETAIL = "אי אפשר לאשר הזמנות נוספות כרגע. צריך לסגור קודם הזמנות שכבר נמסרו"
WRONG_PICKUP_CODE_DETAIL = "הקוד לא תואם להזמנה הזאת"
# MEH-1943: names the «לא הגיעו» button, so the copy lives in he.json.
TOO_EARLY_NO_SHOW_DETAIL = api_error_detail(
    "order_no_show_too_early", 'אפשר לסמן "הלקוח לא הגיע" רק אחרי המועד שנקבע להזמנה'
)
# MEH-4293: a parcel is not collected, so nobody can fail to come for it.
SHIPPING_NO_SHOW_DETAIL = api_error_detail(
    "order_no_show_shipping", 'אי אפשר לסמן "הלקוח לא הגיע" בהזמנה שנשלחת בחבילה'
)
# MEH-4876: the nightly purge took the address, so it cannot be delivered again.
DELIVERY_ERASED_DETAIL = api_error_detail(
    "order_delivery_erased", "הפרטים למשלוח כבר נמחקו, ולכן אי אפשר להחזיר את ההזמנה"
)
PROPOSED_SLOT_DETAIL = "המועד המוצע לא נמצא בחלונות הזמן של בית העסק"
SLOT_PASSED_DETAIL = "מועד ההזמנה כבר עבר, ולכן אי אפשר לאשר אותה"
# MEH-4390: a custom request has no price the buyer saw; the business sends
# one («שליחת מחיר», a proposal with a total) and the buyer accepts it.
# MEH-1943 shape: the copy lives in messages/*.json under error.api.<code>.
CUSTOM_NEEDS_PRICE_DETAIL = api_error_detail(
    "custom_request_needs_price", "לבקשה אישית שולחים מחיר, והלקוחה מאשרת אותו"
)
CUSTOM_PROPOSAL_TOTAL_DETAIL = api_error_detail(
    "custom_request_proposal_total", "בבקשה אישית צריך לכתוב מחיר"
)
PROPOSAL_PASSED_DETAIL = api_error_detail(
    "order_proposal_passed", "המועד שהוצע כבר עבר. צריך לפנות ישירות לבית העסק"
)
FINAL_TOTAL_FIXED_DETAIL = (
    "בהזמנה במחיר קבוע הסכום כבר ידוע. כדי לשנות אותו צריך להציע שינוי"
)
FINAL_TOTAL_TOO_HIGH_DETAIL = (
    "הסכום הסופי גבוה מההערכה שהוצגה בהזמנה. כדי לקבוע סכום גבוה יותר צריך להציע שינוי"
)


def _refused_move(refused: InvalidTransition) -> HTTPException:
    return HTTPException(
        status_code=(
            status.HTTP_403_FORBIDDEN if refused.forbidden else status.HTTP_409_CONFLICT
        ),
        detail=refused.detail,
    )


def _move(db: Session, order: ProductOrder, to: str, actor: Actor, note: Any) -> None:
    try:
        apply_transition(db, order, to, actor, note)
    except InvalidTransition as refused:
        raise _refused_move(refused) from refused


def lock_order(db: Session, order_id: Any) -> ProductOrder:
    """Re-read the order under a row lock: a business confirming while the
    buyer cancels must see each other's result, not overwrite it."""
    order = (
        db.query(ProductOrder)
        .filter(ProductOrder.id == order_id)
        .populate_existing()
        # NO KEY UPDATE: movers still wait for each other, but the sender may add
        # a message row for this order, which it does while it holds another row
        # this mover may be waiting for (MEH-4467, a deadlock otherwise).
        .with_for_update(key_share=True)
        .first()
    )
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NOT_FOUND_DETAIL
        )
    return order


def lock_business(db: Session, producer_id: Any) -> None:
    """Taken BEFORE the order row by every move that assigns a pickup code,
    the same order of locks as order creation."""
    db.query(Producer.id).filter(Producer.id == producer_id).with_for_update(
        key_share=True
    ).first()


def _codes_in_use(db: Session, order: ProductOrder) -> set[str]:
    """The codes of this business's other orders that can still be handed over."""
    return {
        code
        for (code,) in db.query(ProductOrder.pickup_code).filter(
            ProductOrder.producer_id == order.producer_id,
            ProductOrder.status.in_(PRODUCT_ORDER_CODE_STATUSES),
            ProductOrder.pickup_code.isnot(None),
            ProductOrder.id != order.id,
        )
    }


def assign_pickup_code(db: Session, order: ProductOrder) -> None:
    """Give a confirmed order four digits no other order of this business
    that can still be handed over is using.

    The caller holds the business row locked, so the read below cannot race;
    the partial unique index (uq_product_orders_open_pickup_code) is the
    backstop if a caller ever forgets.
    """
    in_use = _codes_in_use(db, order)
    if len(in_use) >= _ALL_CODES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=NO_CODES_DETAIL
        )
    while True:
        code = f"{secrets.randbelow(_ALL_CODES):0{PICKUP_CODE_DIGITS}d}"
        if code not in in_use:
            order.pickup_code = code  # type: ignore[assignment]
            return


def clear_proposal(order: ProductOrder) -> None:
    """Called on every move out of `change_proposed`, so a proposal nobody
    accepted does not stay on a closed order."""
    order.proposed_slot_start = None  # type: ignore[assignment]
    order.proposed_slot_end = None  # type: ignore[assignment]
    order.proposed_total_agorot = None  # type: ignore[assignment]
    order.proposal_note = None  # type: ignore[assignment]


def cutoff_for(order: ProductOrder, today: int) -> int:
    """MEH-4900: the hours the buyer saw when she sent. A business that changes
    them later can give her more time to cancel, never less. An order from
    before the column follows the setting of today."""
    sent_with = order.cancel_cutoff_hours
    return today if sent_with is None else min(int(sent_with), today)


def cutoff_hours(db: Session, order: ProductOrder) -> int:
    row = (
        db.query(ProducerOrderSettings.cancel_cutoff_hours)
        .filter(ProducerOrderSettings.producer_id == order.producer_id)
        .first()
    )
    return cutoff_for(order, int(row[0]) if row is not None else 0)


def cancel_deadline(start: datetime, cutoff: int) -> datetime:
    """The last moment an agreed order can be cancelled."""
    return start - timedelta(hours=cutoff)


def cancel_until(order: ProductOrder, cutoff: int, now: datetime) -> datetime | None:
    """The deadline to show the buyer after sending, or None when there is no
    true one: closed or packed, already passed, or the hour is still open (a
    day order moves the deadline when the hour is agreed)."""
    if order.status not in ("pending", "change_proposed", "confirmed"):
        return None
    if order.time_coordinated and order.handover_start is None:
        return None
    start = agreed_start(order)
    if order.status == "change_proposed":
        # A day order's proposal carries its hour in handover_start.
        offered = order.handover_start or order.proposed_slot_start
        start = offered or start  # type: ignore[assignment]
    if start is None:
        return None
    deadline = cancel_deadline(start, cutoff)
    return deadline if now <= deadline else None


def buyer_can_cancel(order: ProductOrder, cutoff: int, now: datetime) -> bool:
    """A request not yet agreed can always be withdrawn; an agreed order only
    until the business's cutoff before the slot; a packed one not at all."""
    if order.status in PRODUCT_ORDER_WAITING_STATUSES:
        return True
    if order.status == "confirmed":
        # MEH-4012: a day order's cutoff runs from the agreed hour.
        return bool(now <= cancel_deadline(agreed_start(order), cutoff))
    return False


# --- the buyer ---------------------------------------------------------------


def buyer_cancel(db: Session, order_id: Any, actor: Actor) -> ProductOrder:
    order = lock_order(db, order_id)
    cutoff = cutoff_hours(db, order)
    # A packed (`ready`) order gets the same answer as one past the cutoff:
    # where to turn, not the state machine's "not allowed".
    if order.status in PRODUCT_ORDER_ACCEPTED_STATUSES and not buyer_can_cancel(
        order, cutoff, utc_now()
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=CUTOFF_PASSED_DETAIL
        )
    _move(db, order, "cancelled", actor, None)
    clear_proposal(order)
    return order


def buyer_accept_change(db: Session, order: ProductOrder, actor: Actor) -> ProductOrder:
    lock_business(db, order.producer_id)
    order = lock_order(db, order.id)
    # MEH-3263: an order confirmed after its slot could be reported as a
    # no-show at once, for a hand-over nobody was ever told to come to.
    # MEH-4012: a day order's proposal carries its hour (handover_start).
    deadline = change_answer_by(order)  # MEH-4467: a parcel's, its day's end
    if order.status == "change_proposed" and utc_now() >= deadline:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=PROPOSAL_PASSED_DETAIL
        )
    # MEH-3296: the agreed slot is copied BEFORE the move, so the «מחר»
    # reminder the move writes is timed off the slot the buyer accepted.
    if order.proposed_slot_start is not None:
        # Daily stock: the new day may have sold out since the proposal.
        product_daily_stock.refuse_over_limit(
            db,
            order.producer_id,
            list(order.items),
            order.proposed_slot_start,  # type: ignore[arg-type]
            exclude_order=order.id,
        )
        order.slot_start = order.proposed_slot_start
        order.slot_end = order.proposed_slot_end
        # MEH-4467: the buyer's answer to the old time's reminder no longer
        # holds; the new time's reminder asks again.
        order.arrival_asked_at = None  # type: ignore[assignment]
        order.arrival_confirmed_at = None  # type: ignore[assignment]
        order.arrival_cant_at = None  # type: ignore[assignment]
    if order.is_custom and not order.proposed_total_agorot:
        # MEH-4390: never confirm a custom request without a price (a second
        # wall behind business_propose_change).
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=CUSTOM_NEEDS_PRICE_DETAIL
        )
    _move(db, order, "confirmed", actor, None)
    order.final_total_agorot = (
        order.proposed_total_agorot
        if order.proposed_total_agorot is not None
        else order.estimated_total_agorot
    )
    clear_proposal(order)
    assign_pickup_code(db, order)
    return order


# --- the business ------------------------------------------------------------


def _check_confirmable(
    order: ProductOrder, has_estimate: bool, final_total_agorot: int | None
) -> None:
    """What a business may do on its own word. The slot must still be ahead
    (a late confirm followed by «no-show» would block a buyer who was never
    told to come). The final total is hers to set only where the buyer was
    shown an estimate, and only up to the figure shown; anything above it, or
    any change to a fixed price, needs the buyer's yes — propose-change."""
    # MEH-4012: a day order can be agreed until its day's span ends.
    if utc_now() >= answer_by(order):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=SLOT_PASSED_DETAIL
        )
    check_final_total(order, has_estimate, final_total_agorot)


def check_final_total(
    order: ProductOrder, has_estimate: bool, final_total_agorot: int | None
) -> None:
    """The price half of the rule above; an AI app's preview asks it too, so it
    never tells the owner a sum the confirmation would refuse."""
    detail: dict[str, Any] | str | None = None
    if has_estimate and final_total_agorot is None:
        detail = NEEDS_FINAL_TOTAL_DETAIL
    elif not has_estimate and final_total_agorot is not None:
        detail = FINAL_TOTAL_FIXED_DETAIL
    elif final_total_agorot is not None and final_total_agorot > int(
        order.estimated_total_agorot
    ):
        detail = FINAL_TOTAL_TOO_HIGH_DETAIL
    if detail is not None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=detail
        )


def business_confirm(  # noqa: PLR0913 — MEH-4012 adds the agreed hour
    db: Session,
    order_id: Any,
    actor: Actor,
    final_total_agorot: int | None,
    handover: tuple[time | None, time | None] = (None, None),
) -> ProductOrder:
    producer_id = (
        db.query(ProductOrder.producer_id).filter(ProductOrder.id == order_id).scalar()
    )
    lock_business(db, producer_id)
    order = lock_order(db, order_id)
    has_estimate = any(line.price_is_estimate for line in order.items)
    if order.is_custom and order.status == "pending":
        # MEH-4390: confirming would bind the buyer to a price she never saw
        # (the estimate is 0). The price goes through a proposal she accepts.
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=CUSTOM_NEEDS_PRICE_DETAIL
        )
    if order.status == "pending":
        _check_confirmable(order, has_estimate, final_total_agorot)
        # MEH-4012: a day order is confirmed with the hour agreed for it.
        set_handover(order, *handover, _observant(db, order.producer_id))
    _move(db, order, "confirmed", actor, None)
    if final_total_agorot is None:
        final_total_agorot = int(order.estimated_total_agorot)
    order.final_total_agorot = final_total_agorot  # type: ignore[assignment]
    assign_pickup_code(db, order)
    return order


def _observant(db: Session, producer_id: Any) -> bool:
    found = (
        db.query(ProducerOrderSettings.shabbat_observant)
        .filter(ProducerOrderSettings.producer_id == producer_id)
        .scalar()
    )
    return bool(found)


def preview_business_handover(
    db: Session,
    order: ProductOrder,
    handover: tuple[time | None, time | None],
    on_slot: datetime | None = None,
) -> tuple[datetime, datetime] | None:
    """Calculate the same handover as the write, without mutating the order."""
    return handover_window(
        order, *handover, _observant(db, order.producer_id), on_slot=on_slot
    )


def business_propose_change(  # noqa: PLR0913 — one argument per proposal field
    db: Session,
    order_id: Any,
    actor: Actor,
    slot_start: datetime | None,
    total_agorot: int | None,
    note: str,
    handover: tuple[time | None, time | None] = (None, None),
) -> ProductOrder:
    producer_id = (
        db.query(ProductOrder.producer_id).filter(ProductOrder.id == order_id).scalar()
    )
    # The business lock first, as everywhere: a new slot is checked against
    # the day's stock, and two moves onto one day must not both pass.
    lock_business(db, producer_id)
    order = lock_order(db, order_id)
    if order.is_custom and not total_agorot:
        # MEH-4390: accepting a proposal without a total (or a total of 0)
        # would confirm the request at 0 ₪ (buyer_accept_change).
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=CUSTOM_PROPOSAL_TOTAL_DETAIL,
        )
    if total_agorot is None and any(line.price_is_estimate for line in order.items):
        # MEH-4467: the buyer's yes confirms the order, and with no sum it was
        # confirmed at the estimate (the top of a price range). business_confirm
        # asks for the final sum on the same rule.
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=NEEDS_FINAL_TOTAL_DETAIL,
        )
    now = utc_now()
    if slot_start is not None:
        producer = db.query(Producer).filter(Producer.id == order.producer_id).one()
        row = (
            db.query(ProducerOrderSettings)
            .filter(ProducerOrderSettings.producer_id == order.producer_id)
            .one()
        )
        has_alcohol = any(line.contains_alcohol for line in order.items)
        # The business's own windows, without the notice it asks of buyers.
        slot = next(
            (
                s
                for s in offered_slots(db, producer, row, now, as_business=True)
                if s.start == slot_start
                and s.fulfilment == order.fulfilment
                and (s.alcohol_ok or not has_alcohol)
                # MEH-4180: a new hour at the order's own point or zone, so
                # the buyer is not sent to a place that has no such hour.
                and order_places.same_place(s, order)
            ),
            None,
        )
        if slot is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail=PROPOSED_SLOT_DETAIL
            )
        product_daily_stock.refuse_over_limit(
            db, order.producer_id, list(order.items), slot.start, exclude_order=order.id
        )
        order.proposed_slot_start = slot.start  # type: ignore[assignment]
        order.proposed_slot_end = slot.end  # type: ignore[assignment]
    # MEH-4012: a buyer's yes confirms the order, so a day order's proposal
    # carries the hour it is confirmed for, on the proposed day.
    set_handover(
        order,
        *handover,
        _observant(db, order.producer_id),
        on_slot=order.proposed_slot_start or order.slot_start,  # type: ignore[arg-type]
    )
    _move(db, order, "change_proposed", actor, note)
    order.proposed_total_agorot = total_agorot  # type: ignore[assignment]
    order.proposal_note = note  # type: ignore[assignment]
    # MEH-3956: the buyer's answer is due before the slot she would agree to
    # (MEH-4012: a day order's, before the hour it carries; MEH-4467: a
    # parcel's, before its dispatch day ends). The accept check reads the same.
    order.expires_at = answer_deadline(  # type: ignore[assignment]
        now, PROPOSAL_ANSWER_WINDOW.total_seconds() / 3600, change_answer_by(order)
    )
    return order


def business_hand_over(
    db: Session,
    order_id: Any,
    actor: Actor,
    pickup_code: str | None,
    tracking_number: str | None = None,
) -> ProductOrder:
    from app.services.product_order_parcel import keep_tracking  # import cycle

    order = lock_order(db, order_id)
    if tracking_number is not None:  # before the move: its message carries it
        keep_tracking(order, tracking_number)
    if pickup_code is not None and pickup_code != order.pickup_code:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=WRONG_PICKUP_CODE_DETAIL
        )
    _move(db, order, "handed", actor, None)
    # A test business's order is never billed, also after the business is shown
    # again: the summaries read `is_test` as it is on the day (refs MEH-4467).
    hidden = db.query(Producer.is_test).filter(Producer.id == order.producer_id)
    if not hidden.scalar():
        billing_ledger.record_product_order_handed(db, order)  # MEH-4320
    return order


def check_no_show(order: ProductOrder) -> None:
    """409 for a parcel, or before the agreed time has passed."""
    if order.fulfilment == "shipping":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=SHIPPING_NO_SHOW_DETAIL
        )
    if utc_now() < agreed_end(order):  # MEH-4012: the agreed hour, if any
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=TOO_EARLY_NO_SHOW_DETAIL
        )


def business_no_show(db: Session, order_id: Any, actor: Actor) -> ProductOrder:
    """Two of the owner's marks close ordering to the buyer's phone for ninety
    days (a mark by the order staff only closes the order, MEH-4467), so it can
    only be said once the slot has actually passed."""
    order = lock_order(db, order_id)
    check_no_show(order)
    _move(db, order, "no_show", actor, None)
    billing_ledger.take_back(db, "product_order", order.id)
    return order


def _delivery_erased(order: ProductOrder) -> bool:
    """MEH-4876: a gift the nightly purge has already taken the address of."""
    closed: Any = order.closed_at
    return bool(
        order.fulfilment == "delivery"
        and not order.delivery_address
        and closed is not None
        and closed < utc_now() - GIFT_RECIPIENT_RETENTION
    )


def business_undo_no_show(db: Session, order_id: Any, actor: Actor) -> ProductOrder:
    """MEH-4770: «הלקוח לא הגיע» was marked by mistake. The no-show count and
    the ninety-day block read the status, so both follow by themselves."""
    producer_id = (
        db.query(ProductOrder.producer_id).filter(ProductOrder.id == order_id).scalar()
    )
    lock_business(db, producer_id)
    order = lock_order(db, order_id)
    if _delivery_erased(order):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=DELIVERY_ERASED_DETAIL
        )
    # While the order was closed its code was free for another order to take.
    # Checked BEFORE the status moves: the open-code unique index would refuse
    # two live orders with one code. An order still open keeps its own code.
    if order.status == "no_show" and (
        order.pickup_code is None or order.pickup_code in _codes_in_use(db, order)
    ):
        assign_pickup_code(db, order)
    try:
        reopen_no_show(db, order, actor)
    except InvalidTransition as refused:
        raise _refused_move(refused) from refused
    if order.buyer_answer == "came":
        # MEH-3180: it answered the mark that is gone now.
        order.buyer_answer = None  # type: ignore[assignment]
        order.buyer_answer_at = None  # type: ignore[assignment]
    return order


def business_simple_move(
    db: Session, order_id: Any, actor: Actor, to_status: str, note: str | None
) -> ProductOrder:
    """decline, ready, cancel: a move with at most a note."""
    order = lock_order(db, order_id)
    _move(db, order, to_status, actor, note)
    if to_status == "cancelled":
        billing_ledger.take_back(db, "product_order", order.id)
    clear_proposal(order)
    return order


# MEH-3768: the on-site orders a business leaving the site never accepted are
# closed by the system; the buyer is owed the «closed» WhatsApp
# (product_order_outbox.on_status: system + a note that is not the account
# deletion's). The ones it accepted stay open, to be handed over.
DELISTED_ORDER_NOTE = "בית העסק הוסר מהאתר"
UNACCEPTED_ORDER_STATUSES = PRODUCT_ORDER_WAITING_STATUSES
ACCEPTED_ORDER_STATUSES = PRODUCT_ORDER_ACCEPTED_STATUSES


def _unaccepted(db: Session, producer_id: Any) -> Any:
    return db.query(ProductOrder).filter(
        ProductOrder.producer_id == producer_id,
        ProductOrder.status.in_(UNACCEPTED_ORDER_STATUSES),
    )


def count_unaccepted_orders(db: Session, producer_id: Any) -> int:
    """MEH-3768: the admin's pre-block count (booking_cancellations
    count_open_bookings) reads the same set the delist cancels."""
    return int(_unaccepted(db, producer_id).count())


def release_unaccepted_orders(db: Session, producer_id: Any) -> tuple[int, bool]:
    """MEH-3768: cancel, as the system, the business's orders it never
    accepted; return (how many, whether accepted ones are still open).
    Row-locked, so a business confirming at the same moment waits and then
    finds the order closed. Does not commit (booking_cancellations' caller)."""
    # REUSES: services/product_order_privacy.py::release_buyer_orders
    # The business row first, in the mode order creation takes it
    # (product_order_create._locked_business): an order being written now
    # commits before this read, or waits and then finds the business gone.
    db.query(Producer).filter(Producer.id == producer_id).with_for_update(
        key_share=True
    ).first()
    # By id, so two multi-row lockers (release_buyer_orders) meet in one order.
    orders = (
        _unaccepted(db, producer_id).order_by(ProductOrder.id).with_for_update().all()
    )
    for order in orders:
        apply_transition(db, order, "cancelled", SYSTEM, DELISTED_ORDER_NOTE)
        clear_proposal(order)
    kept = (
        db.query(ProductOrder.id)
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.status.in_(ACCEPTED_ORDER_STATUSES),
        )
        .first()
        is not None
    )
    return len(orders), kept
