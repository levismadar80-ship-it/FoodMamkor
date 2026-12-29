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
          tests/test_order_answer_emails.py, tests/test_pickup_day_of.py,
          tests/test_meh4343_reminder_v2.py
History:  MEH-4467 (moved out of product_order_outbox, unchanged)
"""

from datetime import datetime, timedelta
from typing import cast

from app.models.product_orders import ProductOrder, ProductOrderNotification
from app.models.utc_datetime import as_utc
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


def starts_at(order: ProductOrder) -> object:
    """The hand-over's start: the hour agreed for a day order, else the slot."""
    return order.handover_start or order.slot_start


# MEH-4066: a buyer email that is news only while the order is in one of these.
# «received» answered (or auto-confirmed) before it went out: the «אושרה» or
# the «closed» message is the news now.
_RELEVANT_WHILE: dict[str, tuple[str, ...]] = {
    "received": ("pending",),
    "change_proposed": ("change_proposed",),
    "change_email": ("change_proposed",),
    # MEH-4467: cancelled again before it went out — that news goes instead.
    "change_accepted": ("confirmed", "ready", "handed"),
    # MEH-4113: handed over (or closed) before it went out — not news.
    "ready": ("ready",),
    "ready_email": ("ready",),
    # MEH-4035: packed (or closed) before it went out: «מוכנה» is the news.
    "late": ("confirmed",),
    "late_email": ("confirmed",),
    "no_show_email": ("no_show",),  # MEH-3180: undone before it went out
    "buyer_thanks": ("handed",),  # MEH-4867
    # MEH-4467: cancelled before it went out, and that news goes instead.
    "items_removed": ("confirmed", "ready"),
    "edited": ("confirmed", "ready"),
    "edited_email": ("confirmed", "ready"),
    # MEH-4467: packed or closed before it went out, so there is no request.
    "change_asked": ("confirmed",),
    "change_answered": ("confirmed", "ready"),
    "change_answered_email": ("confirmed", "ready"),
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
    "change_answered_email": "change_accepted",
    "late": "late_from_start",
    "late_email": "late_from_start",
}
# MEH-4467: once the time to answer is over, the sweeper's «closed» is the news.
_ANSWER_BOUND = ("change_proposed", "change_email")


def _awaits_day_of(order: ProductOrder, now: datetime) -> bool:
    """She was asked on an earlier day, tapped neither button, and the pickup
    is later today, with time left to act on it (a send held over Shabbat or by
    retries may come due too late)."""
    start, today = (
        as_utc(cast(datetime, starts_at(order))),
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
    put_back = kind == "items_removed" and not order.removed_items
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
        return str(order.status) not in ("cancelled", "declined", "expired")
    if row.kind == "confirmed" and row.channel == "email":
        # MEH-4008: an order closed before the email went out is not news.
        return str(order.status) in ("confirmed", "ready", "handed")
    if row.kind in _RELEVANT_WHILE:
        in_state = str(order.status) in _RELEVANT_WHILE[str(row.kind)]
        if row.kind in _CONTENTS:
            in_state = _change_is_news(str(row.kind), order, in_state)
        in_state = in_state and _still_said(str(row.kind), order)
        if row.kind == "buyer_thanks":
            # MEH-4867: erased with her account before it went out
            in_state = in_state and order.thanked_at is not None
        until = None
        if row.kind in _SLOT_BOUND:
            until = order.handover_end or order.slot_end
        elif row.kind in _ANSWER_BOUND:
            until = order.expires_at
        return in_state and (until is None or bool(until > now))
    if row.kind in ("day_before", "day_of"):
        return _reminder_still_due(str(row.kind), order, now)
    return True
