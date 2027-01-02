# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   product_order_copy_en
Purpose:  The English twin of product_order_copy: what a buyer who ordered on
          the English site (/en) reads by email about her order, under the
          same names.
Touches:  nothing.
Does NOT: hold a business's text or an admin's: those stay in Hebrew. Does
          NOT hold a WhatsApp template's: whatsapp_template_bodies.py (_EN).
          Does NOT translate what a person wrote (a business name, an item, a
          note, an address): it is shown as it was written.
          DO NOT add a sentence the Hebrew email does not say: each line here
          says what the approved Hebrew line of the same name says.
Related:  product_order_copy.py (the Hebrew, approved by Sapir),
          buyer_language.py (who gets which), app/data/site_languages.py,
          product_order_outbox.py (the emails), product_order_repeat.py (the
          weekly order's), email_layout.py lang="en" (the frame), frontend/
          messages/en.json «order_status» (the same words on the order page),
          tests/test_english_order_emails.py (no name may be missing here).
History:  MEH-4467 (creation)
"""

from __future__ import annotations

from app.data.english_places import shown_in_english as town
from app.market import MARKET
from app.services.hour_ranges import LRM
from app.services.product_order_copy import ITEM_LINE, ITEM_OPTIONS, ITEM_VARIANT

# The first three have no words in them; `town` gives a town its English name.
__all__ = ["ITEM_LINE", "ITEM_OPTIONS", "ITEM_VARIANT", "town"]

_SUM = MARKET.currency_symbol

# MEH-4073: en.json order_status.line_note.
ITEM_NOTE = " · Note: {note}"

DAYS = (
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
)
# As the English order page writes it (dayLabel in frontend/lib/product-orders.js).
DAY_TEXT = "{name} {day}.{month}"
DAY_AND_TIME = "{day} at {time}"
DEADLINE = "{day} at {time}"
FULFILMENT = {
    "pickup": "Pickup",
    "delivery": "Delivery",
    "shipping": "Nationwide shipping",
}
SHIPPING_DAY = "(the day the parcel goes out)"
PICKUP_AT = "Pickup from {address}"
HOUR_OPEN = "time to be set with the business"
ARRIVAL_THANKS = "Thank you, {business_name} knows you're coming."
ARRIVAL_CANT = (
    "Got it. Your order is still saved, and {business_name} will get back to you "
    "to set another time."
)
ARRIVAL_NOT_OPEN = (
    "Your order from {business_name} is no longer active. All the details: {link}"
)

AUTO_ANSWER = (
    "Hello, this is an automatic reply. {business_name} doesn't see messages "
    "sent here.\n"
    "To contact them and for all the order details: {link}\n"
    "Thank you, the Mehamakor team"
)

ADDRESS_LINE = "Pickup address: {address}\n"
PICKUP_NOTE_LINE = "Pickup instructions: {note}\n"
PICKUP_CODE_LINE = "The number to say at pickup: {code}\n"
GIFT_LINE = "A gift for: {name}\n"
DELIVERY_ADDRESS_LINE = "Delivery address: {address}\n"
FEE_LINE = "Delivery fee: " + _SUM + "{fee}\n"
DAY_LINE = "Day: {day}\n"
HOURS_LINE = "Time: {hours}\n"
FULFILMENT_LINE = "How: {fulfilment}\n"
TOTAL_LINE = "To pay: " + _SUM + "{total}\n"
HOURS_COORDINATED = "to be set with the business"

ITEMS_HEADING = "What you ordered:"
ITEM_WEIGHT_KG = "{kg} kg {name}"
ITEM_WEIGHT_G = "{grams} g {name}"
# The mark keeps the price after a Hebrew name in a left-to-right line; without
# it the text part reads the price before the product.
ITEM_PRICE = LRM + " · {approx}" + _SUM + "{price}"
ITEM_APPROX = "about "

RECEIVED_UNTIL = " If there's no answer by {deadline}, the order is cancelled."
RECEIVED_SUBJECT = "Your order was sent to {business_name}"
RECEIVED_BODY = (
    "Your order was sent to {business_name} and is waiting for approval. "
    "We'll let you know when there's an answer.{until}\n"
    "{facts}You pay the business directly, not through the site.\n"
    "Order details: {link}"
)
CUSTOM_RECEIVED_UNTIL = " If there's no answer by {deadline}, the request is cancelled."
CUSTOM_RECEIVED_SUBJECT = "Your request was sent to {business_name}"
CUSTOM_RECEIVED_BODY = (
    "Your request was sent to {business_name}.{until} The business will get back to you "
    "with a price, and then you can accept it or drop the request.\n"
    "{fulfilment} on {day}. Number of guests: {guests}.\nRequest details: {link}"
)
CONFIRMED_SUBJECT = "Order confirmed: {business_name}"
CONFIRMED_BODY = (
    "The business confirmed the order.\n{facts}{cancel}{details}: {link}\n\n{seller}"
)
CONFIRMED_DETAILS = "Order details"
CONFIRMED_PAY_AHEAD = "The business asks to be paid in advance, directly.\n"
CONFIRMED_PAY_DETAILS = "To pay and see the order"
CANCEL_UNTIL_LINE = "You can cancel until {cutoff}.\n"
ITEMS_REMOVED_SUBJECT = "A change to your order from {business_name}"
ITEMS_REMOVED_BODY = (
    "Some of what you ordered from {business_name} ran out, so it was removed "
    "from the order:\n"
    "{removed}\n\n"
    "The rest of the order for {day} stays as it is. {total}\n"
    "{cancel}"
    "If you'd like something else instead, you can write to the business from "
    "the order page.\n"
    "Order details: {link}"
)
ITEMS_REMOVED_TOTAL = "The new total: {approx}" + _SUM + "{total}."
ITEMS_REMOVED_UP_TO = "up to "
ORDER_UPDATE_LATE = (
    "The new time is {starts} to {ends}, instead of {was_starts} to {was_ends}"
)
ORDER_UPDATE_REMOVED = "Sold out and removed: {items}"
ORDER_UPDATE_ITEMS = "The list of products changed"
ORDER_UPDATE_PRICE = "The final price changed"
ORDER_UPDATE_ANSWERED = {
    True: "The business accepted the change you asked for",
    False: "The business can't change the order. It stays as it was",
}
ORDER_UPDATE_TOTAL = ". New total: {approx}" + _SUM + "{total}"
EDITED_TOTAL_LINE = "New total: " + _SUM + "{total}\n"
EDITED_SUBJECT = ITEMS_REMOVED_SUBJECT
EDITED_BODY = {
    "items": (
        "The list of products in your order from {business_name} changed.\n"
        "{facts}{cancel}Order details: {link}"
    ),
    "price": (
        "The final price of your order from {business_name} changed.\n"
        "{facts}{cancel}Order details: {link}"
    ),
}
ANSWERED_SUBJECT = {
    True: "The change to your order from {business_name} was accepted",
    False: "Your order from {business_name} stays as it was",
}
ANSWERED_BODY = "{update}.\n{facts}{cancel}Order details: {link}"
SHIPPED_SUBJECT = "Your parcel from {business_name} is on its way"
SHIPPED_BODY = (
    "Your parcel from {business_name} is on its way.\n"
    "{tracking}\nAll the order details: {link}"
)
SHIPPED_TRACKING = "Tracking number: {number}"
SHIPPED_NO_TRACKING = (
    "If the business adds a tracking number, you will find it on the order page."
)
LATE_SUBJECT = "Your order from {business_name} is running late"
LATE_BODY = (
    "The new time: {hours}, instead of {was}. "
    "If the time doesn't suit you, you can contact the business.\n"
    "Order details: {link}"
)
READY_SUBJECT = "Your order from {business_name} is ready"
READY_BODY = {
    "pickup": (
        "Your order from {business_name} is ready for pickup. See you soon.\n"
        "{facts}Order details: {link}\n\n{seller}"
    ),
    "delivery": (
        "Your order from {business_name} is ready and will be delivered to you.\n"
        "{facts}Order details: {link}\n\n{seller}"
    ),
}
READY_BODY["shipping"] = READY_BODY["delivery"]
CHANGE_EMAIL = {
    "order": (
        "A suggested change to your order from {business_name}",
        (
            "The business {business_name} suggested a change to your order for "
            "{day}. Please accept the change or cancel the order by {deadline}. "
            "If there's no answer by then, the order will be cancelled. "
            "See the change: {link}"
        ),
    ),
    "custom": (
        "A price for your request to {business_name}",
        (
            "The business {business_name} sent a price for your request for {day}. "
            "Please accept the price or drop the request by {deadline}. "
            "If there's no answer by then, the request will be cancelled. "
            "See the price: {link}"
        ),
    ),
}
NOT_CHARGED = " You weren't charged."
CLOSED_EMAIL = {
    "declined": (
        "Your order from {business_name} was not approved",
        "The business can't fill your order for {day}." + NOT_CHARGED,
    ),
    "cancelled": (
        "Your order from {business_name} was cancelled",
        "The business cancelled your order for {day}." + NOT_CHARGED,
    ),
    "expired": (
        "Your order from {business_name} was not approved in time",
        "The business didn't answer the order in time, so it was cancelled."
        + NOT_CHARGED,
    ),
    "change_unanswered": (
        "Your order from {business_name} was cancelled",
        "There was no answer to the change the business proposed, so your order "
        "for {day} was cancelled." + NOT_CHARGED,
    ),
    "price_unanswered": (
        "Your request to {business_name} was cancelled",
        "There was no answer to the price the business proposed, so your request "
        "for {day} was cancelled." + NOT_CHARGED,
    ),
    "by_buyer": (
        "Your order from {business_name} was cancelled",
        "You cancelled your order from {business_name} for {day}.",
    ),
    "neutral": (
        "Your order from {business_name} was cancelled",
        "Your order from {business_name} for {day} was cancelled." + NOT_CHARGED,
    ),
}
CLOSED_NOTE_LINE = "The business wrote: {note}"
CLOSED_LINK_LINE = "Order details: {link}"
CLOSED_OTHERS_LINE = "Other businesses: {link}"
CLOSED_AGAIN_LINE = "Want another time? You can order again from the order page."
_REFUND_LINE = (
    "If you already paid, the money went straight to {name}. "
    "Contact them about a refund."
)

SELLER_LINE = (
    "Seller: {name} · business or ID number {number}{city}. "
    "Mehamakor is not the seller and not a party to the sale."
)
SELLER_LINE_NO_NUMBER = (
    "Seller: {name}{city}. Mehamakor is not the seller and not a party to the sale."
)
RETURN_TERMS = (
    "Even after you receive the order, you can cancel the purchase of a "
    "packaged product that keeps, by writing to the business, up to 14 days "
    "after you receive the product or the written order details, whichever "
    "is later. A person with a disability, a senior citizen and a new "
    "immigrant have four months, if the purchase included a conversation "
    "with the business, messages included. Fresh food or a made-for-you "
    "product can't be returned once received, unless it arrived damaged or "
    "different from what you ordered.\n"
)

REVIEW_REQUEST_SUBJECT = "How was your order from {business_name}?"
REVIEW_REQUEST_BODY = (
    "Thank you for ordering from {business_name} through Mehamakor. "
    "A short review helps others choose, and helps the business know what you "
    "liked. Write a review: {link}"
)

TIMES_TWICE = "twice"
TIMES = "{count} times"
WEEKS_TWO = "2 weeks"
WEEKS = "{count} weeks"
NO_SHOW_SUBJECT = (
    "The business marked that you didn't come for your order from {business_name}"
)
NO_SHOW_BODY = (
    "The business {business_name} marked that you didn't come to receive your "
    "order for {day}.\n"
    "If that is a mistake, you can tell us on the order page.\n"
    "After not coming {times} within {days} days, the same phone number can't be "
    "used to order on the site. If you tell us that you came, this order won't "
    "count.\n"
    "Order details: {link}"
)
NO_SHOW_DELIVERY_SUBJECT = (
    "The business marked that your order from {business_name} wasn't delivered to you"
)
NO_SHOW_DELIVERY_BODY = (
    "The business {business_name} marked that your delivery for {day} wasn't "
    "delivered to you.\n"
    "If that is a mistake, you can tell us on the order page.\n"
    "After this happens {times} within {days} days, the same phone number can't be "
    "used to order on the site. If you tell us that you were at the address, this "
    "order won't count.\n"
    "Order details: {link}"
)

REPEAT_PRICE_BUYER = (
    "The total of your weekly order changed from "
    + _SUM
    + "{before} to "
    + _SUM
    + "{after}. "
    "If that doesn't suit you, you can cancel this week's order on the order page, "
    "or stop the weekly order from next week."
)
REPEAT_PRICE_BUYER_LATE = (
    "The total of your weekly order changed from "
    + _SUM
    + "{before} to "
    + _SUM
    + "{after}. "
    "This week's order can no longer be cancelled on the site. If the total "
    "doesn't suit you, you can stop the weekly order from next week on the order page."
)

# The weekly order's own emails (their Hebrew is in product_order_repeat.py).
REPEAT_DAY = "{name} {day}.{month}.{year}"
REPEAT_SKIPPED_SUBJECT = "Your weekly order from {business_name} for {day} was not made"
REPEAT_SKIPPED_BODY = (
    "We couldn't make your weekly order for {when}.\n{reason}\n\n{warning}\n\n"
    "You can order yourself on the business's page.\nBusiness page: {link}"
)
REPEAT_NOT_TAKING = "The business is not taking orders on the site right now."
# Instead of the site's reason, which is a Hebrew sentence of the order form.
REPEAT_OTHER_REASON = "What can be ordered now is on the business's page."
REPEAT_WARNING = (
    "If the order doesn't go through for another {weeks} in a row, the weekly order "
    "will stop."
)
REPEAT_LAST_WARNING = (
    "If the order doesn't go through the week after either, the weekly order will stop."
)
REPEAT_STOPPED_SUBJECT = "Your weekly order from {business_name} was stopped"
REPEAT_STOPPED_BY_SITE = (
    "Your weekly order from {business_name} was stopped, because it didn't go "
    "through for {weeks} in a row. You can order again.\nBusiness page: {link}"
)
REPEAT_STOPPED_BY_BUSINESS = (
    "The business {business_name} stopped your weekly order. Orders already made "
    "from it stay as they are. You can order again.\nBusiness page: {link}"
)
REPEAT_BLOCKED_SUBJECT = REPEAT_STOPPED_SUBJECT
REPEAT_STOPPED_BY_BLOCK = (
    "Your Mehamakor account was blocked, so your weekly order from "
    "{business_name} was stopped. From now on no new order will be made from it "
    "each week.\n"
    "Think this is a mistake? Reply to this email and we'll check again."
)


def paid_refund_line(business_name: str) -> str:
    """As prepay_copy.buyer_refund_line says it in Hebrew."""
    return _REFUND_LINE.format(name=" ".join(business_name.split()))
