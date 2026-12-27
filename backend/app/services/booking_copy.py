# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   booking_copy
Purpose:  The Hebrew of the emails a customer gets about a group buy she
          joined (joined, goal reached or lost, cancelled, final price, pickup,
          a freed place, a no-show) and about a surprise bag (reserved,
          reminder, cancelled, a no-show).
Touches:  nothing.
Does NOT: hold a business's text. The sentences moved here word for word from
          group_buy_notifications.py, group_buy_goal_flap.py,
          group_buy_pickup_text.py, group_buy_no_show.py, rescue_emails.py,
          rescue_no_show.py and prepay_copy.py.
          DO NOT put a participant list, a phone or an email into a text
          (MEH-1651, the privacy contract in group_buy_notifications.py).
Related:  booking_copy_en.py (the English, under the same names),
          buyer_language.py, tests/test_english_group_buys.py,
          tests/test_english_rescue_bags.py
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

GROUP_GOAL_SUBJECT = "מהמקור: הקבוצה «{title}» הגיעה ליעד"
GROUP_GOAL_BODY = (
    "שלום,\n\n"
    "הקבוצה שהצטרפתם אליה, «{title}», הגיעה ליעד.\n"
    "לתיאום ההזמנה צרו קשר עם {business}.\n\n"
    "{pickup}\nלפרטי ההזמנה בקבוצה: {group_url}\n"
    "{business_page}\n{seller}" + _END
)

GROUP_JOINED_SUBJECT = "מהמקור: ההצטרפות לקבוצה «{title}» נקלטה"
GROUP_JOINED_BODY = (
    "שלום,\n\n"
    "ההצטרפות לקבוצה «{title}» נקלטה. הכמות שנבחרה: {quantity}.\n"
    "עד עכשיו הצטרפו {joined} מתוך {goal} שצריך כדי שהקבוצה תצא לדרך.\n\n"
    "נעדכן במייל כשהקבוצה תגיע ליעד, או אם עד {day}, היא לא תגיע אליו.\n\n"
    "לצפייה בקבוצה: {group_url}\n\n{seller}" + _END
)

GROUP_CANCELLED_SUBJECT = "מהמקור: הקבוצה «{title}» בוטלה"
GROUP_CANCELLED_BODY = (
    "שלום,\n\n"
    "הקבוצה שהצטרפתם אליה, «{title}», בוטלה על ידי {business}.\n"
    "{next_step}\n\n{business_page}{other_groups}" + _END
)
GROUP_DELISTED_BODY = (
    "שלום,\n\n"
    "הקבוצה שהצטרפתם אליה, «{title}», בוטלה כי בית העסק {business} "
    "כבר לא מופיע במהמקור.\n"
    "{next_step}\n\n{other_groups}" + _END
)
GROUP_DELISTED_GO_ON = "אם סיכמתם משהו ישירות מול בית העסק, אפשר להמשיך מולו כרגיל."

GROUP_EXPIRED_SUBJECT = "מהמקור: הקבוצה «{title}» לא הגיעה ליעד"
GROUP_EXPIRED_BODY = (
    "שלום,\n\n"
    "הקבוצה שהצטרפתם אליה, «{title}» של {business}, לא הגיעה "
    "למספר המשתתפים הנדרש עד המועד האחרון, ולכן היא לא יוצאת לפועל.\n"
    "{refund}{other_groups}" + _END
)

GROUP_PRICE_SUBJECT = "מהמקור: המחיר הסופי בקבוצה «{title}»"
GROUP_PRICE_INSTEAD = " (במקום {price})"
GROUP_PRICE_BODY = (
    "שלום,\n\n"
    "ההצטרפות לקבוצה «{title}» של {business} נסגרה.\n"
    "המחיר הסופי ליחידה: {price}{instead}.\n\n"
    "לפרטי התשלום וההזמנה: {group_url}\n\n" + _END
)

GROUP_PLACE_SUBJECT = "מהמקור: התפנה מקום בקבוצת הרכישה «{title}»"
GROUP_PLACE_BODY = (
    "שלום,\n\n"
    "התפנה מקום בקבוצת הרכישה «{title}», שנרשמתם לרשימת ההמתנה שלה.\n"
    "המקום לא שמור: הוא הולך להצטרפות הראשונה.\n\n"
    "להצטרפות: {group_url}\n\n" + _END
)

GROUP_PICKUP_SUBJECT = "מהמקור: מועד האיסוף בקבוצה «{title}» עודכן"
GROUP_PICKUP_REMOVED = (
    "בית העסק הסיר את מועד האיסוף בקבוצת הרכישה «{title}». "
    "את מועד האיסוף מתאמים ישירות מול בית העסק.\n"
)
GROUP_PICKUP_SET = "בית העסק קבע מועד איסוף לקבוצת הרכישה «{title}».\n"
GROUP_PICKUP_MOVED = "בית העסק שינה את מועד האיסוף בקבוצת הרכישה «{title}».\n"
GROUP_PICKUP_BODY = "שלום,\n\n{news}{facts}\nלדף הקבוצה: {group_url}\n\n" + _END

GROUP_ALLERGENS_SUBJECT = "מהמקור: האלרגנים של «{title}» עודכנו"
GROUP_ALLERGENS_BODY = (
    "שלום,\n\n"
    "בית העסק עדכן את רשימת האלרגנים בקבוצת הרכישה «{title}» שהצטרפתם אליה.\n"
    "כדאי לבדוק אותה בדף הקבוצה לפני האיסוף.\n\n"
    "לדף הקבוצה: {group_url}\n\n" + _END
)

GROUP_REMINDER_SUBJECT = "מהמקור: תזכורת לאיסוף: «{title}»"
GROUP_REMINDER_BODY = (
    "שלום,\n\n"
    "תזכורת: מתקרב האיסוף של קבוצת הרכישה «{title}» של {business}.\n\n"
    "{pickup}לדף הקבוצה: {group_url}\n\n" + _END
)

GROUP_BELOW_SUBJECT = "מהמקור: הקבוצה «{title}» ירדה מתחת ליעד"
GROUP_BELOW_SOMEONE_LEFT = "מישהו עזב את הקבוצה «{title}» של {business}"
GROUP_BELOW_NUMBER_CHANGED = (
    "בית העסק {business} עדכן את מספר המצטרפים לקבוצה «{title}»"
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
    "בית העסק {business} סימן שההזמנה שלכם בקבוצת הרכישה «{title}» לא נאספה."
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
