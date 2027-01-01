# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here
"""
Module:   whatsapp_button_bodies
Purpose:  The order templates that carry a header, a footer and buttons, word
          for word as Meta holds them. The link sits on a button, so the text
          has no address in it (Sapir 29/12/2026, decision card, MEH-4467).
Touches:  nothing. whatsapp_template_bodies.py joins BODIES into META_BODIES,
          so the lint and the length cap cover them like any other body.
Does NOT: hold the classes (whatsapp_button_templates.py) or decide when they
          are sent (product_order_whatsapp_buttons.py).
History:  MEH-4467 (creation; submitted 30/12/2026)
"""

from __future__ import annotations

FOOTER = "צוות מהמקור"

HEADERS: dict[str, str] = {
    "product_order_received_v2": "ההזמנה נשלחה",
    "product_order_custom_received_v3": "הבקשה נשלחה",
    "product_order_confirmed_v2": "ההזמנה אושרה",
    "product_order_confirmed_prepay_v2": "ההזמנה אושרה",
    "product_order_confirmed_parcel_v2": "ההזמנה אושרה",
    "product_order_change_v3": "יש שינוי שמחכה לתשובה שלכם",
    "product_order_change_waiting_v2": "תזכורת: מחכים לתשובה שלכם",
    "product_order_ready_v3": "ההזמנה מוכנה",
    "product_order_ready_pickup_v1": "ההזמנה מוכנה לאיסוף",
    "product_order_ready_pickup_map_v1": "",  # a map, not words
    "product_order_tomorrow_v5": "תזכורת: ההזמנה שלכם מחר",
    "product_order_tomorrow_pickup_v1": "תזכורת: האיסוף מחר",
    "product_order_today_v2": "האיסוף היום",
    "product_order_declined_v2": "ההזמנה לא אושרה",
    "product_order_closed_v3": "ההזמנה בוטלה",
    "product_order_new_v2": "הזמנה חדשה",
    "product_order_auto_v2": "הזמנה חדשה",
    "product_order_new_parcel_v2": "הזמנה חדשה",
    "product_order_auto_parcel_v2": "הזמנה חדשה",
    "product_order_custom_v2": "בקשה אישית חדשה",
    "product_order_waiting_v2": "תזכורת: נשאר לענות על הזמנה",
    "product_order_buyer_cancelled_v2": "הזמנה בוטלה לבקשת הלקוח",
}

BODIES: dict[str, str] = {
    "product_order_received_v2": (
        "ההזמנה שלכם מחכה לאישור של בית העסק {{1}}.\n"
        "מה הזמנתם: {{2}}\n"
        "נעדכן אתכם כאן כשתהיה תשובה."
    ),
    "product_order_custom_received_v3": (
        "הבקשה שלכם מחכה לתשובה של בית העסק {{1}}.\n"
        "מספר מוזמנים: {{2}}\n"
        "אופן קבלה: {{3}}\n"
        "מועד: {{4}}\n"
        "נעדכן אתכם כאן כשתהיה תשובה."
    ),
    "product_order_confirmed_v2": (
        "בית העסק: {{1}}\n"
        "מה הזמנתם: {{2}}\n"
        "אופן קבלה: {{3}}\n"
        "מועד: {{4}}, בין השעות {{5}} ל-{{6}}\n"
        "סכום לתשלום: {{7}} ₪. התשלום נעשה ישירות מול בית העסק, לא דרך האתר."  # guard-ok: the body as submitted to Meta
    ),
    "product_order_confirmed_prepay_v2": (
        "בית העסק: {{1}}\n"
        "מה הזמנתם: {{2}}\n"
        "אופן קבלה: {{3}}\n"
        "מועד: {{4}}, בין השעות {{5}} ל-{{6}}\n"
        "סכום ההזמנה: {{7}} ₪. בית העסק מבקש לשלם מראש, ישירות אליו."  # guard-ok: the body as submitted to Meta
    ),
    "product_order_confirmed_parcel_v2": (
        "בית העסק: {{1}}\n"
        "מה הזמנתם: {{2}}\n"
        "אופן קבלה: משלוח לכל הארץ\n"
        "החבילה יוצאת ב{{3}}\n"
        "סכום לתשלום: {{4}} ₪. התשלום נעשה ישירות מול בית העסק, לא דרך האתר."  # guard-ok: the body as submitted to Meta
    ),
    "product_order_change_v3": (
        "בית העסק {{1}} ביקש לשנות את ההזמנה שלכם.\n"
        "ההזמנה תאושר אחרי שתאשרו את השינוי. אם השינוי לא מתאים, אפשר לבטל אותה."
    ),
    "product_order_change_waiting_v2": (
        "בית העסק {{1}} ביקש לשנות את ההזמנה שלכם.\nאם לא תענו עד {{2}}, ההזמנה תתבטל."
    ),
    "product_order_ready_v3": (
        "בית העסק: {{1}}\n"
        "אופן קבלה: {{2}}\n"
        "מועד: {{3}}, בין השעות {{4}} ל-{{5}}.\n"
        "כל מה שהזמנתם מופיע בדף ההזמנה."
    ),
    "product_order_ready_pickup_v1": (
        "בית העסק: {{1}}\n"
        "אופן קבלה: {{2}}\n"
        "מועד: {{3}}, בין השעות {{4}} ל-{{5}}\n"
        "המספר שאומרים באיסוף: {{6}}. כדאי להגיע בשעות האלה."
    ),
    "product_order_ready_pickup_map_v1": (
        "*ההזמנה מוכנה לאיסוף*\n"
        "בית העסק: {{1}}\n"
        "אופן קבלה: {{2}}\n"
        "מועד: {{3}}, בין השעות {{4}} ל-{{5}}\n"
        "מספר ההזמנה לאיסוף: {{6}}. כדאי להגיע בשעות האלה."
    ),
    "product_order_tomorrow_v5": (
        "בית העסק: {{1}}\n"
        "אופן קבלה: {{2}}\n"
        "בין השעות {{3}} ל-{{4}}.\n"
        "אם משהו השתנה, אפשר לפנות לבית העסק מדף ההזמנה."
    ),
    "product_order_tomorrow_pickup_v1": (
        "בית העסק: {{1}}\n"
        "אופן קבלה: {{2}}\n"
        "בין השעות {{3}} ל-{{4}}\n"
        "האם תגיעו? ענו בכפתור למטה. אם המועד לא מתאים, בית העסק יחזור אליכם."
    ),
    "product_order_today_v2": (
        "בית העסק: {{1}}\n"
        "אופן קבלה: {{2}}\n"
        "בין השעות {{3}} ל-{{4}}\n"
        "המספר שאומרים באיסוף: {{5}}\n"
        "האם תגיעו? ענו בכפתור למטה. אם המועד לא מתאים, בית העסק יחזור אליכם."
    ),
    "product_order_declined_v2": (
        "בית העסק: {{1}}\n"
        "מועד: {{2}}\n"
        "הסיבה: {{3}}\n"
        "לגבי התשלום: {{4}}.\n"
        "אפשר לפנות לבית העסק מדף ההזמנה."
    ),
    "product_order_closed_v3": (
        "בית העסק: {{1}}\n"
        "מועד: {{2}}\n"
        "הסיבה: {{3}}\n"
        "לגבי התשלום: {{4}}.\n"
        "אפשר לפנות לבית העסק מדף ההזמנה."
    ),
    "product_order_new_v2": (
        "שם הלקוח: {{1}}\n"
        "מה הוזמן: {{2}}\n"
        "סכום לתשלום: {{3}} ₪\n"  # guard-ok: the body as submitted to Meta
        "אופן קבלה: {{4}}\n"
        "מועד: {{5}}, בין השעות {{6}} ל-{{7}}\n"
        "ההזמנה מחכה לאישור שלכם."
    ),
    "product_order_auto_v2": (
        "שם הלקוח: {{1}}\n"
        "מה הוזמן: {{2}}\n"
        "סכום לתשלום: {{3}} ₪\n"  # guard-ok: the body as submitted to Meta
        "אופן קבלה: {{4}}\n"
        "מועד: {{5}}, בין השעות {{6}} ל-{{7}}\n"
        "ההזמנה אושרה אוטומטית, לפי ההגדרות שלכם."
    ),
    "product_order_new_parcel_v2": (
        "שם הלקוח: {{1}}\n"
        "מה הוזמן: {{2}}\n"
        "סכום לתשלום: {{3}} ₪\n"  # guard-ok: the body as submitted to Meta
        "אופן קבלה: משלוח לכל הארץ\n"
        "החבילה יוצאת ב{{4}}\n"
        "ההזמנה מחכה לאישור שלכם."
    ),
    "product_order_auto_parcel_v2": (
        "שם הלקוח: {{1}}\n"
        "מה הוזמן: {{2}}\n"
        "סכום לתשלום: {{3}} ₪\n"  # guard-ok: the body as submitted to Meta
        "אופן קבלה: משלוח לכל הארץ\n"
        "החבילה יוצאת ב{{4}}\n"
        "ההזמנה אושרה אוטומטית, לפי ההגדרות שלכם."
    ),
    "product_order_custom_v2": (
        "שם הלקוח: {{1}}\n"
        "מספר מוזמנים: {{2}}\n"
        "אופן קבלה: {{3}}\n"
        "מועד: {{4}}\n"
        "הבקשה מחכה שתשלחו מחיר. אם לא תענו בזמן, היא תתבטל."
    ),
    "product_order_waiting_v2": (
        "ההזמנה מחכה כבר {{1}} שעות. אם לא תענו עד {{2}}, היא תתבטל."
    ),
    "product_order_buyer_cancelled_v2": (
        "שם הלקוח: {{1}}\nמה הוזמן: {{2}}\nמועד: {{3}}\nאין צורך להכין את ההזמנה."
    ),
}

# The words on the buttons, in their order in the message.
BUTTONS: dict[str, tuple[str, ...]] = {
    "product_order_received_v2": ("לפרטי ההזמנה",),
    "product_order_custom_received_v3": ("לפרטי הבקשה",),
    "product_order_confirmed_v2": ("לפרטי ההזמנה",),
    "product_order_confirmed_prepay_v2": ("לתשלום ולפרטי ההזמנה",),
    "product_order_confirmed_parcel_v2": ("לפרטי ההזמנה",),
    "product_order_change_v3": ("לפרטי השינוי ולתשובה",),
    "product_order_change_waiting_v2": ("לפרטי השינוי ולתשובה",),
    "product_order_ready_v3": ("לפרטי ההזמנה",),
    "product_order_ready_pickup_v1": (
        "ניווט לאיסוף",
        "לפרטי ההזמנה",
    ),
    "product_order_ready_pickup_map_v1": (
        "ניווט לאיסוף",
        "לפרטי ההזמנה",
    ),
    "product_order_tomorrow_v5": ("לפרטי ההזמנה",),
    "product_order_tomorrow_pickup_v1": (
        "אני מגיע/ה לאסוף",
        "לא מסתדר לי",
        "לפרטי ההזמנה",
    ),
    "product_order_today_v2": (
        "אני מגיע/ה לאסוף",
        "לא מסתדר לי",
        "לפרטי ההזמנה",
    ),
    "product_order_declined_v2": ("לפרטי ההזמנה",),
    "product_order_closed_v3": ("לפרטי ההזמנה",),
    "product_order_new_v2": ("לאישור או לדחייה",),
    "product_order_auto_v2": ("לפרטי ההזמנה",),
    "product_order_new_parcel_v2": ("לאישור או לדחייה",),
    "product_order_auto_parcel_v2": ("לפרטי ההזמנה",),
    "product_order_custom_v2": ("לשליחת מחיר",),
    "product_order_waiting_v2": ("לאישור או לדחייה",),
    "product_order_buyer_cancelled_v2": ("לפרטי ההזמנה",),
}
