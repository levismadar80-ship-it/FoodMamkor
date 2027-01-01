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
from app.utils.clock import utc_now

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
    assert (
        svc._send_one(_campaign(), "someone@mehamakor.co.il", svc.campaign_sender())
        == "sent"
    )
    assert payloads[0]["from"] == NEWS
    assert payloads[0]["reply_to"] == "contact@mehamakor.co.il"


@pytest.mark.parametrize("value", [None, "", "   "])
def test_without_a_value_a_campaign_leaves_from_the_usual_address(
    payloads, monkeypatch, value
):
    if value is None:
        monkeypatch.delenv(NAME, raising=False)
    else:
        monkeypatch.setenv(NAME, value)
    assert (
        svc._send_one(_campaign(), "someone@mehamakor.co.il", svc.campaign_sender())
        == "sent"
    )
    assert payloads[0]["from"] == USUAL
    # An answer reaches a mailbox from the usual address too (MEH-4467).
    assert payloads[0]["reply_to"] == "contact@mehamakor.co.il"


def test_every_other_email_keeps_the_usual_address(payloads, monkeypatch):
    monkeypatch.setenv(NAME, NEWS)
    send_email("someone@mehamakor.co.il", "הזמנה חדשה", "גוף")
    send_email_result("someone@mehamakor.co.il", "איפוס סיסמה", "גוף")
    assert [p["from"] for p in payloads] == [USUAL, USUAL]


def _run(db, monkeypatch, refuse):
    """One campaign to three people; Resend refuses what ``refuse`` says."""
    tried = []

    def send(to, *_a, sender=None, **_kw):
        tried.append((to, sender))
        return "failed" if refuse(to, sender) else "sent"

    monkeypatch.setenv(NAME, NEWS)
    monkeypatch.setattr(svc, "send_email_result", send)
    monkeypatch.setattr(svc, "recipients", lambda _db: ["a@x.il", "b@x.il", "c@x.il"])
    campaign = _campaign()
    db.add(campaign)
    db.commit()
    return svc._send_campaign(db, campaign, utc_now()), tried


def test_a_refused_address_does_not_lose_the_campaign(db, monkeypatch):
    delivered, tried = _run(db, monkeypatch, lambda _to, sender: sender == NEWS)
    assert delivered == 3
    assert tried == [
        ("a@x.il", NEWS),
        ("a@x.il", None),
        ("b@x.il", None),
        ("c@x.il", None),
    ]


def test_one_failure_later_on_changes_nothing_for_the_rest(db, monkeypatch):
    delivered, tried = _run(db, monkeypatch, lambda to, _sender: to == "b@x.il")
    assert delivered == 2
    assert tried == [("a@x.il", NEWS), ("b@x.il", NEWS), ("c@x.il", NEWS)]
