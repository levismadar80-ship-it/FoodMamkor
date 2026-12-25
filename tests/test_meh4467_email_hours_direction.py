"""MEH-4467: an hour range in an RTL email reads «08:00–09:00», not reversed.

In a right-to-left line a mail app draws the two ends of a range in the other
order, so «08:00–09:00» looked like «09:00–08:00». The HTML part isolates the
range left to right (html_ranges_ltr, run once by frame() on every email).
"""

from app.services import email_layout, rescue_emails
from app.services import product_order_slot_alerts as slot_alerts

_RESERVATION = {
    "producer_name": "מאפייה",
    "producer_id": "1",
    "pickup_code": "1234",
    "total_agorot": 2500,
    "pickup_from": "08:00",
    "pickup_until": "09:00",
    "address": "חיפה",
    "cancel_until": None,
}

_LTR = '<span dir="ltr" style="white-space:nowrap;">'


def test_hour_range_in_the_details_card_is_isolated():
    body = "שלום,\n\nמועד: 26.12, 08:00–09:00\nלתשלום: 25 ₪"
    html = email_layout.text_to_html("ההזמנה נשלחה", body)
    assert f"{_LTR}08:00–09:00</span>" in html


def test_hour_range_inside_a_sentence_is_isolated():
    body = "שלום,\n\nאפשר לבוא בין 08:00–09:00 בלי לתאם."
    html = email_layout.text_to_html("ההזמנה מוכנה", body)
    assert f"{_LTR}08:00–09:00</span>" in html


def test_a_plain_hyphen_needs_no_span():
    """A hyphen between two numbers already reads left to right (bidi ES)."""
    body = "שלום,\n\nאפשר לבוא בין 08:00-09:00 בלי לתאם."
    html = email_layout.text_to_html("ההזמנה מוכנה", body)
    assert "08:00-09:00" in html and _LTR not in html


def test_a_single_hour_is_left_as_it_is():
    html = email_layout.text_to_html("ההזמנה מוכנה", "שלום,\n\nעד 09:00 נהיה שם.")
    assert _LTR not in html


def test_hour_range_in_the_freed_slot_email_is_isolated():
    html = slot_alerts._alert_html(
        "26.12, 11:00–12:00", "מאפייה", "https://x.example/p"
    )
    assert f"{_LTR}11:00–12:00</span>" in html


def test_hour_range_in_the_rescue_reservation_email_is_isolated():
    msg = rescue_emails.ReservationEmail(**_RESERVATION)
    html = rescue_emails.render_reservation_email(msg)[2]
    assert f"{_LTR}08:00–09:00</span>" in html
