"""MEH-4467: an hour range in an RTL email reads «08:00–09:00», not reversed.

In a right-to-left line a mail app draws the two ends of a range in the other
order, so «08:00–09:00» looked like «09:00–08:00». The HTML part isolates the
range left to right; the plain text is left as written.
"""

from app.services import email_layout

_LTR = '<span dir="ltr" style="unicode-bidi:isolate;">'


def test_hour_range_in_the_details_card_is_isolated():
    body = "שלום,\n\nמועד: 26.12, 08:00–09:00\nלתשלום: 25 ₪"
    html = email_layout.text_to_html("ההזמנה נשלחה", body)
    assert f"{_LTR}08:00–09:00</span>" in html


def test_hour_range_inside_a_sentence_is_isolated():
    body = "שלום,\n\nאפשר לבוא בין 08:00-09:00 בלי לתאם."
    html = email_layout.text_to_html("ההזמנה מוכנה", body)
    assert f"{_LTR}08:00-09:00</span>" in html


def test_a_single_hour_is_left_as_it_is():
    html = email_layout.text_to_html("ההזמנה מוכנה", "שלום,\n\nעד 09:00 נהיה שם.")
    assert _LTR not in html
