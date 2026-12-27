"""MEH-4900: a name inside one of our messages is one line of plain words.

Every message builder gets the name from one of a few validators, and a few
builders also read rows written before the validators had the rule.
"""

from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.models.email_outbox import EmailOutbox
from app.routers import marketing
from app.schemas.product_order_buy import OrderCreateIn
from app.schemas.product_order_custom import CustomRequestIn
from app.schemas.schemas import _sanitized_business_name, _sanitized_person_name
from app.schemas.site import ContactIn
from app.services import (
    admin_digest,
    auth_notifications,
    kashrut_text_claims,
    product_order_repeat,
    report_notifications,
    sanitization,
)
from app.services.email_layout import hi_line
from app.services.group_buy_pickup_text import note_lines

LINK = "https://example.org/x"


@pytest.mark.parametrize(
    ("typed", "kept"),
    [
        ("דנה כהן", "דנה כהן"),
        (f"דנה {LINK} כהן", "דנה כהן"),
        (f"דנה\n\nכהן {LINK.upper()}", "דנה כהן"),
        ("  דנה \t כהן ", "דנה כהן"),
        ("מאפיית St. John", "מאפיית St. John"),
    ],
)
def test_plain_name(typed, kept):
    assert sanitization.plain_name(typed) == kept
    assert _sanitized_business_name(typed) == kept
    assert _sanitized_person_name(typed) == kept
    assert OrderCreateIn._real_name(typed) == kept
    assert CustomRequestIn._real_name(typed) == kept


def test_a_bare_domain_is_not_a_link_in_a_persons_name():
    typed, kept = "דנה www.example.org", "דנה www. example. org"
    assert _sanitized_person_name(typed) == kept
    assert OrderCreateIn._real_name(typed) == kept
    assert CustomRequestIn._real_name(typed) == kept
    assert _sanitized_person_name("J. R. כהן") == "J. R. כהן"
    # a business can really be called by its site's name
    assert _sanitized_business_name("Example.org") == "Example.org"


def test_a_split_address_is_not_put_back_together():
    assert "://" not in sanitization.unlinked("hthttps://tps://example.org")


@pytest.mark.parametrize("check", [_sanitized_business_name, _sanitized_person_name])
def test_a_name_that_is_only_an_address_is_refused(check):
    with pytest.raises(ValueError):
        check(LINK)


def test_contact_name():
    base = {"email": "a@example.com", "message": f"שלום {LINK}"}
    msg = ContactIn(name=f"דנה {LINK}", **base)
    assert msg.name == "דנה"
    assert LINK in msg.message  # the visitor's own words stay whole
    with pytest.raises(ValidationError):
        ContactIn(name=LINK, **base)


@pytest.mark.parametrize(
    ("name", "greeting"),
    [
        ("דנה כהן", "היי דנה,"),
        (f"{LINK} דנה", "היי דנה,"),
        ("example.org דנה", "היי דנה,"),
        (LINK, "היי,"),
        (None, "היי,"),
    ],
)
def test_greeting_of_an_older_row(name, greeting):
    assert hi_line(sanitization.first_name_of(name)) == greeting


def test_repeat_emails_clean_the_customer_name():
    row = SimpleNamespace(customer_name=f"דנה\n{LINK} כהן")
    assert product_order_repeat._repeat_customer(row) == "דנה כהן"
    row.customer_name = LINK
    assert product_order_repeat._repeat_customer(row) == "לקוח"


def test_digest_row_is_one_line(db, monkeypatch):
    monkeypatch.setattr(admin_digest.settings, "admin_email", "admin@example.com")
    for line in (" one\ntwo\r\n three ", "one two  three"):
        admin_digest.defer_in(db, admin_digest.APPROVE, line)
        db.flush()
    bodies = [row.body for row in db.query(EmailOutbox)]
    assert bodies == ["one two three"]  # the same news twice is one line


def test_new_business_email_keeps_one_line_per_value(monkeypatch):
    sent = []
    monkeypatch.setattr(auth_notifications.settings, "admin_email", "admin@example.com")
    monkeypatch.setattr(auth_notifications.settings, "admin_whatsapp_to", "")
    monkeypatch.setattr(
        auth_notifications, "send_email", lambda *a, **k: sent.append(a)
    )
    auth_notifications.notify_admin_new_producer("מאפייה\nשורה", "חיפה\nשורה")
    _, subject, body = sent[0]
    assert "\n" not in subject
    assert len(body.splitlines()) == 2


def test_welcome_message_has_a_daily_cap_per_phone(monkeypatch):
    sent = []
    monkeypatch.setattr(auth_notifications, "_producer_wa_preflight", lambda *a: True)
    monkeypatch.setattr(
        auth_notifications, "send_template", lambda to, *a, **k: sent.append(to) or True
    )
    # Two spellings of one number are one number.
    phones = ["0541234900", "+972541234900", "054-123-4900"]
    assert [auth_notifications.notify_producer_registered("א", p) for p in phones] == [
        True,
        True,
        False,
    ]
    assert auth_notifications.notify_producer_registered("א", "0541234901") is True
    assert len(sent) == 3


def test_welcome_message_has_no_link_in_the_name(monkeypatch):
    sent = []
    monkeypatch.setattr(auth_notifications, "_producer_wa_preflight", lambda *a: True)
    monkeypatch.setattr(
        auth_notifications, "send_template", lambda to, t, **k: sent.append(t) or True
    )
    auth_notifications.notify_producer_registered("Example.org", "0541234903")
    assert sent[0].producer_name == "Example. org"


def test_welcome_message_is_sent_when_the_counter_is_down(monkeypatch):
    def down(*a):
        raise ConnectionError

    monkeypatch.setattr(auth_notifications.limiter._limiter, "hit", down)
    assert auth_notifications._welcome_allowed("972541234902") is True


def test_contact_email_shows_the_text_without_making_links(monkeypatch):
    sent = {}
    monkeypatch.setattr(marketing.settings, "contact_email", "inbox@example.com")
    monkeypatch.setattr(marketing, "send_email", lambda *a, **k: sent.update(k))
    text = f"פרטים: {LINK} <b>"
    marketing._send_contact_email(
        SimpleNamespace(id=1, name="דנה", email="a@example.com", message=text), "כללי"
    )
    assert f'href="{LINK}' not in sent["html"]
    assert f"{LINK} &lt;b&gt;" in sent["html"]


def test_a_quoted_address_is_shown_but_is_not_a_link(monkeypatch):
    sent = []
    monkeypatch.setattr(report_notifications.settings, "admin_email", "a@example.com")
    monkeypatch.setattr(
        report_notifications, "send_email", lambda *a, **k: sent.append(a)
    )
    report_notifications.notify_admin_new_report("מאפייה", f"העתיקו מ {LINK}", 1)
    assert "example.org/x" in sent[0][2]
    assert LINK not in sent[0][2]
    line = kashrut_text_claims._claim_line("1", "מאפייה", f"הכול כשר {LINK}")
    assert "example.org/x" in line
    assert LINK not in line


def test_group_buy_notes_are_one_line_each():
    text = note_lines("בשער\n\nמידע: כאן", "עד הבית\nשורה")
    assert text.splitlines() == [
        "הוראות איסוף: בשער מידע: כאן",
        "משלוח: עד הבית שורה",
    ]
