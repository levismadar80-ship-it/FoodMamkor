# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 size split)
"""
Module:   product_order_copy
Purpose:  The words of the messages an order sends by email and in the site
          inbox: subjects, bodies and the line that names one ordered item.
Touches:  nothing.
Does NOT: decide when a message is owed or send it (product_order_outbox),
          or hold the WhatsApp templates' approved text
          (whatsapp_template_bodies.py). A change of words here needs Sapir's
          approval, word for word (workflow rule 22).
Related:  product_order_outbox.py, product_order_customer_messages.py (shows
          these texts in the admin).
History:  MEH-3296 on (the texts); MEH-4467 (moved as they were out of
          product_order_outbox.py, which had reached the 1,500-line cap);
          MEH-4467 (product_order_copy_en.py holds the buyer's texts in
          English, under the same names);
          MEH-4467 (order_item_text: one owner for an ordered item as text —
          the «מחר אצלכם» email left out the size and the add-ons, and the
          owner's calendar and AI app the add-ons).
"""

import re
import sys
from typing import Any

from app.market import MARKET  # MEH-4443
from app.services.kashrut_claim_words import public_item_name
from app.services.prepay_copy import buyer_refund_line as paid_refund_line
from app.utils import weekdays

__all__ = ["paid_refund_line"]  # a buyer's words too; the English one is in the twin

# Python's weekday(): Monday = 0.
DAYS = weekdays.DAY_NAMES_HE_FROM_MONDAY
DAY_TEXT = "יום {name} {day}.{month}"
DAY_AND_TIME = "{day} {time}"
DEADLINE = "{day} בשעה {time}"
FULFILMENT = {
    "pickup": "איסוף",
    "delivery": "משלוח",
    "shipping": "משלוח לכל הארץ",  # MEH-4293 stage 0
}
# MEH-4293: a parcel has no hand-over hour; its slot is the day it leaves.
SHIPPING_DAY = "(יום יציאת החבילה)"
# In a WhatsApp: the place of a pickup, and a day whose hour is not agreed yet.
PICKUP_AT = "איסוף מהכתובת {address}"
HOUR_OPEN = "השעה בתיאום"
# Our answer when the buyer taps a button in the reminder (product_order_arrival).
ARRIVAL_THANKS = "תודה, בית העסק {business_name} יודע שאתם מגיעים."
ARRIVAL_CANT = (
    "קיבלנו. ההזמנה עדיין שמורה, ובית העסק {business_name} יחזור אליכם "
    "כדי לתאם מועד אחר."
)
ARRIVAL_NOT_OPEN = (
    "ההזמנה שלכם מבית העסק {business_name} כבר לא פעילה. לכל הפרטים: {link}"
)

# To a buyer with an open order who writes to our number (Sapir 29/12/2026).
AUTO_ANSWER = (
    "שלום, זו תשובה אוטומטית. בית העסק {business_name} לא רואה הודעות "
    "שנשלחות לכאן.\n"
    "לפנייה לבית העסק ולכל פרטי ההזמנה: {link}\n"
    "תודה, צוות מהמקור"
)

ADDRESS_LINE = "כתובת לאיסוף: {address}\n"
# MEH-3593: the place's «הוראות איסוף», in the rescue email's words
# (rescue_emails.py), under the address it explains.
PICKUP_NOTE_LINE = "הוראות איסוף: {note}\n"
# MEH-4467: the same words as the WhatsApp messages of the order.
PICKUP_CODE_LINE = "המספר שאומרים באיסוף: {code}\n"
GIFT_LINE = "מתנה עבור: {name}\n"  # MEH-4876
DELIVERY_ADDRESS_LINE = "כתובת למשלוח: {address}\n"
FEE_LINE = "דמי משלוח: {fee} " + MARKET.currency_symbol + "\n"
# Screen survey 23/12, topic 9: the buyer's emails give one fact per line, so
# the email frame draws them as a details card (email_layout.text_to_html),
# like the business's new-order email. The labels are that email's.
DAY_LINE = "תאריך: {day}\n"
HOURS_LINE = "שעה: {hours}\n"
FULFILMENT_LINE = "אופן קבלה: {fulfilment}\n"
TOTAL_LINE = "לתשלום: {total} " + MARKET.currency_symbol + "\n"
# After the «שעה:» label, while a day order's hour is still open.
HOURS_COORDINATED = "בתיאום"

NEW_ORDER_SUBJECT = "הזמנה חדשה מחכה לאישור"
WAITING_SUBJECT = "הזמנה מחכה לתשובה"
NEW_ORDER_AUTO_SUBJECT = "הזמנה חדשה התקבלה ואושרה"
BUYER_CANCELLED_SUBJECT = "הזמנה בוטלה"
# Sapir 16/12 00:57 «מאשרת»: the buyer tapped «לא מסתדר לי» (v4).
BUYER_CANT_COME_SUBJECT = "בקשה לתאם מועד איסוף אחר"
BUYER_CANT_COME_BODY = (
    "התקבלה בקשה מ{customer}: לא מסתדר להגיע לאיסוף ב{day}, {hours}. "
    "צרו קשר כדי לקבוע מועד אחר.\nלפרטי ההזמנה: {link}"
)
# MEH-4867: her private thank-you, the same words for an order and a request.
_THANKS = (
    "קיבלתם תודה על הזמנה",
    (
        "קיבלתם תודה על ההזמנה של {customer}, שנמסרה ב{day}. "
        "התודה לא מתפרסמת באתר. "
        "לפרטי ההזמנה: {link}"
    ),
)
# MEH-4467 (Fable's wording, approved by Sapir 24/12): what the business hears,
# by email, about a move it did not make (MEH-4867: or a buyer's thank-you).
# A custom request got a price, not a change, and has its own words.
# «ההזמנה … בוטלה כי» names the reason, so the owner knows if an answer of hers
# was missing or the buyer's.
ORDER_NEWS = {
    "change_accepted": {
        "order": (
            "השינוי שהצעתם אושר",
            (
                "השינוי שהצעתם להזמנה של {customer} אושר, וההזמנה מאושרת ל{day}. "
                "לפרטי ההזמנה: {link}"
            ),
        ),
        "custom": (
            "המחיר שהצעתם אושר",
            (
                "המחיר שהצעתם לבקשה של {customer} אושר, וההזמנה מאושרת ל{day}. "
                "לפרטי ההזמנה: {link}"
            ),
        ),
    },
    "expired": {
        "order": (
            "הזמנה בוטלה כי לא נענתה בזמן",
            (
                "ההזמנה של {customer} ל{day} לא נענתה בזמן, ולכן בוטלה. "
                "לפרטי ההזמנה: {link}"
            ),
        ),
        "custom": (
            "בקשה אישית בוטלה כי לא נענתה בזמן",
            (
                "הבקשה האישית של {customer} ל{day} לא קיבלה מחיר בזמן, ולכן בוטלה. "
                "לפרטי הבקשה: {link}"
            ),
        ),
    },
    "change_unanswered": {
        "order": (
            "הזמנה בוטלה: אין תשובה על השינוי שהצעתם",
            (
                "לא קיבלנו בזמן תשובה מ{customer} על השינוי שהצעתם להזמנה שנקבעה ל{day}, "
                "ולכן ההזמנה בוטלה. לפרטי ההזמנה: {link}"
            ),
        ),
        "custom": (
            "בקשה אישית בוטלה: אין תשובה על המחיר שהצעתם",
            (
                "לא קיבלנו בזמן תשובה מ{customer} על המחיר שהצעתם לבקשה ל{day}, "
                "ולכן הבקשה בוטלה. לפרטי הבקשה: {link}"
            ),
        ),
    },
    "buyer_thanks": {"order": _THANKS, "custom": _THANKS},  # MEH-4867
}
# A day after an order's time, when the business never marked it
# (order_mark_reminder.py; approved by Sapir 1/1/2027).
MARK_REMINDER_SUBJECT = "ההזמנה של {customer} נמסרה?"
MARK_REMINDER_BODY = (
    "ההזמנה נקבעה ל{day}, ועדיין לא סומן אם נמסרה.\n"
    'סמנו "נמסרה ללקוח" או "הלקוח לא הגיע", וההזמנה תיסגר.\n'
    "אחרי שתסמנו שנמסרה, נזמין לקוחות עם חשבון לכתוב עליכם ביקורת.\n"
    "לסימון ההזמנה: {link}"
)
# The buyer's email when the «change» WhatsApp cannot reach her (same approval).
CHANGE_EMAIL = {
    "order": (
        "בית העסק {business_name} הציע שינוי בהזמנה שלכם",
        (
            "בית העסק {business_name} הציע שינוי בהזמנה שלכם, שנקבעה ל{day}. "
            "צריך לאשר את השינוי או לבטל את ההזמנה עד {deadline}. "
            "בלי תשובה עד אז, ההזמנה תתבטל. לצפייה בשינוי: {link}"
        ),
    ),
    "custom": (
        "בית העסק {business_name} שלח מחיר לבקשה שלכם",
        (
            "בית העסק {business_name} שלח מחיר לבקשה שלכם ל{day}. "
            "צריך לאשר את המחיר או לוותר על הבקשה עד {deadline}. "
            "בלי תשובה עד אז, הבקשה תתבטל. לצפייה במחיר: {link}"
        ),
    ),
}
# Email-structure doc 13/12: the inbox line says the sum and the day, and the
# first line says what is needed (Postmark / Litmus order-email practice).
NEW_ORDER_SUMMARY = "{total} " + MARKET.currency_symbol + ", {fulfilment} ב{day}"
NEW_ORDER_OPENING = "הזמנה חדשה ממהמקור מחכה לאישור שלכם."
NEW_ORDER_OPENING_BY = "הזמנה חדשה ממהמקור מחכה לאישור שלכם עד {deadline}."
NEW_ORDER_AUTO_OPENING = "הזמנה חדשה ממהמקור אושרה אוטומטית. אין צורך לאשר אותה."
BUSINESS_ITEMS_HEADING = "מה הוזמן:"
# MEH-3691 (04/12): every email to the business opens with its own name.
BUSINESS_SUBJECT = "{business_name}: {subject}"
# MEH-3624: a service message about one order — no offer, no other business.
REVIEW_REQUEST_SUBJECT = "איך היה אצל {business_name}?"
REVIEW_REQUEST_BODY = (
    "תודה על ההזמנה אצל {business_name} דרך מהמקור. "
    "ביקורת קצרה עוזרת לאחרים לבחור, ולבית העסק לדעת איך היה. "
    "לכתיבת ביקורת: {link}"
)

# MEH-4008: the written record after the order (Consumer Protection Law
# §14ג): who sold it and her number. The WhatsApp template's approved text
# cannot carry it, so the email does, and the order page its link opens.
CONFIRMED_SUBJECT = "ההזמנה אושרה: {business_name}"
CONFIRMED_BODY = (
    "בית העסק אישר את ההזמנה.\n{facts}{cancel}{details}: {link}\n\n{seller}"
)
# MEH-4467: when the business takes the whole sum ahead, the words of the
# approved WhatsApp product_order_confirmed_prepay_v2.
CONFIRMED_DETAILS = "לפרטי ההזמנה"
CONFIRMED_PAY_AHEAD = "בית העסק מבקש לשלם מראש, ישירות אליו.\n"
CONFIRMED_PAY_DETAILS = "לתשלום ולפרטי ההזמנה"
CANCEL_UNTIL_LINE = "אפשר לבטל עד {cutoff}.\n"
# {city} = " · <town>" or nothing (services/seller_details.seller_line).
# Never «ת״ז» beside the number: for an exempt dealer it is her ID number, and
# nothing in the email should say so (Sapir 28/12/2026).
SELLER_LINE = "המוכר: {name} · מס׳ עוסק {number}{city}. מהמקור לא המוכרת ולא צד לעסקה."
SELLER_LINE_NO_NUMBER = "המוכר: {name}{city}. מהמקור לא המוכרת ולא צד לעסקה."
# MEH-4467: how to cancel, in the buyer's written document (Consumer Protection
# Law s.14ג(ב)(3); the later of two days and the four months are 14ג(ג)(1) and
# 14ג1(ג)). The same words as he.json order_status.return_terms. No
# colon: the email frame would draw the line as a table row.
RETURN_TERMS = (
    "גם אחרי שקיבלתם את ההזמנה אפשר לבטל קנייה של מוצר ארוז שאינו מתקלקל, "
    "בהודעה לבית העסק, עד 14 יום מקבלת המוצר או מקבלת פרטי ההזמנה בכתב, "
    "המאוחר מביניהם. לאדם עם מוגבלות, לאזרח ותיק ולעולה חדש יש ארבעה "
    "חודשים, אם הקנייה כללה שיחה ביניכם, גם בהתכתבות. מזון טרי או מוצר "
    "בהכנה אישית אי אפשר להחזיר אחרי שהתקבל, אלא אם הגיע פגום או שונה ממה "
    "שהזמנתם.\n"
)

# Refs MEH-4467 (Sapir 24/12): a weekly order whose sum changed. One line right
# under the email's opening. No colon: «label: value» would become a table row.
_SUM = " " + MARKET.currency_symbol
REPEAT_PRICE_BUYER = (
    "הסכום של ההזמנה הקבועה השתנה מ-{before}" + _SUM + " ל-{after}" + _SUM + ". "
    "אם זה לא מתאים לכם, אפשר לבטל בעמוד ההזמנה את ההזמנה של השבוע, "
    "או לעצור את ההזמנה הקבועה מהשבוע הבא."
)
# Approved, and the business's cancellation time has passed.
REPEAT_PRICE_BUYER_LATE = (
    "הסכום של ההזמנה הקבועה השתנה מ-{before}" + _SUM + " ל-{after}" + _SUM + ". "
    "את ההזמנה של השבוע כבר אי אפשר לבטל באתר. אם הסכום לא מתאים לכם, "
    "אפשר לעצור בעמוד ההזמנה את ההזמנה הקבועה מהשבוע הבא."
)
REPEAT_PRICE_BUSINESS = (
    "זו הזמנה קבועה, והסכום שלה השתנה מ-{before}" + _SUM + " ל-{after}" + _SUM + "."
)
REPEAT_PRICE_WHY_WAITING = " לכן צריך לאשר אותה, גם כשהאישור האוטומטי פעיל."

# MEH-3933: a weekly order that was skipped or stopped, to its buyer. The two
# warnings and the reason are in the business's email too.
REPEAT_DAY = "יום {name}, {day:02d}.{month:02d}.{year},"
REPEAT_SKIPPED_SUBJECT = "ההזמנה הקבועה מ{business_name} ל{day} לא נוצרה"
REPEAT_SKIPPED_BODY = (
    "לא הצלחנו ליצור את ההזמנה הקבועה ל{when}.\n{reason}\n\n{warning}\n\n"
    "אפשר להזמין בעצמכם בעמוד של בית העסק.\nלעמוד של בית העסק: {link}"
)
REPEAT_NOT_TAKING = "הסיבה: בית העסק לא מקבל כרגע הזמנות באתר"
REPEAT_WARNING = "אם ההזמנה לא תצא לפועל עוד {weeks} ברצף, ההזמנה הקבועה תיעצר."
REPEAT_LAST_WARNING = "אם ההזמנה לא תצא לפועל גם בשבוע שאחריו, ההזמנה הקבועה תיעצר."
REPEAT_STOPPED_SUBJECT = "ההזמנה הקבועה מ{business_name} נעצרה"
REPEAT_STOPPED_BY_SITE = (
    "ההזמנה הקבועה מ{business_name} נעצרה, כי היא לא יצאה לפועל {weeks} ברצף. "
    "אפשר להזמין שוב.\nלעמוד של בית העסק: {link}"
)
REPEAT_STOPPED_BY_BUSINESS = (
    "בית העסק {business_name} עצר את ההזמנה הקבועה. "
    "הזמנות שכבר נוצרו ממנה לא השתנו. אפשר להזמין שוב.\nלעמוד של בית העסק: {link}"
)
REPEAT_BLOCKED_SUBJECT = "ההזמנה הקבועה אצל {business_name} נעצרה"
REPEAT_STOPPED_BY_BLOCK = (
    "החשבון שלכם במהמקור נחסם, ולכן ההזמנה הקבועה אצל {business_name} נעצרה. "
    "מעכשיו לא תיווצר ממנה הזמנה חדשה כל שבוע.\n"
    "חושבים שזו טעות? השיבו למייל הזה, ונבדוק שוב."
)

# MEH-4066: what the big sites send a buyer with an account. Copy drafted
# 30/11; Sapir's word-for-word approval is recorded in the PR (rule 22). «לפרטי ההזמנה: <link>» sits on its own
# line, so the email frame (email_layout.text_to_html) draws a button. One
# button text for one order in every email (Fable's check, 24/12/2026).
# MEH-4467: the order page's own sentence (he.json order_status.waiting).
RECEIVED_UNTIL = " אם לא תגיע תשובה עד {deadline}, ההזמנה תתבטל."
RECEIVED_SUBJECT = "ההזמנה נשלחה אל {business_name}"
RECEIVED_BODY = (
    "ההזמנה שלכם נשלחה אל {business_name} ומחכה לאישור. נעדכן אתכם כשתהיה תשובה.{until}\n"
    # The pay line is the approved WhatsApp template's (whatsapp_template_bodies.py).
    "{facts}התשלום נעשה ישירות מול בית העסק, לא דרך האתר.\nלפרטי ההזמנה: {link}\n\n"
    # The seller and her number come once, with «אושרה» (Sapir 28/12/2026).
    "מהמקור לא המוכרת ולא צד לעסקה."
)
# MEH-4390: a custom request has no lines and no price yet, so the order
# wording («X פריטים» with a sum, «לאישור») does not fit it. Email and the site only:
# there is no approved WhatsApp template for it (Fable, 07/12). Sapir approved
# the wording of this work 07/12 07:59Z («מאשרת מה שתחליט»).
CUSTOM_NEW_SUBJECT = "בקשה אישית חדשה מחכה למחיר"
CUSTOM_NEW_BODY = (
    "בקשה אישית חדשה ממהמקור: {customer}, ל-{guests} מוזמנים, "
    "{fulfilment} ב{day}.\nמה ביקשו: {note}\n"
    "כדי לענות שולחים מחיר, והלקוח מאשר אותו.\nלבקשה: {link}"
)
CUSTOM_WAITING_SUBJECT = "בקשה אישית מחכה למחיר"
CUSTOM_WAITING_BODY = (
    "בקשה אישית עדיין מחכה למחיר. אם לא תענו עד {deadline}, היא תתבטל.\nלבקשה: {link}"
)
CUSTOM_RECEIVED_UNTIL = " אם לא תגיע תשובה עד {deadline}, הבקשה תתבטל."
CUSTOM_RECEIVED_SUBJECT = "הבקשה נשלחה אל {business_name}"
CUSTOM_RECEIVED_BODY = (
    # {until} here, not after the price: the answer it waits for is the business's.
    "הבקשה שלכם נשלחה אל {business_name}.{until} בית העסק יחזור אליכם עם מחיר, "
    "ואז תוכלו לאשר אותו או לוותר.\n"
    "{fulfilment} ב{day}, ל-{guests} מוזמנים.\nלפרטי הבקשה: {link}"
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
ITEM_APPROX = "כ-"
ITEM_VARIANT = " · {variant}"
# MEH-4572: «2 × פיצה · בלי בצל, 2 × גבינה» — the picks after the size.
ITEM_OPTIONS = " · {options}"
ITEM_OPTION_QTY = "{qty} × {name}"
# MEH-4073: the buyer's note on one dish, last, in the words the order page and
# the owner's order card show under the line (he.json order_status.line_note).
ITEM_NOTE = " · הערה: {note}"

# Subject and opening line per way an order closes without a hand-over. The
# subject names the business; the line says «בית העסק» with a singular verb,
# because a plural verb after a name reads oddly (Fable, 24/12/2026).
CLOSED_EMAIL = {
    "declined": (
        "ההזמנה מ{business_name} לא אושרה",
        "בית העסק לא יכול למלא את ההזמנה שלכם ל{day}. לא חויבתם.",
    ),
    "cancelled": (
        "ההזמנה מ{business_name} בוטלה",
        "בית העסק ביטל את ההזמנה שלכם ל{day}. לא חויבתם.",
    ),
    "expired": (
        "ההזמנה מ{business_name} לא אושרה בזמן",
        "בית העסק לא ענה על ההזמנה בזמן, ולכן היא בוטלה. לא חויבתם.",
    ),
    # MEH-4467: the buyer was the one asked to answer.
    "change_unanswered": (
        "ההזמנה מ{business_name} בוטלה",
        "לא התקבלה תשובה לשינוי שבית העסק הציע, ולכן ההזמנה ל{day} בוטלה. לא חויבתם.",
    ),
    "price_unanswered": (
        "הבקשה מ{business_name} בוטלה",
        "לא התקבלה תשובה על המחיר שבית העסק הציע, ולכן הבקשה ל{day} בוטלה. לא חויבתם.",
    ),
    # The buyer's own cancel, for her record (approved by Sapir 1/1/2027).
    "by_buyer": (
        "ההזמנה מ{business_name} בוטלה",
        "ביטלתם את ההזמנה מ{business_name} ל{day}.",
    ),
    # Neither the business's decline nor anyone's silence: the site took the
    # business off (a system cancel). The same words as the «closed» WhatsApp.
    "neutral": (
        "ההזמנה מ{business_name} בוטלה",
        "ההזמנה שלכם מ{business_name} ל{day} בוטלה. לא חויבתם.",
    ),
}
# MEH-4035: the business said it runs late (approved by Sapir 27/12/2026).
LATE_SUBJECT = "ההזמנה שלכם מ{business_name} מתעכבת"
LATE_BODY = (
    "השעה החדשה: {hours}, במקום {was}. "
    "אם השעה לא מתאימה, אפשר לפנות לבית העסק.\nלפרטי ההזמנה: {link}"
)
# MEH-4113: the business marked the order ready. Shopify's «Ready for pickup»
# notification is the model: one email, when to come, the order link.
READY_SUBJECT = "ההזמנה מ{business_name} מוכנה"
READY_BODY = {
    "pickup": (
        "ההזמנה שלכם מ{business_name} מוכנה לאיסוף. מחכים לכם.\n"
        "{facts}לפרטי ההזמנה: {link}\n\n{seller}"
    ),
    "delivery": (
        "ההזמנה שלכם מ{business_name} מוכנה, ותגיע אליכם במשלוח.\n"
        "{facts}לפרטי ההזמנה: {link}\n\n{seller}"
    ),
}
# A parcel (MEH-4293) reaches her too. Without its own entry the email of a
# ready «משלוח לכל הארץ» order failed and was never sent (26/12/2026).
READY_BODY["shipping"] = READY_BODY["delivery"]
# True only of an order the business never took on. Once confirmed the site
# cannot know (she may have paid the business directly), so it is cut.
NOT_CHARGED = " לא חויבתם."
CLOSED_NOTE_LINE = "בית העסק כתב: {note}"
CLOSED_LINK_LINE = "לפרטי ההזמנה: {link}"
# The business said no or did not answer (approved by Sapir 31/12/2026).
CLOSED_OTHERS_LINE = "לבתי עסק אחרים: {link}"
# Her own cancel, while the order page offers «להזמין שוב» (Sapir 1/1/2027).
CLOSED_AGAIN_LINE = "רוצים מועד אחר? אפשר להזמין שוב מעמוד ההזמנה."
# MEH-3180: the business marked «לא הגיע». {times} and {days} are the phone
# block's own numbers (product_order_no_show.NO_SHOW_LIMIT / NO_SHOW_WINDOW).
NO_SHOW_SUBJECT = "בית העסק {business_name} סימן שלא הגעתם לקבל את ההזמנה"
NO_SHOW_BODY = (
    "בית העסק {business_name} סימן שלא הגעתם לקבל את ההזמנה ל{day}.\n"
    "אם זו טעות, אפשר לעדכן אותנו בעמוד ההזמנה.\n"
    "אחרי {times} שלא מגיעים בתוך {days} יום, אי אפשר להזמין באתר מאותו מספר טלפון. "
    "אם תעדכנו שהגעתם, ההזמנה הזאת לא תיספר.\n"
    "לפרטי ההזמנה: {link}"
)

# MEH-4467: nobody «comes» to a delivery; the business comes to her.
NO_SHOW_DELIVERY_SUBJECT = "בית העסק {business_name} סימן שההזמנה לא נמסרה לכם"
NO_SHOW_DELIVERY_BODY = (
    "בית העסק {business_name} סימן שההזמנה במשלוח ל{day} לא נמסרה לכם.\n"
    "אם זו טעות, אפשר לעדכן אותנו בעמוד ההזמנה.\n"
    "אחרי {times} כאלה בתוך {days} יום, אי אפשר להזמין באתר מאותו מספר טלפון. "
    "אם תעדכנו שהייתם בכתובת, ההזמנה הזאת לא תיספר.\n"
    "לפרטי ההזמנה: {link}"
)

TIMES_TWICE = "פעמיים"  # Hebrew has a word for «twice», and so has English
TIMES = "{count} פעמים"
WEEKS_TWO = "שבועיים"
WEEKS = "{count} שבועות"


# This module itself, as the default of `words`: a buyer who ordered in English
# gets product_order_copy_en, which holds the same names.
_HEBREW: Any = sys.modules[__name__]


def town(name: str) -> str:
    """A town, or an address that ends with one, as the reader's language
    writes the town."""
    return name


def no_show_text(  # noqa: PLR0913 — the facts the email names, + the language
    name: str,
    day: str,
    link: str,
    limit: int,
    days: int,
    delivery: bool = False,
    words: Any = None,
) -> tuple[str, str]:
    """Subject and body of the «לא הגיע» email (MEH-3180)."""
    words = words or _HEBREW
    times = words.TIMES_TWICE if limit == 2 else words.TIMES.format(count=limit)
    subject = words.NO_SHOW_DELIVERY_SUBJECT if delivery else words.NO_SHOW_SUBJECT
    text = words.NO_SHOW_DELIVERY_BODY if delivery else words.NO_SHOW_BODY
    body = text.format(business_name=name, day=day, link=link, times=times, days=days)
    return str(subject.format(business_name=name)), str(body)


# MEH-4467 («נגמר» on an order already confirmed): the buyer with an account.
ITEMS_REMOVED_SUBJECT = "שינוי בהזמנה שלכם מ{business_name}"
ITEMS_REMOVED_BODY = (
    "חלק ממה שהזמנתם מ{business_name} אזל, ולכן הוא הוסר מההזמנה:\n"
    "{removed}\n\n"
    "שאר ההזמנה ל{day} נשארת כמו שהיא. {total}\n"
    "{cancel}"
    "אם תרצו משהו אחר במקום, אפשר לכתוב לבית העסק מעמוד ההזמנה.\n"
    "לפרטי ההזמנה: {link}"
)
ITEMS_REMOVED_TOTAL = "הסכום החדש: {approx}{total}" + _SUM + "."
ITEMS_REMOVED_UP_TO = "עד "
# How the order history starts an edit that moved only the final price.
PRICE_CHANGED_NOTE = "המחיר הסופי שונה:"
# MEH-4467 (Sapir 29/12/2026): what goes in «העדכון: …» of the WhatsApp
# product_order_updated_v1, one sentence per kind of change.
ORDER_UPDATE_LATE = (
    "השעה החדשה היא {starts} עד {ends}, במקום {was_starts} עד {was_ends}"
)
ORDER_UPDATE_REMOVED = "אזל והוסר מההזמנה: {items}"
ORDER_UPDATE_ITEMS = "רשימת המוצרים השתנתה"
ORDER_UPDATE_PRICE = "המחיר הסופי השתנה"
ORDER_UPDATE_ANSWERED = {
    True: "בית העסק אישר את השינוי שביקשתם",
    False: "בית העסק לא יכול לשנות את ההזמנה. היא נשארת כמו שהייתה",
}
# «הסכום החדש», never «לתשלום»: part of it may have been paid already.
ORDER_UPDATE_TOTAL = ". הסכום החדש: {approx}{total}" + _SUM
EDITED_TOTAL_LINE = "הסכום החדש: {total} " + MARKET.currency_symbol + "\n"
# The same by email, when that WhatsApp cannot reach the buyer.
EDITED_SUBJECT = ITEMS_REMOVED_SUBJECT
EDITED_BODY = {
    "items": (
        "רשימת המוצרים בהזמנה שלכם מ{business_name} השתנתה.\n"
        "{facts}{cancel}לפרטי ההזמנה: {link}"
    ),
    "price": (
        "המחיר הסופי של ההזמנה שלכם מ{business_name} השתנה.\n"
        "{facts}{cancel}לפרטי ההזמנה: {link}"
    ),
}
# MEH-4467 (Sapir 29/12/2026): the buyer asked to move an order the business had
# confirmed. The parts of the request, for the WhatsApp and the email.
ASKED_DAY = "לעבור ל{day}"
ASKED_ADDRESS = "למסור בכתובת אחרת באותו יישוב"
ASKED_SHIP_ADDRESS = "לשלוח לכתובת אחרת באותו יישוב"
CHANGE_ASKED_SUBJECT = "בקשה לשנות הזמנה"
CHANGE_ASKED_BODY = (
    "התקבלה בקשה לשנות הזמנה שכבר אישרתם.\n"
    "שם הלקוח: {customer}\n"
    "ההזמנה: {order}\n"
    "הבקשה: {request}\n"
    "{address}"
    "ההזמנה נשארת כמו שהיא עד שתענו.\n"
    "לפרטי ההזמנה: {link}"
)
CHANGE_ASKED_ADDRESS_LINE = "הכתובת החדשה: {address}\n"
# And the answer by email, when the WhatsApp cannot reach the buyer.
ANSWERED_SUBJECT = {
    True: "השינוי בהזמנה שלכם מ{business_name} אושר",
    False: "ההזמנה שלכם מ{business_name} נשארת כמו שהייתה",
}
ANSWERED_BODY = "{update}.\n{facts}{cancel}לפרטי ההזמנה: {link}"
# MEH-4467 (Sapir 29/12/2026): the business sent the parcel.
SHIPPED_SUBJECT = "החבילה מ{business_name} יצאה לדרך"
SHIPPED_BODY = (
    "החבילה שלכם מבית העסק {business_name} יצאה לדרך.\n{tracking}\nלפרטי ההזמנה: {link}"
)
SHIPPED_TRACKING = "מספר מעקב: {number}"
SHIPPED_NO_TRACKING = "אם בית העסק ירשום מספר מעקב, הוא יופיע בעמוד ההזמנה."


def item_line_text(
    qty: int, name: str, price_unit: str | None, words: Any = None
) -> str:
    """«2 × חלה», or the weight for a weighed line: «300 גרם עגבניות שרי»,
    «1.5 ק״ג …». Same rule as weighedAmount in frontend/lib/product-orders.js.
    `words`: the English twin, for a buyer who ordered in English."""
    words = words or _HEBREW
    if price_unit == "kg":
        return str(words.ITEM_WEIGHT_KG.format(kg=qty, name=name))
    if price_unit == "100g":
        grams = qty * GRAMS_PER_STEP
        if grams < GRAMS_PER_KG:
            return str(words.ITEM_WEIGHT_G.format(grams=grams, name=name))
        kilos = f"{grams / GRAMS_PER_KG:g}"
        return str(words.ITEM_WEIGHT_KG.format(kg=kilos, name=name))
    return ITEM_LINE.format(qty=qty, name=name)


# REUSES: backend/app/services/email_layout.py:43 — the pattern the email frame
# turns into a button.
_LINK = re.compile(r"https?://[^\s<>\"']+")


def _no_links(text: str) -> str:
    """Text a business wrote (a note, an item name), on one line and with any
    link removed. DO NOT drop this — the email frame turns a link into a
    branded button, so a note «https://…» would become a Mehamakor button to
    another site (MEH-4066 review)."""
    return " ".join(_LINK.sub("", text).split())


def _option_label(option: dict[str, Any]) -> str:
    name = _no_links(str(option.get("name", "")))
    qty = int(option.get("qty", 1) or 1)
    return ITEM_OPTION_QTY.format(qty=qty, name=name) if qty > 1 else name


def order_item_text(
    item: Any, words: Any = None, seller: Any = None, *, with_note: bool = False
) -> str:
    """One ordered item as text, without its price: «2 × פיצה · גדולה · בלי
    בצל». `item` is a ProductOrderItem. Every message, list and calendar that
    writes an order's items as text calls this, so none of them can leave out
    the size or the add-ons (tests/test_order_item_text.py checks it).
    `seller` is the business, given when a customer reads the text: a line
    keeps the name as the owner wrote it, and she gets it without a kashrut
    claim no current certificate backs (MEH-2572).
    `with_note` adds the buyer's note on the dish: only for an email to her or
    to the business. The calendar link carries no note, and an AI app gets one
    only through «פרטי לקוחות» (docs/MCP.md «Customer details»)."""
    written = item.name if seller is None else public_item_name(seller, item.name)
    name = _no_links(str(written))
    line = item_line_text(int(item.qty), name, item.price_unit, words)
    if item.variant_name:
        line += ITEM_VARIANT.format(variant=_no_links(str(item.variant_name)))
    if item.options:  # MEH-4572
        names = ", ".join(_option_label(o) for o in item.options)
        line += ITEM_OPTIONS.format(options=names)
    note = _no_links(str(item.note or "")) if with_note else ""
    if note:  # MEH-4073: «בלי כוסברה»
        line += (words or _HEBREW).ITEM_NOTE.format(note=note)
    return line
