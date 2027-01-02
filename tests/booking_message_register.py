"""
Module:   booking_message_register (data, no tests)
Purpose:  One list of every message about a sign-up, a surprise bag, a group
          buy or the delivery waiting list, and what it has to say; and of
          every route and job that can change one of them, and who hears.
          test_booking_message_register.py checks it against the code: the
          routes and the jobs are read from the app, the words from the
          message as it is sent, never from a «yes» written here.
Why:      Sapir 29/12/2026: the checking methods of the orders, everywhere.
How to add: a new route or kind of message fails the test until it has a row
          here. A row answers every question of QUESTIONS with words the
          message has, or No(why). Something missing is Gap(why, words it will
          have): the test fails again once the words are there, so the list
          cannot go stale.
Related:  booking_message_texts.py (each message, composed) ·
          booking_message_matrix_answers.py (who hears of what, played) ·
          order_message_register.py (the same for product orders)
History:  MEH-4467 (creation)
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class No:
    """Not needed, and why."""

    why: str


@dataclass(frozen=True)
class Gap:
    """Needed and missing. `words`: what the message will have once it is there."""

    why: str
    words: str = ""


Answer = str | No | Gap

QUESTIONS = (
    "why",  # what happened, or why
    "money",  # what is paid, to whom, or what about money already paid
    "next",  # what she does now, or that there is nothing to do
    "until",  # by when, or when it is
    "details",  # where the rest is
)

HOME = "/producer/"
CONTACT = "/contact"
DASHBOARD = "/producer/dashboard/"
SIGNUP = "/registration/"
GROUP = "/group-buys/"
DATE = "07.01.2030"
REFUND = "אם כבר שילמתם"
OVER = No("it is over, there is no later date")
NOT_ASKED = No("nothing to do")
NO_MONEY = No("no money moves because of it")
NOT_PAID_YET = No("nobody pays before the goal")

_TO_THE_BUSINESS = "התשלום ישירות לבית העסק"
_NO_INVITE = No(
    "Sapir 05/12 (MEH-4337): an email about a sign-up has a quiet link and no invitation to cancel"
)

MESSAGES: dict[str, dict[str, Answer]] = {
    # ---------- sign-ups ----------
    "visitor_confirmation": {
        "why": "נקלטה", "money": _TO_THE_BUSINESS, "next": "ביטול ההרשמה", "until": DATE, "details": "/events/"},
    "waitlist_confirmation": {
        "why": "אין מקומות", "money": No("she has no place yet"), "next": "אם יתפנה מקום, נשלח מייל",
        "until": DATE, "details": "/events/"},
    "waitlist_offer": {
        "why": "התפנה מקום", "money": No("the sign-up page says it"), "next": "להירשם בהקדם",
        "until": "פתוח לכל מי שנכנס", "details": "/events/"},
    "registration_reminder": {
        "why": "תזכורת", "money": _TO_THE_BUSINESS, "next": "מחכים לכם", "until": DATE, "details": "/events/"},
    "moved": {
        "why": "שינו את המועד", "money": NO_MONEY, "next": _NO_INVITE, "until": DATE, "details": "/events/"},
    "course_changed": {
        "why": "עדכנו את הקורס", "money": NO_MONEY, "next": _NO_INVITE, "until": DATE, "details": "/events/"},
    "details_changed": {
        "why": "עדכנו את הפרטים", "money": No("a price that changed is one of the details"),
        "next": "אם זה כבר לא מתאים", "until": No("the date did not change"), "details": "/events/"},
    "signups_left_the_site": {
        "why": "כבר לא נעשות דרך מהמקור", "money": NO_MONEY, "next": "נשארת בתוקף",
        "until": No("the date did not change"), "details": "/events/"},
    "item_cancelled": {
        "why": "ביטלו", "money": REFUND, "next": "אין צורך להגיע", "until": DATE, "details": HOME},
    "signup_business_left": {
        "why": "כבר לא מופיע במהמקור", "money": REFUND, "next": "פנו אליהם", "until": DATE,
        "details": "/events"},
    "signup_taken_down": {
        "why": "כבר לא מופיעה במהמקור", "money": REFUND, "next": "פנו אליהם", "until": DATE, "details": "/events"},
    "signup_waitlist_closed": {
        "why": "כבר לא נעשית דרך מהמקור", "money": No("she had no place"), "next": "אפשר לשאול ישירות",
        "until": OVER, "details": HOME},
    "signup_she_cancelled": {
        "why": "בוטלה ההרשמה שלכם", "money": REFUND, "next": "אין צורך להגיע", "until": DATE, "details": HOME},
    "signed_up_again": {
        "why": "ההרשמה הקודמת בתוקף", "money": NO_MONEY, "next": "כדי לשנות את מספר האנשים",
        "until": DATE, "details": "/events/"},
    "waiting_again": {
        "why": "כבר ברשימת ההמתנה", "money": NO_MONEY, "next": "כדי לשנות את מספר האנשים",
        "until": DATE, "details": "/events/"},
    "waiting_link": {
        "why": "ברשימת ההמתנה, ועכשיו יש מקום", "money": No("the sign-up page says it"),
        "next": "פתחו את הקישור האישי", "until": No("the place is not held for her"), "details": "/events/"},
    "owner_new_registration": {
        "why": "הרשמה חדשה", "money": No("the business set the price"), "next": No("she is on its list"),
        "until": DATE, "details": DASHBOARD},
    "owner_signup_cancelled": {
        "why": "ביטול הרשמה", "money": "צריך להחזיר", "next": "צריך להחזיר",
        "until": Gap("a business with several dates does not read which one", DATE), "details": DASHBOARD},
    "owner_new_interest": {
        "why": "מתעניין חדש", "money": No("there is no date yet"), "next": No("she is on its list"),
        "until": No("there is no date yet"), "details": DASHBOARD},
    "interest_date_opened": {
        "why": "פתח מועד", "money": No("the sign-up page says it"), "next": "להרשמה", "until": DATE,
        "details": "/experiences/"},
    # ---------- surprise bags ----------
    "bag_reserved": {
        "why": "שמרנו לכם", "money": "משלמים 30 ₪", "next": "אומרים אותו באיסוף", "until": "16:00–18:00",
        "details": HOME},
    "bag_reserved_paid_ahead": {
        "why": "שמרנו לכם", "money": "לשלם מראש 30 ₪", "next": "לתשלום", "until": "16:00–18:00", "details": HOME},
    "bag_today": {
        "why": "היום אוספים", "money": "משלמים 30 ₪", "next": "אומרים אותו באיסוף", "until": "16:00–18:00",
        "details": HOME},
    "bag_tomorrow": {
        "why": "מחר אוספים", "money": "משלמים 30 ₪", "next": "אומרים אותו באיסוף", "until": "16:00–18:00",
        "details": HOME},
    "bag_she_cancelled": {
        "why": "ביטלנו", "money": REFUND, "next": "אין צורך להגיע", "until": OVER, "details": HOME},
    "bag_business_cancelled": {
        "why": "ביטל", "money": REFUND, "next": "אין צורך להגיע", "until": "של היום", "details": "/rescue"},
    "bag_business_left": {
        "why": "כבר לא מופיע במהמקור", "money": REFUND, "next": "אין צורך להגיע", "until": OVER,
        "details": "/rescue"},
    "bag_no_show": {
        "why": "לא נאסף", "money": No("the business decides; the site never holds the money"),
        "next": "אם זו טעות", "until": DATE, "details": CONTACT},
    "bag_no_show_blocked": {
        "why": "אי-ההגעה השנייה", "money": No("the business decides; the site never holds the money"),
        "next": "אם זו טעות", "until": "אפשר יהיה לשריין שוב", "details": CONTACT},
    "bag_business_new": {
        "why": "נשמר סל", "money": "30 ₪", "next": "הלקוחות יגידו אותו", "until": "16:00–18:00",
        "details": DASHBOARD},
    "bag_business_refund": {
        "why": "בוטל", "money": "ההחזר הוא באחריותכם", "next": "ההחזר הוא באחריותכם", "until": OVER,
        "details": DASHBOARD},
    "bag_business_released": {
        "why": "בוטל עכשיו", "money": No("this bag is paid for at the pickup"), "next": "אין צורך לשמור",
        "until": OVER, "details": DASHBOARD},
    "allergens_of_a_bag": {
        "why": "עדכנו את רשימת האלרגנים", "money": NO_MONEY, "next": "כדאי לבדוק", "until": "לפני האיסוף",
        "details": "/my-orders"},
    # ---------- group buys ----------
    "group_joined": {
        "why": "נקלטה", "money": NOT_PAID_YET, "next": "נעדכן במייל", "until": "אם עד יום", "details": GROUP},
    "group_goal_reached": {
        "why": "הגיעה ליעד", "money": "המחיר ליחידה", "next": "צרו קשר", "until": DATE, "details": GROUP},
    "group_final_price": {
        "why": "נסגרה", "money": "המחיר הסופי", "next": "לפרטי התשלום", "until": No("the goal email says it"),
        "details": GROUP},
    "group_below_goal": {
        "why": "מתחת ליעד", "money": NOT_PAID_YET, "next": "נשארת בתוקף", "until": "כשהקבוצה תחזור ליעד",
        "details": GROUP},
    "group_cancelled": {
        "why": "בוטלה על ידי", "money": REFUND, "next": "פנו אליהם", "until": OVER, "details": HOME},
    "group_business_left": {
        "why": "כבר לא מופיע במהמקור", "money": REFUND, "next": "פנו אליהם", "until": OVER, "details": GROUP[:-1]},
    "group_expired": {
        "why": "לא הגיעה למספר", "money": REFUND, "next": "פנו אליהם", "until": "עד המועד האחרון", "details": HOME},
    "group_she_left": {
        "why": "יצאתם מהקבוצה", "money": REFUND, "next": NOT_ASKED, "until": OVER, "details": HOME},
    "group_list_closed": {
        "why": "רשימת ההמתנה שלה נסגרה", "money": No("she had no place"), "next": NOT_ASKED,
        "until": OVER, "details": GROUP[:-1]},
    "group_waitlist_place": {
        "why": "התפנה מקום", "money": No("the group's page says it"), "next": "להצטרפות",
        "until": "להצטרפות הראשונה", "details": GROUP},
    "group_pickup_changed": {
        "why": "שינה את מועד האיסוף", "money": NO_MONEY, "next": "אם המועד החדש לא מתאים לכם", "until": DATE, "details": GROUP},
    "group_pickup_reminder": {
        "why": "תזכורת", "money": "90 ₪", "next": "איסוף מ", "until": DATE, "details": GROUP},
    "group_allergens_changed": {
        "why": "עדכן את רשימת האלרגנים", "money": NO_MONEY, "next": "כדאי לבדוק", "until": "לפני האיסוף",
        "details": GROUP},
    "group_no_show_marked": {
        "why": "לא נאספה", "money": No("the business decides; the site never holds the money"),
        "next": "אם זו טעות", "until": "30 יום", "details": CONTACT},
    "group_no_show_blocked": {
        "why": "אי-ההגעה השנייה", "money": No("the business decides; the site never holds the money"),
        "next": "אם זו טעות", "until": "אפשר יהיה להצטרף שוב", "details": CONTACT},
    "group_business_goal": {
        "why": "הגיעה ליעד", "money": No("the business set the price"), "next": "כמה להכין",
        "until": No("the business set the pickup"), "details": DASHBOARD},
    "group_business_late_joiner": {
        "why": "הצטרפות נוספת", "money": No("the business set the price"), "next": "כמה להכין",
        "until": No("the business set the pickup"), "details": DASHBOARD},
    "group_business_below": {
        "why": "בוטלה בה הצטרפות", "money": No("a refund has its own email"), "next": "לחכות עם ההכנות",
        "until": "אם היא תחזור ליעד", "details": Gap("the other emails to the business link its group; this one does not", DASHBOARD)},
    "group_business_back": {
        "why": "חזרה ליעד", "money": No("the business set the price"), "next": "להמשיך בהכנות",
        "until": No("the business set the pickup"), "details": DASHBOARD},
    "group_business_units": {
        "why": "השתנתה", "money": No("the business set the price"), "next": "כמה להכין",
        "until": No("the business set the pickup"), "details": DASHBOARD},
    "group_business_final_price": {
        "why": "נסגרה", "money": "המחיר הסופי ליחידה", "next": "כמה להכין",
        "until": No("the business set the pickup"), "details": DASHBOARD},
    "group_business_closed": {
        "why": "המועד האחרון להצטרפות עבר", "money": NOT_PAID_YET, "next": "אין מה להכין", "until": OVER,
        "details": No("everything is in the email")},
    # ---------- the delivery waiting list, and the business ----------
    "delivers_to_her_town": {
        "why": "ביקשתם שנעדכן", "money": "ישירות מול בית העסק", "next": "להזמנה",
        "until": No("it stays open"), "details": HOME},
    "business_left_the_site": {
        "why": "הוסתרה", "money": "אם כבר קיבלתם תשלום",
        "next": "אפשר לכתוב לנו", "until": No("nobody can say when"), "details": CONTACT},
}  # fmt: skip


# ---------- what can change one of them ----------

_SETS_UP = No("what is offered from now on; whoever joined before is not touched")
_CONTENT = No("the business's own page; its email is about content, not a booking")


@dataclass(frozen=True)
class Played:
    """Its events in booking_message_matrix_answers.HEARD, «area: what»."""

    events: tuple[str, ...]


def _edits(area: str) -> Played:
    return Played((f"{area}: another date", f"{area}: the business cancels it"))


ROUTES: dict[str, Played | str | No | Gap] = {
    "POST /events/{event_id}/registrations": "visitor_confirmation, waitlist_confirmation, owner_new_registration",
    "POST /experiences/{experience_id}/registrations": "visitor_confirmation, owner_new_registration, owner_new_interest",
    "PATCH /registrations/{registration_id}/attendance": No(
        "the business's own list; no block follows, so nobody is told"
    ),
    "POST /registrations/{token}/cancel": Played(
        (
            "event: she cancels her place",
            "event: she leaves the waiting list",
            "workshop: she stops the updates",
        )
    ),
    "POST /events": _SETS_UP,
    "PUT /events/{event_id}": _edits("event"),
    "DELETE /events/{event_id}": Played(("event: the business deletes it",)),
    "POST /experiences": _SETS_UP,
    "POST /experiences/validate": _SETS_UP,
    "PUT /experiences/{experience_id}": _edits("workshop"),
    "DELETE /experiences/{experience_id}": Played(
        ("workshop: the business deletes it",)
    ),
    "POST /admin/producers/{producer_id}/events": _SETS_UP,
    "PUT /admin/events/{event_id}": _edits("event"),
    "POST /admin/producers/{producer_id}/experiences": _SETS_UP,
    "PUT /admin/experiences/{experience_id}": _edits("workshop"),
    "POST /admin/experiences/{experience_id}/approve": _CONTENT,
    "POST /admin/experiences/{experience_id}/request-changes": _CONTENT,
    "POST /admin/experiences/{experience_id}/reject": Played(
        ("workshop: the site rejects the workshop",)
    ),
    "POST /group-buys": _SETS_UP,
    "POST /group-buys/{group_buy_id}/commit": "group_joined, group_goal_reached, group_business_late_joiner",
    "DELETE /group-buys/{group_buy_id}/commit": Played(
        ("group: she leaves", "big_group: she leaves")
    ),
    "PATCH /group-buys/{group_buy_id}/commit": Played(("group: she changes how many",)),
    "PATCH /group-buys/{group_buy_id}/status": Played(
        ("group: the business cancels it", "group: the business closes it as done")
    ),
    "PATCH /admin/group-buys/{group_buy_id}/status": Played(
        ("group: the business cancels it",)
    ),
    "PATCH /group-buys/{group_buy_id}/settings": Played(
        (
            "group: more places",
            "group: another pickup time",
            "group: another list of allergens",
        )
    ),
    "POST /group-buys/{group_buy_id}/waitlist": No(
        "the page she is on says it; the email comes with a place"
    ),
    "DELETE /group-buys/{group_buy_id}/waitlist": Played(
        ("group: she leaves the waiting list",)
    ),
    "POST /group-buys/{group_buy_id}/commits/{commit_id}/handed": Played(
        ("group: the business hands one over",)
    ),
    "POST /group-buys/{group_buy_id}/commits/{commit_id}/no-show": Played(
        ("group: the business marks that she did not come",)
    ),
    "POST /admin/group-buys/users/{user_id}/clear-block": Gap(
        "she wrote that it was a mistake, and nobody tells her it was cleared"
    ),
    "POST /rescue/offers": No("followers get their own notice; nobody holds a bag yet"),
    "POST /rescue/offers/{offer_id}/cancel": Played(
        ("bag: the business cancels the offer",)
    ),
    "POST /rescue/orders": "bag_reserved, bag_business_new",
    "POST /rescue/orders/{order_id}/handed": Played(
        ("bag: the business hands it over",)
    ),
    "POST /rescue/orders/{order_id}/paid": Played(("bag: the business marks it paid",)),
    "POST /rescue/orders/{order_id}/no-show": Played(
        ("bag: the business marks that she did not come",)
    ),
    "POST /rescue/orders/{order_id}/cancel": Played(
        ("bag: she cancels", "bag: she cancels a bag she paid for ahead")
    ),
    "POST /rescue/orders/{order_id}/review": No(
        "a review has its own email to the business"
    ),
    "POST /admin/rescue/users/{user_id}/clear-block": Gap(
        "she wrote that it was a mistake, and nobody tells her it was cleared"
    ),
    "PUT /producers/me/rescue/offers/{offer_id}/donated": No("bags nobody reserved"),
    "PUT /producers/me/rescue/typical-items": Played(
        ("bag: another list of allergens",)
    ),
    "PUT /producers/me/rescue/locations/{location_id}/schedule": _SETS_UP,
    "DELETE /producers/me/rescue/locations/{location_id}/schedule": _SETS_UP,
    "PUT /producers/me/rescue/schedules/skip-range": Played(
        ("bag: the business cancels the offer",)
    ),
    "PUT /producers/me/rescue/locations/{location_id}/schedule/skips/{day}": Played(
        ("bag: the business cancels the offer",)
    ),
    "DELETE /producers/me/rescue/locations/{location_id}/schedule/skips/{day}": _SETS_UP,
    "POST /producers/{producer_id}/delivery-waitlist": No("the page she is on says it"),
    "POST /delivery-waitlist/host-confirm": No(
        "the host's own yes, from the email she got"
    ),
    "POST /delivery-waitlist/unsubscribe": No("the page she is on says it"),
}

# Every daily job that writes to one of these people, by its id in startup.py.
JOBS: dict[str, Played] = {
    "meh_3287_group_buy_expiry_daily": Played(
        ("open_group: the deadline passes", "group: the deadline passes")
    ),
    "meh_3312_registration_reminder_daily": Played(("event: the evening before",)),
    "meh_3610_group_buy_pickup_reminder_daily": Played(
        ("group: the evening before the pickup",)
    ),
    "meh_4467_delivery_waitlist_daily": Played(
        ("delivery: the business delivers to her town",)
    ),
}

# What no route, job or status shows: written by hand.
BY_HAND: dict[str, str | No | Gap] = {
    "an email waits in the queue and its cause changes": "email_still_true.CHECKS",
    "an email comes back: the address does not exist": Gap(
        "only a business's address is checked; nobody tells the business that a visitor's is wrong"
    ),
    "she signs up twice with two addresses": No(
        "two places; the cancel link is in each email"
    ),
    "the sign-up was made by WhatsApp or by phone": No(
        "the business wrote it down; the site has no address"
    ),
    # Found by a second reader who listed the events from the code alone,
    # without seeing this file (30/12/2026).
    "the first in line lets her offer of a place pass": "waitlist_offer, group_waitlist_place",
    "the site asks for changes in a workshop people signed up to": Gap(
        "its page is down and its reminder still goes out; nobody tells her it may change"
    ),
    "the business edits a workshop, and it waits for the site's yes": No(
        "a new text does not call the day off (registration_reminders.py)"
    ),
    "a workshop does not reach its minimum": Gap(
        "its page promises a minimum; no job tells the business or whoever signed up"
    ),
    "the evening before a later meeting of a course": Gap(
        "only the first meeting has a reminder"
    ),
    "the host's account is parted from the business, or two pages are merged": Gap(
        "her workshops leave with no email to whoever signed up"
    ),
    "a sign-up, a group or a delivery list moves to a merged page": No(
        "the same business, whose second page was a duplicate"
    ),
    "the business goes on vacation with a bag, a group or an event ahead": No(
        "it cancels what will not take place itself, and that has its email"
    ),
    "the site edits an event or a workshop for the business": No(
        "done at its request; whoever signed up hears as of any edit"
    ),
    "she changes the address of her account": Gap(
        "a sign-up keeps the address it was made with, so its emails go to the old one"
    ),
    "the site blocks her and leaves what she has": No("the admin chose to leave it"),
    "a sign-up is erased a month after its date": No("the policy says so"),
    "the weekly routine opens a bag": No(
        "whoever follows the business chose what to hear of"
    ),
    "the weekly routine cannot open a bag": No(
        "a point that is not approved has its own email"
    ),
    "the site cancels a bag of a business": Gap(
        "the buyers hear, the business does not"
    ),
    "the codes of the day go to the business on WhatsApp": No(
        "a second copy of the emails"
    ),
    "the price or the link for paying ahead changes": No(
        "a bag keeps the terms it was kept under"
    ),
    "the words on how to find the pickup change": Gap(
        "the email she has shows the old ones"
    ),
    "the pickup point moves": "pickup_updated",
    "the pickup point of a group is deleted": Gap(
        "the address in her email is gone, and she is not told"
    ),
    "a group with no point of its own, and the business moves": Gap(
        "only a group with a chosen point is on the list of order_places.py"
    ),
    "a group ends with its price known": "group_final_price, group_business_final_price",
    "a list is erased long after its group closed": No("the policy says so"),
    "a town is taken off after she was told": No(
        "the page says where the business delivers"
    ),
    "a town comes back, and she asked again in between": Gap(
        "she was told once, so the page says she is on the list and no email will come"
    ),
    "the page with her on its delivery list is merged into another": Gap(
        "the list is erased with the page"
    ),
    "she deletes her account, waiting for a delivery": No("she asked to be forgotten"),
    "an email waited more than two days": No(
        "too old to be of use (email_outbox.STALE_AFTER)"
    ),
}
