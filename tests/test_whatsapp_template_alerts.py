"""MEH-4467: Meta stopping, risking or reclassifying one of our templates mails
the admin at once. Each case goes through the real signed webhook route.
"""

import json

import pytest

from app.config import settings
from app.services import whatsapp_template_alerts as alerts
from tests.test_meh_509_pr2c_webhook import FAKE_APP_SECRET, _sign

STATUS, CATEGORY = alerts.STATUS_FIELD, alerts.CATEGORY_FIELD


@pytest.fixture(autouse=True)
def signed(monkeypatch):
    monkeypatch.setattr(settings, "whatsapp_app_secret", FAKE_APP_SECRET)
    monkeypatch.setattr(settings, "admin_email", "admin@example.com")


@pytest.fixture
def mail(monkeypatch):
    sent = []
    monkeypatch.setattr(
        alerts,
        "send_email",
        lambda to, subject, body, **kw: sent.append((subject, body)),
    )
    return sent


def _post(client, field, **value):
    value = {
        "message_template_name": "product_order_ready_v3",
        "message_template_language": "he",
        **value,
    }
    change = {"field": field, "value": value}
    raw = json.dumps({"entry": [{"id": "1", "changes": [change]}]}).encode()
    return client.post(
        "/webhook/whatsapp", content=raw, headers={"X-Hub-Signature-256": _sign(raw)}
    )


@pytest.mark.parametrize(
    ("event", "words"),
    [
        ("PAUSED", "עצרה זמנית"),
        ("DISABLED", "כיבתה"),
        ("REJECTED", "דחתה"),
        ("FLAGGED", "בסיכון"),
    ],
)
def test_a_stopped_template_mails_its_name_and_reason(client, mail, event, words):
    assert _post(client, STATUS, event=event, reason="LOW\nQUALITY").status_code == 200
    ((subject, body),) = mail
    assert words in subject
    assert "product_order_ready_v3 (he)" in body
    assert "הסיבה שמטא נתנה: LOW QUALITY" in body


@pytest.mark.parametrize("reason", ["NONE", None])
def test_no_reason_line_when_meta_gave_none(client, mail, reason):
    _post(client, STATUS, event="PAUSED", reason=reason)
    assert "הסיבה" not in mail[0][1]


@pytest.mark.parametrize(
    ("value", "words"),
    [
        ({"previous_category": "UTILITY", "new_category": "MARKETING"}, "שינתה"),
        (
            {"new_category": "UTILITY", "correct_category": "MARKETING"},
            "עומדת לשנות",
        ),
        (
            {"previous_category": "UTILITY", "new_category": "AUTHENTICATION"},
            "לקוד אימות",
        ),
    ],
)
def test_a_move_to_another_type_is_told(client, mail, value, words):
    _post(client, CATEGORY, **value)
    assert words in mail[0][0]


@pytest.mark.parametrize(
    ("field", "value"),
    [
        (STATUS, {"event": "APPROVED"}),
        (STATUS, {"event": ["PAUSED"]}),
        (STATUS, {}),
        (CATEGORY, {"previous_category": "MARKETING", "new_category": "UTILITY"}),
        ("messages", {"event": "PAUSED"}),
    ],
)
def test_nothing_to_act_on_sends_nothing(client, mail, field, value):
    assert _post(client, field, **value).status_code == 200
    assert mail == []


def test_a_mail_that_breaks_still_answers_meta(client, monkeypatch):
    def broken(*a, **kw):
        raise RuntimeError("mail is down")

    monkeypatch.setattr(alerts, "send_email", broken)
    assert _post(client, STATUS, event="PAUSED").status_code == 200
