"""
Module:   booking_message_texts (helpers, no tests)
Purpose:  Writes each email about a surprise bag, a group buy, a sign-up or the
          delivery waiting list with the site's own code and the facts of one
          example, for booking_message_register.py.
Does NOT: hold a word of an email: every text comes from backend/app.
Related:  booking_message_register.py, test_booking_message_register.py
History:  MEH-4467 (creation)
"""

from datetime import date, datetime, time, timedelta
from types import SimpleNamespace

from app.services import booking_cancellations as bookings
from app.services import delivery_waitlist, experience_interest
from app.services import group_buy_goal_flap as flap
from app.services import group_buy_no_show as group_no_show
from app.services import group_buy_notifications as groups
from app.services import registration_emails as signups
from app.services import registration_repeat
from app.services import rescue_business_emails as bags_business
from app.services import rescue_emails as bags
from app.services import rescue_no_show, rescue_reminders
from app.services.prepay_copy import Prepay
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now

HER = "her@example.com"
SHOP = "owner@example.com"
NAME = "מאפיית הגליל"
SITE = "https://mehamakor.co.il"
ID = "00000000-0000-4000-8000-000000000001"
DAY = date(2030, 1, 7)
AGAIN = date(2030, 2, 6)
PICKUP = "מועד האיסוף: יום שני, 07.01.2030, 16:00-18:00\nאיסוף מהרצל 5, חיפה"
SELLER = "המוכר: מאפיית הגליל, ע.מ. 123456789, חיפה"
PRICE = "120 ₪"
LINK = "https://www.bitpay.co.il/app/me/ABCDEF"

_ITEM = {
    "title": "סדנת לחם",
    "date_text": "יום שני, 07.01.2030",
    "time_text": "18:00",
    "place": "הרצל 5, חיפה",
    "host_name": NAME,
}
_VISITOR = signups.VisitorEmail(
    **_ITEM,
    item_url=f"{SITE}/events/{ID}",
    cancel_url=f"{SITE}/registration/token",
    seller=SELLER,
    price=PRICE,
)
_REGISTRANT = {
    **_ITEM,
    "cancel_url": f"{SITE}/registration/token",
    "item_url": f"{SITE}/events/{ID}",
    "host_url": f"{SITE}/producer/{ID}",
}
_CHANGED = (("המקום", "הברוש 9, חיפה (במקום הרצל 5)"),)


def _registrant(**over):
    return signups.RegistrantEmail(**_REGISTRANT | over)


def visitor_confirmation():
    signups.send_visitor_confirmation(HER, _VISITOR)


def waitlist_confirmation():
    signups.send_waitlist_confirmation(HER, _VISITOR)


def waitlist_offer():
    signups.send_waitlist_offer(HER, _registrant(), f"{SITE}/events/{ID}")


def registration_reminder():
    signups.send_registration_reminder(HER, _registrant(price=PRICE))


def moved():
    signups.send_registrant_moved(HER, _registrant(was="יום ראשון, 06.01.2030, 18:00"))


def course_changed():
    meetings = ("יום שני, 07.01.2030, 18:00", "יום שני, 14.01.2030, 18:00")
    signups.send_registrant_course_changed(HER, _registrant(), meetings=meetings)


def details_changed():
    signups.send_registrant_details_changed(HER, _registrant(changes=_CHANGED))


def signups_left_the_site():
    signups.send_registrant_method_changed(HER, _registrant())


def item_cancelled():
    signups.send_registrant_cancelled(HER, _registrant(may_have_paid=True))


def signup_business_left():
    signups.send_registrant_delisted(HER, _registrant(may_have_paid=True))


def signup_taken_down():
    signups.send_registrant_taken_down(HER, _registrant(may_have_paid=True))


def signup_waitlist_closed():
    signups.send_waitlist_closed(HER, _registrant())


def signup_she_cancelled():
    signups.send_own_cancel_confirmation(HER, _registrant(may_have_paid=True))


def owner_new_registration():
    m = signups.OwnerNewEmail(
        title="סדנת לחם",
        name="דנה כהן",
        phone="0501234567",
        email=HER,
        spots_left=3,
        manage_url=f"{SITE}/producer/dashboard/events",
        session_text="07.01.2030, 18:00",
    )
    signups.send_owner_new_registration(SHOP, m)


def owner_signup_cancelled():
    m = signups.OwnerCancelEmail(
        title="סדנת לחם",
        name="דנה כהן",
        session_text="יום שני, 07.01.2030, 18:00",
        manage_url=f"{SITE}/producer/dashboard/events",
        refund=signups.SIGNUP_CANCELLED_BY_HER,
    )
    signups.send_owner_cancellation(SHOP, m)


def _send(kind, mail, to=HER):
    signups.send_email(to, mail.subject, mail.body, html=mail.html, kind=kind)


def _again(waiting):
    return registration_repeat.compose_already_signed_up(
        _registrant(), waiting=waiting, party=2
    )


def signed_up_again():
    _send("registration_repeat", _again(False))


def waiting_again():
    _send("registration_repeat", _again(True))


def waiting_link():
    m = _registrant()
    _send(
        "waitlist_personal_link",
        registration_repeat.compose_personal_link(m, f"{m.item_url}#t=x"),
    )


def owner_new_interest():
    m = experience_interest.OwnerInterestEmail(
        title="סדנת לחם",
        name="דנה כהן",
        phone="0501234567",
        email=HER,
        party_size=1,
        manage_url=f"{SITE}/producer/dashboard/experiences",
    )
    _send("owner_new_interest", experience_interest.compose_owner_new_interest(m), SHOP)


def interest_date_opened():
    m = experience_interest.DateOpenedEmail(
        title="סדנת לחם",
        host_name=NAME,
        date_text="יום שני, 07.01.2030",
        item_url=f"{SITE}/experiences/{ID}",
        remove_url=f"{SITE}/registration/token",
    )
    _send("interest_date_opened", experience_interest.compose_date_opened(m))


def _order(prepay=False):
    """A bag for tomorrow, as rescue_reminders reads it."""
    tomorrow = israel_today() + timedelta(days=1)
    start = datetime.combine(tomorrow, time(16), ISRAEL_TZ)
    info = {"methods": ["bit"], "timing": "advance", "note": None, "link": LINK}
    shop = SimpleNamespace(name=NAME, payment_info=info if prepay else None)
    place = SimpleNamespace(
        producer=shop,
        producer_id=ID,
        address="הרצל 5",
        city="חיפה",
        pickup_note="הכניסה מאחור",
    )
    offer = SimpleNamespace(
        location=place,
        price_agorot=3000,
        pickup_start=start,
        pickup_end=start + timedelta(hours=2),
        cancel_until=start - timedelta(hours=4),
        date=bags.israel_date(start),
    )
    return SimpleNamespace(
        offer=offer, qty=1, pickup_code="1234", paid_at=None, prepay_timing=None
    )


def _card(kind, subject_name=None, prepay=False):
    card = rescue_reminders._reminder_card(_order(prepay), utc_now(), "he")
    if subject_name is None:
        bags.send_reservation_email(HER, card)
        return
    title = getattr(rescue_reminders.booking_words("he"), subject_name)
    subject, body, html = bags.render_reservation_email(
        card, subject=title.format(business=NAME)
    )
    _send(kind, signups.Mail(subject, body, html))


def bag_reserved():
    _card("rescue_reserved")


def bag_reserved_paid_ahead():
    _card("rescue_reserved", prepay=True)


def bag_today():
    _card("rescue_reminder", "BAG_TODAY_SUBJECT")


def bag_tomorrow():
    _card("rescue_reminder_eve", "BAG_TOMORROW_SUBJECT")


def bag_she_cancelled():
    bags.send_cancel_email(HER, NAME, may_have_paid=True, page_url=f"{SITE}/producer/x")


def bag_business_cancelled():
    bags.send_business_cancel_email(HER, NAME, may_have_paid=True)


def bag_business_left():
    bags.send_delisted_cancel_email(HER, NAME, may_have_paid=True)


def bag_no_show():
    rescue_no_show.send_no_show_email(HER, NAME, DAY, active=1)


def bag_no_show_blocked():
    rescue_no_show.send_no_show_email(HER, NAME, DAY, active=2, open_again=AGAIN)


def _business_bag(**over):
    facts = {
        "producer_name": NAME,
        "qty": 1,
        "pickup_code": "1234",
        "total_agorot": 3000,
        "pickup_from": "16:00",
        "pickup_until": "18:00",
    }
    return bags_business.BusinessReservation(**facts | over)


def bag_business_new():
    bags_business.send_business_reservation_email(SHOP, _business_bag())


def bag_business_refund():
    m = _business_bag(by_customer=True, prepay=Prepay(LINK, False))
    bags_business.send_business_refund_email(SHOP, m)


def bag_business_released():
    bags_business.send_business_release_email(SHOP, _business_bag())


def allergens_of_a_bag():
    words = signups.booking_words("he")
    signups.send_pickup_updated(
        HER,
        words.THING_AT.format(thing=words.BAG_YOURS, business=NAME),
        words.BAG_ALLERGENS.format(business=NAME),
        (words.TO_MY_ORDERS, f"{SITE}/my-orders"),
    )


_G = (HER, "קמח בקבוצה", NAME, ID)


def group_joined():
    deadline = utc_now() + timedelta(days=5)
    groups.notify_participant_joined(
        HER, "קמח בקבוצה", 2, 3, 10, deadline, ID, seller=SELLER
    )


def group_goal_reached():
    groups.notify_participant_funded(
        *_G, ID, pickup=PICKUP, seller=SELLER, price="המחיר ליחידה: 45 ₪.\n"
    )


def group_final_price():
    groups.notify_participant_final_price(*_G, "‏45 ₪", "‏50 ₪")


def group_below_goal():
    flap.send_below_goal_emails([HER], "קמח בקבוצה", NAME, ID)


def group_cancelled():
    groups.notify_participant_cancelled(
        HER, "קמח בקבוצה", NAME, may_have_paid=True, producer_id=ID
    )


def group_business_left():
    groups.notify_participant_cancelled_delisted(
        HER, "קמח בקבוצה", NAME, may_have_paid=True
    )


def group_expired():
    groups.notify_participant_expired(
        HER, "קמח בקבוצה", NAME, may_have_paid=True, producer_id=ID
    )


def group_she_left():
    groups.send_group_left(
        HER, "קמח בקבוצה", NAME, ID, may_have_paid=True, test_cause=False
    )


def group_list_closed():
    groups.send_group_list_closed(
        [HER], "קמח בקבוצה", NAME, off=False, test_cause=False
    )


def group_waitlist_place():
    groups.notify_waitlist_place(HER, "קמח בקבוצה", ID)


def group_pickup_changed():
    groups.notify_pickup_changed(HER, "קמח בקבוצה", ID, PICKUP, "")


def group_pickup_reminder():
    groups.notify_pickup_reminder(
        HER,
        "קמח בקבוצה",
        NAME,
        ID,
        PICKUP,
        order="ההזמנה שלכם: 2 יחידות, 90 ₪.\n",
    )


def group_allergens_changed():
    groups.notify_allergens_changed(HER, "קמח בקבוצה", ID)


def group_no_show_marked():
    group_no_show.send_group_buy_no_show_email(HER, NAME, "קמח בקבוצה", active=1)


def group_no_show_blocked():
    group_no_show.send_group_buy_no_show_email(
        HER, NAME, "קמח בקבוצה", active=2, open_again=AGAIN
    )


def group_business_goal():
    groups.notify_producer_funded(SHOP, "קמח בקבוצה", 10, ID)


def group_business_late_joiner():
    groups.notify_producer_late_joiner(SHOP, "קמח בקבוצה", 11, 14, ID)


def group_business_below():
    news = groups.business_below_goal("קמח בקבוצה", 9, 10)
    groups.send_business_news([SHOP], news, group_buy_id=ID)


def group_business_back():
    news = groups.business_back_at_goal("קמח בקבוצה", 10, ID)
    groups.send_business_news([SHOP], news, group_buy_id=ID)


def group_business_units():
    news = groups.business_units_changed("קמח בקבוצה", 4, 7, ID)
    groups.send_business_news([SHOP], news, group_buy_id=ID)


def group_business_final_price():
    news = groups.business_final_price("קמח בקבוצה", 12, "45 ₪", None, ID)
    groups.send_business_news([SHOP], news)


def group_business_closed():
    news = groups.business_closed_below_goal("קמח בקבוצה", 4, 10)
    groups.send_business_news([SHOP], news, group_buy_id=ID)


def delivers_to_her_town():
    subject, body, html = delivery_waitlist._email_copy(NAME, "חיפה", ID, ID)
    _send("delivery_city_opened", signups.Mail(subject, body, html))


def business_left_the_site():
    bookings.send_owner_delisted(
        SHOP, NAME, producer_id=ID, deleted=False, cancelled_any=True
    )
