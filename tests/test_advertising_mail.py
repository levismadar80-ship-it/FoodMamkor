"""MEH-4467: every advertising email names its sender and a way to reach them,
and goes only to someone who agreed to advertising (s. 30A)."""

import json
from pathlib import Path
from types import SimpleNamespace

from app.routers.marketing import NEWSLETTER_CONSENT_VERSION
from app.services import advertising_mail as ads
from app.services import cart_reminder, holiday_campaigns, notice_copy_en

MESSAGES = Path(__file__).resolve().parent.parent / "frontend/messages"
HE = json.loads((MESSAGES / "he.json").read_text(encoding="utf-8"))
EN = json.loads((MESSAGES / "en.json").read_text(encoding="utf-8"))


def test_the_sender_is_the_operator_named_in_the_terms_and_privacy_page():
    for page in ("privacy", "terms"):
        operator = HE[page]["sections"]["operator"]["operator_value"].rstrip(".")
        assert operator in ads.SENDER_LINE
    assert ads.ADVERTISING_REPLY_TO in ads.SENDER_LINE


def test_the_english_sender_is_the_operator_named_on_the_english_pages():
    for page in ("privacy", "terms"):
        operator = EN[page]["sections"]["operator"]["operator_value"].rstrip(".")
        assert f"({operator})" in notice_copy_en.SENDER_LINE


def test_todays_newsletter_form_says_advertising_and_counts():
    assert NEWSLETTER_CONSENT_VERSION in ads.NEWSLETTER_ADVERTISING_VERSIONS
    assert "פרסומת" in HE["privacy"]["collection_notice"]["newsletter"]


def test_both_emails_carry_the_sender_line():
    campaign = SimpleNamespace(
        subject="ט״ו בשבט מתקרב",
        body="פירות יבשים.",
        cta_path="/he",
        holiday_key="tu_bishvat",
    )
    mails = [
        holiday_campaigns.render(campaign, "https://x.test/u"),
        cart_reminder.render_reminder(
            cart_reminder.Reminder(
                "מאפייה", [("k", "לחם", 1)], "https://x.test/p", "https://x.test/u"
            )
        ),
    ]
    for plain, html in mails:
        assert ads.SENDER_LINE in plain
        assert ads.sender_line_html() in html
