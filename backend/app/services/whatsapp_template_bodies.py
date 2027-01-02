"""
Module:   whatsapp_template_bodies
Purpose:  The exact body text of each WhatsApp template as submitted to Meta,
          one entry per template name. A new template gets its entry here
          BEFORE the Chrome submit prompt is written:
          tests/test_whatsapp_template_lint.py then checks it against Meta's
          rejection rules and against its class in whatsapp_templates.py.
Touches:  nothing.
Does NOT: send (services/whatsapp.py) or build parameters (each template
          class's fields, in {{n}} order).
History:  MEH-3296 — order templates, copy approved by Sapir 18/11/2026
          (2, 4, 5, 6 at 19:48Z; 1 and 3 reworded at 20:23Z after Meta
          blocked them).
"""

from __future__ import annotations

from app.market import MARKET
from app.services import whatsapp_button_bodies as with_buttons

SIGNATURE = "צוות מהמקור"

_HE: dict[str, str] = {
    **with_buttons.BODIES,  # MEH-4467: the link is on a button
    # 09/12/2026 (Refs MEH-4259): email to the business owner bounces and
    # Resend stops sending to the address. Copy pending Sapir's word-for-word OK.
    "owner_email_failing_v1": (
        "שלום, מיילים שמהמקור שולח לבית העסק {{1}} חוזרים אלינו, ולכן ייתכן "
        "שתפספסו עדכונים על הזמנות. מה עושים? הכול מוסבר בלוח הבקרה באתר: "
        "https://mehamakor.co.il/producer/dashboard\n"  # guard-ok: the body as Meta approved it, letter for letter
        + SIGNATURE
    ),
    # MEH-3147, copy approved by Sapir 14/11/2026; moved here from the class
    # docstring (MEH-4443) so it is linted and kept per language.
    "admin_business_pending_v1": (
        "בית עסק מחכה לאישור במהמקור: {{1}}, עיר: {{2}}.\n"
        "לבדיקה ולאישור: https://mehamakor.co.il/admin/producers"  # guard-ok: Meta-approved copy
    ),
    "product_order_new_v1": (
        "שלום, התקבלה הזמנה חדשה דרך האתר מהמקור.\n"
        "שם הלקוח: {{1}}\n"
        "מספר פריטים: {{2}}\n"
        "סכום לתשלום: {{3}} ₪\n"  # guard-ok: the body as Meta approved it
        "אופן קבלה: {{4}}\n"
        "מועד: {{5}}, בין השעות {{6}} ל-{{7}}\n"
        "כדי לאשר או לדחות את ההזמנה, היכנסו ללוח הבקרה באתר: {{8}}\n"
        "תודה, צוות מהמקור"
    ),
    # Sapir approved the wording 24/12/2026 (decision card, Refs MEH-4467).
    "product_order_auto_v1": (
        "שלום, התקבלה הזמנה חדשה דרך האתר מהמקור, והיא אושרה אוטומטית.\n"
        "שם הלקוח: {{1}}\n"
        "מספר פריטים: {{2}}\n"
        "סכום לתשלום: {{3}} ₪\n"  # guard-ok: the body as submitted to Meta
        "אופן קבלה: {{4}}\n"
        "מועד: {{5}}, בין השעות {{6}} ל-{{7}}\n"
        "אין צורך לאשר אותה. כל פרטי ההזמנה בלוח הבקרה באתר: {{8}}\n"
        "תודה, צוות מהמקור"
    ),
    # A nationwide parcel leaves on a day, with no hours. Sapir approved the
    # wording 26/12/2026 (decision card, Refs MEH-4467). A parcel is never marked
    # «ready» (product_order_state), so it has no «ready» text.
    "product_order_new_parcel_v1": (
        "שלום, התקבלה הזמנה חדשה דרך האתר מהמקור.\n"
        "שם הלקוח: {{1}}\n"
        "מספר פריטים: {{2}}\n"
        "סכום לתשלום: {{3}} ₪\n"  # guard-ok: the body as submitted to Meta
        "אופן קבלה: משלוח לכל הארץ\n"
        "החבילה יוצאת ב{{4}}\n"
        "כדי לאשר או לדחות את ההזמנה, היכנסו ללוח הבקרה באתר: {{5}}\n"
        "תודה, צוות מהמקור"
    ),
    "product_order_auto_parcel_v1": (
        "שלום, התקבלה הזמנה חדשה דרך האתר מהמקור, והיא אושרה אוטומטית.\n"
        "שם הלקוח: {{1}}\n"
        "מספר פריטים: {{2}}\n"
        "סכום לתשלום: {{3}} ₪\n"  # guard-ok: the body as submitted to Meta
        "אופן קבלה: משלוח לכל הארץ\n"
        "החבילה יוצאת ב{{4}}\n"
        "אין צורך לאשר אותה. כל פרטי ההזמנה בלוח הבקרה באתר: {{5}}\n"
        "תודה, צוות מהמקור"
    ),
    "product_order_confirmed_parcel_v1": (
        "שלום, ההזמנה שלכם מבית העסק {{1}} אושרה.\n"
        "אופן קבלה: משלוח לכל הארץ\n"
        "החבילה יוצאת ב{{2}}\n"
        "סכום לתשלום: {{3}} ₪. התשלום נעשה ישירות מול בית העסק, לא דרך האתר.\n"  # guard-ok: the body as submitted to Meta
        "לכל פרטי ההזמנה: {{4}}\n"
        "תודה, צוות מהמקור"
    ),
    # 8/12/2026 (Refs MEH-4423): a custom request waits for the business's
    # price; until now it reached the business by email only.
    "product_order_custom_v1": (
        "שלום, התקבלה בקשה אישית חדשה דרך האתר מהמקור.\n"
        "שם הלקוח: {{1}}\n"
        "מספר מוזמנים: {{2}}\n"
        "אופן קבלה: {{3}}\n"
        "מועד: {{4}}\n"
        "הבקשה מחכה שתשלחו מחיר. אם לא תענו בזמן, היא תתבטל.\n"
        "לפרטי הבקשה ולשליחת מחיר: {{5}}\n"
        "תודה, צוות מהמקור"
    ),
    "product_order_waiting_v1": (
        "הזמנה מחכה לתשובה כבר {{1}} שעות. אם לא תענו עד {{2}}, היא תתבטל. "
        "לתשובה: {{3}}\n" + SIGNATURE
    ),
    "product_order_confirmed_v1": (
        "שלום, ההזמנה שלכם מבית העסק {{1}} אושרה.\n"
        "אופן קבלה: {{2}}\n"
        "מועד: {{3}}, בין השעות {{4}} ל-{{5}}\n"
        "סכום לתשלום: {{6}} ₪. התשלום נעשה ישירות מול בית העסק, לא דרך האתר.\n"  # guard-ok: the body as Meta approved it
        "לכל פרטי ההזמנה: {{7}}\n"
        "תודה, צוות מהמקור"
    ),
    # MEH-4467 (Sapir 28/12/2026): a buyer with no email on file hears at once
    # that her order went out, with the link to its page.
    "product_order_received_v1": (
        "שלום, ההזמנה שלכם נשלחה אל בית העסק {{1}} ומחכה לאישור.\n"
        "נעדכן אתכם כאן כשתהיה תשובה.\n"
        "לכל פרטי ההזמנה: {{2}}\n"
        "תודה, צוות מהמקור"
    ),
    "product_order_custom_received_v1": (
        "שלום, הבקשה שלכם נשלחה אל בית העסק {{1}}. "
        "בית העסק יחזור אליכם עם מחיר, ואז תוכלו לאשר אותו או לוותר.\n"
        "לפרטי הבקשה: {{2}}\n"
        "תודה, צוות מהמקור"
    ),
    # MEH-4467 (Sapir 29/12/2026): the parcel left, a confirmed order changed
    # ({{2}} is one sentence, product_order_copy.ORDER_UPDATE_*), and «איך
    # הייתה» to a buyer with no email on file.
    "product_order_shipped_v1": (
        "שלום, החבילה שלכם מבית העסק {{1}} יצאה לדרך.\n"
        "לכל פרטי ההזמנה: {{2}}\n"
        "אם בית העסק רשם מספר מעקב, הוא מופיע שם.\n"
        "תודה, צוות מהמקור"
    ),
    "product_order_updated_v1": (
        "שלום, יש עדכון בהזמנה שלכם מבית העסק {{1}}.\n"
        "העדכון: {{2}}\n"
        "לכל פרטי ההזמנה: {{3}}\n"
        "תודה, צוות מהמקור"
    ),
    "product_order_change_request_v1": (
        "שלום, התקבלה בקשה לשנות הזמנה שכבר אישרתם.\n"
        "שם הלקוח: {{1}}\n"
        "ההזמנה: {{2}}\n"
        "הבקשה: {{3}}\n"
        "ההזמנה נשארת כמו שהיא עד שתענו: {{4}}\n"
        "תודה, צוות מהמקור"
    ),
    "product_order_review_v1": (
        "שלום, איך הייתה ההזמנה שלכם מבית העסק {{1}} ל{{2}}?\n"
        "אפשר לכתוב ביקורת מעמוד ההזמנה: {{3}}\n"
        "תודה, צוות מהמקור"
    ),
    "product_order_change_v1": (
        "בית העסק {{1}} מציע שינוי בהזמנה שלכם. לצפייה ולאישור: {{2}}\n" + SIGNATURE
    ),
    # MEH-4157: v1 was categorised MARKETING by Meta (read 21/11), so it costs
    # more and Meta caps how many marketing messages a person gets. v2 states
    # what happens to the order, to be submitted as UTILITY.
    "product_order_change_v2": (
        "שלום, בית העסק {{1}} ביקש לשנות את ההזמנה שלכם.\n"
        "ההזמנה תאושר אחרי שתאשרו את השינוי. אם השינוי לא מתאים, "
        "אפשר לבטל את ההזמנה.\n"
        "לפרטי השינוי ולתשובה: {{2}}\n"
        "תודה, צוות מהמקור"
    ),
    # MEH-4467: an order nobody approved was not «cancelled» (Sapir 30/12/2026).
    "product_order_declined_v1": "ההזמנה מ{{1}} לא אושרה. פרטים: {{2}}\n" + SIGNATURE,
    "product_order_closed_v1": "ההזמנה מ{{1}} בוטלה. פרטים: {{2}}\n" + SIGNATURE,
    # MEH-4113: submitted and approved 01/12/2026 (Sapir, UTILITY).
    "product_order_ready_v1": (
        "שלום, ההזמנה שלכם מבית העסק {{1}} מוכנה.\n"
        "אופן קבלה: {{2}}\n"
        "מועד: {{3}}, בין השעות {{4}} ל-{{5}}\n"
        "לכל פרטי ההזמנה: {{6}}\n"
        "תודה, צוות מהמקור"
    ),
    "product_order_tomorrow_v1": (
        "תזכורת: מחר {{1}} מ{{2}}, בשעות {{3}} עד {{4}}. "
        "לא מסתדר? אפשר לבטל כאן: {{5}}\n" + SIGNATURE
    ),
    # MEH-4343: replaces tomorrow_v1, whose «לא מסתדר? אפשר לבטל כאן» pushed a
    # cancel (Sapir 05/12), and names the pickup address in {{2}} like
    # confirmed/ready. {{1}} business, {{2}} «איסוף מהכתובת …» / «משלוח»,
    # {{3}}–{{4}} the hours, {{5}} the order link. Sent only once Meta approved it.
    "product_order_tomorrow_v2": (
        "שלום, תזכורת להזמנה שלכם מבית העסק {{1}} מחר.\n"
        "אופן קבלה: {{2}}\n"
        "בין השעות {{3}} ל-{{4}}\n"
        "לכל פרטי ההזמנה: {{5}}\n"
        "תודה, צוות מהמקור"
    ),
    # Pickup confirm (Sapir 15/12): v2 for a pickup order, plus a line that
    # asks to confirm and a quick-reply button (META_BUTTONS). Same {{n}}.
    "product_order_tomorrow_v3": (
        "שלום, תזכורת להזמנה שלכם מבית העסק {{1}} מחר.\n"
        "אופן קבלה: {{2}}\n"
        "בין השעות {{3}} ל-{{4}}\n"
        "לכל פרטי ההזמנה: {{5}}\n"
        "מגיעים לאסוף? אשרו בכפתור למטה, וכך בית העסק יידע.\n"
        "תודה, צוות מהמקור"
    ),
    # Sapir 16/12: v3 with a second quick-reply button «לא מסתדר לי»; the
    # last line names both buttons (wording approved 16/12 00:57). Same {{n}}.
    "product_order_tomorrow_v4": (
        "שלום, תזכורת להזמנה שלכם מבית העסק {{1}} מחר.\n"
        "אופן קבלה: {{2}}\n"
        "בין השעות {{3}} ל-{{4}}\n"
        "לכל פרטי ההזמנה: {{5}}\n"
        "מגיעים לאסוף? אשרו בכפתור «אני מגיע/ה לאסוף». אם לא מסתדר לכם, "
        "לחצו על «לא מסתדר לי» ובית העסק יחזור אליכם.\n"
        "תודה, צוות מהמקור"
    ),
    # MEH-4772: on pickup day, only to a buyer who tapped neither of v4's
    # buttons. Its own template, since v2–v4 say «מחר». Same {{n}} and buttons.
    "product_order_today_v1": (
        "שלום, היום האיסוף של ההזמנה שלכם מבית העסק {{1}}.\n"
        "אופן קבלה: {{2}}\n"
        "בין השעות {{3}} ל-{{4}}\n"
        "לכל פרטי ההזמנה: {{5}}\n"
        "מגיעים לאסוף? אשרו בכפתור «אני מגיע/ה לאסוף». אם לא מסתדר לכם, "
        "לחצו על «לא מסתדר לי» ובית העסק יחזור אליכם.\n"
        "תודה, צוות מהמקור"
    ),
    # MEH-3605: never submitted before 21/11 (Meta had no template by this
    # name). {{1}} business, {{2}} "HH:MM-HH:MM", {{3}} "0431 (2), 0887 (1)".
    "rescue_codes_digest_v1": (
        # 9/12/2026 (MEH-4443): the text Meta holds (last edited there 21/11);
        # the repo had drifted to «קודי האיסוף», which Meta never received.
        # Do not put «קוד» back: on 9/12 WhatsApp Manager answered that edit
        # with «הקטגוריה לא תואמת» and recommended AUTHENTICATION.
        "שלום, אלה ההזמנות של סלי ההפתעה לאיסוף היום בבית העסק {{1}}.\n"
        "חלון האיסוף: {{2}}\n"
        "מספרי ההזמנות, ובסוגריים מספר הסלים בכל הזמנה: {{3}}\n"
        "הלקוחות יציגו את מספר ההזמנה בזמן האיסוף. כל ההזמנות מופיעות גם בלוח הבקרה באתר.\n"
        "תודה, צוות מהמקור"
    ),
    # MEH-4443 (9/12/2026): copied from WhatsApp Manager, where these were
    # approved before this file existed (their text was never in the repo).
    "producer_welcome_v1": "שלום {{1}}\n\nברוכה הבאה למהמקור 💚\nהפרופיל שלך נוצר בהצלחה ונמצא כרגע בבדיקה.\nנעדכן אותך ברגע שיאושר.\n\nmehamakor.co.il",  # guard-ok: Meta-approved copy
    # MEH-4407, 24/12/2026 (Sapir «מאשרת מה שתחליט אם צריך תשנה»): new versions of
    # six texts that spoke to a woman only. approved_v1 also said «מאומת», the
    # licence badge, which approval does not give (ADR-022).
    "producer_approved_v2": (
        "שלום {{1}},\n"
        "בית העסק שלכם אושר ומופיע עכשיו באתר מהמקור.\n"
        "לעדכון הפרטים: mehamakor.co.il/producer/dashboard\n"  # guard-ok: the body as submitted to Meta
        + SIGNATURE
    ),
    "producer_welcome_v3": (
        "שלום {{1}},\n"
        "ברוכים הבאים למהמקור. החשבון נפתח.\n"
        "כדי לעלות לאוויר, נשאר להשלים כמה פרטים בלוח הבקרה וללחוץ «שליחה לבדיקה». "
        "אחרי השליחה נחזור אליכם, בדרך כלל תוך 3 ימי עסקים.\n"
        "ללוח הבקרה: mehamakor.co.il/producer/dashboard\n"  # guard-ok: the body as submitted to Meta
        + SIGNATURE
    ),
    "producer_changes_requested_v2": (
        "שלום, בדקנו את הבקשה של {{1}} להצטרף למהמקור. כדי שנוכל לאשר ולפרסם, "
        "נשאר להשלים:\n\n{{2}}\n\n"
        "משלימים בלוח הבקרה: mehamakor.co.il/producer/dashboard\n"  # guard-ok: the body as submitted to Meta
        "בסיום לוחצים שם על «השלמנו, שלחו לבדיקה», ואנחנו בודקים שוב ומעדכנים אתכם.\n"
        + SIGNATURE
    ),
    "producer_otp_v1": "\u200f*{{1}}*\u200f הוא קוד האימות שלך. מטעמי אבטחה, אין לשתף את הקוד הזה.",
    "kashrut_expiry_reminder_v2": (
        "שלום {{1}}, תעודת הכשרות שלכם שמופיעה במהמקור בתוקף עד {{2}}. "
        "אחרי החידוש, כדאי להעלות את התעודה החדשה בלוח הבקרה עוד לפני התאריך הזה. "
        "אחרי שנאשר אותה, תג הכשרות ימשיך להופיע.\n" + SIGNATURE
    ),
    "favorite_alert_he_v1": "שמרת את {{1}} במועדפים, ויש עדכון:\n\n{{2}}\n\nאפשר לשנות את הגדרות ההתראות בעמוד המועדפים באתר.",
    # MEH-4467: a second button stops this one business (META_BUTTONS). DO NOT
    # drop «פרסומת» from the start: a WhatsApp message without it was ruled a
    # breach (docs/features/business-updates.md, «פרסומת»). Meta refuses two
    # variables with no word between them. Approved by Sapir 30/12/2026.
    "favorite_alert_he_v2": "פרסומת · אצל {{1}} השבוע:\n\n{{2}}\n\nלכל הפרטים:",
    "vacation_response_he_v3": (
        "שלום,\n\nההודעה שלכם ל{{1}} התקבלה. אנחנו בהפסקה כרגע, ונענה לכם כשנחזור."
    ),
    "after_hours_response_he_v2": (
        "שלום,\n\nההודעה שלכם התקבלה במהמקור. אנחנו מחוץ לשעות הפעילות כרגע, "
        "ונחזור אליכם בהקדם."
    ),
}

# MEH-4467: what a buyer who ordered on the English site reads. Only the
# messages to a buyer: a business reads Hebrew. Submitted to Meta 27/12/2026
# under the same names. A name Meta has not approved yet is refused, and the
# buyer gets the Hebrew (product_order_buyer_whatsapp.py).
_EN: dict[str, str] = {
    # Meta writes an authentication template's text itself, in each language.
    "producer_otp_v1": "*{{1}}* is your verification code. For your security, do not share this code.",
    "product_order_shipped_v1": (
        "Hello, your parcel from {{1}} is on its way.\n"
        "All the order details: {{2}}\n"
        "If the business added a tracking number, you will find it there.\n"
        "Thank you, the Mehamakor team"
    ),
    "product_order_updated_v1": (
        "Hello, there is an update to your order from {{1}}.\n"
        "The update: {{2}}\n"
        "All the order details: {{3}}\n"
        "Thank you, the Mehamakor team"
    ),
    "product_order_review_v1": (
        "Hello, how was your order from {{1}} for {{2}}?\n"
        "You can write a review from the order page: {{3}}\n"
        "Thank you, the Mehamakor team"
    ),
    "product_order_confirmed_v1": (
        "Hello, your order from {{1}} is confirmed.\n"
        "How you get it: {{2}}\n"
        "Day: {{3}}, between {{4}} and {{5}}\n"
        "To pay: ₪{{6}}. You pay the business directly, not through the site.\n"  # guard-ok: the body as submitted to Meta
        "All the order details: {{7}}\n"
        "Thank you, the Mehamakor team"
    ),
    "product_order_confirmed_parcel_v1": (
        "Hello, your order from {{1}} is confirmed.\n"
        "How you get it: nationwide shipping\n"
        "The parcel goes out on {{2}}\n"
        "To pay: ₪{{3}}. You pay the business directly, not through the site.\n"  # guard-ok: the body as submitted to Meta
        "All the order details: {{4}}\n"
        "Thank you, the Mehamakor team"
    ),
    "product_order_change_v2": (
        "Hello, the business {{1}} asked to change your order.\n"
        "The order will be confirmed after you accept the change. If the change doesn't suit you, you can cancel the order.\n"
        "See the change and answer: {{2}}\n"
        "Thank you, the Mehamakor team"
    ),
    "product_order_declined_v1": (
        "Your order from {{1}} was not approved. Details: {{2}}\nThe Mehamakor team"
    ),
    "product_order_closed_v1": (
        "Your order from {{1}} was cancelled. Details: {{2}}\nThe Mehamakor team"
    ),
    "product_order_ready_v1": (
        "Hello, your order from {{1}} is ready.\n"
        "How you get it: {{2}}\n"
        "Day: {{3}}, between {{4}} and {{5}}\n"
        "All the order details: {{6}}\n"
        "Thank you, the Mehamakor team"
    ),
    "product_order_tomorrow_v2": (
        "Hello, a reminder about your order from {{1}} tomorrow.\n"
        "How you get it: {{2}}\n"
        "Between {{3}} and {{4}}\n"
        "All the order details: {{5}}\n"
        "Thank you, the Mehamakor team"
    ),
    "product_order_tomorrow_v4": (
        "Hello, a reminder about your order from {{1}} tomorrow.\n"
        "How you get it: {{2}}\n"
        "Between {{3}} and {{4}}\n"
        "All the order details: {{5}}\n"
        'Coming to pick it up? Confirm with the button "I\'m coming to pick up". '
        "If it doesn't work for you, tap \"It doesn't work for me\" and the business "
        "will get back to you.\n"
        "Thank you, the Mehamakor team"
    ),
    "product_order_today_v1": (
        "Hello, today is the pickup day for your order from {{1}}.\n"
        "How you get it: {{2}}\n"
        "Between {{3}} and {{4}}\n"
        "All the order details: {{5}}\n"
        'Coming to pick it up? Confirm with the button "I\'m coming to pick up". '
        "If it doesn't work for you, tap \"It doesn't work for me\" and the business "
        "will get back to you.\n"
        "Thank you, the Mehamakor team"
    ),
}

# MEH-4443: Meta's model is one template name with one approved translation
# per language, chosen by the `language` code of the send. The text of each
# language, its currency sign and the site domain included, is its approved
# copy, so it is written out here per language and never assembled from
# MARKET. A new market adds its language's dict (and submits it to Meta)
# before it goes live; tests/test_whatsapp_template_lint.py fails a language
# that lacks a template another language has. A language no market sends by
# default («en») holds only the messages a buyer reads.
META_BODIES_BY_LANGUAGE: dict[str, dict[str, str]] = {"he": _HE, "en": _EN}

# The bodies this deployment sends (its market's language).
META_BODIES: dict[str, str] = META_BODIES_BY_LANGUAGE[MARKET.whatsapp_language]

# Quick-reply button texts per template, in button order (index 0 first), as
# submitted with it (Meta caps a button at 25 characters). Only templates that
# carry quick-reply buttons.
META_BUTTONS: dict[str, tuple[str, ...]] = {
    "favorite_alert_he_v2": ("הפסקת עדכונים מבית העסק",),
    "product_order_tomorrow_v3": ("אני מגיע/ה לאסוף",),
    "product_order_tomorrow_v4": ("אני מגיע/ה לאסוף", "לא מסתדר לי"),
    "product_order_today_v1": ("אני מגיע/ה לאסוף", "לא מסתדר לי"),
}

# The same buttons in the other languages, as submitted.
META_BUTTONS_BY_LANGUAGE: dict[str, dict[str, tuple[str, ...]]] = {
    MARKET.whatsapp_language: META_BUTTONS,
    "en": {
        "product_order_tomorrow_v4": (
            "I'm coming to pick up",
            "It doesn't work for me",
        ),
        "product_order_today_v1": ("I'm coming to pick up", "It doesn't work for me"),
    },
}
