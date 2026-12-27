# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   notice_copy
Purpose:  The Hebrew of the emails a customer gets later, with no request of
          hers at that moment: a product is back, an order time freed up, an
          order she did not send, what was cancelled when her account was
          blocked.
Touches:  nothing.
Does NOT: hold a business's text. The sentences moved here word for word from
          the four services below.
Related:  notice_copy_en.py (the English, under the same names),
          product_restock.py, product_order_slot_alerts.py, cart_reminder.py,
          blocked_customer_orders.py, tests/test_english_notices.py
History:  MEH-4467 (creation)
"""

from datetime import date

from app.services.advertising_mail import ADVERTISING_PREFIX, SENDER_LINE
from app.services.email_dates import day_he
from app.utils.weekdays import HEBREW_DAY_NAMES as DAYS

__all__ = ["DAYS", "SENDER_LINE", "day_text"]


def day_text(day: date) -> str:
    """The day of something cancelled: «יום שישי, 08.01.2027»."""
    return day_he(day)


SIGN_OFF = "צוות מהמקור"

# «לעדכן אותי» on a product (Sapir 29/11/2026, «מאשרת כל מה שתחליט»)
RESTOCK_TITLE = "{product} שוב במלאי אצל {business}"
RESTOCK_LEAD = "{product} שוב במלאי אצל {business}, ואפשר להזמין שוב מהדף של העסק."
RESTOCK_BUTTON = "לדף של {business}"
RESTOCK_ONCE = "המייל נשלח פעם אחת בלבד, לפי בקשה לעדכון על המוצר הזה."

# «לעדכן אותי אם יתפנה» on a full order time (Sapir 15/12/2026)
SLOT_KIND = {"pickup": "איסוף", "delivery": "משלוח"}
SLOT_SUBJECT = "התפנה מקום במועד שביקשתם אצל {business}"
SLOT_TITLE = "התפנה מקום אצל {business}"
SLOT_LEAD = "התפנה מקום במועד שביקשתם אצל {business}: {when}."
SLOT_HOLD = "המקום לא שמור, ומי שמזמין ראשון מקבל אותו."
SLOT_BUTTON = "לעמוד של בית העסק"
SLOT_ONCE = "קיבלתם את המייל כי ביקשתם עדכון על המועד הזה. הוא נשלח פעם אחת בלבד."

# The order she did not send (Sapir 14/12/2026). Advertising: see advertising_mail.
CART_SUBJECT = ADVERTISING_PREFIX + "ההזמנה שהתחלתם אצל {business} עוד מחכה"
CART_TITLE = "ההזמנה שהתחלתם אצל {business} עוד מחכה"
CART_LEAD = "בחרתם אצל {business}: {items}. ההזמנה עוד לא נשלחה."
CART_MORE = "{items} ועוד {count}"
CART_BUTTON = "להמשיך להזמנה"
CART_WHY = (
    "קיבלתם את המייל הזה כי הסכמתם לקבל מייל פרסומת על הזמנה שלא שלחתם. "
    "לא יותר ממייל אחד בשבוע."
)
CART_STOP = "להפסקת מיילי הפרסומת על הזמנות שלא שלחתם"

# What was cancelled when an admin blocked the account (Sapir 26/12/2026)
BLOCKED_SUBJECT_ONE = "ההזמנה הפתוחה שלכם במהמקור בוטלה"
BLOCKED_SUBJECT_MANY = "ההזמנות הפתוחות שלכם במהמקור בוטלו"
BLOCKED_ONE = "ההזמנה הפתוחה שלכם"
BLOCKED_MANY = "ההזמנות הפתוחות שלכם"
BLOCKED_BODY = (
    "שלום,\n\n"
    "החשבון שלכם במהמקור נחסם, ולכן ביטלנו את {what}:\n"
    "{lines}\n\n"
    "אין צורך להגיע. אם כבר שילמתם, הכסף עבר ישירות לבית העסק, "
    "ולכן את ההחזר מבקשים ממנו.\n"
    "חושבים שזו טעות? השיבו למייל הזה, ונבדוק שוב.\n\n"
    "צוות מהמקור"
)
BLOCKED_ORDER = "• הזמנה אצל {business}, {day}"
BLOCKED_BAG = "• סל הפתעה של {business}"
BLOCKED_GROUP = "• הצטרפות לקבוצה «{title}» של {business}"
BLOCKED_SIGNUP = "• הרשמה ל«{title}»{by}{day}"
BLOCKED_SIGNUP_BY = " אצל {host}"
