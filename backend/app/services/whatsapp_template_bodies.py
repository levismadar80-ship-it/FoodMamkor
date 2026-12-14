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

SIGNATURE = "צוות מהמקור"

_HE: dict[str, str] = {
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
    # MEH-3605: never submitted before 21/11 (Meta had no template by this
    # name). {{1}} business, {{2}} "HH:MM–HH:MM", {{3}} "0431 (2), 0887 (1)".
    "rescue_codes_digest_v1": (
        "שלום, אלה קודי האיסוף של סלי ההפתעה להיום בבית העסק {{1}}.\n"
        "חלון האיסוף: {{2}}\n"
        "הקודים, ובסוגריים מספר הסלים בכל הזמנה: {{3}}\n"
        "הלקוחות יציגו את הקוד בזמן האיסוף. כל ההזמנות מופיעות גם בלוח הבקרה באתר.\n"
        "תודה, צוות מהמקור"
    ),
}

# MEH-4443: Meta's model is one template name with one approved translation
# per language, chosen by the `language` code of the send. The text of each
# language, its currency sign and the site domain included, is its approved
# copy, so it is written out here per language and never assembled from
# MARKET. A new market adds its language's dict (and submits it to Meta)
# before it goes live; tests/test_whatsapp_template_lint.py fails a language
# that lacks a template another language has.
META_BODIES_BY_LANGUAGE: dict[str, dict[str, str]] = {"he": _HE}

# The bodies this deployment sends (its market's language).
META_BODIES: dict[str, str] = META_BODIES_BY_LANGUAGE[MARKET.whatsapp_language]
