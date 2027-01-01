# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   auth_email_copy
Purpose:  The Hebrew texts of the emails a customer gets about her account.
Touches:  nothing.
Does NOT: hold what only a business or an admin reads: those sentences stand
          in auth_emails.py. Does NOT build or send an email.
Related:  auth_email_copy_en.py (the same names in English), auth_emails.py
          (the senders), app/data/site_languages.py (which file is whose),
          tests/test_english_account_emails.py (no name may be missing)
History:  MEH-4467 (creation; the sentences moved here word for word)
"""

GREETING = "שלום {name},"
GREETING_NO_NAME = "שלום,"
SIGN_OFF = "בברכה,\nצוות מהמקור"
COPY_THE_LINK = "אם הכפתור לא עובד, אפשר להעתיק את הקישור לדפדפן:"

RESET_SUBJECT = "מהמקור - איפוס סיסמה"
RESET_ASKED = "קיבלנו בקשה לאיפוס הסיסמה בחשבון במהמקור."
RESET_LINK = "לבחירת סיסמה חדשה לחצו על הקישור. הוא תקף לשעה אחת."
RESET_PRESS = "לבחירת סיסמה חדשה לחצו על הכפתור. הקישור תקף לשעה אחת."
RESET_BUTTON = "איפוס סיסמה"
RESET_NOT_YOU = "אם הבקשה לא הגיעה מכם, אפשר להתעלם מהמייל הזה. החשבון בטוח."

VERIFY_SUBJECT = "מהמקור - אימות כתובת המייל"
VERIFY_LINK = "לאימות כתובת המייל יש ללחוץ על הקישור הבא:"
VERIFY_PRESS = "לאימות כתובת המייל יש ללחוץ על הכפתור:"
VERIFY_BUTTON = "אימות המייל"
VERIFY_VALID = "הקישור תקף ל-24 שעות."
VERIFY_NOT_YOU = "אם לא נרשמתם למהמקור, אפשר להתעלם מהמייל הזה."

# The same email when an account moves to another address (Refs MEH-4467).
MOVE_SUBJECT = "מהמקור - אישור כתובת המייל החדשה"
MOVE_LINK = "לאישור הכתובת החדשה בחשבון שלכם יש ללחוץ על הקישור הבא:"
MOVE_PRESS = "לאישור הכתובת החדשה בחשבון שלכם יש ללחוץ על הכפתור:"
MOVE_BUTTON = "אישור הכתובת"
MOVE_NOT_YOU = "אם לא ביקשתם לשנות כתובת, אפשר להתעלם מהמייל הזה."

# MEH-1401 locked the welcome; Sapir re-approved it in neutral form 04/11/2026.
WELCOME_SUBJECT = "ברוכים הבאים למהמקור"
WELCOME_ABOUT = (
    "במהמקור מוצאים אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק."
)
WELCOME_NEXT = "מה עכשיו?"
WELCOME_FIND = "לגלות בתי עסק לפי עיר או קטגוריה"
WELCOME_MAP = "לפתוח את המפה ולראות מה יש בסביבה"
WELCOME_SAVE = "לשמור מועדפים כדי לא לאבד אותם"
WELCOME_QUESTION = "יש שאלה? אפשר פשוט להשיב למייל הזה."
WELCOME_BUTTON = "גלו בתי עסק"

TRIED_SUBJECT = "ניסיון רישום במהמקור: כבר יש חשבון"
TRIED_SIGN_IN_BODY = (
    "{greeting}\n\n"
    "מישהו ניסה להירשם למהמקור עם כתובת המייל הזאת.\n"
    "כבר יש חשבון אצלנו עם סיסמה. אם זה הייתם אתם, אפשר להיכנס לחשבון.\n\n"
    "כניסה לחשבון: {login_url}\n\n"
    "אם זה לא הייתם אתם, הסיסמה לא נחשפה ולא דרושה פעולה.\n"
    "{sign_off}"
)
TRIED_PROVIDER_BODY = (
    "{greeting}\n\n"
    "מישהו ניסה להירשם למהמקור עם כתובת המייל הזאת.\n"
    "כבר יש חשבון אצלנו דרך {provider}. אם זה הייתם אתם, אפשר להיכנס לחשבון.\n\n"
    "כניסה לחשבון: {login_url}\n\n"
    "אם זה לא הייתם אתם, החשבון לא נפגע ולא דרושה פעולה.\n"
    "{sign_off}"
)

# Neutral plural (Sapir, 04/11/2026): every imperative a reader meets here is
# plural or infinitive, never feminine or masculine singular (MEH-1965).
DELETED_SUBJECT = "מהמקור - החשבון נמחק"
DELETED_BODY = (
    "{greeting}\n\n"
    "החשבון במהמקור נמחק, יחד עם המועדפים, המוצרים והביקורות, לצמיתות. הרשמה לאירוע או לסדנה נשמרת עד 30 יום אחרי המועד. הזמנות שהזמנתם נשארות אצל בית העסק, בלי השם, הטלפון והכתובת שלכם. רישומי חיוב נשמרים כמו שהחוק מחייב, בלי פרטים אישיים.\n\n"
    "אם לא אתם ביקשתם למחוק את החשבון, צרו איתנו קשר מיד.\n\n"
    "ליצירת קשר: {contact_url}\n\n"
    "{sign_off}"
)

EMAIL_CHANGED_SUBJECT = "מהמקור - כתובת המייל בחשבון שונתה"
EMAIL_CHANGED_BODY = (
    "{greeting}\n\n"
    "כתובת המייל בחשבון במהמקור שונתה ל-{new_email}.\n"
    "מעכשיו ההודעות מהאתר יישלחו לכתובת החדשה.\n\n"
    "אם אתם שיניתם אותה, אין צורך לעשות דבר.\n"
    "אם לא, צרו איתנו קשר מיד ונחזיר את החשבון.\n\n"
    "ליצירת קשר: {contact_url}\n\n"
    "{sign_off}"
)

SIGN_IN_CHANGED_SUBJECT = "מהמקור - הסיסמה בחשבון שונתה"
PASSKEYS_STILL_IN = (
    "עדיין אפשר להיכנס לחשבון בלי סיסמה ממכשירים שהוספתם. "
    "מספר המכשירים ברשימה: {passkeys}.\n"
    "לרשימת המכשירים ולהסרה: {settings_url}\n\n"
)
SIGN_IN_CHANGED_BODY = (
    "{greeting}\n\n"
    "הסיסמה בחשבון במהמקור שונתה עכשיו, "
    "וכל המכשירים האחרים שהיו מחוברים לחשבון נותקו.\n\n"
    "{still_in}"
    "אם אתם שיניתם אותה, אין צורך לעשות דבר.\n"
    "אם לא, כדאי לבחור סיסמה חדשה מיד ולספר לנו.\n\n"
    "לבחירת סיסמה חדשה: {forgot_url}\n"
    "ליצירת קשר: {contact_url}\n\n"
    "{sign_off}"
)
