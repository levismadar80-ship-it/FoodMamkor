"""MEH-4357: customer emails do not push cancelling.

Sapir 06/12: a message to a customer does not invite her to cancel. The sign-up
confirmation's button goes to the details, the cancel link is one quiet line
(a visitor without an account has no other way to cancel), and the group-buy
join confirmation no longer offers a cancel.
"""

from datetime import datetime

from app.services import group_buy_notifications, registration_emails
from app.services.registration_emails import VisitorEmail, compose_visitor_confirmation

ITEM = "https://mehamakor.co.il/events/e1"
CANCEL = "https://mehamakor.co.il/registration/tok"


def _confirmation():
    return compose_visitor_confirmation(
        VisitorEmail(
            title="יום פתוח",
            date_text="17.11.2026",
            time_text="10:00",
            place="חדרה",
            host_name="מאפיית הגליל",
            item_url=ITEM,
            cancel_url=CANCEL,
        )
    )


def _button_href(html: str) -> str:
    """The href of the frame's one outlined button (the only 2px border link)."""
    marker = "border:2px solid #2e6853"
    i = html.index(marker)
    start = html.rindex('href="', 0, i) + len('href="')
    return html[start : html.index('"', start)]


def test_the_confirmation_button_goes_to_the_details_not_the_cancel():
    mail = _confirmation()
    assert _button_href(mail.html) == ITEM
    assert "לפרטים" in mail.html
    assert "ביטול ההרשמה" not in mail.html


def test_the_confirmation_keeps_the_cancel_link_as_one_quiet_line():
    mail = _confirmation()
    assert f"צריך לבטל? {CANCEL}" in mail.body
    assert CANCEL in mail.html
    assert "כדאי לבטל" not in mail.body and "לא תוכלו להגיע" not in mail.body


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


def test_the_reminder_button_goes_to_the_details_and_cancel_is_a_quiet_line(
    monkeypatch,
):
    from app.services.registration_emails import RegistrantEmail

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
            item_url=ITEM,
        ),
    )
    assert _button_href(out[0]) == ITEM
    assert f'צריך לבטל? <a href="{CANCEL}"' in out[0]
