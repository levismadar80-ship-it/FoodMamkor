# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   booking_copy
Purpose:  The Hebrew of the emails a customer gets about a group buy she
          joined (joined, goal reached or lost, cancelled, final price, pickup,
          a freed place, a no-show), about a surprise bag (reserved, reminder,
          cancelled, a no-show), about a sign-up for an event or a workshop, and
          about a delivery to a town she asked to be told of.
Touches:  nothing.
Does NOT: hold a business's text. The sentences moved here word for word from
          group_buy_notifications.py, group_buy_goal_flap.py,
          group_buy_pickup_text.py, group_buy_no_show.py, rescue_emails.py,
          rescue_no_show.py, prepay_copy.py, registration_emails.py,
          experience_interest.py, booking_cancellations.py and
          delivery_waitlist.py.
          DO NOT put a participant list, a phone or an email into a text
          (MEH-1651, the privacy contract in group_buy_notifications.py).
Related:  booking_copy_en.py (the English, under the same names),
          buyer_language.py, tests/test_english_group_buys.py,
          tests/test_english_rescue_bags.py, tests/test_english_signups.py
History:  MEH-4467 (creation)
"""

from app.services.notice_copy import DATED_DAYS
from app.services.prepay_copy import OFF_SITE_CONTACT

__all__ = ["DATED_DAYS", "OFF_SITE_CONTACT"]

GREETING = "שלום,"
TEAM = "צוות מהמקור"
_END = f"בברכה,\n{TEAM}"

PAGE_OF = "לדף של {name}: {url}"
BUSINESS_PAGE = PAGE_OF + "\n"
OTHER_GROUPS = "לקבוצות רכישה פתוחות: {url}\n\n"
ASK_BUSINESS = "לשאלות צרו קשר עם {business}."

# The pickup lines, the same card in every email that has them.
PICKUP_TIME = "מועד איסוף: {window}\n"
PICKUP_NOTE = "הוראות איסוף: {note}\n"
DELIVERY_NOTE = "משלוח: {note}\n"
WHERE = "איפה: {place}\n"

GROUP_GOAL_SUBJECT = 'מהמקור: הקבוצה "{title}" הגיעה ליעד'
GROUP_GOAL_BODY = (
    "שלום,\n\n"
    'הקבוצה שהצטרפתם אליה, "{title}", הגיעה ליעד.\n'
    "{price}"
    "לתיאום ההזמנה צרו קשר עם {business}.\n\n"
    "{pickup}\nלפרטי ההזמנה בקבוצה: {group_url}\n"
    "{business_page}\n{seller}" + _END
)

GROUP_UNIT_PRICE = "המחיר ליחידה: {price}.\n"
GROUP_UNIT_PRICE_NOW = (
    "המחיר ליחידה כרגע: {price}. המחיר הסופי ייקבע כשההצטרפות תיסגר.\n"
)

GROUP_JOINED_SUBJECT = 'מהמקור: ההצטרפות לקבוצה "{title}" נקלטה'
GROUP_JOINED_BODY = (
    "שלום,\n\n"
    'ההצטרפות לקבוצה "{title}" נקלטה. הכמות שנבחרה: {quantity}.\n'
    "עד עכשיו הצטרפו {joined} מתוך {goal} שצריך כדי שהקבוצה תצא לדרך.\n\n"
    "נעדכן במייל כשהקבוצה תגיע ליעד, או אם עד {day}, היא לא תגיע אליו.\n\n"
    "לצפייה בקבוצה: {group_url}\n\n{seller}" + _END
)

GROUP_CANCELLED_SUBJECT = 'מהמקור: הקבוצה "{title}" בוטלה'
GROUP_CANCELLED_BODY = (
    "שלום,\n\n"
    'הקבוצה שהצטרפתם אליה, "{title}", בוטלה על ידי {business}.\n'
    "{next_step}\n\n{business_page}{other_groups}" + _END
)
GROUP_DELISTED_BODY = (
    "שלום,\n\n"
    'הקבוצה שהצטרפתם אליה, "{title}", בוטלה כי בית העסק {business} '
    "כבר לא מופיע במהמקור.\n"
    "{next_step}\n\n{other_groups}" + _END
)
DELISTED_GO_ON = "אם סיכמתם משהו ישירות מול בית העסק, אפשר להמשיך מולו כרגיל."

GROUP_EXPIRED_SUBJECT = 'מהמקור: הקבוצה "{title}" לא הגיעה ליעד'
GROUP_EXPIRED_BODY = (
    "שלום,\n\n"
    'הקבוצה שהצטרפתם אליה, "{title}" של {business}, לא הגיעה '
    "למספר המשתתפים הנדרש עד המועד האחרון, ולכן היא לא יוצאת לפועל.\n"
    "{refund}{other_groups}" + _END
)

GROUP_PRICE_SUBJECT = 'מהמקור: המחיר הסופי בקבוצה "{title}"'
GROUP_PRICE_INSTEAD = " (במקום {price})"
GROUP_PRICE_BODY = (
    "שלום,\n\n"
    'ההצטרפות לקבוצה "{title}" של {business} נסגרה.\n'
    "המחיר הסופי ליחידה: {price}{instead}.\n\n"
    "לפרטי התשלום וההזמנה: {group_url}\n\n" + _END
)

GROUP_PLACE_SUBJECT = 'מהמקור: התפנה מקום בקבוצת הרכישה "{title}"'
GROUP_PLACE_BODY = (
    "שלום,\n\n"
    'התפנה מקום בקבוצת הרכישה "{title}", שנרשמתם לרשימת ההמתנה שלה.\n'
    "המקום לא שמור: הוא הולך להצטרפות הראשונה.\n\n"
    "להצטרפות: {group_url}\n\n" + _END
)

GROUP_LIST_CLOSED_SUBJECT = 'מהמקור: רשימת ההמתנה לקבוצה "{title}" נסגרה'
GROUP_LIST_CLOSED_OFF = (
    'הקבוצה "{title}" של {business} לא יוצאת לפועל, ולכן רשימת ההמתנה שלה נסגרה.\n\n'
)
GROUP_LIST_CLOSED_FULL = (
    'ההצטרפות לקבוצה "{title}" של {business} נסגרה, ולכן גם רשימת ההמתנה שלה נסגרה.\n\n'
)
GROUP_LIST_CLOSED_BODY = "שלום,\n\n{why}{other_groups}" + _END

GROUP_LEFT_SUBJECT = 'מהמקור: יצאתם מהקבוצה "{title}"'
GROUP_LEFT_BODY = 'שלום,\n\nיצאתם מהקבוצה "{title}" של {business}.\n{refund}' + _END

GROUP_PICKUP_SUBJECT = 'מהמקור: מועד האיסוף בקבוצה "{title}" עודכן'
GROUP_PICKUP_REMOVED = (
    'בית העסק הסיר את מועד האיסוף בקבוצת הרכישה "{title}". '
    "את מועד האיסוף מתאמים ישירות מול בית העסק.\n"
)
GROUP_PICKUP_SET = 'בית העסק קבע מועד איסוף לקבוצת הרכישה "{title}".\n'
GROUP_PICKUP_MOVED = 'בית העסק שינה את מועד האיסוף בקבוצת הרכישה "{title}".\n'
# Only for a time that moved.
GROUP_PICKUP_IF_NOT = "אם המועד החדש לא מתאים לכם, פנו ישירות לבית העסק.\n"
GROUP_PICKUP_BODY = "שלום,\n\n{news}{facts}{if_not}\nלדף הקבוצה: {group_url}\n\n" + _END

GROUP_ALLERGENS_SUBJECT = 'מהמקור: האלרגנים של "{title}" עודכנו'
GROUP_ALLERGENS_BODY = (
    "שלום,\n\n"
    'בית העסק עדכן את רשימת האלרגנים בקבוצת הרכישה "{title}" שהצטרפתם אליה.\n'
    "כדאי לבדוק אותה בדף הקבוצה לפני האיסוף.\n\n"
    "לדף הקבוצה: {group_url}\n\n" + _END
)

GROUP_REMINDER_SUBJECT = 'מהמקור: תזכורת לאיסוף: "{title}"'
GROUP_REMINDER_BODY = (
    "שלום,\n\n"
    'תזכורת: מתקרב האיסוף של קבוצת הרכישה "{title}" של {business}.\n\n'
    "{order}{pickup}לדף הקבוצה: {group_url}\n\n" + _END
)
GROUP_YOUR_ORDER = "ההזמנה שלכם: {order}.\n"
GROUP_ONE_UNIT = "יחידה אחת"
GROUP_UNITS = "{count} יחידות"

GROUP_BELOW_SUBJECT = 'מהמקור: הקבוצה "{title}" ירדה מתחת ליעד'
GROUP_BELOW_SOMEONE_LEFT = 'מישהו עזב את הקבוצה "{title}" של {business}'
GROUP_BELOW_NUMBER_CHANGED = (
    'בית העסק {business} עדכן את מספר המצטרפים לקבוצה "{title}"'
)
GROUP_BELOW_BODY = (
    "שלום,\n\n"
    "{what}, ועכשיו חסרים "
    "בה מצטרפים. המחיר הקבוצתי ייפתח שוב כשהקבוצה תחזור ליעד, "
    "ונעדכן אתכם כשזה יקרה.\n\n"
    "ההצטרפות שלכם נשארת בתוקף.\n\nלדף הקבוצה: {group_url}\n\n" + _END
)

GROUP_NO_SHOW_SUBJECT = "ההזמנה מ{business} לא נאספה"
GROUP_NO_SHOW_MARKED = (
    'בית העסק {business} סימן שההזמנה שלכם בקבוצת הרכישה "{title}" לא נאספה.'
)
GROUP_NO_SHOW_BLOCKED = (
    "זו אי-ההגעה השנייה ב-30 הימים האחרונים, ולכן כרגע אי אפשר להצטרף "
    "לקבוצות רכישה חדשות."
)
GROUP_NO_SHOW_AGAIN = "אפשר יהיה להצטרף שוב מ{day}."
# MEH-4337: states the rule, does not invite a cancel.
GROUP_NO_SHOW_RULE = (
    "שתי אי-הגעות בתוך 30 יום חוסמות הצטרפות לקבוצות רכישה חדשות. "
    "ביטול ההצטרפות עד המועד האחרון של הקבוצה לא נחשב אי-הגעה."
)
# One sentence, its middle a link in the HTML part.
MISTAKE = ("אם זו טעות, ", "כתבו לנו", " ונבדוק")

# --- a surprise bag -----------------------------------------------------------
# The day of a pickup, inside a sentence.
TODAY = "היום"
TOMORROW = "מחר"
AT_HOUR = "{day} ב-{time}"

BAG_RESERVED_SUBJECT = "שמרנו לכם סל ב{business}"
BAG_TODAY_SUBJECT = "היום אוספים את הסל ב{business}"
BAG_TOMORROW_SUBJECT = "מחר אוספים את הסל ב{business}"
BAG_CODE = "הקוד שלכם:"
BAG_SAY_AND_PAY = "אומרים אותו באיסוף ומשלמים {price}."
BAG_PICKUP = "איסוף {day} {start}–{end}"
BAG_QUANTITY = "כמות: {count}"  # from two on
# MEH-4337: the email states until when a booking can be cancelled; it does
# not invite it («לא תוכלו להגיע? אפשר לבטל»).
BAG_CANCEL_UNTIL = "אפשר לבטל בחינם עד {at}."
BAG_CANCEL_LINK = "ביטול השריון"

# Paid ahead through the business's own link: the bag page's lines
# (messages/he.json «prepay»), so the email and the page say the same.
BAG_ASK_ADVANCE = "בית העסק מבקש לשלם מראש {price}."
BAG_ASK_DEPOSIT = "הסל עולה {price}. בית העסק מבקש מקדמה."
BAG_PAY_BUTTON = "לתשלום"
BAG_PAY_VIA = (
    "התשלום עובר ישירות לבית העסק, דרך {host}. "
    "בהערה לתשלום כתבו את הקוד {code}, כדי שבית העסק ידע של מי התשלום."
)
BAG_AT_PICKUP_ADVANCE = "באיסוף אומרים את הקוד ומקבלים את הסל."
BAG_AT_PICKUP_DEPOSIT = "באיסוף אומרים את הקוד ומשלמים את היתרה."
# The bag page's «paid_confirmed», «paid_deposit_confirmed» and «pay_rest».
BAG_PAID = "בית העסק אישר שהתשלום התקבל, ובאיסוף רק אומרים את הקוד."
BAG_DEPOSIT_PAID = (
    "בית העסק אישר שהמקדמה התקבלה. הסל עולה {price}. "
    "באיסוף אומרים את הקוד ומשלמים את היתרה."
)
BAG_MAYBE_PAID = (
    "באיסוף אומרים את הקוד. הסל עולה {price}. אם כבר שילמתם, משלמים רק מה שנשאר."
)

BAG_YOU_CANCELLED_SUBJECT = "השריון ב{business} בוטל"
BAG_YOU_CANCELLED = (
    "ביטלנו את השריון שלכם לסל ב{business}. הקוד כבר לא בתוקף ואין צורך להגיע."
)
BAG_YOU_CANCELLED_THANKS = "תודה שביטלתם בזמן, ככה הסל יגיע למישהו אחר."

BAG_CANCELLED_SUBJECT = "הסל ב{business} בוטל"
BAG_CANCELLED_TODAY = (
    "בית העסק {business} ביטל את סל ההפתעה של היום, ולכן גם השריון שלכם בוטל."
)
BAG_CANCELLED_TOMORROW = (
    "בית העסק {business} ביטל את סל ההפתעה של מחר, ולכן גם השריון שלכם בוטל."
)
BAG_DELISTED = "בית העסק {business} כבר לא מופיע במהמקור, ולכן השריון שלכם לסל בוטל."
BAG_NOTHING_TO_PAY = "אין צורך להגיע ואין מה לשלם."
BAG_NO_NEED_TO_COME = "אין צורך להגיע."
BAG_SORRY = "מצטערים. אולי יש סל אחר באזור:"
BAG_OTHERS = "לסלים של היום"

BAG_NO_SHOW_SUBJECT = "הסל ב{business} לא נאסף"
BAG_NO_SHOW_MARKED = (
    "בית העסק {business} סימן שהסל ששריינתם ל{day} לא נאסף בזמן האיסוף."
)
BAG_NO_SHOW_BLOCKED = (
    "זו אי-ההגעה השנייה ב-30 הימים האחרונים, ולכן כרגע אי אפשר לשריין סלים חדשים."
)
BAG_NO_SHOW_PAST = "שתי אי-הגעות בתוך 30 יום חוסמות שריון של סלים חדשים."
# MEH-4337: states the rule, does not invite a cancel.
BAG_NO_SHOW_RULE = (
    "שתי אי-הגעות בתוך 30 יום חוסמות שריון של סלים חדשים. "
    "ביטול עד השעה שכתובה במייל השריון לא נחשב אי-הגעה."
)
BAG_NO_SHOW_AGAIN = "אפשר יהיה לשריין שוב מ{day}."

# --- a sign-up for an event or a workshop -------------------------------------
# MEH-2763, MEH-3227, MEH-3312, MEH-3314, MEH-4019: approved word for word by
# Sapir (6/11, 14/11 and 29/11/2026). Gender-neutral (ADR-037).
WHEN = "מתי"
PLACE = "איפה"
HOST = "בית העסק"
# The words the cancel page uses (he.json registration.cancel.back_*).
TO_EVENT = "לדף האירוע"
TO_WORKSHOP = "לדף הסדנה"
TO_COURSE = "לדף הקורס"
MORE_EVENTS = "לאירועים נוספים"
MORE_WORKSHOPS = "לסדנאות נוספות"
SIGN_UP = "להרשמה"
# MEH-4337 (Sapir 06/12): a sign-up email does not invite a cancel. The link
# stays (the page behind it only cancels), as a quiet line at the end.
SIGNUP_CANCEL = "ביטול ההרשמה"
WAITLIST_LEAVE = "יציאה מרשימת ההמתנה"
# A workshop with no one date (messages/he.json experiences.detail.recurring).
RECURRING = "מתקיימת באופן קבוע"
RECURRING_ON = "מתקיימת באופן קבוע: {schedule}"
# {day} inside a sentence; left out for an item with no day to name.
SIGNUP_ON_DAY = " ב{day}"
SIGNUP_PLANNED_FOR = " שתוכנן ל{day}"
SIGNUP_INSTEAD = "{new} (במקום {old})"

SIGNUP_RECEIVED_SUBJECT = 'ההרשמה ל"{title}" נקלטה'

SIGNUP_CANCELLED_SUBJECT = 'ההרשמה ל"{title}" בוטלה'
SIGNUP_DELISTED = (
    'בית העסק {host} כבר לא מופיע במהמקור, ולכן ההרשמה שלכם ל"{title}"{on_day} בוטלה.'
)
WORKSHOP_TAKEN_DOWN = (
    'הסדנה "{title}"{on_day} כבר לא מופיעה במהמקור, ולכן ההרשמה שלכם בוטלה.'
)
ITEM_CANCELLED_SUBJECT = '"{title}" בוטל'
ITEM_CANCELLED = (
    '{host} ביטלו את "{title}"{planned_for}, ולכן ההרשמה שלכם בוטלה. אין צורך להגיע.'
)
ASK_HOST = "לשאלות אפשר לפנות ישירות ל{host}."

ITEM_MOVED_SUBJECT = 'המועד של "{title}" השתנה'
ITEM_MOVED = "{host} שינו את המועד."
ITEM_MOVED_WHEN = "המועד החדש"
SIGNUP_STANDS = "ההרשמה שלכם נשארת בתוקף."

COURSE_CHANGED_SUBJECT = 'המפגשים של "{title}" השתנו'
COURSE_CHANGED = "{host} עדכנו את הקורס. אלה המפגשים עכשיו:"
COURSE_MEETING = "מפגש {number}: {when}"
COURSE_NEW_MEETING = "{when} (מפגש חדש)"
COURSE_DROPPED_ONE = "מפגש שבוטל"
COURSE_DROPPED_MANY = "מפגשים שבוטלו"
COURSE_SIGNUP_STANDS = "ההרשמה שלכם לקורס נשארת בתוקף."

ITEM_TOMORROW_SUBJECT = 'תזכורת: "{title}" מחר'
ITEM_TOMORROW = 'מחכים לכם מחר ב"{title}".'

# MEH-4467: the evening after. Approved by Sapir 29/12/2026.
HOW_WAS_IT_SUBJECT = 'איך היה ב"{title}"?'
HOW_WAS_IT = 'הייתם רשומים ל"{title}" של {host}.'
REVIEW_HELPS = "ביקורת קצרה עוזרת לאחרים לבחור, ולבית העסק לדעת מה אהבתם."
WRITE_REVIEW = "לכתיבת ביקורת"

SIGNUP_VALID_SUBJECT = 'ההרשמה שלכם ל"{title}" בתוקף'
SIGNUPS_MOVED_AWAY = 'ההרשמות ל"{title}" אצל {host} כבר לא נעשות דרך מהמקור.'
SIGNUP_VALID = "ההרשמה שלכם נשארת בתוקף, ובית העסק רואה אותה ברשימת הנרשמים."

WAITLIST_CLOSED_SUBJECT = 'רשימת ההמתנה ל"{title}" נסגרה'
WAITLIST_CLOSED = (
    'ההרשמה ל"{title}" כבר לא נעשית דרך מהמקור, ולכן לא נוכל לעדכן אתכם אם יתפנה מקום. '
    "אפשר לשאול ישירות את בית העסק."
)

SIGNUP_CANCELLED_SUBJECT = 'ההרשמה ל"{title}" בוטלה'
SIGNUP_CANCELLED = 'בוטלה ההרשמה שלכם ל"{title}"{on_day}. אין צורך להגיע.'

ITEM_DETAILS_SUBJECT = 'הפרטים של "{title}" השתנו'
ITEM_DETAILS_CHANGED = '{host} עדכנו את הפרטים של "{title}":'
SIGNUP_STANDS_OR_CANCEL = (
    "ההרשמה שלכם נשארת בתוקף. אם זה כבר לא מתאים, אפשר לבטל אותה כאן למטה."
)
PRICE = "מחיר"
HOUR = "שעה"
# A sign-up can be for several people.
PRICE_EACH = "מחיר לאדם"
PAY_THE_HOST = "התשלום ישירות לבית העסק."
FREE = "ללא תשלום"
BY_ARRANGEMENT = "בתיאום מראש מול בית העסק"
REGULAR_MEETING = "מפגש קבוע"

WAITLIST_JOINED_SUBJECT = 'נכנסתם לרשימת ההמתנה ל"{title}"'
WAITLIST_JOINED = (
    "כרגע אין מקומות. אם יתפנה מקום, נשלח מייל לראשונים ברשימה עם קישור להרשמה."
)

# The same address signs up again: what stands, and how to change it.
REPEAT_SUBJECT = 'אתם כבר רשומים ל"{title}"'
REPEAT_WAITING_SUBJECT = 'אתם כבר ברשימת ההמתנה ל"{title}"'
REPEAT_KEPT = (
    "התקבלה בקשה נוספת להירשם עם כתובת המייל הזאת. ההרשמה הקודמת בתוקף ולא השתנתה."
)
REPEAT_NOTED = (
    "התקבלה בקשה נוספת להירשם עם כתובת המייל הזאת. "
    "ההרשמה הקודמת בתוקף, וההערה שכתבתם נוספה אליה."
)
HOW_MANY_PEOPLE = "כמה אנשים"
REPEAT_CHANGE = (
    "כדי לשנות את מספר האנשים, שלחו שוב את טופס ההרשמה עם אותו מייל ואותו טלפון."
)
REPEAT_WAITING_CHANGE = (
    "כדי לשנות את מספר האנשים, שלחו שוב את טופס ההרשמה עם אותו מייל ואותו טלפון. "
    "המקום שלכם בתור נשמר."
)

# A place is free, and somebody signed up with her address from another phone.
LINK_SUBJECT = 'נשאר צעד אחד להרשמה ל"{title}"'
LINK_WHY = (
    "קיבלנו בקשה להירשם עם כתובת המייל הזאת. אתם ברשימת ההמתנה, ועכשיו יש מקום. "
    "כדי להירשם, פתחו את הקישור האישי שלכם ומלאו את הטופס."
)
LINK_NOT_YOU = "לא ביקשתם להירשם? אין צורך לעשות דבר, ושום דבר לא השתנה."

PLACE_FREED_SUBJECT = 'התפנה מקום ב"{title}"'
PLACE_FREED = "המקום אצל {host}."
PLACE_FREED_NOT_HELD = "המקום פתוח לכל מי שנכנס לדף, ולכן כדאי להירשם בהקדם."

DATE_OPENED_SUBJECT = 'נפתח מועד ל"{title}"'
DATE_OPENED = 'בית העסק {host} פתח מועד ל"{title}": {when}.'
DATE_OPENED_NO_MORE = "לא רוצים עוד עדכונים על החוויה הזו?"
STOP_UPDATES = "להסרה מהעדכונים"

# --- «תודיעו לי כשתגיעו ל{עיר}» ------------------------------------------------
# MEH-2618, MEH-2673: approved by Sapir 30/10 and 05/11/2026.
ABOUT_MEHAMAKOR = "מהמקור: אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק."
DELIVERY_OPENED_SUBJECT = "המשלוחים של {business} מגיעים עכשיו גם ל{city}"
DELIVERY_OPENED = (
    "ביקשתם שנעדכן כשהמשלוחים של {business} יגיעו ל{city}, וזה קרה. עכשיו אפשר להזמין."
)
ORDER_FROM = "להזמנה מ{business}"
ORDER = "להזמנה"
HOST_POINT_SUBJECT = "נדרש אישור: נקודת מסירה של {business} ב{city}"
HOST_POINT_BODY = (
    "שלום,\n\n"
    "קיבלנו בקשה לארח נקודת מסירה של {business} ב{city}. "
    "אם זה אתם, אשרו בלחיצה, והמייל שלכם יועבר ל{business} "
    "כדי לתאם איתכם. אם לא ביקשתם, אפשר להתעלם מהמייל הזה.\n\n"
    "מאשרים, אפשר להעביר: {url}\n\n" + ABOUT_MEHAMAKOR
)

# --- a change to a pickup she is waiting for (MEH-4467) ---------------------
PICKUP_UPDATED_SUBJECT = "עדכון על {what}"
THING_AT = "{thing} ב{business}"
BAG_YOURS = "הסל ששריינתם"
ORDER_YOURS = "ההזמנה שלכם"
GROUP_NAMED = 'קבוצת הרכישה "{title}"'
AND = " ו"
AND_OF = " ושל "
PICKUP_PLACE_MOVED = "מקום האיסוף של {things} ב{business} השתנה. {news} אם המקום לא מתאים לכם, דברו עם בית העסק."
NEW_PLACE = "המקום החדש: {place}."
NEW_PLACE_ASK = "את הכתובת המעודכנת מקבלים מבית העסק."
TO_DETAILS = "לפרטים"
TO_MY_ORDERS = "להזמנות שלי"
BAG_ALLERGENS = (
    "{business} עדכנו את רשימת האלרגנים של הסל ששריינתם. כדאי לבדוק אותה לפני האיסוף."
)
GROUP_UPDATED = 'בית העסק עדכן את קבוצת הרכישה "{title}". {news}'
GROUP_ALLERGENS_ALSO = "רשימת האלרגנים השתנתה, וכדאי לבדוק אותה לפני האיסוף. "
GROUP_NEW_PLACE = "מקום האיסוף החדש: {place}."
TO_GROUP = "לדף הקבוצה"
