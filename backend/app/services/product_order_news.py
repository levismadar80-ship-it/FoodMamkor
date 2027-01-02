# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here; the code came unchanged from product_order_outbox.py (MEH-4467)
"""
Module:   product_order_news
Purpose:  Whether an order's message is news: which move of an order owes the
          business one (business_news), and whether a message that was owed
          earlier still says something true when its turn comes (still_relevant).
Touches:  Nothing. Pure functions of the order and the notification row.
Does NOT: write or send a message, or commit: product_order_outbox does, in the
          transaction of the move and then row by row.
Related:  app/services/product_order_outbox.py (the only caller),
          tests/test_order_message_register.py (every kind in every status),
          tests/test_order_answer_emails.py, tests/test_pickup_day_of.py,
          tests/test_meh4343_reminder_v2.py
History:  MEH-4467 (moved out of product_order_outbox, unchanged; «אושרה» by
          WhatsApp and «לא מסתדר לי» are dropped once the order closed)
"""

from datetime import UTC, datetime, time, timedelta
from typing import cast

from app.models.product_orders import (
    PRODUCT_ORDER_ACCEPTED_STATUSES,
    PRODUCT_ORDER_CALLED_OFF_STATUSES,
    PRODUCT_ORDER_TAKEN_STATUSES,
    ProductOrder,
    ProductOrderNotification,
)
from app.models.utc_datetime import as_utc
from app.services.product_order_clock import active_deadline
from app.services.product_order_facts import ran_out
from app.services.product_order_handover import agreed_end, agreed_start
from app.utils.clock import ISRAEL_TZ

# A send held back by retries or a stopped worker is dropped this close to it.
DAY_OF_LAST_CALL = timedelta(hours=1)


def business_news(from_status: str | None, to_status: str) -> str | None:
    """MEH-4467: the moves the business did not make and would otherwise learn
    of only by opening its orders screen: the buyer said yes to its change, or
    the time ran out (its own answer, or the buyer's). None for any other."""
    if to_status == "expired":
        return "change_unanswered" if from_status == "change_proposed" else "expired"
    if (from_status, to_status) == ("change_proposed", "confirmed"):
        return "change_accepted"
    return None


# MEH-4066: a buyer email that is news only while the order is in one of these.
# «received» answered (or auto-confirmed) before it went out: the «אושרה» or
# the «closed» message is the news now.
_RELEVANT_WHILE: dict[str, tuple[str, ...]] = {
    "received": ("pending",),
    # MEH-4008: closed before it went out. MEH-4467: the WhatsApp too, which a
    # Shabbat hold can keep for a day: «אושרה» after a cancellation is false.
    "confirmed": PRODUCT_ORDER_TAKEN_STATUSES,
    "change_proposed": ("change_proposed",),
    "change_email": ("change_proposed",),
    "change_waiting": ("change_proposed",),
    # MEH-4467: cancelled again before it went out — that news goes instead.
    "change_accepted": PRODUCT_ORDER_TAKEN_STATUSES,
    # MEH-4113: handed over (or closed) before it went out — not news.
    "ready": ("ready",),
    "ready_email": ("ready",),
    # MEH-4035: packed (or closed) before it went out: «מוכנה» is the news.
    "late": ("confirmed",),
    "late_email": ("confirmed",),
    "no_show_email": ("no_show",),  # MEH-3180: undone before it went out
    # MEH-4467: cancelled before it went out, and that news goes instead.
    "buyer_cant_come": PRODUCT_ORDER_ACCEPTED_STATUSES,
    "buyer_thanks": ("handed",),  # MEH-4867
    # MEH-4467: cancelled before it went out, and that news goes instead.
    "items_removed": PRODUCT_ORDER_ACCEPTED_STATUSES,
    "edited": PRODUCT_ORDER_ACCEPTED_STATUSES,
    "edited_email": PRODUCT_ORDER_ACCEPTED_STATUSES,
    # MEH-4467: packed or closed before it went out, so there is no request.
    "change_asked": ("confirmed",),
    "change_answered": PRODUCT_ORDER_ACCEPTED_STATUSES,
    "answered_email": PRODUCT_ORDER_ACCEPTED_STATUSES,
    # MEH-4467: the hand-over was undone before it went out.
    "shipped": ("handed",),
}
# MEH-4467: what is in the order or what it costs changed.
_CONTENTS = ("items_removed", "edited", "edited_email")
# MEH-4113: «מוכנה, מחכים לכם ב...» after the window ended misleads.
_SLOT_BOUND = ("ready", "ready_email", "late", "late_email")
# MEH-4467: the column each one tells of. Answered already, asked again since,
# or the hour moved again: the news it was owed for is over.
_TELLS_OF = {
    "change_asked": "change_asked_at",
    "change_answered": "change_accepted",
    "answered_email": "change_accepted",
    "late": "late_from_start",
    "late_email": "late_from_start",
}
# MEH-4467: once the time to answer is over, the sweeper's «closed» is the news.
_ANSWER_BOUND = ("change_proposed", "change_email", "change_waiting")
# A reminder with less time than this to answer it is not sent.
CHANGE_LAST_CALL = timedelta(minutes=30)
CHANGE_REMINDER_AFTER_HOURS = 4  # as long as the business gets before its own
_DAY_STARTS, _DAY_ENDS = time(8), time(21)


def change_reminder_at(proposed: datetime) -> datetime:
    """When a buyer who has not answered a change is reminded: a few active
    hours later, and in the morning when that falls at night."""
    return _by_day(active_deadline(proposed, CHANGE_REMINDER_AFTER_HOURS))


def _by_day(moment: datetime) -> datetime:
    """The same moment, or the next morning when it falls at night."""
    at = moment.astimezone(ISRAEL_TZ)
    if _DAY_STARTS <= at.time() < _DAY_ENDS:
        return at.astimezone(UTC)
    day = at.date() + timedelta(days=int(at.time() >= _DAY_ENDS))
    return datetime.combine(day, _DAY_STARTS, ISRAEL_TZ).astimezone(UTC)


def held_for_night(row: ProductOrderNotification, now: datetime) -> bool:
    """A retry, or the end of a rest day, can bring the reminder of a change
    into the night. True when `row` was moved to the morning."""
    if row.kind != "change_waiting" or _by_day(now) == now:
        return False
    row.send_after = _by_day(now)  # type: ignore[assignment]
    return True


def _nothing_newer(
    row: ProductOrderNotification, order: ProductOrder, now: datetime
) -> bool:
    """What a message needs besides the order's status."""
    if row.kind == "buyer_thanks":
        # MEH-4867: erased with her account before it went out
        return order.thanked_at is not None
    if row.kind == "buyer_cant_come":
        # MEH-4467: she tapped «אני מגיע/ה» since; the latest tap wins
        return order.arrival_cant_at is not None
    if row.kind == "change_waiting":
        # cycle: that module reads the order's facts, which read this one
        from app.services.product_order_whatsapp_buttons import change_reminder_on

        # Turning the switch off stops the reminders that already wait.
        until = order.expires_at
        late = until is not None and bool(until <= now + CHANGE_LAST_CALL)
        return change_reminder_on() and not late
    return True


def _awaits_day_of(order: ProductOrder, now: datetime) -> bool:
    """She was asked on an earlier day, tapped neither button, and the pickup
    is later today, with time left to act on it (a send held over Shabbat or by
    retries may come due too late)."""
    start, today = (
        as_utc(agreed_start(order)),
        now.astimezone(ISRAEL_TZ).date(),
    )
    asked = order.arrival_asked_at
    return (
        str(order.status) == "confirmed"
        and asked is not None
        and as_utc(cast(datetime, asked)).astimezone(ISRAEL_TZ).date() < today
        and order.arrival_confirmed_at is None
        and order.arrival_cant_at is None
        and start.astimezone(ISRAEL_TZ).date() == today
        and start - now >= DAY_OF_LAST_CALL
    )


def _reminder_still_due(kind: str, order: ProductOrder, now: datetime) -> bool:
    if kind == "day_of":
        return _awaits_day_of(order, now)
    # MEH-4343: once «מוכנה» went out it already said when to come; a
    # reminder after it repeats it. Only «confirmed» still needs one.
    return str(order.status) == "confirmed" and bool(order.slot_start > now)


def _change_is_news(kind: str, order: ProductOrder, open_: bool) -> bool:
    # A parcel or a delivery on its way: she did not see the change yet.
    on_its_way = str(order.status) == "handed" and str(order.fulfilment) != "pickup"
    # Nothing came off any more: the business put it back before the send.
    put_back = kind == "items_removed" and not ran_out(order)
    return (open_ or on_its_way) and not put_back


def _still_said(kind: str, order: ProductOrder) -> bool:
    told = _TELLS_OF.get(kind)
    return told is None or getattr(order, told) is not None


def still_relevant(
    row: ProductOrderNotification, order: ProductOrder, now: datetime
) -> bool:
    if row.kind == "business_reminder":
        return str(order.status) == "pending"
    if row.kind == "new_order":
        # MEH-3768: an order closed before its «new order» went out (the
        # business was taken off the site, the buyer cancelled at once) is not
        # news to the business. Auto-confirmed stays relevant: the email still
        # tells her about it, the WhatsApp is skipped in _compose.
        return str(order.status) not in PRODUCT_ORDER_CALLED_OFF_STATUSES
    if row.kind in _RELEVANT_WHILE:
        in_state = str(order.status) in _RELEVANT_WHILE[str(row.kind)]
        if row.kind in _CONTENTS:
            in_state = _change_is_news(str(row.kind), order, in_state)
        in_state = in_state and _nothing_newer(row, order, now)
        in_state = in_state and _still_said(str(row.kind), order)
        until: datetime | None = None
        if row.kind in _SLOT_BOUND:
            until = agreed_end(order)
        elif row.kind in _ANSWER_BOUND:
            until = cast(datetime | None, order.expires_at)
        return in_state and (until is None or bool(until > now))
    if row.kind in ("day_before", "day_of"):
        return _reminder_still_due(str(row.kind), order, now)
    return True
