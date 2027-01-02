# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   booking_copy_en
Purpose:  The English twin of booking_copy, under the same names, for a customer
          who last used the English site (users.locale), or signed up on it with no
          account (buyer_locale).
Touches:  nothing.
Does NOT: hold a business's text: that stays in Hebrew.
          DO NOT add a sentence the Hebrew email does not say.
          DO NOT put a participant list, a phone or an email into a text
          (MEH-1651, the privacy contract in group_buy_notifications.py).
Related:  booking_copy.py, app/data/site_languages.py,
          tests/test_english_group_buys.py
History:  MEH-4467 (creation)
"""

from app.market import MARKET
from app.services.notice_copy_en import DATED_DAYS

__all__ = ["DATED_DAYS"]

OFF_SITE_CONTACT = f"Can't reach them? Write to us: contact@{MARKET.site_domain}"

GREETING = "Hello,"
TEAM = "The Mehamakor team"
_END = TEAM

PAGE_OF = "{name}'s page: {url}"
BUSINESS_PAGE = PAGE_OF + "\n"
OTHER_GROUPS = "Open group buys: {url}\n\n"
ASK_BUSINESS = "Questions? Contact {business}."

PICKUP_TIME = "Pickup time: {window}\n"
PICKUP_NOTE = "Pickup details: {note}\n"
DELIVERY_NOTE = "Delivery: {note}\n"
WHERE = "Where: {place}\n"

GROUP_GOAL_SUBJECT = "The group buy “{title}” reached its goal"
GROUP_GOAL_BODY = (
    "Hello,\n\n"
    "The group buy you joined, “{title}”, reached its goal.\n"
    "{price}"
    "To arrange your order, contact {business}.\n\n"
    "{pickup}\nYour order in the group: {group_url}\n"
    "{business_page}\n{seller}" + _END
)

GROUP_UNIT_PRICE = "Price per unit: {price}.\n"
GROUP_UNIT_PRICE_NOW = (
    "Price per unit right now: {price}. The final price is set when joining closes.\n"
)

GROUP_JOINED_SUBJECT = "You joined the group buy “{title}”"
GROUP_JOINED_BODY = (
    "Hello,\n\n"
    "You joined the group buy “{title}”. Quantity you chose: {quantity}.\n"
    "Joined so far: {joined}. The group needs {goal} people to go ahead.\n\n"
    "We'll email you when the group reaches its goal, or if it hasn't by {day}.\n\n"
    "See the group: {group_url}\n\n{seller}" + _END
)

GROUP_CANCELLED_SUBJECT = "The group buy “{title}” was cancelled"
GROUP_CANCELLED_BODY = (
    "Hello,\n\n"
    "The group buy you joined, “{title}”, was cancelled by {business}.\n"
    "{next_step}\n\n{business_page}{other_groups}" + _END
)
GROUP_DELISTED_BODY = (
    "Hello,\n\n"
    "The group buy you joined, “{title}”, was cancelled because the business "
    "{business} is no longer listed on Mehamakor.\n"
    "{next_step}\n\n{other_groups}" + _END
)
DELISTED_GO_ON = (
    "If you arranged something directly with the business, you can go on with it "
    "as usual."
)

GROUP_EXPIRED_SUBJECT = "The group buy “{title}” didn't reach its goal"
GROUP_EXPIRED_BODY = (
    "Hello,\n\n"
    "The group buy you joined, “{title}” from {business}, didn't reach the number "
    "of people it needed by the deadline, so it is not going ahead.\n"
    "{refund}{other_groups}" + _END
)

GROUP_PRICE_SUBJECT = "The final price in the group buy “{title}”"
GROUP_PRICE_INSTEAD = " (instead of {price})"
GROUP_PRICE_BODY = (
    "Hello,\n\n"
    "The group buy “{title}” from {business} is now closed to new people.\n"
    "The final price per unit: {price}{instead}.\n\n"
    "Payment and order details: {group_url}\n\n" + _END
)

GROUP_PLACE_SUBJECT = "A place opened up in the group buy “{title}”"
GROUP_PLACE_BODY = (
    "Hello,\n\n"
    "A place opened up in the group buy “{title}”. You are on its waiting list.\n"
    "The place isn't reserved: it goes to the first person to join.\n\n"
    "Join the group: {group_url}\n\n" + _END
)

GROUP_LIST_CLOSED_SUBJECT = "The waiting list for the group buy “{title}” is closed"
GROUP_LIST_CLOSED_OFF = (
    "The group buy “{title}” from {business} is not going ahead, "
    "so its waiting list is closed.\n\n"
)
GROUP_LIST_CLOSED_FULL = (
    "Joining the group buy “{title}” from {business} has closed, "
    "so its waiting list is closed too.\n\n"
)
GROUP_LIST_CLOSED_BODY = "Hello,\n\n{why}{other_groups}" + _END

GROUP_LEFT_SUBJECT = "You left the group buy “{title}”"
GROUP_LEFT_BODY = (
    "Hello,\n\nYou left the group buy “{title}” from {business}.\n{refund}" + _END
)

GROUP_PICKUP_SUBJECT = "The pickup time in the group buy “{title}” was updated"
GROUP_PICKUP_REMOVED = (
    "The business removed the pickup time of the group buy “{title}”. "
    "Arrange the pickup time directly with the business.\n"
)
GROUP_PICKUP_SET = "The business set a pickup time for the group buy “{title}”.\n"
GROUP_PICKUP_MOVED = (
    "The business changed the pickup time of the group buy “{title}”.\n"
)
GROUP_PICKUP_IF_NOT = (
    "If the new time doesn't suit you, contact the business directly.\n"
)
GROUP_PICKUP_BODY = (
    "Hello,\n\n{news}{facts}{if_not}\nThe group's page: {group_url}\n\n" + _END
)

GROUP_ALLERGENS_SUBJECT = "The allergens of “{title}” were updated"
GROUP_ALLERGENS_BODY = (
    "Hello,\n\n"
    "The business updated the allergen list of the group buy you joined, “{title}”.\n"
    "Please check it on the group's page before the pickup.\n\n"
    "The group's page: {group_url}\n\n" + _END
)

GROUP_REMINDER_SUBJECT = "Pickup reminder: “{title}”"
GROUP_REMINDER_BODY = (
    "Hello,\n\n"
    "A reminder: the pickup of the group buy “{title}” from {business} is coming up.\n\n"
    "{order}{pickup}The group's page: {group_url}\n\n" + _END
)
GROUP_YOUR_ORDER = "Your order: {order}.\n"
GROUP_ONE_UNIT = "1 unit"
GROUP_UNITS = "{count} units"

GROUP_BELOW_SUBJECT = "The group buy “{title}” dropped below its goal"
GROUP_BELOW_SOMEONE_LEFT = "Someone left the group buy “{title}” from {business}"
GROUP_BELOW_NUMBER_CHANGED = (
    "The business {business} updated the number of people in the group buy “{title}”"
)
GROUP_BELOW_BODY = (
    "Hello,\n\n"
    "{what}, and now it is short of people. The group price will open again when "
    "the group is back at its goal, and we'll let you know when that happens.\n\n"
    "You are still in the group.\n\nThe group's page: {group_url}\n\n" + _END
)

GROUP_NO_SHOW_SUBJECT = "Your order from {business} wasn't picked up"
GROUP_NO_SHOW_MARKED = (
    "The business {business} marked your order in the group buy “{title}” as not "
    "picked up."
)
GROUP_NO_SHOW_BLOCKED = (
    "This is the second no-show in the last 30 days, so right now you can't join "
    "new group buys."
)
GROUP_NO_SHOW_AGAIN = "You can join again from {day}."
GROUP_NO_SHOW_RULE = (
    "Two no-shows within 30 days block you from joining new group buys. "
    "Leaving a group before its deadline doesn't count as a no-show."
)
MISTAKE = ("If this is a mistake, ", "write to us", " and we'll check")

# --- a surprise bag -----------------------------------------------------------
TODAY = "today"
TOMORROW = "tomorrow"
AT_HOUR = "{day} at {time}"

BAG_RESERVED_SUBJECT = "Your bag from {business} is reserved"
BAG_TODAY_SUBJECT = "Pick up your bag from {business} today"
BAG_TOMORROW_SUBJECT = "Pick up your bag from {business} tomorrow"
BAG_CODE = "Your code:"
BAG_SAY_AND_PAY = "Say it at pickup and pay {price}."
BAG_PICKUP = "Pickup {day} {start}–{end}"
BAG_QUANTITY = "Quantity: {count}"  # from two on
BAG_CANCEL_UNTIL = "Free cancellation until {at}."
BAG_CANCEL_LINK = "Cancel the reservation"

BAG_ASK_ADVANCE = "The business asks you to pay {price} in advance."
BAG_ASK_DEPOSIT = "The bag costs {price}. The business asks for a deposit."
BAG_PAY_BUTTON = "Pay"
BAG_PAY_VIA = (
    "Payment goes straight to the business, via {host}. "
    "In the payment note, write the code {code} so the business knows who paid."
)
BAG_AT_PICKUP_ADVANCE = "At pickup, say the code and take your bag."
BAG_AT_PICKUP_DEPOSIT = "At pickup, say the code and pay the rest."
BAG_PAID = (
    "The business confirmed your payment arrived, so at pickup you only say the code."
)
BAG_DEPOSIT_PAID = (
    "The business confirmed your deposit arrived. The bag costs {price}. "
    "At pickup, say the code and pay the rest."
)
BAG_MAYBE_PAID = (
    "At pickup, say the code. The bag costs {price}. "
    "If you already paid, pay only what is left."
)

BAG_YOU_CANCELLED_SUBJECT = "Your reservation at {business} is cancelled"
BAG_YOU_CANCELLED = (
    "Your bag reservation at {business} is cancelled. The code is no longer valid "
    "and there is no need to come."
)
BAG_YOU_CANCELLED_THANKS = (
    "Thank you for cancelling in time, so the bag can go to someone else."
)

BAG_CANCELLED_SUBJECT = "The bag from {business} is cancelled"
BAG_CANCELLED_TODAY = (
    "The business {business} cancelled today's surprise bag, so your reservation "
    "was cancelled too."
)
BAG_CANCELLED_TOMORROW = (
    "The business {business} cancelled tomorrow's surprise bag, so your reservation "
    "was cancelled too."
)
BAG_DELISTED = (
    "The business {business} is no longer listed on Mehamakor, so your bag "
    "reservation was cancelled."
)
BAG_NOTHING_TO_PAY = "There is no need to come and nothing to pay."
BAG_NO_NEED_TO_COME = "There is no need to come."
BAG_SORRY = "We're sorry. There may be another bag near you:"
BAG_OTHERS = "Today's bags"

BAG_NO_SHOW_SUBJECT = "Your bag from {business} wasn't picked up"
BAG_NO_SHOW_MARKED = (
    "The business {business} marked the bag you reserved for {day}, as not picked up "
    "during pickup hours."
)
BAG_NO_SHOW_BLOCKED = (
    "This is the second no-show in the last 30 days, so right now you can't reserve "
    "new bags."
)
BAG_NO_SHOW_PAST = "Two no-shows within 30 days block you from reserving new bags."
BAG_NO_SHOW_RULE = (
    "Two no-shows within 30 days block you from reserving new bags. "
    "Cancelling by the time shown in the reservation email doesn't count as a no-show."
)
BAG_NO_SHOW_AGAIN = "You can reserve again from {day}."

# --- a sign-up for an event or a workshop -------------------------------------
WHEN = "When"
PLACE = "Where"
HOST = "Host"
TO_EVENT = "To the event page"
TO_WORKSHOP = "To the workshop page"
TO_COURSE = "To the course page"
MORE_EVENTS = "More events"
MORE_WORKSHOPS = "More workshops"
SIGN_UP = "Sign up"
SIGNUP_CANCEL = "Cancel sign-up"
WAITLIST_LEAVE = "Leave the waitlist"
RECURRING = "Recurring"
RECURRING_ON = "Recurring: {schedule}"
SIGNUP_ON_DAY = " on {day},"
SIGNUP_PLANNED_FOR = ", planned for {day}"
SIGNUP_INSTEAD = "{new} (instead of {old})"

SIGNUP_RECEIVED_SUBJECT = "You're signed up for “{title}”"

SIGNUP_CANCELLED_SUBJECT = "Your sign-up for “{title}” was cancelled"
SIGNUP_DELISTED = (
    "The business {host} is no longer listed on Mehamakor, so your sign-up for "
    "“{title}”{on_day} was cancelled."
)
WORKSHOP_TAKEN_DOWN = (
    "The workshop “{title}”{on_day} is no longer listed on Mehamakor, so your "
    "sign-up was cancelled."
)
ITEM_CANCELLED_SUBJECT = "“{title}” was cancelled"
ITEM_CANCELLED = (
    "{host} cancelled “{title}”{planned_for}, so your sign-up was cancelled. "
    "There is no need to come."
)
ASK_HOST = "Questions? Contact {host} directly."

ITEM_MOVED_SUBJECT = "“{title}” has a new date or time"
ITEM_MOVED = "{host} changed the date or time."
ITEM_MOVED_WHEN = "New date and time"
SIGNUP_STANDS = "Your sign-up still stands."

COURSE_CHANGED_SUBJECT = "The meetings of “{title}” changed"
COURSE_CHANGED = "{host} updated the course. These are the meetings now:"
COURSE_MEETING = "Meeting {number}: {when}"
COURSE_NEW_MEETING = "{when} (new meeting)"
COURSE_DROPPED_ONE = "Cancelled meeting"
COURSE_DROPPED_MANY = "Cancelled meetings"
COURSE_SIGNUP_STANDS = "Your sign-up for the course still stands."

ITEM_TOMORROW_SUBJECT = "Reminder: “{title}” is tomorrow"
ITEM_TOMORROW = "See you tomorrow at “{title}”."

HOW_WAS_IT_SUBJECT = "How was “{title}”?"
HOW_WAS_IT = "You signed up for “{title}” by {host}."
REVIEW_HELPS = (
    "A short review helps others choose, and tells the business what you liked."
)
WRITE_REVIEW = "Write a review"

SIGNUP_VALID_SUBJECT = "Your sign-up for “{title}” still stands"
SIGNUPS_MOVED_AWAY = (
    "Sign-ups for “{title}” with {host} are no longer made through Mehamakor."
)
SIGNUP_VALID = (
    "Your sign-up still stands, and the business sees it in its sign-up list."
)


WAITLIST_CLOSED_SUBJECT = "The waiting list for “{title}” is closed"
WAITLIST_CLOSED = (
    "Sign-ups for “{title}” no longer go through Mehamakor, "
    "so we can't tell you if a place opens up. "
    "You can ask the business directly."
)

SIGNUP_CANCELLED_SUBJECT = "Your sign-up for “{title}” is cancelled"
SIGNUP_CANCELLED = (
    "Your sign-up for “{title}”{on_day} is cancelled. There's no need to come."
)

ITEM_DETAILS_SUBJECT = "The details of “{title}” changed"
ITEM_DETAILS_CHANGED = "{host} updated the details of “{title}”:"
SIGNUP_STANDS_OR_CANCEL = (
    "Your sign-up still stands. If it no longer suits you, you can cancel it below."
)
PRICE = "Price"
HOUR = "Time"
PRICE_EACH = "Price per person"
PAY_THE_HOST = "Payment goes straight to the business."
FREE = "Free"
BY_ARRANGEMENT = "By arrangement with the business"
REGULAR_MEETING = "Regular meeting"

WAITLIST_JOINED_SUBJECT = "You're on the waitlist for “{title}”"
WAITLIST_JOINED = (
    "There are no spots right now. If a spot opens up, we'll email the first people "
    "on the list a sign-up link."
)

# The same address signs up again: what stands, and how to change it.
REPEAT_SUBJECT = "You're already signed up for “{title}”"
REPEAT_WAITING_SUBJECT = "You're already on the waitlist for “{title}”"
REPEAT_KEPT = (
    "We got another request to sign up with this email address. "
    "Your earlier sign-up still stands and nothing changed."
)
REPEAT_NOTED = (
    "We got another request to sign up with this email address. "
    "Your earlier sign-up still stands, and the note you wrote was added to it."
)
HOW_MANY_PEOPLE = "Number of people"
REPEAT_CHANGE = (
    "To change the number of people, send the sign-up form again "
    "with the same email and phone."
)
REPEAT_WAITING_CHANGE = (
    "To change the number of people, send the sign-up form again "
    "with the same email and phone. You keep your place in line."
)

# A place is free, and somebody signed up with her address from another phone.
LINK_SUBJECT = 'One more step to sign up for "{title}"'
LINK_WHY = (
    "We got a request to sign up with this email address. You're on the waitlist, "
    "and there is room now. To sign up, open your personal link and fill in the form."
)
LINK_NOT_YOU = "Wasn't you? There's nothing to do, and nothing changed."

PLACE_FREED_SUBJECT = "A spot opened up at “{title}”"
PLACE_FREED = "It's with {host}."
PLACE_FREED_NOT_HELD = (
    "The spot is open to anyone who visits the page, so it's best to sign up soon."
)

DATE_OPENED_SUBJECT = "A date opened for “{title}”"
DATE_OPENED = "The business {host} opened a date for “{title}”: {when}."
DATE_OPENED_NO_MORE = "Don't want more updates about this workshop?"
STOP_UPDATES = "Stop these updates"

# --- "Tell me when you do" ----------------------------------------------------
ABOUT_MEHAMAKOR = (
    "Mehamakor: food from local businesses. You order from the business and pay it "
    "directly."
)
DELIVERY_OPENED_SUBJECT = "{business} now delivers to {city}"
DELIVERY_OPENED = (
    "You asked us to tell you when {business} delivers to {city}, and now it does. "
    "You can order."
)
ORDER_FROM = "Order from {business}"
ORDER = "Order"
HOST_POINT_SUBJECT = "Please confirm: a pickup point for {business} in {city}"
HOST_POINT_BODY = (
    "Hello,\n\n"
    "We got a request to host a pickup point for {business} in {city}. "
    "If this is you, confirm with one click, and your email address will be passed to "
    "{business} to arrange it with you. If you didn't ask for this, you can ignore "
    "this email.\n\n"
    "Yes, pass it on: {url}\n\n" + ABOUT_MEHAMAKOR
)

# --- a change to a pickup she is waiting for (MEH-4467) ---------------------
PICKUP_UPDATED_SUBJECT = "An update about {what}"
THING_AT = "{thing} from {business}"
BAG_YOURS = "the bag you reserved"
ORDER_YOURS = "your order"
GROUP_NAMED = "the group buy “{title}”"
AND = " and "
AND_OF = " and of "
PICKUP_PLACE_MOVED = "The pickup place of {things} from {business} changed. {news} If the place doesn't suit you, contact the business."
NEW_PLACE = "The new place: {place}."
NEW_PLACE_ASK = "The business will give you the updated address."
TO_DETAILS = "Details"
TO_MY_ORDERS = "My orders"
BAG_ALLERGENS = "{business} updated the allergen list of the bag you reserved. Please check it before the pickup."
GROUP_UPDATED = "The business updated the group buy “{title}”. {news}"
GROUP_ALLERGENS_ALSO = "The allergen list changed. Please check it before the pickup. "
GROUP_NEW_PLACE = "The new pickup place: {place}."
TO_GROUP = "The group's page"
