"""MEH-4357: customer emails do not push cancelling.

Sapir 06/12: a message to a customer does not invite her to cancel. MEH-4337
already made the sign-up and rescue cancel links quiet lines («ביטול ההרשמה»,
«ביטול השריון»). This adds: the group-buy join confirmation no longer offers a
cancel, and the evening-before reminder links to the item's page.
"""

from datetime import datetime

from app.services import group_buy_notifications, registration_emails
from app.services.registration_emails import RegistrantEmail

ITEM = "https://mehamakor.co.il/events/e1"
CANCEL = "https://mehamakor.co.il/registration/tok"


def _reminder(monkeypatch, item_url: str) -> str:
    out = []
    monkeypatch.setattr(
        registration_emails, "send_email", lambda *a, **k: out.append(k["html"])
    )
    registration_emails.send_registration_reminder(
        "a@example.com",
        RegistrantEmail(
            title="יום פתוח",
            date_text="17.11.2026",
            time_text="10:00",
            place="חדרה",
            host_name="מאפיית הגליל",
            cancel_url=CANCEL,
            item_url=item_url,
        ),
    )
    return out[0]


def test_the_group_buy_join_confirmation_does_not_offer_a_cancel(monkeypatch):
    sent = []
    monkeypatch.setattr(
        group_buy_notifications,
        "send_email",
        lambda to, subject, body, **kw: sent.append(body),
    )
    group_buy_notifications.notify_participant_joined(
        "a@example.com", "קמח מלא", 2, 3, 10, datetime(2026, 12, 20, 10, 0), "gb1"
    )
    assert len(sent) == 1
    assert "לבטל" not in sent[0]
    assert "gb1" in sent[0]  # the group's page link stays


def test_the_reminder_links_to_the_item_and_keeps_the_cancel_quiet(monkeypatch):
    html = _reminder(monkeypatch, ITEM)
    assert f'href="{ITEM}"' in html
    assert html.count("border:2px solid #2e6853") == 1  # one button: the event page
    assert f'href="{CANCEL}" style="display:inline-block;background' not in html
    assert f'href="{CANCEL}"' in html and "ביטול ההרשמה" in html


def test_a_reminder_without_an_item_url_has_no_empty_link(monkeypatch):
    html = _reminder(monkeypatch, "")
    assert 'href=""' not in html
