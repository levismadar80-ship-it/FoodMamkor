"""Refs MEH-4467: holiday campaigns leave from their own address.

Bulk mail and the mail about orders share one domain reputation unless they
are sent from different ones. These read the "from" that reaches Resend.
"""

from datetime import UTC, datetime

import pytest
import resend

from app.config import settings
from app.models.holiday_campaigns import HolidayCampaign
from app.services import holiday_campaigns as svc
from app.services.email import send_email, send_email_result

NAME = "EMAIL_MARKETING_FROM_ADDRESS"
NEWS = "מהמקור <news@news.mehamakor.co.il>"
USUAL = "מהמקור <noreply@mehamakor.co.il>"


@pytest.fixture
def payloads(monkeypatch):
    out = []
    monkeypatch.setattr(resend.Emails, "send", lambda params: out.append(params))
    monkeypatch.setattr(settings, "resend_api_key", "re_test")
    monkeypatch.setattr(settings, "email_from_address", USUAL)
    # A real recipient: outside production the guard would drop or redirect it.
    monkeypatch.setattr(
        "app.services.email._route_outside_production",
        lambda to, subject, reply_to, body, html: (to, subject, reply_to, body, html),
    )
    return out


def _campaign():
    return HolidayCampaign(
        holiday_key="tu_bishvat",
        subject="ט״ו בשבט מתקרב",
        body="פירות יבשים מבתי עסק קרובים.",
        cta_path="/he",
        send_at=datetime(2027, 1, 17, 10, 0, tzinfo=UTC),
        status="approved",
    )


def test_a_campaign_leaves_from_the_separate_address(payloads, monkeypatch):
    monkeypatch.setenv(NAME, f"  {NEWS} ")
    assert svc._send_one(_campaign(), "someone@mehamakor.co.il") == "sent"
    assert payloads[0]["from"] == NEWS


@pytest.mark.parametrize("value", [None, "", "   "])
def test_without_a_value_a_campaign_leaves_from_the_usual_address(
    payloads, monkeypatch, value
):
    if value is None:
        monkeypatch.delenv(NAME, raising=False)
    else:
        monkeypatch.setenv(NAME, value)
    assert svc._send_one(_campaign(), "someone@mehamakor.co.il") == "sent"
    assert payloads[0]["from"] == USUAL


def test_every_other_email_keeps_the_usual_address(payloads, monkeypatch):
    monkeypatch.setenv(NAME, NEWS)
    send_email("someone@mehamakor.co.il", "הזמנה חדשה", "גוף")
    send_email_result("someone@mehamakor.co.il", "איפוס סיסמה", "גוף")
    assert [p["from"] for p in payloads] == [USUAL, USUAL]
