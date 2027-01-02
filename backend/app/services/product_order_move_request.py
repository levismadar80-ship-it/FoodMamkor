# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here
"""
Module:   product_order_move_request
Purpose:  After the business confirmed her order, a buyer asks for another time
          or another address in the same city; the business accepts or
          declines, and until then the order stays as it was.
Touches:  product_orders: the asked_* columns, change_asked_at, change_asks and
          change_answer; on "accept" also the slot, the agreed hour, the
          address and the arrival answer, with one product_order_events row of
          an unchanged status. Owes the messages of both sides
          (product_order_outbox, order_destination_outbox).
Does NOT: change the order's status, its products, its price or its city: the
          delivery fee is the city's. Does NOT move the day of a parcel or of a
          custom request, nor of an order whose business switched between hours
          and whole days since. Does NOT commit.
Related:  app/services/product_order_moved.py (reading a request),
          app/services/product_order_actions.py (business_propose_change, the
          other direction), app/routers/product_order_buyer.py,
          app/routers/product_order_edit.py
History:  MEH-4467 (creation; Sapir 29/12/2026)
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models import Producer
from app.models.product_orders import (
    ProducerOrderSettings,
    ProductOrder,
    ProductOrderEvent,
    ProductOrderNotification,
)
from app.models.utc_datetime import as_utc
from app.services import (
    order_destination_outbox,
    order_places,
    product_daily_stock,
    product_group_hours,
    product_lead_days,
    product_weekdays,
)
from app.services import product_order_actions as actions
from app.services import product_order_moved as moved
from app.services import product_order_outbox as outbox
from app.services import product_order_update_message as update_message
from app.services.product_order_create import SLOT_GONE_DETAIL
from app.services.product_order_facts import _day, _hhmm
from app.services.product_order_handover import (
    agreed_end,
    agreed_start,
    refuse_bad_hour,
)
from app.services.product_order_menu import offered_slots
from app.services.product_order_slots import Slot
from app.services.product_order_state import Actor
from app.utils.clock import ISRAEL_TZ, utc_now

NOT_POSSIBLE_DETAIL = api_error_detail(
    "order_ask_not_possible",
    "אי אפשר לבקש עכשיו שינוי בהזמנה הזאת. אפשר לפנות ישירות לבית העסק",
)
NOTHING_ASKED_DETAIL = api_error_detail(
    "order_ask_nothing", "עוד לא מילאתם מה לשנות בהזמנה"
)
REQUEST_GONE_DETAIL = api_error_detail(
    "order_request_gone", "הבקשה הזאת כבר לא מחכה לתשובה. רעננו את הדף"
)
REQUEST_PASSED_DETAIL = api_error_detail(
    "order_request_passed", "המועד שביקשו כבר עבר, ולכן אי אפשר לאשר אותו"
)
_REMINDERS = ("day_before", "day_of")


def _ask_error(code: int, detail: dict[str, Any]) -> HTTPException:
    return HTTPException(status_code=code, detail=detail)


def _business_rules(
    db: Session, order: ProductOrder
) -> tuple[Producer, ProducerOrderSettings] | None:
    producer = db.query(Producer).filter(Producer.id == order.producer_id).one()
    row = (
        db.query(ProducerOrderSettings)
        .filter(ProducerOrderSettings.producer_id == order.producer_id)
        .first()
    )
    return None if row is None else (producer, row)


def _refuse_day(
    db: Session, producer: Producer, order: ProductOrder, slot: Slot, now: datetime
) -> None:
    """The product rules of a new order (product_order_create._check_products),
    on the day she asks for; its own units are not counted twice."""
    ids = [line.product_id for line in order.items if line.product_id is not None]
    start = slot.start
    product_weekdays.refuse_closed_day(db, ids, start)
    product_weekdays.refuse_out_of_season(db, ids, start)
    product_lead_days.refuse_too_soon(db, ids, start, now)
    product_daily_stock.refuse_over_limit(
        db, order.producer_id, list(order.items), start, exclude_order=order.id
    )


def _inside(window: tuple[datetime, datetime], start: Any, end: Any) -> bool:
    return as_utc(start) <= as_utc(window[0]) and as_utc(window[1]) <= as_utc(end)


def _refuse_hour(
    db: Session,
    business: tuple[Producer, ProducerOrderSettings],
    order: ProductOrder,
    slot: Slot,
) -> None:
    producer, row = business
    ids = [line.product_id for line in order.items if line.product_id is not None]
    product_group_hours.refuse_outside_hours(
        db, producer, ids, slot.start, day_mode=bool(order.time_coordinated)
    )
    if not order.time_coordinated or order.handover_start is None:
        return
    # The hour agreed for the old day, on the new one. A shorter day does not
    # reach it; an hour the two agreed outside the old day's hours stays theirs.
    window = moved.window_on(order, slot.start, slot.end)
    was_inside = _inside(
        (agreed_start(order), agreed_end(order)), order.slot_start, order.slot_end
    )
    if was_inside and not _inside(window, slot.start, slot.end):
        raise _ask_error(status.HTTP_409_CONFLICT, SLOT_GONE_DETAIL)
    start, end = (at.astimezone(ISRAEL_TZ) for at in window)
    refuse_bad_hour(order, start, end, bool(row.shabbat_observant))


def _open_slots(
    db: Session,
    business: tuple[Producer, ProducerOrderSettings],
    order: ProductOrder,
    now: datetime,
) -> list[Slot]:
    """The times on offer to a buyer now that suit how this order is handed
    over, without the one it has."""
    producer, row = business
    by_day = bool(row.time_mode == "day")
    if not moved.may_move_day(order) or by_day != bool(order.time_coordinated):
        return []
    has_alcohol = any(line.contains_alcohol for line in order.items)
    taken = as_utc(order.slot_start)  # type: ignore[arg-type]  # legacy Column annotation
    return [
        slot
        for slot in offered_slots(db, producer, row, now)
        if slot.fulfilment == order.fulfilment
        and as_utc(slot.start) != taken
        and (slot.alcohol_ok or not has_alcohol)
        and order_places.same_place(slot, order)
    ]


def _fits(check: Any, *facts: Any) -> bool:
    try:
        check(*facts)
    except HTTPException:
        return False
    return True


def change_options(db: Session, order: ProductOrder) -> dict[str, Any]:
    """What she can ask for now: the times, and whether another address."""
    now = utc_now()
    business = _business_rules(db, order)
    if business is None or not moved.can_ask(order, now):
        raise _ask_error(status.HTTP_409_CONFLICT, NOT_POSSIBLE_DETAIL)
    open_day: dict[Any, bool] = {}
    slots = []
    for slot in _open_slots(db, business, order, now):
        day = as_utc(slot.start).astimezone(ISRAEL_TZ).date()
        if day not in open_day:
            open_day[day] = _fits(_refuse_day, db, business[0], order, slot, now)
        if open_day[day] and _fits(_refuse_hour, db, business, order, slot):
            slots.append({"start": as_utc(slot.start), "end": as_utc(slot.end)})
    # Two windows of one place can hold the same hour.
    unique = {slot["start"]: slot for slot in slots}
    return {"slots": list(unique.values()), "address": moved.may_move_address(order)}


def _locked_for_move(db: Session, order_id: Any) -> ProductOrder:
    """The business before the order, as every move that counts a day's stock."""
    producer_id = (
        db.query(ProductOrder.producer_id).filter(ProductOrder.id == order_id).scalar()
    )
    actions.lock_business(db, producer_id)
    return actions.lock_order(db, order_id)


def ask_change(
    db: Session, order_id: Any, slot_start: datetime | None, address: str | None
) -> ProductOrder:
    order = _locked_for_move(db, order_id)
    now = utc_now()
    business = _business_rules(db, order)
    if business is None or not moved.can_ask(order, now):
        raise _ask_error(status.HTTP_409_CONFLICT, NOT_POSSIBLE_DETAIL)
    if not moved.may_move_address(order) or address == order.delivery_address:
        address = None
    if slot_start is None and address is None:
        raise _ask_error(status.HTTP_422_UNPROCESSABLE_CONTENT, NOTHING_ASKED_DETAIL)
    if slot_start is not None:
        wanted = as_utc(slot_start)
        slot = next(
            (
                s
                for s in _open_slots(db, business, order, now)
                if as_utc(s.start) == wanted
            ),
            None,
        )
        if slot is None:
            raise _ask_error(status.HTTP_409_CONFLICT, SLOT_GONE_DETAIL)
        _refuse_day(db, business[0], order, slot, now)
        _refuse_hour(db, business, order, slot)
        order.asked_slot_start = slot.start  # type: ignore[assignment]  # legacy Column annotation
        order.asked_slot_end = slot.end  # type: ignore[assignment]  # legacy Column annotation
    order.asked_address = address  # type: ignore[assignment]  # legacy Column annotation
    order.change_asked_at = now  # type: ignore[assignment]  # legacy Column annotation
    order.change_answer = None  # type: ignore[assignment]  # legacy Column annotation
    order.change_asks = int(order.change_asks or 0) + 1  # type: ignore[assignment]  # legacy Column annotation
    order.updated_at = now  # type: ignore[assignment]  # legacy Column annotation
    outbox._owe(db, order, "change_asked", ("whatsapp", "email"), now, again=True)
    order_destination_outbox.owe_news(db, order, "change_asked", now, again=True)
    db.flush()
    return order


def _move_to(db: Session, order: ProductOrder, now: datetime) -> str:
    """Put the order on the time she asked for. Returns the history's words."""
    window = moved.asked_window(order)
    assert window is not None
    if window[0] <= now:
        raise _ask_error(status.HTTP_409_CONFLICT, REQUEST_PASSED_DETAIL)
    # The day may have sold out since she asked.
    product_daily_stock.refuse_over_limit(
        db,
        order.producer_id,
        list(order.items),
        order.asked_slot_start,  # type: ignore[arg-type]  # legacy Column annotation
        exclude_order=order.id,
    )
    was = _when_text(agreed_start(order), agreed_end(order))
    timed = order.time_coordinated and order.handover_start is not None
    order.slot_start = order.asked_slot_start
    order.slot_end = order.asked_slot_end
    order.handover_start, order.handover_end = window if timed else (None, None)  # type: ignore[assignment]  # legacy Column annotation
    order.late_from_start = None  # type: ignore[assignment]  # legacy Column annotation
    # Her answer to the old time's reminder no longer holds.
    order.arrival_asked_at = None  # type: ignore[assignment]  # legacy Column annotation
    order.arrival_confirmed_at = None  # type: ignore[assignment]  # legacy Column annotation
    order.arrival_cant_at = None  # type: ignore[assignment]  # legacy Column annotation
    _remind_anew(db, order, now)
    return f"המועד החדש {_when_text(*window)}, במקום {was}"


def _when_text(start: datetime, end: datetime) -> str:
    # The marks keep start before end inside Hebrew text, as in the emails.
    return f"{_day(start)} {_hhmm(start)}\u200e–\u200e{_hhmm(end)}"


def _remind_anew(db: Session, order: ProductOrder, now: datetime) -> None:
    """The reminders of the old time are dropped and the new time's are owed.
    One being sent at this very moment is left alone, and then none is owed
    anew: its sender holds the row and is about to want this order's, so
    waiting for it here would lock the two against each other."""
    waiting = db.query(ProductOrderNotification).filter(
        ProductOrderNotification.order_id == order.id,
        ProductOrderNotification.kind.in_(_REMINDERS),
        ProductOrderNotification.outcome == "pending",
    )
    free = waiting.with_for_update(skip_locked=True).all()
    if waiting.count() > len(free):
        return
    for row in free:
        row.outcome, row.last_error = "skipped", "moved"  # type: ignore[assignment]  # legacy Column annotation
    db.flush()
    outbox._owe_reminders(db, order, now, again=True)


def answer_change(
    db: Session, order_id: Any, actor: Actor, asked_at: datetime, accept: bool
) -> ProductOrder:
    """The business's yes or no, to the request it saw (`asked_at`)."""
    order = _locked_for_move(db, order_id)
    asked = order.change_asked_at
    if (
        str(order.status) != "confirmed"
        or asked is None
        or as_utc(asked) != as_utc(asked_at)  # type: ignore[arg-type]  # legacy Column annotation
    ):
        raise _ask_error(status.HTTP_409_CONFLICT, REQUEST_GONE_DETAIL)
    now = utc_now()
    if accept:
        said = []
        if order.asked_slot_start is not None:
            said.append(_move_to(db, order, now))
        if order.asked_address is not None:
            order.delivery_address = order.asked_address
            # Never the address itself: a note outlives it.
            said.append("כתובת חדשה")
        db.add(
            ProductOrderEvent(
                order_id=order.id,
                from_status=str(order.status),
                to_status=str(order.status),
                actor=actor.kind,
                actor_user_id=actor.user_id,
                note=f"{moved.MOVED_NOTE} {', '.join(said)}",
            )
        )
    moved.clear_request(order)
    order.change_answer = "accepted" if accept else "declined"  # type: ignore[assignment]  # legacy Column annotation
    order.updated_at = now  # type: ignore[assignment]  # legacy Column annotation
    update_message.owe_update(db, order, "change_answered", timedelta())
    db.flush()
    return order
