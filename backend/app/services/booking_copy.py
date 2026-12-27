# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   booking_copy
Purpose:  The Hebrew of the emails a customer gets about a group buy she
          joined: joined, goal reached or lost, cancelled, final price, pickup,
          a freed place, a no-show.
Touches:  nothing.
Does NOT: hold a business's text. The sentences moved here word for word from
          group_buy_notifications.py, group_buy_goal_flap.py,
          group_buy_pickup_text.py and group_buy_no_show.py.
          DO NOT put a participant list, a phone or an email into a text
          (MEH-1651, the privacy contract in group_buy_notifications.py).
Related:  booking_copy_en.py (the English, under the same names),
          buyer_language.py, tests/test_english_group_buys.py
History:  MEH-4467 (creation)
"""

from app.services.notice_copy import DATED_DAYS
from app.services.prepay_copy import OFF_SITE_CONTACT

__all__ = ["DATED_DAYS", "OFF_SITE_CONTACT"]

GREETING = "שלום,"
_END = "בברכה,\nצוות מהמקור"

BUSINESS_PAGE = "לדף של {name}: {url}\n"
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
