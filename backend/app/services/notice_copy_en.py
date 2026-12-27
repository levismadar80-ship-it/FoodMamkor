# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   notice_copy_en
Purpose:  The English twin of notice_copy, under the same names, for a customer
          who last used the English site (users.locale).
Touches:  nothing.
Does NOT: hold a business's text: that stays in Hebrew.
          DO NOT add a sentence the Hebrew email does not say.
          DO NOT drop the Hebrew word at the start of CART_SUBJECT: the law
          names the word itself (s. 30A(e), advertising_mail.py), so an English
          advertisement carries it and its translation.
Related:  notice_copy.py, app/data/site_languages.py, tests/test_english_notices.py
History:  MEH-4467 (creation)
"""

from datetime import date

from app.services.advertising_mail import SUPPORT_REPLY_TO
from app.services.product_order_copy_en import DAYS

__all__ = ["DAYS", "day_text"]


def day_text(day: date) -> str:
    """The day of something cancelled: «Friday, 08.01.2027»."""
    return f"{DAYS[day.weekday()]}, {day:%d.%m.%Y}"


SIGN_OFF = "The Mehamakor team"

RESTOCK_TITLE = "{product} is back in stock at {business}"
RESTOCK_LEAD = (
    "{product} is back in stock at {business}, "
    "and you can order it again on the business's page."
)
RESTOCK_BUTTON = "{business}'s page"
RESTOCK_ONCE = "We send this email only once, because you asked about this product."

SLOT_KIND = {"pickup": "pickup", "delivery": "delivery"}
SLOT_SUBJECT = "The time you wanted at {business} has room again"
SLOT_TITLE = "There is room again at {business}"
SLOT_LEAD = "The time you wanted at {business} has room again: {when}."
SLOT_HOLD = "It isn't reserved for you. The first to order gets it."
SLOT_BUTTON = "The business's page"
SLOT_ONCE = (
    "You got this email because you asked about this time. We send it only once."
)

CART_SUBJECT = "פרסומת (Ad): The order you started at {business} is still waiting"
CART_TITLE = "The order you started at {business} is still waiting"
CART_LEAD = "You chose at {business}: {items}. The order hasn't been sent yet."
CART_MORE = "{items} and {count} more"
CART_BUTTON = "Continue the order"
CART_WHY = (
    "You got this email because you agreed to get an advertising email about an "
    "order you didn't send. No more than one email a week."
)
CART_STOP = "Stop advertising emails about orders you did not send"
SENDER_LINE = (
    "Sent by Mehamakor (Topaz Schnapp). "
    f"To contact us or unsubscribe: {SUPPORT_REPLY_TO}"
)

BLOCKED_SUBJECT_ONE = "Your open order on Mehamakor was cancelled"
BLOCKED_SUBJECT_MANY = "Your open orders on Mehamakor were cancelled"
BLOCKED_ONE = "your open order"
BLOCKED_MANY = "your open orders"
BLOCKED_BODY = (
    "Hello,\n\n"
    "Your Mehamakor account was blocked, so we cancelled {what}:\n"
    "{lines}\n\n"
    "There is no need to come. If you already paid, the money went straight to "
    "the business, so please ask the business for the refund.\n"
    "Think this is a mistake? Reply to this email and we'll check again.\n\n"
    "The Mehamakor team"
)
BLOCKED_ORDER = "• Order from {business}, {day}"
BLOCKED_BAG = "• Surprise bag from {business}"
BLOCKED_GROUP = "• Group buy “{title}” from {business}"
BLOCKED_SIGNUP = "• Sign-up for “{title}”{by}{day}"
BLOCKED_SIGNUP_BY = " with {host}"
