# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   booking_copy_en
Purpose:  The English twin of booking_copy, under the same names, for a customer
          who last used the English site (users.locale).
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
    "To arrange your order, contact {business}.\n\n"
    "{pickup}\nYour order in the group: {group_url}\n"
    "{business_page}\n{seller}" + _END
)

GROUP_JOINED_SUBJECT = "You joined the group buy “{title}”"
GROUP_JOINED_BODY = (
    "Hello,\n\n"
    "You joined the group buy “{title}”. Quantity you chose: {quantity}.\n"
    "So far {joined} of the {goal} people the group needs to go ahead have joined.\n\n"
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
GROUP_DELISTED_GO_ON = (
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

GROUP_PICKUP_SUBJECT = "The pickup time in the group buy “{title}” was updated"
GROUP_PICKUP_REMOVED = (
    "The business removed the pickup time of the group buy “{title}”. "
    "Arrange the pickup time directly with the business.\n"
)
GROUP_PICKUP_SET = "The business set a pickup time for the group buy “{title}”.\n"
GROUP_PICKUP_MOVED = (
    "The business changed the pickup time of the group buy “{title}”.\n"
)
GROUP_PICKUP_BODY = "Hello,\n\n{news}{facts}\nThe group's page: {group_url}\n\n" + _END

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
    "{pickup}The group's page: {group_url}\n\n" + _END
)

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
