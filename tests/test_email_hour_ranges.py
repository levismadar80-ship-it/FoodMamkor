"""
Module:   test_email_hour_ranges
Purpose:  An hour range in an email or a message reads «10:00–11:00», never
          «11:00–10:00», and a link inside a sentence says what it opens
          (both seen on the rendered order emails, 24/12/2026).
Touches:  nothing (pure functions; email.py's Resend call is replaced).
Related:  backend/app/services/hour_ranges.py, email_layout.py
History:  MEH-4467 (creation)
"""

import re

import pytest

from app.services import email as email_service
from app.services.email_layout import INLINE_URL_LABEL, _inline, frame, text_to_html
from app.services.hour_ranges import LRM, html_ranges_ltr, plain_range, text_ranges_ltr

SPAN = '<span dir="ltr" style="white-space:nowrap;">10:00–11:00</span>'


def _bare_ranges(html: str) -> list[str]:
    """Ranges a mail app would turn around: outside an ltr span, unmarked."""
    rest = re.sub(r'<span dir="ltr"[^>]*>[^<]*</span>', "", html)
    return re.findall(r"\d–\d", re.sub(r"<[^>]*>", " ", rest))


def test_every_place_a_range_can_stand_in_a_text_email():
    html = text_to_html(
        "מהמקור: איסוף 10:00–11:00",
        "מחכים לכם ביום שישי 25.12, 10:00–11:00.\n\n"
        "תאריך: יום שישי 25.12\nשעה: 10:00–11:00\n\n"
        "2 × חלה 10:00–11:00 · 56 ₪\n",
    )
    assert html.count(SPAN) == 4  # heading, sentence, details row, item row
    assert f"10:00{LRM}–{LRM}11:00" in html  # the inbox preview line
    assert _bare_ranges(html) == []


def test_a_hand_built_email_is_covered_by_the_frame():
    html = frame("כותרת", "איסוף 10:00–11:00", footer_html="10:00–11:00")
    assert html.count(SPAN) == 2


def test_links_attributes_dates_and_words_are_left_alone():
    kept = (
        '<a href="https://x.example/1–2" title="10:00–11:00">יום ראשון–חמישי</a> '
        "2026-12-25 050-000-1001"
    )
    assert html_ranges_ltr(kept) == kept
    assert text_ranges_ltr("יום ראשון–חמישי, 050-000-1001") == (
        "יום ראשון–חמישי, 050-000-1001"
    )


def test_an_id_with_the_same_dash_is_left_alone_and_a_prefixed_hour_is_not():
    assert text_ranges_ltr("A10–11 ו-10–11א") == "A10–11 ו-10–11א"
    assert text_ranges_ltr("ב-10:00–11:00") == f"ב-10:00{LRM}–{LRM}11:00"


def test_a_link_never_carries_another_sites_address_as_its_words():
    html = _inline("בדקו כאן mehamakor.co.il/login: https://other.example/x")
    assert ">לקישור</a>" in html
    assert ">mehamakor" not in html and "mehamakor.co.il/login:" in html


def test_the_text_part_that_leaves_is_marked(monkeypatch):
    sent = {}
    monkeypatch.setattr(email_service.settings, "resend_api_key", "re_x")
    monkeypatch.setattr(
        email_service,
        "_route_outside_production",
        lambda to, subject, reply_to, body, html: sent.update(body=body, html=html),
    )
    email_service.send_email_result("a@mehamakor.co.il", "נושא", "שעה 10:00–11:00")
    assert sent["body"] == f"שעה 10:00{LRM}–{LRM}11:00"
    assert _bare_ranges(sent["html"]) == []


def test_a_message_joins_hours_with_a_hyphen_and_no_hidden_mark():
    assert plain_range("18:00", "20:00") == "18:00-20:00"


@pytest.mark.parametrize(
    ("line", "words", "before"),
    [
        (
            "ההזמנה נעצרה. אפשר להזמין שוב בעמוד של בית העסק: https://x.example/a",
            "אפשר להזמין שוב בעמוד של בית העסק",
            "ההזמנה נעצרה. ",
        ),
        ("לא רוצים עדכונים? https://x.example/a", "לא רוצים עדכונים?", ""),
        ("משפט בלי הסבר https://x.example/a", INLINE_URL_LABEL, "משפט בלי הסבר "),
    ],
)
def test_a_link_in_a_sentence_carries_the_words_that_lead_into_it(line, words, before):
    html = text_to_html("נושא", line)
    link = '<a href="https://x.example/a" style="color:#2e6853;font-weight:bold;">'
    assert f"{before}{link}{words}</a>" in html
