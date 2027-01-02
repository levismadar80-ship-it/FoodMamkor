"""
Module:   order_message_register (data, no tests)
Purpose:  One list of everything that can happen to an order, who hears of it
          and what the message has to say. test_order_message_register.py checks
          it against the code: the lists of things that can happen are read
          from the app itself, and what a message says is read from the message
          as it is sent, never from a «yes» written here.
Why:      Sapir 29/12/2026: she was told twice «everything was checked» and more
          was found each time. test_order_message_matrix.py asked only «is a
          message owed when the status moves». It could not see a change that
          moves no status, nobody answering, a message that gives no reason, or
          an urgent one that goes by email alone.
How to add: a new route, job step, message kind or waiting status fails the test
          until it has a row here. A row answers every question of QUESTIONS
          with the words the message has, or with No(why). Something missing is
          Gap(words it will have, why it is missing): the test fails again once
          the gap is closed, so the list cannot go stale.
What it cannot do: name a thing that happens outside the code and that nobody
          thought of. SHOPIFY is the outside list it was compared with. BY_HAND
          is read by no test: a gap closed there is taken off by whoever closes
          it. The messages of OUTSIDE are named, not composed.
"""

from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class No:
    """Not needed, and why."""

    why: str


@dataclass(frozen=True)
class Gap:
    """Needed and missing. `words`: what the message will have once it is there."""

    words: str
    why: str


Answer = str | No | Gap

# What a reader of any order message may need to know.
QUESTIONS = (
    "why",  # what happened, or why
    "money",  # what is paid, to whom, or what about money already paid
    "next",  # what she has to do now, or that there is nothing to do
    "until",  # by when, or when it is
    "details",  # where the rest is
)


@dataclass(frozen=True)
class Message:
    """One message as one reader gets it, in one situation."""

    kind: str
    channel: str
    to: str  # "buyer" / "business"
    status: str
    says: dict[str, Answer]
    order: dict[str, Any] = field(default_factory=dict)
    prepay: bool = False  # the business asks to be paid ahead
    actor: str | None = None  # who closed the order, for the log row
    came_from: str | None = None


LINK = "/order/"
OWNER_LINK = "/dashboard"
PAY = "ישירות מול בית העסק"
ON_PAGE = "on the order page"
CONFIRMED_PAY = {"why": "אושרה", "until": "מועד", "details": LINK}
NOT_LOST = No("a reminder of an order she already knows; the sum is on the page")

MESSAGES: dict[str, Message] = {
    # --- to the buyer ---------------------------------------------------------
    "received, account": Message(
        "received", "email", "buyer", "pending",
        {"why": "נשלחה", "money": PAY, "next": "נעדכן אתכם",
         "until": "אם לא תגיע תשובה עד",
         "details": LINK},
    ),
    "received, no email on file": Message(
        "received", "whatsapp", "buyer", "pending",
        {"why": "נשלחה", "money": No("nothing is owed until the business says yes"),
         "next": "נעדכן אתכם", "until": No("no action waits for her; the page says by when"),
         "details": LINK},
    ),
    "confirmed": Message(
        "confirmed", "whatsapp", "buyer", "confirmed",
        {**CONFIRMED_PAY, "money": PAY, "next": No("nothing to do until the pickup")},
    ),
    "confirmed, the business asks to be paid ahead": Message(
        "confirmed", "whatsapp", "buyer", "confirmed",
        {**CONFIRMED_PAY, "money": Gap("לשלם מראש", "written; waits for the test message (product_order_whatsapp_buttons.ORDER_BUTTONS_LIVE)"),
         "next": Gap("לתשלום ולכל פרטי", "the same template")},
        prepay=True,
    ),
    "confirmed by email, paid ahead": Message(
        "confirmed", "email", "buyer", "confirmed",
        {"why": "אישר", "money": "לשלם מראש",
         "next": "לתשלום ולפרטי", "until": "תאריך", "details": LINK},
        prepay=True,
    ),
    "a change is proposed": Message(
        "change_proposed", "whatsapp", "buyer", "change_proposed",
        {"why": "לשנות", "money": No("the new sum is with the change, " + ON_PAGE),
         "next": "תאשרו", "until": Gap("אם לא תענו עד", "the reminder says it (change_waiting), four hours later"),
         "details": LINK},
    ),
    "a change nobody answered": Message(
        "change_waiting", "whatsapp", "buyer", "change_proposed",
        {"why": "ביקש לשנות", "money": No("the new sum is with the change, " + ON_PAGE),
         "next": "אם לא תענו", "until": "בשעה", "details": "[לפרטי השינוי ולתשובה]"},
    ),
    "a change is proposed, by email": Message(
        "change_email", "email", "buyer", "change_proposed",
        {"why": "הציע שינוי", "money": No("the new sum is with the change, " + ON_PAGE),
         "next": "צריך לאשר", "until": "בלי תשובה עד אז", "details": LINK},
    ),
    "ready": Message(
        "ready", "whatsapp", "buyer", "ready",
        {"why": "מוכנה", "money": NOT_LOST, "next": "אופן קבלה", "until": "מועד", "details": LINK},
    ),
    "ready, by email": Message(
        "ready_email", "email", "buyer", "ready",
        {"why": "מוכנה", "money": "לתשלום", "next": "מחכים לכם", "until": "תאריך", "details": LINK},
    ),
    "tomorrow": Message(
        "day_before", "whatsapp", "buyer", "confirmed",
        {"why": "תזכורת", "money": NOT_LOST, "next": "אשרו בכפתור", "until": "מחר", "details": LINK},
    ),
    "today": Message(
        "day_of", "whatsapp", "buyer", "confirmed",
        {"why": "היום האיסוף", "money": NOT_LOST, "next": "אשרו בכפתור", "until": "בין השעות", "details": LINK},
    ),
    **{
        f"closed: {name}": Message(
            "closed", "whatsapp", "buyer", status,
            {"why": Gap(reason, "written; waits for the test message (product_order_whatsapp_buttons.ORDER_BUTTONS_LIVE)"),
             "money": Gap(money, "the same template"),
             "next": No("the order is over; ordering again is " + ON_PAGE),
             "until": No("the order is over"), "details": LINK},
            order=order, actor=actor, came_from=came_from,
        )
        for name, status, actor, came_from, order, reason, money in (
            ("declined", "declined", "business", "pending", {}, "לא יכול למלא", "לא חויבתם"),
            ("cancelled by the business", "cancelled", "business", "confirmed",
             {"confirmed": True}, "ביטל את ההזמנה", "אם כבר שילמתם"),
            ("the business did not answer", "expired", "system", "pending", {}, "לא ענה בזמן", "לא חויבתם"),
            ("the buyer did not answer a change", "expired", "system", "change_proposed", {},
             "לא התקבלה תשובה לשינוי", "לא חויבתם"),
        )
    },
    "closed by email: declined": Message(
        "closed_email", "email", "buyer", "declined",
        {"why": "לא יכול למלא", "money": "לא חויבתם", "next": "לבתי עסק אחרים",
         "until": No("the order is over"), "details": LINK},
        actor="business", came_from="pending",
    ),
    "closed by email: the buyer did not answer a change": Message(
        "closed_email", "email", "buyer", "expired",
        {"why": "לא התקבלה תשובה לשינוי", "money": "לא חויבתם",
         "next": No("the order is over"), "until": No("the order is over"), "details": LINK},
        actor="system", came_from="change_proposed",
    ),
    "closed by email: the buyer cancelled": Message(
        "closed_email", "email", "buyer", "cancelled",
        {"why": "ביטלתם את ההזמנה", "money": "לגבי ההחזר",
         "next": No("the order is over"), "until": No("the order is over"), "details": LINK},
        order={"confirmed": True}, prepay=True, actor="customer", came_from="confirmed",
    ),
    "running late": Message(
        "late_email", "email", "buyer", "confirmed",
        {"why": "מתעכבת", "money": NOT_LOST, "next": "אפשר לפנות לבית העסק", "until": "השעה החדשה", "details": LINK},
        order={"late": True},
    ),
    "running late, by WhatsApp": Message(
        "late", "whatsapp", "buyer", "confirmed",
        {"why": "השעה החדשה", "money": NOT_LOST, "next": No("nothing to do; the page has the business's phone"),
         "until": "במקום", "details": LINK},
        order={"late": True},
    ),
    "the order was edited": Message(
        "edited", "whatsapp", "buyer", "confirmed",
        {"why": "רשימת המוצרים השתנתה", "money": "הסכום החדש", "next": No("nothing to do; she can cancel " + ON_PAGE),
         "until": No("the time did not change"), "details": LINK},
    ),
    "the order was edited, by email": Message(
        "edited_email", "email", "buyer", "confirmed",
        {"why": "רשימת המוצרים", "money": "הסכום החדש", "next": No("nothing to do; she can cancel " + ON_PAGE),
         "until": "תאריך", "details": LINK},
    ),
    "her request was answered": Message(
        "change_answered", "whatsapp", "buyer", "confirmed",
        {"why": "אישר את השינוי שביקשתם", "money": No("same products and same city, so the sum did not move"),
         "next": No("nothing to do; she can cancel " + ON_PAGE),
         "until": No("the new time is " + ON_PAGE), "details": LINK},
        order={"answered": True},
    ),
    "her request was answered, by email": Message(
        "answered_email", "email", "buyer", "confirmed",
        {"why": "אישר את השינוי שביקשתם", "money": "לתשלום",
         "next": No("nothing to do; she can cancel " + ON_PAGE), "until": "תאריך", "details": LINK},
        order={"answered": True},
    ),
    "the parcel left": Message(
        "shipped", "whatsapp", "buyer", "handed",
        {"why": "יצאה לדרך", "money": NOT_LOST, "next": No("nothing to do"),
         "until": No("the site does not know when the courier comes"), "details": LINK},
        order={"handed": True, "parcel": True},
    ),
    "the parcel left, by email": Message(
        "shipped", "email", "buyer", "handed",
        {"why": "יצאה לדרך", "money": NOT_LOST, "next": "מספר מעקב",
         "until": No("the site does not know when the courier comes"), "details": LINK},
        order={"handed": True, "parcel": True},
    ),
    "a product came off": Message(
        "items_removed", "email", "buyer", "confirmed",
        {"why": "אזל", "money": "הסכום החדש", "next": "אפשר לכתוב לבית העסק", "until": "שאר ההזמנה ל", "details": LINK},
        order={"removed": True},
    ),
    "a product came off, by WhatsApp": Message(
        "items_removed", "whatsapp", "buyer", "confirmed",
        {"why": "אזל", "money": "הסכום החדש", "next": No("nothing to do; she can cancel " + ON_PAGE),
         "until": No("the time did not change"), "details": LINK},
        order={"removed": True},
    ),
    "marked as not collected": Message(
        "no_show_email", "email", "buyer", "no_show",
        {"why": "סימן שלא הגעתם", "money": No("no money is charged for it"), "next": "אם זו טעות",
         "until": No("no deadline to say so"), "details": LINK},
    ),
    "how was it": Message(
        "review_request", "email", "buyer", "handed",
        {"why": "תודה על ההזמנה", "money": No("the order is over"), "next": "לכתיבת ביקורת",
         "until": No("no deadline"), "details": No("its link is the review itself")},
        order={"handed": True},
    ),
    "how was it, no email on file": Message(
        "review_request", "whatsapp", "buyer", "handed",
        {"why": "איך הייתה", "money": No("the order is over"), "next": "לכתוב ביקורת",
         "until": No("no deadline"), "details": LINK},
        order={"handed": True},
    ),
    # --- to the business ------------------------------------------------------
    "new order": Message(
        "new_order", "whatsapp", "business", "pending",
        {"why": "הזמנה חדשה", "money": "סכום לתשלום", "next": "כדי לאשר או לדחות",
         "until": Gap("אם לא תענו עד", "the WhatsApp of 4 hours later says by when, this one does not"),
         "details": OWNER_LINK},
    ),
    "new order, by email": Message(
        "new_order", "email", "business", "pending",
        {"why": "הזמנה חדשה", "money": "לתשלום", "next": "לאישור או לדחייה", "until": "מחכה לאישור שלכם עד", "details": OWNER_LINK},
    ),
    "still waiting": Message(
        "business_reminder", "whatsapp", "business", "pending",
        {"why": "מחכה לתשובה", "money": NOT_LOST, "next": "לתשובה: ", "until": "אם לא תענו עד", "details": OWNER_LINK},
    ),
    "still waiting, by email": Message(
        "business_reminder", "email", "business", "pending",
        {"why": "מחכה לתשובה", "money": NOT_LOST, "next": "לאישור או לדחייה", "until": "אם לא תענו עד", "details": OWNER_LINK},
    ),
    "the buyer cancelled, paid ahead": Message(
        "buyer_cancelled", "email", "business", "cancelled",
        {"why": "לבקשת הלקוח", "money": "החזר", "next": No("said with the money"),
         "until": No("the order is over"), "details": OWNER_LINK},
        order={"confirmed": True}, prepay=True, actor="customer", came_from="confirmed",
    ),
    "the buyer cannot come": Message(
        "buyer_cant_come", "email", "business", "confirmed",
        {"why": "לא מסתדר להגיע", "money": No("nothing about the money changed"), "next": "צרו קשר", "until": "לאיסוף ב", "details": OWNER_LINK},
    ),
    "the buyer asks for another time": Message(
        "change_asked", "whatsapp", "business", "confirmed",
        {"why": "בקשה לשנות הזמנה", "money": No("same products and same city, so the sum does not move"),
         "next": "עד שתענו", "until": "לעבור ל", "details": OWNER_LINK},
        order={"asked": True},
    ),
    "the buyer asks for another time, by email": Message(
        "change_asked", "email", "business", "confirmed",
        {"why": "בקשה לשנות הזמנה", "money": No("same products and same city, so the sum does not move"),
         "next": "עד שתענו", "until": "לעבור ל", "details": OWNER_LINK},
        order={"asked": True},
    ),
    "the change was accepted": Message(
        "change_accepted", "email", "business", "confirmed",
        {"why": "אושר", "money": No("the sum the business itself proposed"),
         "next": No("prepare it, as any approved order"), "until": "מאושרת ל", "details": OWNER_LINK},
    ),
    "closed, the business did not answer": Message(
        "expired", "email", "business", "expired",
        {"why": "לא נענתה בזמן", "money": No("never approved, so nothing to return"),
         "next": No("the order is over"), "until": No("the order is over"), "details": OWNER_LINK},
    ),
    "closed, the buyer did not answer the change": Message(
        "change_unanswered", "email", "business", "expired",
        {"why": "לא קיבלנו בזמן תשובה", "money": No("never approved, so nothing to return"),
         "next": No("the order is over"), "until": No("the order is over"), "details": OWNER_LINK},
    ),
    "a thank-you": Message(
        "buyer_thanks", "email", "business", "handed",
        {"why": "תודה", "money": No("the order is over"), "next": No("nothing to do"),
         "until": No("the order is over"), "details": OWNER_LINK},
        order={"handed": True},
    ),
}  # fmt: skip


@dataclass(frozen=True)
class Moves:
    """The route moves the status: test_order_message_matrix.py has its rows."""


@dataclass(frozen=True)
class Says:
    """The route moves no status and owes these messages."""

    kinds: tuple[str, ...]


# Every route that writes about an order. Read from the app: a new one fails.
_READS = No("answers a question and writes nothing")
_OWN = No("the business's own note or mark; nothing changed for the buyer")
_SETUP = No("a setting of the business, not of one order")
_DEVICE = No("a link or a file for whoever carries the orders")

_NO_SHOW_OFF = "the email is written and switched off (pricing.BUYER_REPORTS_OPEN)"
# Nothing of these goes out today: the composing tests turn the switches on.
_UPDATES_OFF = (
    "written and switched off (product_order_update_message.ORDER_UPDATES_LIVE)"
)
_SHIPPED_OFF = (
    "written and switched off (product_order_handed_message.SHIPPED_MESSAGES_LIVE)"
)
_MOVES_OFF = "written and switched off (product_order_moved.MOVE_REQUESTS_LIVE)"

ROUTES: dict[str, Moves | Says | No | Gap] = {
    "POST /product-orders": Moves(),
    "POST /product-orders/custom": Moves(),
    "POST /product-orders/status/cancel": Moves(),
    "POST /product-orders/status/accept-change": Moves(),
    "POST /product-orders/status/change-options": _READS,
    "POST /product-orders/status/ask-change": Gap("change_asked_on", _MOVES_OFF),
    "POST /product-orders/status/thank": Says(("buyer_thanks",)),
    "POST /product-orders/status/repeat/stop": No(
        "the business hears by email, outside the outbox (product_order_repeat)"
    ),
    "POST /product-orders/status/report": No(
        "the buyer's own answer to \"לא הגעתם\"; it shows on the order card. Switched "
        "off with the no-show email (pricing.BUYER_REPORTS_OPEN)"
    ),
    "POST /product-orders/status": _READS,
    "POST /product-orders/quote": _READS,
    "POST /product-orders/phone-code": No("the code itself is the message"),
    "POST /product-orders/phone-known": _READS,
    "POST /product-orders/handover-list": _READS,
    "POST /producers/me/product-orders/{order_id}/confirm": Moves(),
    "POST /producers/me/product-orders/{order_id}/decline": Moves(),
    "POST /producers/me/product-orders/{order_id}/propose-change": Moves(),
    "POST /producers/me/product-orders/{order_id}/ready": Moves(),
    "POST /producers/me/product-orders/{order_id}/handed": Moves(),
    "POST /producers/me/product-orders/{order_id}/cancel": Moves(),
    "POST /producers/me/product-orders/{order_id}/no-show": Gap(
        "no_show_email_on", _NO_SHOW_OFF
    ),
    "POST /producers/me/product-orders/bulk": Moves(),
    "POST /producers/me/product-orders/sold-out": Says(("items_removed", "closed")),
    "POST /producers/me/product-orders/{order_id}/late": Says(("late", "late_email")),
    "PUT /producers/me/product-orders/{order_id}/lines": Gap(
        "edited_on", _UPDATES_OFF
    ),
    "POST /producers/me/product-orders/{order_id}/change-request/answer": Gap(
        "change_answered_on", _MOVES_OFF
    ),
    "PUT /producers/me/product-orders/{order_id}/tracking": No(
        "the number shows " + ON_PAGE + ", which \"shipped\" links to"
    ),
    "POST /producers/me/product-orders/{order_id}/undo-no-show": Gap(
        "no_show_undone",
        "a buyer who already got \"סומן שלא הגעתם\" does not hear it was taken back",
    ),
    "POST /producers/me/product-orders/{order_id}/repeat/stop": No(
        "tells the buyer by email, outside the outbox (product_order_repeat)"
    ),
    "POST /producers/me/product-orders/manual": No(
        "MEH-4200: the business added it itself; the site writes nothing to a buyer "
        "who gave her number to the business"
    ),
    "POST /producers/me/product-orders/{order_id}/paid": _OWN,
    "POST /producers/me/product-orders/{order_id}/payments": _OWN,
    "DELETE /producers/me/product-orders/{order_id}/payments/{payment_id}": _OWN,
    "POST /producers/me/product-orders/{order_id}/punch-gift": _OWN,
    "PUT /producers/me/product-orders/{order_id}/owner-note": _OWN,
    "PUT /producers/me/product-orders/customers/note": _OWN,
    "POST /producers/me/product-orders/seen": _OWN,
    "POST /producers/me/product-orders/manual/quote": _READS,
    "POST /producers/me/product-orders/practice": No("the owner's practice order"),
    "POST /producers/me/product-orders/practice/quote": _READS,
    "PUT /admin/producers/{producer_id}/orders-on-behalf": _SETUP,
    "PUT /producers/me/order-settings": _SETUP,
    "PUT /admin/producers/{producer_id}/order-settings/alcohol": _SETUP,
    "PUT /producers/me/order-windows": _SETUP,
    "PATCH /producers/me/products/ordering": _SETUP,
    "PUT /producers/me/products/{product_id}/ordering": _SETUP,
    "PUT /producers/me/punch-card": _SETUP,
    "PUT /producers/{producer_id}/slot-alert": No(
        "she asks to hear when a time opens; there is no order"
    ),
    "DELETE /producers/{producer_id}/slot-alert": No("the same, taken back"),
    "PUT /producers/me/orders/prep/done": No(
        "the business marks a line of its own prep list; the order does not change"
    ),
    "POST /producers/me/orders-calendar": _DEVICE,
    "DELETE /producers/me/orders-calendar": _DEVICE,
    "POST /producers/me/orders/handover-link": _DEVICE,
    "DELETE /producers/me/orders/handover-link": _DEVICE,
    "POST /order-destinations/unsubscribe": _SETUP,
    "POST /order-destinations/unsubscribe/one-click": _SETUP,
    "POST /order-destinations/verify": _SETUP,
    "POST /producers/me/order-destinations": _SETUP,
    "DELETE /producers/me/order-destinations/{destination_id}": _SETUP,
    "PATCH /producers/me/order-destinations/{destination_id}": _SETUP,
    "POST /producers/me/order-destinations/{destination_id}/sample": _SETUP,
    "POST /producers/me/order-destinations/{destination_id}/send-code": _SETUP,
}

# Time passes and nobody answers. Every status an order can wait in: who is
# waited for, the message that reminds her, and what happens in the end.
WAITING: dict[str, tuple[str, str | No | Gap, str | No | Gap]] = {
    "pending": ("business", "business_reminder", "expired"),
    "change_proposed": (
        "buyer",
        "change_waiting",  # waits for the switch: BY_HAND
        "expired",
    ),
    "confirmed": (
        "business",
        No(
            "day_before and day_of remind a buyer who comes to collect, and the "
            "business has its day list. A parcel, and an order for less than a day "
            "ahead, have no reminder: she has just heard \"אושרה\""
        ),
        Gap("handover_unmarked", "an order nobody marked stays open for ever"),
    ),
    "ready": (
        "buyer",
        Gap("not_collected", "a ready order nobody collects reminds nobody"),
        Gap("handover_unmarked", "an order nobody marked stays open for ever"),
    ),
}

# Every step of the 2-minute order job. Read from startup.py: a new one fails.
JOB_STEPS: dict[str, str] = {
    "expire_due": "closes a request nobody answered: `expired` in WAITING",
    "notify_freed": "\"עדכנו אותי אם יתפנה\": its own email, about a time, not an order",
    "take_due_all": "\"שוב במלאי\": its own email, about a product, not an order",
    "dispatch_due": "sends what is owed",
    "dispatch_copies_due": "sends the business's extra copies",
    "alert_unreached": "tells the site's team that a business did not hear of an order",
    "alert_silent": "tells the site's team that a business let two requests lapse",
}

# Which channels each message is owed on when the thing happens. Read from every
# `_owe` call, so this is what goes out and not what a template would allow: a
# channel added or dropped fails. «instead»: owed only when the WhatsApp of the
# kind it stands in for cannot go out.
OWED_ON: dict[str, tuple[str, ...]] = {
    "new_order": ("email", "whatsapp"),
    "business_reminder": ("email", "whatsapp"),
    "received": ("email", "whatsapp"),
    "confirmed": ("email", "whatsapp"),
    "change_proposed": ("whatsapp",),
    "change_waiting": ("whatsapp",),
    "day_before": ("whatsapp",),
    "day_of": ("whatsapp",),
    "ready": ("whatsapp",),
    "closed": ("whatsapp",),
    "ready_email": ("instead",),
    # «email»: the buyer's own cancel (BUYER_CANCEL_EMAIL_OPEN).
    "closed_email": ("email", "instead"),
    "change_email": ("instead",),
    # «whatsapp» of the next three, and all of «shipped»: behind a switch that
    # is off (_UPDATES_OFF, _SHIPPED_OFF). «late_email»: owed itself until then.
    "late": ("whatsapp",),
    "edited": ("whatsapp",),
    "items_removed": ("email", "instead", "whatsapp"),
    "late_email": ("email", "instead"),
    "edited_email": ("instead",),
    "shipped": ("email", "whatsapp"),
    # All three are off (_MOVES_OFF).
    "change_asked": ("email", "whatsapp"),
    "change_answered": ("whatsapp",),
    "answered_email": ("instead",),
    "no_show_email": ("email",),
    # «whatsapp»: off too (product_order_handed_message.REVIEW_WHATSAPP_LIVE).
    "review_request": ("email", "whatsapp"),
    "buyer_cancelled": ("email",),
    "buyer_cant_come": ("email",),
    "buyer_thanks": ("email",),
    "change_accepted": ("email",),
    "expired": ("email",),
    "change_unanswered": ("email",),
}

# Every file that moves an order or owes a message about one. A new one fails:
# it is how an order changes with no order route (an account deleted, a
# business taken off the site, a tap in WhatsApp).
WRITERS: dict[str, str] = {
    "product_order_state": "the only one that sets a status",
    "product_order_outbox": "the only one that writes a row to send",
    "product_order_create": "a new order; auto-approval",
    "product_order_custom": "a new custom request",
    "product_order_actions": "the routes of the business and the buyer; and "
    "release_unaccepted_orders, when a business leaves the site",
    "product_order_sweeper": "nobody answered",
    "product_order_privacy": "a buyer deletes her account",
    "blocked_customer_orders": "the site blocks a buyer",
    "product_order_arrival": "a tap in WhatsApp: \"לא מסתדר לי\"",
    "product_order_sold_out": "a product ran out",
    "product_order_thanks": "\"תודה\"",
    "product_order_late": "a new hour",
    "product_order_no_show_email": "\"לא הגיע\"",
    "product_order_items_removed_email": "a product came off",
    "product_order_update_message": "late, edited, a product came off",
    "product_order_handed_message": "handed over: \"shipped\" and \"איך היה?\"",
    "product_order_edit": "the business edited the order",
    "product_order_move_request": "another time or address: asked, answered",
}

# Messages with an order in them that do not go through the order outbox, by
# file. Read from the code: a new sender fails. None is composed by the tests
# here; each has its own tests.
OUTSIDE: dict[str, str] = {
    "job_staleness": "the site's team: a job that did not run",
    "alert_reply": "no order in it: a customer who writes back to an update; "
    "reads her open orders to leave that answer to them",
    "whatsapp_webhook": "answers \"הסר\" and unknown writers",
    "billing_unmarked_orders": "asks the business to mark orders whose day passed",
    "order_mark_reminder": "asks the business to mark one order, a day after its time",
    "blocked_customer_orders": "one email about everything the block cancelled",
    "booking_cancellations": "events and workshops; tells a business that left "
    "the site which orders stay open",
    "holiday_hours": "no order in it: asks the business for its festival hours",
    "product_restock": "no order in it: a product is back in stock",
    "product_order_slot_alerts": "no order in it: a full time has room again",
    "owner_tomorrow_email": "the business's list for tomorrow",
    "product_order_arrival": "the answer to a tap",
    "product_order_auto_answer": "a buyer who writes to our number, not to her business",
    "product_order_repeat": "a weekly order made, skipped or stopped",
    "product_order_unreached_alert": "the site's team: a business did not hear",
    "product_order_silent_alert": "the site's team: a business let two requests lapse",
}

# A message that asks for action today. It has to go by WhatsApp: email alone
# misses a guest, who has no address, and a business that is not at its desk.
URGENT: dict[str, str | Gap] = {
    "new_order": "new_order",
    "confirmed": "confirmed",
    "change_proposed": "change_proposed",
    "ready": "ready",
    "closed": "closed",
    "buyer_cancelled": Gap("buyer_cancelled", "written; waits for the test message (product_order_whatsapp_buttons.ORDER_BUTTONS_LIVE)"),
    "buyer_cant_come": Gap("buyer_cant_come", "email only: the business may be waiting for her"),
    "change_accepted": Gap("change_accepted", "email only: an order to prepare, maybe for tomorrow"),
    "late": "late; " + _UPDATES_OFF,
    "items_removed": "items_removed; " + _UPDATES_OFF,
    "edited": "edited; " + _UPDATES_OFF,
    "change_asked": "change_asked; " + _MOVES_OFF,
    "change_answered": "change_answered; " + _MOVES_OFF,
}  # fmt: skip
NOT_URGENT: dict[str, str] = {
    "business_reminder": "goes by WhatsApp too",
    "day_before": "a WhatsApp",
    "day_of": "a WhatsApp",
    "expired": "the order is over",
    "change_unanswered": "the order is over",
    "buyer_thanks": "nothing to do",
    "received": "the page she is on says it",
    "review_request": "a day later",
    "change_waiting": "a WhatsApp",
    "ready_email": "stands in for the WhatsApp",
    "closed_email": "stands in for the WhatsApp",
    "change_email": "stands in for the WhatsApp",
    "late_email": "stands in for the WhatsApp; alone until that one is on",
    "edited_email": "stands in for the WhatsApp",
    "answered_email": "stands in for the WhatsApp",
    "shipped": "nothing to do; goes by WhatsApp too",
    "no_show_email": "the order is over",
}

# When each message is still true at the moment it goes out: a retry, a stopped
# worker or a Shabbat hold can keep one for a day (asked of every control
# action in STPA: not sent, sent when it is false, too late, out of order).
_OPEN = ("confirmed", "ready")
_EVERY = "every status"
STILL_TRUE: dict[str, tuple[str, ...] | str] = {
    "received": ("pending",),
    "new_order": ("pending", "change_proposed", "confirmed", "ready", "handed", "no_show"),
    "business_reminder": ("pending",),
    "change_proposed": ("change_proposed",),
    "change_email": ("change_proposed",),
    "change_waiting": ("change_proposed",),
    "confirmed": ("confirmed", "ready", "handed"),
    "change_accepted": ("confirmed", "ready", "handed"),
    "day_before": ("confirmed",),
    "day_of": ("confirmed",),
    "late": ("confirmed",),
    "late_email": ("confirmed",),
    "buyer_cant_come": _OPEN,
    "items_removed": _OPEN,  # and on its way: ON_ITS_WAY
    "edited": _OPEN,
    "edited_email": _OPEN,
    "shipped": ("handed",),
    "change_asked": ("confirmed",),
    "change_answered": _OPEN,
    "answered_email": _OPEN,
    "ready": ("ready",),
    "ready_email": ("ready",),
    "no_show_email": ("no_show",),
    "buyer_thanks": ("handed",),
    # Owed only by the last move of an order, which nothing undoes.
    "closed": _EVERY,
    "closed_email": _EVERY,
    "buyer_cancelled": _EVERY,
    "expired": _EVERY,
    "change_unanswered": _EVERY,
    "review_request": _EVERY,
}  # fmt: skip
# A delivery or a parcel that left: she did not see the change yet.
ON_ITS_WAY = ("edited", "edited_email", "items_removed")
# A message that names a time: too late is false too. What it is bound by.
TOO_LATE: dict[str, str] = {
    "ready": "slot_end",
    "ready_email": "slot_end",
    "late": "slot_end",
    "late_email": "slot_end",
    "change_proposed": "expires_at",
    "change_email": "expires_at",
    "change_waiting": "expires_at",
    "day_before": "slot_start",
}

# The outside list: what Shopify can send a customer about an order
# (github.com/maizzle/shopify-notification-templates and its help centre, read
# 29/12/2026), and what answers it here.
SHOPIFY: dict[str, str | No | Gap] = {
    "order confirmation": "confirmed",
    "order edited": Gap("edited_on", _UPDATES_OFF),
    "order canceled": "closed",
    "order refund": No("the site never holds the money; \"closed\" names the business"),
    "invoice for an outstanding balance": Gap("confirmed_prepay", "see \"paid ahead\""),
    "payment receipt": No("the business is paid directly and gives the receipt"),
    "shipping confirmation": Gap("shipped_on", _SHIPPED_OFF),
    "shipping update": No(
        "the site has no courier's tracking; a number the business adds shows " + ON_PAGE
    ),
    "local delivery: out for delivery": No(
        "the business drives itself; it says so with \"מתעכבת\" or a phone call"
    ),
    "local delivery: delivered": No("she is holding it"),
    "local delivery: missed": Gap("no_show_email_on", _NO_SHOW_OFF),
    "ready for pickup": "ready",
    "picked up": No("she is holding it; the review request comes a day later"),
}

# What no route, job step or status shows, so no test can find it: written by
# hand. Compared on 29/12/2026 with a second list of 85 events, made by a reader
# who had not seen this one; the rows it added are marked (second list).
BY_HAND: dict[str, str | No | Gap] = {
    "a buyer taps \"אני מגיע/ה\" or \"לא מסתדר לי\"": "product_order_arrival",
    "a buyer with an open order writes free text": "product_order_auto_answer",
    "somebody with no open order writes": No("the site's own watchdog answers"),
    "a buyer does not answer a change": Gap(
        "change_waiting",
        "written; waits for the test message (product_order_whatsapp_buttons.ORDER_BUTTONS_LIVE)",
    ),
    # A message that does not arrive (second list).
    "a new order reached the business in no way": "alert_unreached",
    "WhatsApp refuses \"מוכנה\", \"נסגרה\" or a change, to a buyer with an account": (
        "the email instead"
    ),
    "WhatsApp refuses a reminder of the pickup to a buyer with an account": No(
        "\"אושרה\" went to her email too, with the time"
    ),
    "WhatsApp refuses a message to a guest": Gap(
        "tell the business", "nobody hears it: the business can still phone her"
    ),
    "WhatsApp takes a message and reports hours later that it failed": Gap(
        "the email instead", "only the admin's list shows it; no email goes out"
    ),
    "a buyer's email address does not exist": Gap(
        "tell the site's team", "only a business's address is checked"
    ),
    "a business with no email does not hear that a buyer cancelled": Gap(
        "alert_unreached", "the alert covers new orders only"
    ),
    # Staff, couriers and branches that get a copy (second list).
    "staff copies: a new order, and one that closed by the buyer or the clock": (
        "order_destination_outbox"
    ),
    "staff copies: the business cancelled": Gap(
        "tell the courier not to come", "a courier still sees a live order"
    ),
    "staff copies: a new hour": Gap("tell the courier", "the late hour is not copied"),
    "staff copies by WhatsApp: any change": Gap(
        "a business-side template", "ADR-045 §5: only the new order goes there"
    ),
    # The business or the buyer goes away (second list).
    "a business leaves the site with approved orders": Gap(
        "tell the buyer", "MEH-3768 keeps the order open; she is not told"
    ),
    "a business leaves the site with unanswered orders": "closed",
    "a buyer deletes her account with an open order": "buyer_cancelled",
    "staff copies: a buyer deleted her account": Gap(
        "tell the courier not to come", "only the business itself hears"
    ),
    "a buyer deletes her account with a weekly order": Gap(
        "order_repeat_stopped_business", "the weekly order disappears in silence"
    ),
    "the site blocks a buyer": "buyer_cancelled",
    # The hand-over (second list).
    "a buyer cancels her own order": "closed_email",
    "a guest sends an order": "received",
    "a delivery leaves for her": No("the business phones; it has no courier screen"),
    "a buyer says \"לא מסתדר לי\" and the business does not answer": Gap(
        "remind the business", "she was told the business will get back to her"
    ),
    "a buyer is marked \"לא הגיע\"": Gap(
        "no_show_email",
        "switched off (pricing.BUYER_REPORTS_OPEN), and the mark still counts "
        "towards the block on her phone",
    ),
    "a buyer who deleted her account paid ahead": Gap(
        "how to return her money", "her phone is erased before the business reads it"
    ),
    "a guest's confirmation has no items and no last time to cancel": No(
        "one WhatsApp template; both are on the order page it links to"
    ),
    "a buyer wants another day, address or product after the approval": Gap(
        "a request the business answers",
        "a time or an address: " + _MOVES_OFF + ". A product: cancel or phone",
    ),
    "a weekly order is made, skipped or stopped": "product_order_repeat's emails",
    "the business holds Shabbat": No("held until it ends (held_for_rest)"),
}
