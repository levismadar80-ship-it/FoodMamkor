# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here
"""
Module:   product_order_late
Purpose:  «מתעכבים?»: after confirming an order the business says it runs late
          and gives a new hour on the same day. The buyer's page, the owner's
          card, the calendar feed and every later message read the new hour.
Touches:  product_orders.handover_start / handover_end (the new hour) and
          late_from_start (the first hour, once); one product_order_events
          row, the status unchanged; one late_email notice to the buyer,
          owed and written here, sent by product_order_outbox.
Does NOT: move slot_start / slot_end: daily stock, the slot cap and repeats
          match on them. Does NOT ask the buyer: it is news, not an offer
          («להציע שינוי» asks). Does NOT message her by WhatsApp: no approved
          template; the owner's screen offers a ready text. Does NOT commit.
Related:  app/services/product_order_handover.py (the shared hour rules),
          app/routers/product_order_edit.py
History:  MEH-4035 (creation; Sapir 27/12/2026, help-pages list item 6)
"""

from __future__ import annotations

from datetime import datetime, time, timedelta
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models import Producer, User
from app.models.product_orders import (
    ProductOrder,
    ProductOrderEvent,
    ProductOrderNotification,
)
from app.models.utc_datetime import as_utc
from app.services import product_order_actions as actions
from app.services import product_order_facts as facts
from app.services import product_order_outbox as outbox
from app.services.buyer_language import buyer_words
from app.services.product_order_edit import refuse_past_the_cap
from app.services.product_order_guards import order_settings
from app.services.product_order_handover import (
    agreed_end,
    agreed_start,
    refuse_bad_hour,
)
from app.services.product_order_state import Actor
from app.utils.clock import ISRAEL_TZ, utc_now

# How the order history tells this change from a change of the products.
LATE_NOTE = "השעה החדשה:"
CLOSED_DETAIL = api_error_detail(
    "order_late_closed", "אפשר לעדכן שעה רק בהזמנה שאושרה ועדיין לא מוכנה"
)
NO_HOUR_DETAIL = api_error_detail(
    "order_late_no_hour", "בהזמנה הזאת לא נקבעה שעה, ולכן אין שעה לעדכן"
)
NOT_LATER_DETAIL = api_error_detail(
    "order_late_not_later", "השעה החדשה צריכה להיות מאוחרת מהשעה שנקבעה"
)
OTHER_DAY_DETAIL = api_error_detail(
    "order_late_other_day", "השעה החדשה צריכה להיות באותו יום"
)


def late_from(order: ProductOrder) -> tuple[datetime, datetime] | None:
    """The hour before the first delay, or None. A delay keeps the length."""
    if order.late_from_start is None:
        return None
    start = as_utc(order.late_from_start)  # type: ignore[arg-type]
    return start, start + (as_utc(agreed_end(order)) - as_utc(agreed_start(order)))


def _window_text(start: datetime, end: datetime) -> str:
    # The marks keep start before end inside Hebrew text, as in the emails.
    return "\u200e–\u200e".join(
        as_utc(t).astimezone(ISRAEL_TZ).strftime("%H:%M") for t in (start, end)
    )


def _refuse_unfit(order: ProductOrder) -> None:
    detail = None
    if str(order.status) != "confirmed":
        detail = CLOSED_DETAIL
    elif str(order.fulfilment) == "shipping" or (
        order.time_coordinated and order.handover_start is None
    ):
        detail = NO_HOUR_DETAIL
    if detail is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)


def _new_window(
    db: Session, order: ProductOrder, starts: time
) -> tuple[datetime, datetime]:
    start, end = as_utc(agreed_start(order)), as_utc(agreed_end(order))
    local = start.astimezone(ISRAEL_TZ)
    new_start = datetime.combine(local.date(), starts, tzinfo=ISRAEL_TZ)
    new_end = (as_utc(new_start) + (end - start)).astimezone(ISRAEL_TZ)
    detail = None
    if new_start <= local:
        detail = NOT_LATER_DETAIL
    # Midnight itself still ends that day.
    elif (new_end - timedelta(microseconds=1)).date() != local.date():
        detail = OTHER_DAY_DETAIL
    if detail is not None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=detail
        )
    row = order_settings(db, order.producer_id)
    refuse_bad_hour(
        order, new_start, new_end, bool(row.shabbat_observant) if row else False
    )
    return as_utc(new_start), as_utc(new_end)


def _owe_late(db: Session, order: ProductOrder, now: datetime) -> None:
    """An email to the buyer now. A second delay is news again, so a row that
    already went out is owed once more; it is composed at send time and reads
    the latest hour."""
    if order.user_id is None:
        return  # a guest has no address on file
    outbox._owe(db, order, "late_email", ("email",), now)
    db.query(ProductOrderNotification).filter(
        ProductOrderNotification.order_id == order.id,
        ProductOrderNotification.kind == "late_email",
    ).update(
        {
            "outcome": "pending",
            "attempts": 0,
            "send_after": now,
            "sent_at": None,
            "last_error": None,
        }
    )


def write_late(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> outbox._Message | str:
    """The new hour, and the one it replaces."""
    address, link = outbox._buyer_address(buyer), facts.buyer_link(order)
    was = late_from(order)
    if address is None or link is None or was is None:
        return "no_address"
    words = buyer_words(order)
    subject = words.LATE_SUBJECT.format(
        business_name=facts.wa_param(str(producer.name))
    )
    # A plain dash: the email frame keeps a range left to right by itself.
    first = f"{facts._hhmm(was[0])}–{facts._hhmm(was[1])}"
    body = words.LATE_BODY.format(
        hours=facts._hours_text(order, words), was=first, link=link
    )
    return outbox._buyer_mail(order, address, (subject, body), test, "order_late")


def mark_late(db: Session, order_id: Any, actor: Actor, starts: time) -> ProductOrder:
    """Move a confirmed order's hour later on its own day, or refuse it."""
    order = actions.lock_order(db, order_id)
    _refuse_unfit(order)
    refuse_past_the_cap(db, order)
    was = (agreed_start(order), agreed_end(order))
    start, end = _new_window(db, order, starts)
    now = utc_now()
    if order.late_from_start is None:
        order.late_from_start = was[0]
    order.handover_start = start  # type: ignore[assignment]
    order.handover_end = end  # type: ignore[assignment]
    order.updated_at = now  # type: ignore[assignment]
    db.add(
        ProductOrderEvent(
            order_id=order.id,
            from_status=str(order.status),
            to_status=str(order.status),
            actor=actor.kind,
            actor_user_id=actor.user_id,
            note=f"{LATE_NOTE} {_window_text(start, end)}, במקום {_window_text(*was)}",
        )
    )
    _owe_late(db, order, now)
    db.flush()
    return order
