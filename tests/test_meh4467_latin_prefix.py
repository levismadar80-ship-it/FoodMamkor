"""
Module:   test_meh4467_latin_prefix
Purpose:  A Hebrew prefix gets a hyphen before a Latin name in every email and
          push («הסל ב-Hill Bakery»), and a link or a Hebrew name is untouched.
Touches:  nothing (pure functions; Resend's call is replaced).
Related:  backend/app/services/latin_prefix.py
History:  MEH-4467 (creation)
"""

import re

import pytest

from app.services import email as email_service
from app.services.admin_producer_emails import _producer_approved_html
from app.services.email_layout import frame
from app.services.latin_prefix import html_hyphen_before_latin, hyphen_before_latin


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("הסל בHill Bakery לא נאסף", "הסל ב-Hill Bakery לא נאסף"),
        ("\"קמח\" מMill", "\"קמח\" מ-Mill"),
        ("קפהCafe", "קפהCafe"),
        ("הסל במאפיית הגליל", "הסל במאפיית הגליל"),
        ("ב-Hill", "ב-Hill"),
        ("https://x.co/הabc", "https://x.co/הabc"),
    ],
)
def test_the_rule(text, expected):
    assert hyphen_before_latin(text) == expected


def test_the_frame_leaves_a_link_as_it_is():
    html = frame("הסל בHill", '<a href="https://x.co/?q=בHill">להזמנה מHill</a>')
    assert ">הסל ב-Hill</h1>" in html
    assert 'href="https://x.co/?q=בHill">להזמנה מ-Hill</a>' in html


def test_a_name_inside_a_link_gets_the_hyphen_before_the_link():
    html = html_hyphen_before_latin(
        'לפנות ל<a href="/x"><b>Hill</b></a> או ל<b>גליל</b>'
    )
    assert html == 'לפנות ל-<a href="/x"><b>Hill</b></a> או ל<b>גליל</b>'


def test_the_subject_and_the_text_part(monkeypatch):
    sent = {}
    monkeypatch.setattr(email_service.settings, "resend_api_key", "re_test")
    monkeypatch.setattr(
        email_service, "_route_outside_production", _as_in_production(email_service)
    )
    monkeypatch.setattr(
        email_service, "_call_resend", lambda _r, params: sent.update(params) or {}
    )
    email_service.send_email("a@mehamakor.co.il", "הסל בHill בוטל", "הסל בHill בוטל.")
    assert sent["subject"] == "הסל ב-Hill בוטל"
    assert "הסל ב-Hill בוטל." in sent["text"]


def _as_in_production(_service):
    return lambda to, subject, reply_to, body, html: (to, subject, reply_to, body, html)


def test_every_table_of_the_approval_email_is_layout_only():
    html = _producer_approved_html("מאפיית הגליל", "galil")
    assert all("presentation" in tag for tag in re.findall(r"<table[^>]*>", html))
