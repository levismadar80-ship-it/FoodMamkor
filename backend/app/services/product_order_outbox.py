"""
Module:   product_order_outbox
Purpose:  The messages an order owes: written in the same transaction as the
          status move that causes them, and sent later by the dispatcher, with
          retries, so a message is neither lost to a provider hiccup nor sent
          because a move was rolled back.
Touches:  DB table product_order_notifications (insert, then status/attempts);
          reads product_orders, producers, users, producer_order_settings.
          Sends through whatsapp.send_template_result and
          email.send_email_result — both fail-open, neither raises.
Does NOT: change an order's status (product_order_state / product_order_sweeper).
          Does NOT store a phone, an address or a link: each is read from the
          order when the row is sent, so an account deleted in between leaves
          nothing to send to (the row ends `skipped`, `no_address`).
Related:  app/services/product_order_state.py (calls on_status on every move),
          app/services/product_order_sweeper.py (expiry),
          app/startup.py (the two scheduler jobs)
History:  MEH-3296 (creation; stage 3 of MEH-3216); MEH-4424 (a new order and
          a buyer's cancel also owe the business's extra destinations, through
          order_destination_outbox); MEH-3624 (the «איך היה?»
          email a day after the hand-over); MEH-4066 (the buyer's «נשלחה» and
          «closed» emails, and what she ordered in «נשלחה» and «אושרה»);
          MEH-4113 («מוכנה»: a WhatsApp to every buyer, an email to an
          account); MEH-4200 (an order the business added itself owes nothing,
          except the business's email when the buyer cancels it); MEH-4650
          (a new order is also pushed to the business's phones, through
          business_push, on the first attempt of its email row)

Delivery is at least once: a row is locked (SKIP LOCKED), sent, marked and
committed one at a time, so a crash between the send and the commit sends
that one message again on the next tick. There is no `sending` state to get
stuck in.
"""

import logging
import re
from collections.abc import Callable
from typing import Any, cast
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from types import ModuleType

from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.market import MARKET  # MEH-4443
from app.config import settings
from app.models.engagement import ProducerReview
from app.models.utc_datetime import as_utc
from app.models.models import Producer, User
from app.models.product_orders import (
    ProducerOrderSettings,
    ProductOrder,
    ProductOrderEvent,
    ProductOrderNotification,
)
from app.services import business_push  # MEH-4650
from app.services import product_daily_stock  # daily stock (27/11)
from app.services import product_order_arrival  # pickup confirm (15/12)
from app.services import email as email_service
from app.services import email_layout
from app.services import whatsapp
from app.services import whatsapp_templates as wt
from app.services.review_invite import review_invite_url
from app.services.product_order_clock import active_deadline, rest_end_if_inside
from app.services.product_order_menu import is_test_run, seller_id_number
from app.services.product_order_customers import orders_so_far  # MEH-3962
from app.services.outbound_guard import scheduled_send_blocked
from app.utils.clock import ISRAEL_TZ, utc_now
from app.utils.money import shekels_text
from app.utils.phone import canonical_il_msisdn

log = logging.getLogger(__name__)

# The account-deletion cancel (services/product_order_privacy.py) carries this
# note; the buyer asked to leave, so no message goes to her.
ACCOUNT_DELETED_NOTE = "החשבון נמחק"

REMIND_BUSINESS_AFTER_HOURS = 4
# Sapir's 24-hour answer window, as the reminder states it.
ANSWER_HOURS = 24
DAY_BEFORE = timedelta(hours=24)
# A confirmation that lands this close to the slot needs no separate
# reminder: it would arrive minutes after the confirmation itself.
DAY_BEFORE_MIN_NOTICE = timedelta(hours=26)
# MEH-4772: the pickup-day reminder to a buyer who has not answered the
# day-before one goes out this long before the window, never before the hour
# below on the Israel clock, and not at all when less than the minimum is left.
DAY_OF_LEAD = timedelta(hours=3)
DAY_OF_EARLIEST = time(8)
DAY_OF_MIN_NOTICE = timedelta(hours=2)
# A send held back by retries or a stopped worker is dropped this close to it.
DAY_OF_LAST_CALL = timedelta(hours=1)
MAX_ATTEMPTS = 5
RETRY_BASE = timedelta(minutes=5)
# A message more than this late (downtime, the flag turned on over a backlog)
# is dropped, not sent: "your order was confirmed" a day later misleads.
STALE_AFTER = timedelta(hours=6)
BATCH = 20
# MEH-3624: a day after the hand-over the buyer has had time to eat it.
REVIEW_REQUEST_AFTER = timedelta(hours=24)

_WA_PARAM_MAX_LEN = 200
_DAYS = ("שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת", "ראשון")
_FULFILMENT = {
    "pickup": "איסוף",
    "delivery": "משלוח",
    "shipping": "משלוח לכל הארץ",  # MEH-4293 stage 0
}
# MEH-4293: a parcel has no hand-over hour; its slot is the day it leaves.
SHIPPING_DAY = "(יום יציאת החבילה)"
# MEH-4337: a pickup names where (Sapir 05/12: «למה אין כתובת?»). The
# approved WhatsApp templates carry it in their «אופן קבלה» parameter; the
# emails in a line of their own. As public as the business made it: the city
# only for an approximate location, and a pickup point by its name first
# (MEH-4186; product_order_views.pickup_address).
PICKUP_AT = "איסוף מהכתובת {address}"
# Sapir 15/12: the day-before reminder of a pickup order carries the
# «אני מגיע/ה לאסוף» button (product_order_tomorrow_v3, submitted to Meta
# 15/12). Live by her word the same night. While Meta has not approved it (or
# if it rejects it), Meta answers 4xx and _wa sends v2 instead, so the buyer
# always gets her reminder; set False to stop offering the button.
PICKUP_CONFIRM_LIVE = True
# Sapir 16/12: v4 adds «לא מסתדר לי» beside it (product_order_arrival). Same
# rule as v3, by the same word («תניח שמטא אישרה»): while Meta has not approved
# v4, it refuses with a 4xx and v3 goes out, then v2. Only while
# PICKUP_CONFIRM_LIVE is on too: False there stops both buttons.
PICKUP_CANT_LIVE = True
# MEH-4772: product_order_today_v1. While Meta has not approved it, it refuses
# with a 4xx and nothing goes out instead (the buyer already had her reminder).
PICKUP_TODAY_LIVE = True
# The buyer WhatsApps that name the pickup address.
PLACE_KINDS = ("confirmed", "ready", "day_before", "day_of")
ADDRESS_LINE = "כתובת לאיסוף: {address}\n"

NEW_ORDER_SUBJECT = "הזמנה חדשה מחכה לאישור"
WAITING_SUBJECT = "הזמנה מחכה לתשובה"
NEW_ORDER_AUTO_SUBJECT = "הזמנה חדשה התקבלה ואושרה"
BUYER_CANCELLED_SUBJECT = "הזמנה בוטלה"
# Sapir 16/12 00:57 «מאשרת»: the buyer tapped «לא מסתדר לי» (v4).
BUYER_CANT_COME_SUBJECT = "בקשה לתאם מועד איסוף אחר"
BUYER_CANT_COME_BODY = (
    "התקבלה בקשה מ{customer}: לא מסתדר להגיע לאיסוף ב{day}, {hours}. "
    "כדאי לחזור לתיאום: {link}"
)
# Email-structure doc 13/12: the inbox line says the sum and the day, and the
# first line says what is needed (Postmark / Litmus order-email practice).
NEW_ORDER_SUMMARY = "{total} " + MARKET.currency_symbol + ", {fulfilment} ב{day}"
NEW_ORDER_OPENING = "הזמנה חדשה ממהמקור מחכה לאישור שלכם."
NEW_ORDER_OPENING_BY = "הזמנה חדשה ממהמקור מחכה לאישור שלכם עד {deadline}."
NEW_ORDER_AUTO_OPENING = "הזמנה חדשה ממהמקור אושרה אוטומטית. אין צורך לעשות כלום."
BUSINESS_ITEMS_HEADING = "מה הוזמן:"
# MEH-3691 (04/12): every email to the business opens with its own name.
BUSINESS_SUBJECT = "{business_name}: {subject}"
# MEH-3624: a service message about one order — no offer, no other business.
REVIEW_REQUEST_SUBJECT = "איך היה אצל {business_name}?"
REVIEW_REQUEST_BODY = (
    "תודה על ההזמנה אצל {business_name} דרך מהמקור. "
    "ביקורת קצרה עוזרת לאחרים לבחור, ולבית העסק לדעת מה אהבתם. "
    "לכתיבת ביקורת: {link}"
)

# MEH-4008: the written record after the order (Consumer Protection Law
# §14ג): who sold it and her number. The WhatsApp template's approved text
# cannot carry it, so the email does, and the order page its link opens.
CONFIRMED_SUBJECT = "ההזמנה אושרה: {business_name}"
CONFIRMED_BODY = (
    "{business_name} אישרו את ההזמנה: {fulfilment} ב{day} {hours}, "
    "לתשלום {total} ₪.\n{address}{items}פרטי ההזמנה: {link}\n\n{seller}"
)
SELLER_LINE = "המוכר: {name} · מס׳ עוסק / ת״ז {number}. מהמקור לא המוכרת ולא צד לעסקה."
SELLER_LINE_NO_NUMBER = "המוכר: {name}. מהמקור לא המוכרת ולא צד לעסקה."

# MEH-4066: what the big sites send a buyer with an account. Copy drafted
# 30/11; Sapir's word-for-word approval is recorded in the PR (rule 22). «פרטי ההזמנה: <link>» and «פרטים: <link>» sit on their
# own line, so the email frame (email_layout.text_to_html) draws a button.
RECEIVED_SUBJECT = "ההזמנה נשלחה אל {business_name}"
RECEIVED_BODY = (
    "ההזמנה שלכם נשלחה אל {business_name} ומחכה לאישור שלהם. נעדכן אתכם כשיענו.\n"
    # The pay line is the approved WhatsApp template's (whatsapp_template_bodies.py).
    "ביקשתם {fulfilment} ב{day}, {hours}. סכום לתשלום: {total} ₪. "
    "התשלום נעשה ישירות מול בית העסק, לא דרך האתר.\n{items}פרטי ההזמנה: {link}"
)
# MEH-4390: a custom request has no lines and no price yet, so the order
# wording («X פריטים, Y ₪», «לאישור») does not fit it. Email and the site only:
# there is no approved WhatsApp template for it (Fable, 07/12). Sapir approved
# the wording of this work 07/12 07:59Z («מאשרת מה שתחליט»).
CUSTOM_NEW_SUBJECT = "בקשה אישית חדשה מחכה למחיר"
CUSTOM_NEW_BODY = (
    "בקשה אישית חדשה ממהמקור: {customer}, ל-{guests} מוזמנים, "
    "{fulfilment} ב{day}.\nמה ביקשו: {note}\n"
    "כדי לענות שולחים מחיר, והלקוחה מאשרת אותו.\nלבקשה: {link}"
)
CUSTOM_WAITING_SUBJECT = "בקשה אישית מחכה למחיר"
CUSTOM_WAITING_BODY = (
    "בקשה אישית עדיין מחכה למחיר. אם לא תענו עד {deadline}, היא תתבטל.\nלבקשה: {link}"
)
CUSTOM_RECEIVED_SUBJECT = "הבקשה נשלחה אל {business_name}"
CUSTOM_RECEIVED_BODY = (
    "הבקשה שלכם נשלחה אל {business_name}. הם יחזרו אליכם עם מחיר, "
    "ואז תוכלו לאשר אותו או לוותר.\n"
    "{fulfilment} ב{day}, ל-{guests} מוזמנים.\nפרטי הבקשה: {link}"
)
ITEMS_HEADING = "מה הזמנתם:"
ITEM_LINE = "{qty} × {name}"
# MEH-3962 (persona day, 15/12): a product priced by weight is ordered in
# kilos or in 100 g steps, so «3 × עגבניות שרי» would read as three boxes.
# The line names the weight, as grocery sites print a weighed line.
ITEM_WEIGHT_KG = "{kg} ק״ג {name}"
ITEM_WEIGHT_G = "{grams} גרם {name}"
GRAMS_PER_STEP = 100
GRAMS_PER_KG = 1000

# Email-structure doc 13/12: each line's price, last, as the big shops' order
# emails show it; «כ-» when the business marked the price as an estimate.
ITEM_PRICE = " · {approx}{price} " + MARKET.currency_symbol
ITEM_VARIANT = " · {variant}"
# MEH-4572: «2 × פיצה · בלי בצל, 2 × גבינה» — the picks after the size.
ITEM_OPTIONS = " · {options}"
ITEM_OPTION_QTY = "{qty} × {name}"


def item_line_text(qty: int, name: str, price_unit: str | None) -> str:
    """«2 × חלה», or the weight for a weighed line: «300 גרם עגבניות שרי»,
    «1.5 ק״ג …». Same rule as weighedAmount in frontend/lib/product-orders.js."""
    if price_unit == "kg":
        return ITEM_WEIGHT_KG.format(kg=qty, name=name)
    if price_unit == "100g":
        grams = qty * GRAMS_PER_STEP
        if grams < GRAMS_PER_KG:
            return ITEM_WEIGHT_G.format(grams=grams, name=name)
        return ITEM_WEIGHT_KG.format(kg=f"{grams / GRAMS_PER_KG:g}", name=name)
    return ITEM_LINE.format(qty=qty, name=name)


def _option_label(option: dict) -> str:  # type: ignore[type-arg]
    name = _no_links(str(option.get("name", "")))
    qty = int(option.get("qty", 1) or 1)
    return ITEM_OPTION_QTY.format(qty=qty, name=name) if qty > 1 else name


# Subject and opening line per way an order closes without a hand-over.
CLOSED_EMAIL = {
    "declined": (
        "{business_name} לא יכולים למלא את ההזמנה",
        "{business_name} לא יכולים למלא את ההזמנה שלכם ל{day}. לא חויבתם.",
    ),
    "cancelled": (
        "ההזמנה מ{business_name} בוטלה",
        "{business_name} ביטלו את ההזמנה שלכם ל{day}. לא חויבתם.",
    ),
    "expired": (
        "ההזמנה מ{business_name} לא אושרה בזמן",
        "{business_name} לא ענו על ההזמנה בזמן, ולכן היא בוטלה. לא חויבתם.",
    ),
    # Neither the business's decline nor its silence: the site took the
    # business off (a system cancel), or the buyer did not answer the change
    # the business proposed. The same words as the «closed» WhatsApp.
    "neutral": (
        "ההזמנה מ{business_name} בוטלה",
        "ההזמנה שלכם מ{business_name} ל{day} בוטלה. לא חויבתם.",
    ),
}
# MEH-4113: the business marked the order ready. Shopify's «Ready for pickup»
# notification is the model: one email, when to come, the order link.
READY_SUBJECT = "ההזמנה מ{business_name} מוכנה"
READY_BODY = {
    "pickup": (
        "ההזמנה שלכם מ{business_name} מוכנה לאיסוף. "
        "מחכים לכם ב{day}, {hours}.{to_pay}\n"
        "{address}{items}פרטי ההזמנה: {link}"
    ),
    "delivery": (
        "ההזמנה שלכם מ{business_name} מוכנה והמשלוח יגיע ב{day}, {hours}."
        "{to_pay}\n{address}{items}פרטי ההזמנה: {link}"
    ),
}
# Left out once the business marked the order paid (MEH-3962 lets it from
# «אושרה» on): «לתשלום» would ask for money already taken.
READY_TO_PAY = " לתשלום {total} ₪."
CLOSED_NOTE_LINE = "מה כתבו: {note}"
CLOSED_LINK_LINE = "פרטים: {link}"
# The kinds that are an email to the buyer, whatever their row says.
_BUYER_EMAIL_KINDS = ("review_request", "received", "closed_email", "ready_email")

_BUSINESS_KINDS = (
    "new_order",
    "business_reminder",
    "buyer_cancelled",
    "buyer_cant_come",
)


# --- enqueue ---------------------------------------------------------------


def _owe(
    db: Session,
    order: ProductOrder,
    kind: str,
    channels: tuple[str, ...],
    when: datetime,
) -> None:
    # MEH-4146: an order a scheduled job made (a repeat, an expiry) owes no
    # message outside production — the delivering tick is opted out, so the
    # refusal has to happen here, where the row is written.
    if scheduled_send_blocked():
        log.info("[PRODUCT-ORDERS] %s not owed outside production: scheduled job", kind)
        return
    for channel in channels:
        db.execute(
            pg_insert(ProductOrderNotification)
            .values(order_id=order.id, kind=kind, channel=channel, send_after=when)
            .on_conflict_do_nothing(index_elements=["order_id", "kind", "channel"])
        )


def _day_of_at(order: ProductOrder) -> datetime | None:
    """MEH-4772: when the pickup-day reminder is due; None when there is none
    (nobody comes for a delivery; an early window leaves no time for it)."""
    if not PICKUP_TODAY_LIVE or str(order.fulfilment) != "pickup":
        return None
    start = as_utc(cast(datetime, _starts(order)))
    day = start.astimezone(ISRAEL_TZ).date()
    earliest = datetime.combine(day, DAY_OF_EARLIEST, ISRAEL_TZ).astimezone(
        timezone.utc
    )
    at = max(start - DAY_OF_LEAD, earliest)
    return at if start - at >= DAY_OF_MIN_NOTICE else None


def _awaits_day_of(order: ProductOrder, now: datetime) -> bool:
    """She was asked on an earlier day, tapped neither button, and the pickup
    is later today, with time left to act on it (a send held over Shabbat or by
    retries may come due too late)."""
    start, today = (
        as_utc(cast(datetime, _starts(order))),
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


def owe_buyer_cant_come(db: Session, order: ProductOrder, now: datetime) -> None:
    """The buyer tapped «לא מסתדר לי» (product_order_arrival): an email to the
    business now. Once per order (the outbox key); a second «לא מסתדר לי»
    after an «אני מגיע/ה» shows on the card only. Order destinations
    (MEH-4424) are not told: Remaining on the PR."""
    _owe(db, order, "buyer_cant_come", ("email",), now)


def on_status(  # noqa: PLR0913 — the move, as product_order_state sees it
    db: Session,
    order: ProductOrder,
    to_status: str,
    actor_kind: str,
    note: str | None,
    now: datetime | None = None,
) -> None:
    """Write the messages this move owes. Called by product_order_state for
    the birth of an order (to_status "pending") and for every move."""
    if order.source == "owner" and not _buyer_cancelled(to_status, actor_kind):
        # MEH-4200: the business added this order itself. The business needs
        # no «new order» about it, and the buyer gave her number to the
        # business, not to us: the site sends her nothing. Only her own
        # cancel, through the link the business chose to send her, is owed.
        return
    _owe_for_move(db, order, to_status, actor_kind, note, as_utc(now or utc_now()))


def _owe_for_move(  # noqa: PLR0913 — the move, as on_status got it
    db: Session,
    order: ProductOrder,
    to_status: str,
    actor_kind: str,
    note: str | None,
    now: datetime,
) -> None:
    if to_status == "pending":
        _owe_born(db, order, now)
    elif to_status == "confirmed":
        # MEH-4008: an account buyer also gets it by email, with the seller's
        # details; a guest has no address on file.
        channels = ("whatsapp", "email") if order.user_id is not None else ("whatsapp",)
        _owe(db, order, "confirmed", channels, now)
        _owe_reminders(db, order, now)
    elif to_status == "ready":
        _owe_ready(db, order, now)
    elif to_status == "handed" and order.user_id is not None:
        # MEH-3624: only a buyer with an account has an email; a guest sees
        # «כתבו ביקורת» on her order page instead (MEH-3620).
        _owe(db, order, "review_request", ("email",), now + REVIEW_REQUEST_AFTER)
    elif to_status == "change_proposed":
        _owe(db, order, "change_proposed", ("whatsapp",), now)
    elif to_status == "cancelled" and actor_kind == "customer":
        _owe(db, order, "buyer_cancelled", ("email",), now)
        _destinations().owe_buyer_cancelled(db, order, now)  # MEH-4424
    elif (
        to_status == "cancelled"
        and actor_kind == "system"
        and note == ACCOUNT_DELETED_NOTE
    ):
        # Only the system writes this note; a business typing the same words
        # still owes the buyer the «בוטלה» message below.
        _owe(db, order, "buyer_cancelled", ("email",), now)
    elif to_status in ("cancelled", "declined", "expired"):
        _owe_closed(db, order, now)


def _owe_reminders(db: Session, order: ProductOrder, now: datetime) -> None:
    """The day-before reminder, and the pickup-day one for whoever does not
    answer it (MEH-4772)."""
    slot_start = _starts(order)  # MEH-4012: the agreed hour, if any
    if (
        not isinstance(slot_start, datetime)
        or slot_start - now < DAY_BEFORE_MIN_NOTICE
        # MEH-4293: nobody comes to a parcel; there is no «מחר».
        or _shipping(order)
    ):
        return
    _owe(db, order, "day_before", ("whatsapp",), slot_start - DAY_BEFORE)
    day_of = _day_of_at(order)
    if day_of is not None:
        _owe(db, order, "day_of", ("whatsapp",), day_of)


def _buyer_cancelled(to_status: str, actor_kind: str) -> bool:
    return to_status == "cancelled" and actor_kind == "customer"


def _owe_born(db: Session, order: ProductOrder, now: datetime) -> None:
    """A new order: the business hears now and is reminded later."""
    # MEH-4390: a custom request is owed on both channels too. Its first
    # message uses product_order_custom_v1 and its reminder
    # product_order_waiting_v1, both approved by Meta 8/12/2026 (MEH-4423).
    business: tuple[str, ...] = ("whatsapp", "email")
    _owe(db, order, "new_order", business, now)
    if order.user_id is not None:
        # MEH-4066: the buyer hears her order went out; a guest has no
        # address on file. Dropped in _still_relevant once answered.
        _owe(db, order, "received", ("email",), now)
    _owe(
        db,
        order,
        "business_reminder",
        business,
        active_deadline(now, REMIND_BUSINESS_AFTER_HOURS),
    )
    _destinations().owe_born(db, order, now)  # MEH-4424: staff, branches, backup


def _destinations() -> ModuleType:
    """MEH-4424: the business's extra destinations (ADR-045), the second lane.
    Imported late: that module reads this one's composer."""
    from app.services import order_destination_outbox

    return order_destination_outbox


def _owe_ready(db: Session, order: ProductOrder, now: datetime) -> None:
    """MEH-4113: every buyer by WhatsApp (template product_order_ready_v1,
    approved 01/12). MEH-4345: WhatsApp only; the email goes out only when the
    WhatsApp cannot (see _EMAIL_FALLBACK)."""
    _owe(db, order, "ready", ("whatsapp",), now)


def _owe_closed(db: Session, order: ProductOrder, now: datetime) -> None:
    """Declined, cancelled by the business, or expired: the buyer hears."""
    # MEH-4345: WhatsApp only; «closed_email» (MEH-4066) is owed only when
    # the WhatsApp cannot go out (see _EMAIL_FALLBACK).
    _owe(db, order, "closed", ("whatsapp",), now)


# --- composing ---------------------------------------------------------------


def wa_param(text: str) -> str:
    """One line, no tabs, bounded: what Meta accepts as a parameter.
    MEH-4443: the owner is `whatsapp_templates.flatten_wa_param`."""
    return wt.flatten_wa_param(text, _WA_PARAM_MAX_LEN)


def pickup_place(db: Session, order: ProductOrder) -> str | None:
    """MEH-4337: where a confirmed or ready pickup is collected, or None."""
    from app.services.product_order_views import pickup_address  # import cycle

    return one_line(pickup_address(db, order))


def business_pickup_place(order: ProductOrder) -> str | None:
    """MEH-4157: the pickup point or stall the buyer chose, for the business's
    «new order» (order_places wrote its text into place_label when the order
    was made). None for a pickup at the business's own address, which she
    knows. Not gated on status like pickup_place: the place is her own, so the
    buyer-side privacy rule does not apply."""
    if order.fulfilment != "pickup" or not order.place_label:
        return None
    return one_line(str(order.place_label))


def one_line(place: str | None) -> str | None:
    """One line, not capped here: _fulfilment_text caps the whole parameter once."""
    return " ".join(place.split()) if place else None


def _fulfilment_text(order: ProductOrder, place: str | None) -> str:
    """«איסוף מהכתובת …» for a pickup with a known place, else the bare word."""
    if place and str(order.fulfilment) == "pickup":
        return wa_param(PICKUP_AT.format(address=place))
    return _FULFILMENT[str(order.fulfilment)]


def address_line_for(order: ProductOrder, place: str | None) -> str:
    """The email line naming the pickup place; "" when there is none."""
    if place and str(order.fulfilment) == "pickup":
        return ADDRESS_LINE.format(address=place)
    return ""


def _local(at: datetime) -> datetime:
    return as_utc(at).astimezone(ISRAEL_TZ)


def _day(at: object) -> str:
    assert isinstance(at, datetime)
    local = _local(at)
    return f"יום {_DAYS[local.weekday()]} {local.day}.{local.month}"


def _hhmm(at: object) -> str:
    assert isinstance(at, datetime)
    return _local(at).strftime("%H:%M")


# MEH-4012: a day order before its hour is agreed («יום שלם, השעה בתיאום»).
COORDINATED_HOURS = "השעה בתיאום"


def _starts(order: ProductOrder) -> object:
    """The hand-over's start: the hour agreed for a day order, else the slot."""
    return order.handover_start or order.slot_start


def _ends(order: ProductOrder) -> object:
    return order.handover_end or order.slot_end


def _coordinating(order: ProductOrder) -> bool:
    return bool(order.time_coordinated) and order.handover_start is None


def _shipping(order: ProductOrder) -> bool:
    return str(order.fulfilment) == "shipping"


def _hours_text(order: ProductOrder) -> str:
    """«HH:MM–HH:MM» for an email, or «השעה בתיאום» while it is open."""
    if _shipping(order):
        return SHIPPING_DAY
    if _coordinating(order):
        return COORDINATED_HOURS
    return f"{_hhmm(_starts(order))}–{_hhmm(_ends(order))}"


def _when_day(order: ProductOrder) -> str:
    """The day for a WhatsApp template. Its hours are fixed fields, so while
    the hour is open the day says so and the fields carry the day's span."""
    day = _day(order.slot_start)
    if _shipping(order):
        return f"{day} {SHIPPING_DAY}"
    return f"{day} ({COORDINATED_HOURS})" if _coordinating(order) else day


def _to_pay(order: ProductOrder) -> int:
    goods = order.final_total_agorot
    if goods is None:
        goods = order.estimated_total_agorot
    return int(goods) + int(order.delivery_fee_agorot or 0)


def buyer_link(order: ProductOrder) -> str | None:
    """The buyer's page. The token rides after `#`, which a browser never
    sends to a server, so it is in no access log. Derived again from the
    idempotency key: an order whose key was cleared (account deleted) has no
    link."""
    if not order.idempotency_key:
        return None
    from app.services.product_order_create import status_token_for

    token = status_token_for(str(order.idempotency_key))
    return f"{settings.frontend_url}/he/order/{order.id}#t={token}"


def business_link() -> str:
    return f"{settings.frontend_url}/he/producer/dashboard/orders"


@dataclass(frozen=True)
class _Message:
    send: Callable[[], str]  # → an outcome: "sent", "failed", or a skip code


def _wa(
    to: str,
    template: wt.WhatsAppTemplate,
    test: bool,
    fallbacks: tuple[wt.WhatsAppTemplate, ...] = (),
    on_sent: Callable[[wt.WhatsAppTemplate], None] | None = None,
) -> Callable[[], str]:
    """fallbacks: tried in order, right away, while Meta refuses with a 4xx
    (a template still in review or rejected: product_order_tomorrow_v4 → v3
    → v2). on_sent: told which template Meta accepted."""

    def send() -> str:
        result = whatsapp.send_template_result(to, template, test_cause=test)
        if result.ok:
            if on_sent is not None:
                on_sent(template)
            return "sent"
        status = result.http_status or 0
        if fallbacks and 400 <= status < 500 and status != 429:
            log.warning(
                "template %s refused (%s); sending fallback", template.name, status
            )
            return _wa(to, fallbacks[0], test, fallbacks[1:], on_sent)()
        if result.outcome in (
            whatsapp.OUTCOME_SKIPPED_TEST,
            whatsapp.OUTCOME_UNCONFIGURED,
            whatsapp.OUTCOME_BLOCKED_NON_PROD,
            whatsapp.OUTCOME_OPTED_OUT,
        ):
            return result.outcome
        # A 4xx from Meta (unknown template, bad number) will not get better.
        status = result.http_status or 0
        retryable = status == 0 or status >= 500 or status == 429
        return "failed" if retryable else "refused"

    return send


def _mail(  # noqa: PLR0913 — headers is the destination lane's (MEH-4429)
    to: str,
    subject: str,
    body: str,
    test: bool,
    kind: str,
    headers: dict[str, str] | None = None,
    html: str | None = None,
    reply_to: str | None = None,
) -> Callable[[], str]:
    def send() -> str:
        return email_service.send_email_result(
            to,
            subject,
            body,
            html=html,
            reply_to=reply_to,
            test_cause=test,
            kind=kind,
            headers=headers,
        )

    return send


def sold_out_line(db: Session, order: ProductOrder) -> str:
    """Daily stock (27/11): the new-order email's last line when the order's
    day has no units left of a limited product or variant. Email only, by the
    channel table (.claude/rules/notifications.md): a heads-up, not urgent."""
    names = product_daily_stock.filled_by(db, order)
    if not names:
        return ""
    listed = ", ".join(f"«{name}»" for name in names)
    return f"\n\nליום {_day(order.slot_start)} כבר אזל: {listed}. לקוחות לא יוכלו להזמין אותם לאותו יום."


def repeat_tag(orders: int) -> str:
    """« (לקוח חוזר · שתי הזמנות)» after the customer's name in the new-order
    email, in the order card's words (he.json orders.card.repeat_count), or
    nothing on a first order. Email only: the WhatsApp template is fixed."""
    if orders < 2:
        return ""
    count = "שתי הזמנות" if orders == 2 else f"{orders} הזמנות"
    return f" (לקוח חוזר · {count})"


def _business_text(
    kind: str,
    order: ProductOrder,
    now: datetime,
    place: str | None = None,
    repeat: int = 0,
) -> tuple[wt.WhatsAppTemplate, str, str]:
    count = sum(int(line.qty) for line in order.items)
    link = business_link()
    customer = wa_param(str(order.customer_name))
    if kind == "new_order" and order.is_custom:
        # MEH-4390: email in request words; WhatsApp on product_order_custom_v1
        # (approved by Meta 8/12/2026).
        body = CUSTOM_NEW_BODY.format(
            customer=_no_links(customer),  # security review: no button from a name
            guests=order.guests,
            fulfilment=_FULFILMENT[str(order.fulfilment)],
            day=_day(order.slot_start),
            note=_no_links(str(order.note or "")),  # DO NOT drop: MEH-4066 review
            link=link,
        )
        template_custom = wt.ProductOrderCustomV1(
            customer_name=_no_links(customer),
            guests=str(order.guests),
            fulfilment=_FULFILMENT[str(order.fulfilment)],
            day=_day(order.slot_start),
            link=link,
        )
        return template_custom, CUSTOM_NEW_SUBJECT, body
    if kind == "new_order":
        template: wt.WhatsAppTemplate = wt.ProductOrderNewV1(
            customer_name=customer,
            count=str(count),
            total=shekels_text(_to_pay(order)),
            # MEH-4157: which of her pickup places, as confirmed/ready do.
            fulfilment=_fulfilment_text(order, place),
            day=_when_day(order),
            starts=_hhmm(_starts(order)),
            ends=_hhmm(_ends(order)),
            link=link,
        )
        # Email-structure doc 13/12 (Sapir approved «לבנות»): one opening
        # line, then the facts one per line and the items, which the email
        # frame draws as a details card; the subject carries the sum and day.
        total = shekels_text(_to_pay(order))
        pending = str(order.status) == "pending"
        if pending and isinstance(order.expires_at, datetime):
            opening = NEW_ORDER_OPENING_BY.format(
                deadline=f"{_day(order.expires_at)} {_hhmm(order.expires_at)}"
            )
        else:
            opening = NEW_ORDER_OPENING if pending else NEW_ORDER_AUTO_OPENING
        note = _no_links(str(order.note or ""))  # security review: no button
        body = (
            f"{opening}\n"
            f"לקוח: {customer}{repeat_tag(repeat)}\n"
            # 13/12 (Sapir left it to me): the buyer's phone, as the owner's
            # order screen shows it, so the business can call or WhatsApp
            # her; a reply to the email reaches no one (noreply sender).
            f"טלפון: {_no_links(str(order.customer_phone))}\n"
            f"מועד: {_day(order.slot_start)}, {_hours_text(order)}\n"
            f"אופן קבלה: {_fulfilment_text(order, place)}\n"
            f"{items_block(order, BUSINESS_ITEMS_HEADING)}"
            f"לתשלום: {total} {MARKET.currency_symbol}\n"
            + (f"הערת הלקוח: {note}\n" if note else "")
            + f"\n{'לאישור ההזמנה' if pending else 'לפרטי ההזמנה'}: {link}"
        )
        summary = NEW_ORDER_SUMMARY.format(
            total=total,
            fulfilment=_FULFILMENT[str(order.fulfilment)],
            day=_day(order.slot_start),
        )
        if not pending:
            # MEH-3296: confirmed on its own (the business's auto-confirm):
            # nothing waits for approval, so the email says so and the
            # WhatsApp template, whose text asks for approval, is not sent.
            return template, f"{NEW_ORDER_AUTO_SUBJECT} · {summary}", body
        return template, f"{NEW_ORDER_SUBJECT} · {summary}", body
    if kind == "business_reminder" and order.is_custom:
        deadline = f"{_day(order.expires_at)} {_hhmm(order.expires_at)}"
        body = CUSTOM_WAITING_BODY.format(deadline=deadline, link=link)
        # 8/12/2026: the approved waiting template fits a request too.
        waiting = wt.ProductOrderWaitingV1(
            hours=str(REMIND_BUSINESS_AFTER_HOURS), deadline=deadline, link=link
        )
        return waiting, CUSTOM_WAITING_SUBJECT, body
    if kind == "business_reminder":
        deadline = f"{_day(order.expires_at)} {_hhmm(order.expires_at)}"
        template = wt.ProductOrderWaitingV1(
            hours=str(REMIND_BUSINESS_AFTER_HOURS), deadline=deadline, link=link
        )
        body = (
            f"הזמנה מחכה לתשובה כבר {REMIND_BUSINESS_AFTER_HOURS} שעות. "
            f"אם לא תענו עד {deadline}, היא תתבטל. {link}"
        )
        return template, WAITING_SUBJECT, body
    # buyer_cancelled, buyer_cant_come — email only; the template slot is unused.
    if kind == "buyer_cant_come":
        subject = BUYER_CANT_COME_SUBJECT
        body = BUYER_CANT_COME_BODY.format(
            customer=_no_links(customer),
            day=_day(order.slot_start),
            hours=_hours_text(order),
            link=link,
        )
    else:
        subject = BUYER_CANCELLED_SUBJECT
        body = (
            f"ההזמנה של {customer} ל"
            f"{_day(order.slot_start)} {_hours_text(order)} "
            f"בוטלה. פרטים: {link}"
        )
    return wt.ProductOrderClosedV1(business_name="", link=link), subject, body


def _tomorrow_v2(
    order: ProductOrder, name: str, link: str, place: str | None
) -> wt.ProductOrderTomorrowV2:
    return wt.ProductOrderTomorrowV2(
        business_name=name,
        fulfilment=_fulfilment_text(order, place),
        starts=_hhmm(_starts(order)),
        ends=_hhmm(_ends(order)),
        link=link,
    )


def _tomorrow_v3(
    order: ProductOrder, name: str, link: str, place: str | None
) -> wt.ProductOrderTomorrowV3:
    # Sapir 15/12: v3 adds «אני מגיע/ה לאסוף» (product_order_arrival).
    return wt.ProductOrderTomorrowV3(
        business_name=name,
        fulfilment=_fulfilment_text(order, place),
        starts=_hhmm(_starts(order)),
        ends=_hhmm(_ends(order)),
        link=link,
        payload=product_order_arrival.payload_for(order),
    )


def _tomorrow(
    order: ProductOrder, name: str, link: str, place: str | None
) -> wt.WhatsAppTemplate:
    """The day-before reminder: v4 (two buttons), v3 (one) or v2 (none)."""
    pickup = str(order.fulfilment) == "pickup"
    if PICKUP_CONFIRM_LIVE and PICKUP_CANT_LIVE and pickup:
        # Sapir 16/12: v4 adds «לא מסתדר לי» (product_order_arrival).
        return wt.ProductOrderTomorrowV4(
            business_name=name,
            fulfilment=_fulfilment_text(order, place),
            starts=_hhmm(_starts(order)),
            ends=_hhmm(_ends(order)),
            link=link,
            payload=product_order_arrival.payload_for(order),
            cant_payload=product_order_arrival.cant_payload_for(order),
        )
    if PICKUP_CONFIRM_LIVE and pickup:
        return _tomorrow_v3(order, name, link, place)
    # MEH-4343: v2, no «לא מסתדר? אפשר לבטל כאן», with the pickup address.
    return _tomorrow_v2(order, name, link, place)


def _buyer_template(
    kind: str, order: ProductOrder, name: str, link: str, place: str | None = None
) -> wt.WhatsAppTemplate:
    """place: the pickup address (pickup_place), named in «confirmed»,
    «ready» and (MEH-4343) the day-before reminder."""
    if kind == "confirmed":
        return wt.ProductOrderConfirmedV1(
            business_name=name,
            fulfilment=_fulfilment_text(order, place),
            day=_when_day(order),
            starts=_hhmm(_starts(order)),
            ends=_hhmm(_ends(order)),
            total=shekels_text(_to_pay(order)),
            link=link,
        )
    if kind == "change_proposed":
        return wt.ProductOrderChangeV2(business_name=name, link=link)
    if kind == "day_before":
        return _tomorrow(order, name, link, place)
    if kind == "day_of":
        return wt.ProductOrderTodayV1(
            business_name=name,
            fulfilment=_fulfilment_text(order, place),
            starts=_hhmm(_starts(order)),
            ends=_hhmm(_ends(order)),
            link=link,
            payload=product_order_arrival.payload_for(order),
            cant_payload=product_order_arrival.cant_payload_for(order),
        )
    if kind == "closed":
        return wt.ProductOrderClosedV1(business_name=name, link=link)
    if kind == "ready":
        return wt.ProductOrderReadyV1(
            business_name=name,
            fulfilment=_fulfilment_text(order, place),
            day=_when_day(order),
            starts=_hhmm(_starts(order)),
            ends=_hhmm(_ends(order)),
            link=link,
        )
    # MEH-3624: an unknown kind must not fall through to «closed». A dispatcher
    # that did so would tell a buyer her order was closed (see ROLLBACK.md §2b).
    raise ValueError(f"no buyer WhatsApp for kind {kind!r}")


def _asked_before(db: Session, order: ProductOrder, producer: Producer) -> bool:
    """MEH-3624: one «איך היה?» per buyer per business, ever — a second order
    from the same place is not a reason to ask again. Counts a row that was
    sent, or is still owed for another order (two hand-overs on one day)."""
    earlier = (
        db.query(ProductOrderNotification.id)
        .join(ProductOrder, ProductOrder.id == ProductOrderNotification.order_id)
        .filter(
            ProductOrderNotification.kind == "review_request",
            ProductOrderNotification.outcome == "sent",
            ProductOrder.user_id == order.user_id,
            ProductOrder.producer_id == producer.id,
            ProductOrder.id != order.id,
        )
        .first()
    )
    return earlier is not None


def _review_request(
    db: Session,
    order: ProductOrder,
    producer: Producer,
    buyer: User | None,
    test: bool,
) -> _Message | str:
    """MEH-3624: the «איך היה?» email, or why there is none."""
    if str(order.status) != "handed" or producer.status != "approved":
        return "not_live"  # the review page opens only for a live business
    if buyer is None or not buyer.email or not buyer.email_verified:
        return "no_address"  # an unverified address may be someone else's
    if buyer.is_blocked or buyer.producer_id == producer.id:
        return "not_eligible"  # blocked, or the owner ordering from herself
    if _asked_before(db, order, producer):
        return "asked_before"
    reviewed = (
        db.query(ProducerReview.id)
        .filter(
            ProducerReview.producer_id == producer.id,
            ProducerReview.user_id == buyer.id,
        )
        .first()
    )
    if reviewed is not None:
        return "already_reviewed"
    name = wa_param(str(producer.name))
    subject = REVIEW_REQUEST_SUBJECT.format(business_name=name)
    body = REVIEW_REQUEST_BODY.format(
        business_name=name, link=review_invite_url(producer)
    )
    return _Message(_mail(str(buyer.email), subject, body, test, "review_request"))


def _buyer_address(buyer: User | None) -> str | None:
    """An address the buyer proved is hers, or none."""
    if buyer is None or not buyer.email or not buyer.email_verified:
        return None  # an unverified address may be someone else's
    return str(buyer.email)


# REUSES: backend/app/services/email_layout.py:43 — the pattern the email frame
# turns into a button.
_LINK = re.compile(r"https?://[^\s<>\"']+")


def _no_links(text: str) -> str:
    """Text a business wrote (a note, an item name), on one line and with any
    link removed. DO NOT drop this — the email frame turns a link into a
    branded button, so a note «https://…» would become a Mehamakor button to
    another site (MEH-4066 review)."""
    return " ".join(_LINK.sub("", text).split())


def items_block(order: ProductOrder, heading: str = ITEMS_HEADING) -> str:
    """MEH-4066: «מה הזמנתם:» and one line per item, as the order page shows
    them («2 × חלה · קופסה של 12»); empty when the order has no lines."""
    lines = []
    for item in order.items:
        line = item_line_text(int(item.qty), _no_links(str(item.name)), item.price_unit)
        if item.variant_name:
            line += ITEM_VARIANT.format(variant=_no_links(str(item.variant_name)))
        if item.options:  # MEH-4572
            names = ", ".join(_option_label(o) for o in item.options)
            line += ITEM_OPTIONS.format(options=names)
        line += ITEM_PRICE.format(
            approx="כ-" if item.price_is_estimate else "",
            price=shekels_text(int(item.unit_price_agorot) * int(item.qty)),
        )
        lines.append(line)
    return "\n".join([heading, *lines]) + "\n" if lines else ""


def _item_images(order: ProductOrder) -> list[str | None]:
    """Photos in items_block order, preserving a slot for each missing photo."""
    from app.services.product_order_views import _line_image  # import cycle

    return [_line_image(item) for item in order.items]


def _order_html(subject: str, body: str, order: ProductOrder) -> str | None:
    """The branded HTML part with item photos; None (send_email builds it
    from the text) if anything here fails, so a photo never costs the email."""
    try:
        return email_layout.text_to_html(subject, body, _item_images(order))
    except Exception:  # noqa: BLE001 — fail open, as email._branded_html does
        return None


def _received_email(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> _Message | str:
    """MEH-4066: «ההזמנה נשלחה», with what she ordered."""
    address, link = _buyer_address(buyer), buyer_link(order)
    if address is None or link is None:
        return "no_address"
    name = wa_param(str(producer.name))
    if order.is_custom:  # MEH-4390: no lines and no price yet
        body = CUSTOM_RECEIVED_BODY.format(
            business_name=name,
            fulfilment=_FULFILMENT[str(order.fulfilment)],
            day=_day(order.slot_start),
            guests=order.guests,
            link=link,
        )
        subject = CUSTOM_RECEIVED_SUBJECT.format(business_name=name)
        return _Message(_mail(address, subject, body, test, "order_received"))
    body = RECEIVED_BODY.format(
        business_name=name,
        fulfilment=_FULFILMENT[str(order.fulfilment)],
        day=_day(order.slot_start),
        hours=_hours_text(order),
        total=shekels_text(_to_pay(order)),
        items=items_block(order),
        link=link,
    )
    subject = RECEIVED_SUBJECT.format(business_name=name)
    return _Message(
        _mail(
            address,
            subject,
            body,
            test,
            "order_received",
            html=_order_html(subject, body, order),
        )
    )


def _ready_email(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> _Message | str:
    """MEH-4113: «ההזמנה מוכנה», worded for pickup or delivery."""
    address, link = _buyer_address(buyer), buyer_link(order)
    if address is None or link is None:
        return "no_address"
    name = wa_param(str(producer.name))
    body = READY_BODY[str(order.fulfilment)].format(
        business_name=name,
        day=_day(order.slot_start),
        hours=_hours_text(order),
        to_pay=""
        if order.paid_at is not None
        else READY_TO_PAY.format(total=shekels_text(_to_pay(order))),
        address=address_line_for(order, pickup_place(db, order)),
        items=items_block(order),
        link=link,
    )
    subject = READY_SUBJECT.format(business_name=name)
    return _Message(_mail(address, subject, body, test, "order_ready"))


def _closed_variant(db: Session, order: ProductOrder) -> str:
    """Which «closed» wording is true: the business declined or cancelled, the
    business did not answer in time, or neither (see CLOSED_EMAIL["neutral"])."""
    status = str(order.status)
    event = (
        db.query(ProductOrderEvent)
        .filter(
            ProductOrderEvent.order_id == order.id,
            ProductOrderEvent.to_status == status,
        )
        .order_by(ProductOrderEvent.created_at.desc())
        .first()
    )
    if event is None:
        return "neutral"
    if status == "expired" and event.from_status == "change_proposed":
        return "neutral"  # the buyer was the one asked to answer
    if status == "cancelled" and event.actor not in ("business", "admin"):
        return "neutral"  # e.g. the business was taken off the site
    return status


def _closed_email(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> _Message | str:
    """MEH-4066: declined, cancelled by the business, or expired, by email —
    with the reason the business wrote, when it wrote one."""
    address, link = _buyer_address(buyer), buyer_link(order)
    if address is None or link is None:
        return "no_address"
    name = wa_param(str(producer.name))
    subject, opening = CLOSED_EMAIL[_closed_variant(db, order)]
    lines = [opening.format(business_name=name, day=_day(order.slot_start))]
    # Imported here: product_order_views → product_order_actions →
    # product_order_state → this module would be a cycle at import time.
    from app.services.product_order_views import business_note

    note = business_note(db, order)
    note = _no_links(note) if note else None
    if note:
        lines.append(CLOSED_NOTE_LINE.format(note=note))
    lines.append(CLOSED_LINK_LINE.format(link=link))
    return _Message(
        _mail(
            address,
            subject.format(business_name=name),
            "\n".join(lines),
            test,
            "order_closed",
        )
    )


def _confirmed_email(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> _Message | str:
    """MEH-4008: «ההזמנה אושרה» by email, naming the seller and her number;
    MEH-4066: and what she ordered."""
    address, link = _buyer_address(buyer), buyer_link(order)
    if address is None or link is None:
        return "no_address"
    name = wa_param(str(producer.name))
    number = seller_id_number(db, producer.id)
    seller = (
        SELLER_LINE.format(name=name, number=number)
        if number
        else SELLER_LINE_NO_NUMBER.format(name=name)
    )
    body = CONFIRMED_BODY.format(
        business_name=name,
        fulfilment=_FULFILMENT[str(order.fulfilment)],
        day=_day(order.slot_start),
        hours=_hours_text(order),
        total=shekels_text(_to_pay(order)),
        address=address_line_for(order, pickup_place(db, order)),
        items=items_block(order),
        link=link,
        seller=seller,
    )
    subject = CONFIRMED_SUBJECT.format(business_name=name)
    return _Message(
        _mail(
            address,
            subject,
            body,
            test,
            "order_confirmed",
            html=_order_html(subject, body, order),
        )
    )


def _owner_mobile(owner: User | None) -> str | None:
    """MEH-3965: a shop whose public number is a landline still gets its
    WhatsApp, on the owner's own mobile — only one she verified with a code
    and still consents to (whatsapp_ready: «הסר» clears it). The opt-out list
    is checked again at send time (whatsapp._recipient_opted_out)."""
    if owner is None or not owner.whatsapp_ready:
        return None
    return canonical_il_msisdn(str(owner.phone or ""))


def order_people(
    db: Session, producer: Producer, order: ProductOrder
) -> tuple[User | None, User | None, bool]:
    """The business's first linked account, the buyer's account, and whether
    the send is a test (MEH-3965: the earliest account, so the recipient is
    not arbitrary). Shared by both order lanes (MEH-4424)."""
    owner = (
        db.query(User)
        .filter(User.producer_id == producer.id)
        .order_by(User.created_at, User.id)
        .first()
    )
    buyer = (
        db.query(User).filter(User.id == order.user_id).first()
        if order.user_id
        else None
    )
    # An admin's own order from a hidden test business goes out for real, so
    # the messages are part of what is tested; a test account never gets one.
    test = bool(
        (producer.is_test and not is_test_run(producer, buyer))
        or (owner is not None and owner.is_test)
        or (buyer is not None and buyer.is_test)
    )
    return owner, buyer, test


def held_for_rest(db: Session, row: Any, producer: Producer, now: datetime) -> bool:
    """Every message of an observant business's order waits out Shabbat and
    festivals, the buyer's too: they go out in its name. Not an attempt.
    True when `row` was moved to the end of the rest. Shared by both lanes."""
    observant = (
        db.query(ProducerOrderSettings.shabbat_observant)
        .filter(ProducerOrderSettings.producer_id == producer.id)
        .scalar()
    )
    rest_end = rest_end_if_inside(now) if observant else None
    if rest_end is None:
        return False
    row.send_after = rest_end
    return True


def _compose(
    db: Session,
    row: ProductOrderNotification,
    order: ProductOrder,
    producer: Producer,
    now: datetime,
) -> _Message | str:
    """The message to send, or the skip code that says why there is none."""
    owner, buyer, test = order_people(db, producer, order)
    buyer_email = row.kind in _BUYER_EMAIL_KINDS or (
        row.kind == "confirmed" and row.channel == "email"
    )
    if buyer_email:
        writer = {
            "review_request": _review_request,
            "received": _received_email,
            "closed_email": _closed_email,
            "ready_email": _ready_email,
        }.get(str(row.kind), _confirmed_email)
        return writer(db, order, producer, buyer, test)
    if row.kind in _BUSINESS_KINDS:
        place = business_pickup_place(order) if row.kind == "new_order" else None
        # Refs MEH-3962 (21/12): a returning customer is named in the email,
        # counted as the order card counts her (product_order_customers).
        repeat = (
            orders_so_far(db, order)
            if row.kind == "new_order" and row.channel == "email"
            else 0
        )
        template, subject, body = _business_text(
            str(row.kind), order, now, place, repeat
        )
        if row.channel == "email":
            address = owner.email if owner is not None else None
            if row.kind == "new_order":
                body += sold_out_line(db, order)  # daily stock (27/11)
            # MEH-3691 (04/12): the business's own name first, as Shopify's
            # «[Store] Order placed» does. Her inbox also holds the mails of
            # what she bought herself (each names the business she bought from).
            subject = BUSINESS_SUBJECT.format(
                business_name=producer.name, subject=subject
            )
            # Email-structure doc 13/12: the item photos.
            html = (
                _order_html(subject, body, order) if row.kind == "new_order" else None
            )
            return (
                _Message(
                    _mail(
                        str(address),
                        subject,
                        body,
                        test,
                        f"order_{row.kind}",
                        html=html,
                    )
                )
                if address
                else "no_address"
            )
        if row.kind == "new_order" and str(order.status) != "pending":
            return "auto_confirmed"
        # The business's phone is stored as typed (0501234567); WhatsApp
        # needs the international form, and a landline has none.
        msisdn = canonical_il_msisdn(str(producer.phone or "")) or _owner_mobile(owner)
        return _Message(_wa(f"+{msisdn}", template, test)) if msisdn else "no_address"
    link = buyer_link(order)
    if not order.customer_phone or link is None:
        return "no_address"
    place = pickup_place(db, order) if row.kind in PLACE_KINDS else None
    name = wa_param(str(producer.name))
    template = _buyer_template(str(row.kind), order, name, link, place)
    # REUSES: _buyer_template's v3/v2 branches. A template Meta refuses falls
    # back to the one before it, ending at v2, the reminder Meta approved.
    v2 = _tomorrow_v2(order, name, link, place)
    fallbacks: tuple[wt.WhatsAppTemplate, ...] = ()
    if isinstance(template, wt.ProductOrderTomorrowV4):
        fallbacks = (_tomorrow_v3(order, name, link, place), v2)
    elif isinstance(template, wt.ProductOrderTomorrowV3):
        fallbacks = (v2,)
    return _Message(
        _wa(
            f"+{order.customer_phone}",
            template,
            test,
            fallbacks,
            on_sent=lambda sent: _stamp_asked(order, sent),
        )
    )


def _stamp_asked(order: ProductOrder, sent: wt.WhatsAppTemplate) -> None:
    """A reminder with buttons went out: from now on the business's card says
    «עוד לא ענו» until she taps (Sapir 16/12). Committed with the row."""
    buttons = (wt.ProductOrderTomorrowV3, wt.ProductOrderTomorrowV4)
    if isinstance(sent, buttons) and order.arrival_asked_at is None:
        order.arrival_asked_at = utc_now()


# --- dispatching ---------------------------------------------------------------


# MEH-4066: a buyer email that is news only while the order is in one of these.
# «received» answered (or auto-confirmed) before it went out: the «אושרה» or
# the «closed» message is the news now.
_RELEVANT_WHILE: dict[str, tuple[str, ...]] = {
    "received": ("pending",),
    "change_proposed": ("change_proposed",),
    # MEH-4113: handed over (or closed) before it went out — not news.
    "ready": ("ready",),
    "ready_email": ("ready",),
}
# MEH-4113: «מוכנה, מחכים לכם ב...» after the window ended misleads.
_SLOT_BOUND = ("ready", "ready_email")


def _reminder_still_due(kind: str, order: ProductOrder, now: datetime) -> bool:
    if kind == "day_of":
        return _awaits_day_of(order, now)
    # MEH-4343: once «מוכנה» went out it already said when to come; a
    # reminder after it repeats it. Only «confirmed» still needs one.
    return str(order.status) == "confirmed" and bool(order.slot_start > now)


def _still_relevant(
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
        return in_state and (
            row.kind not in _SLOT_BOUND
            or bool((order.handover_end or order.slot_end) > now)
        )
    if row.kind in ("day_before", "day_of"):
        return _reminder_still_due(str(row.kind), order, now)
    return True


def _finish(row: ProductOrderNotification, outcome: str, now: datetime) -> None:
    if outcome == "sent":
        row.outcome, row.sent_at, row.last_error = "sent", now, None  # type: ignore[assignment]
        return
    if outcome not in ("failed", "refused"):
        row.outcome, row.last_error = "skipped", outcome[:20]  # type: ignore[assignment]
        return
    row.attempts = int(row.attempts) + 1  # type: ignore[assignment]
    row.last_error = "provider"  # type: ignore[assignment]
    if outcome == "refused" or int(row.attempts) >= MAX_ATTEMPTS:
        row.outcome = "failed"  # type: ignore[assignment]
    else:
        row.send_after = now + RETRY_BASE * (2 ** (int(row.attempts) - 1))


def _handle(db: Session, row: ProductOrderNotification, now: datetime) -> None:
    order = db.query(ProductOrder).filter(ProductOrder.id == row.order_id).one()
    producer = db.query(Producer).filter(Producer.id == order.producer_id).one()
    if row.send_after < now - STALE_AFTER:
        _finish(row, "stale", now)
        return
    if not _still_relevant(row, order, now):
        _finish(row, "not_relevant", now)
        return
    if held_for_rest(db, row, producer, now):
        return
    _push_new_order_once(db, row, order, producer)
    message = _compose(db, row, order, producer, now)
    outcome = message if isinstance(message, str) else message.send()
    _finish(row, outcome, now)
    _fall_back_to_email(db, row, order, outcome, now)


def _push_new_order_once(
    db: Session, row: ProductOrderNotification, order: ProductOrder, producer: Producer
) -> None:
    """MEH-4650: a new order also goes to the business's phones by Web Push,
    once. It rides on the first attempt of the order's «new_order» email row,
    which every new order owes (_owe_born), after the relevance and Shabbat
    checks above — so a closed order or a resting business pushes nothing.
    Not a channel of its own: the old dispatcher of a deploy overlap would
    read an unknown business channel as WhatsApp (_compose) and send twice."""
    if row.kind != "new_order" or row.channel != "email" or int(row.attempts) > 0:
        return
    try:
        business_push.push_new_order(db, order, producer)
    except Exception:  # noqa: BLE001 — a push never costs the email
        log.warning("[PRODUCT-ORDERS] new-order push failed (non-fatal)")


# MEH-4345 (Sapir 06/12): «מוכנה» and «בוטלה» go by WhatsApp only, one message
# per event. A buyer with an account still hears by email when the WhatsApp
# will not reach her: she opted out, WhatsApp is not set up, or Meta refused
# it or it failed for good. A test or non-production skip is not a reason.
_EMAIL_FALLBACK = {"ready": "ready_email", "closed": "closed_email"}
_UNREACHABLE = (whatsapp.OUTCOME_OPTED_OUT, whatsapp.OUTCOME_UNCONFIGURED)


def _fall_back_to_email(
    db: Session,
    row: ProductOrderNotification,
    order: ProductOrder,
    outcome: str,
    now: datetime,
) -> None:
    email_kind = _EMAIL_FALLBACK.get(str(row.kind))
    if email_kind is None or row.channel != "whatsapp" or order.user_id is None:
        return
    gave_up = str(row.outcome) == "failed"
    if gave_up or outcome in _UNREACHABLE:
        _owe(db, order, email_kind, ("email",), now)


def dispatch_due(db: Session, now: datetime | None = None, limit: int = BATCH) -> int:
    """Send up to `limit` due messages, one short transaction each. Returns
    how many rows were handled (sent, retried later, or closed)."""
    return drain(db, ProductOrderNotification, _handle, now or utc_now(), limit)


def drain(
    db: Session,
    model: Any,
    handle: Callable[[Session, Any, datetime], None],
    now: datetime,
    limit: int,
) -> int:
    """The at-least-once loop both order lanes share (MEH-4424): lock one due
    row with SKIP LOCKED, handle it, commit; a row that raises is closed as
    failed and the batch goes on. `model` is an outbox table with
    OutboxRowColumns (product_order_notifications, or the destinations'
    deliveries)."""
    now = as_utc(now)  # MEH-4443 C3: rows read back aware
    handled = 0
    while handled < limit:
        row = (
            db.query(model)
            .filter(model.outcome == "pending", model.send_after <= now)
            .order_by(model.send_after)
            .with_for_update(skip_locked=True)
            .first()
        )
        if row is None:
            break
        try:
            handle(db, row, now)
            db.commit()
        except Exception:  # noqa: BLE001 — one bad row must not stop the batch
            db.rollback()
            log.exception(
                "product orders: outbox row failed (%s id=%s)",
                model.__tablename__,
                row.id,
            )
            # Only while still pending: after the rollback another worker may
            # have taken and sent the row, and "sent" must not become "failed".
            failed = (
                db.query(model)
                .filter_by(id=row.id, outcome="pending")
                .with_for_update()
                .first()
            )
            if failed is not None:
                failed.outcome, failed.last_error = "failed", "error"
            db.commit()
        handled += 1
    return handled
