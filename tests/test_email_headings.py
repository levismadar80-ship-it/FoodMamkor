"""Every email's green heading says what the email is about (screen survey
23/12, topic 9). A greeting («שלום דנה,») belongs in the body: as a heading it
says nothing, and it was the largest line of nine emails.

Each case runs the real sender or builder and reads the rendered heading.
"""

import re

import pytest

from app.config import settings
from app.services import auth_emails, owner_detach, staff_emails
from app.services.admin_producer_emails import (
    _producer_approved_html,
    _producer_rejected_html,
)

BUSINESS = '<b>מאפייה</b> & "בנים"'
BUSINESS_HTML = "&lt;b&gt;מאפייה&lt;/b&gt; &amp; &quot;בנים&quot;"
LINK = "https://x.example/t"

_HEADING = re.compile(r"font-size:19px;font-weight:bold;line-height:1\.4;\">(.*?)</td>")
_GREETING = re.compile(r"^(שלום|היי|הי)\b")


@pytest.fixture
def sent(monkeypatch):
    """The html of whatever the sender under test hands to send_email."""
    box: dict = {}

    def capture(to, subject, body, html=None, **kwargs):
        box.update(subject=subject, body=body, html=html)

    for module in (auth_emails, owner_detach, staff_emails):
        monkeypatch.setattr(module, "send_email", capture)
    monkeypatch.setattr(settings, "resend_api_key", "re_test", raising=False)
    return box


def _from_sender(send):
    def render(sent):
        send()
        return sent["html"]

    return render


TO = "a@example.com"
CASES = {
    "reset": (
        _from_sender(lambda: auth_emails.send_reset_email(TO, "דנה", LINK)),
        "איפוס סיסמה",
        "שלום דנה,",
    ),
    "verify": (
        _from_sender(lambda: auth_emails.send_verify_email(TO, "דנה", "tok")),
        "אימות כתובת המייל",
        "שלום דנה,",
    ),
    "welcome_consumer": (
        _from_sender(lambda: auth_emails.send_welcome_email(TO, "דנה לוי")),
        "ברוכים הבאים למהמקור",
        "שלום דנה,",
    ),
    "welcome_producer": (
        _from_sender(lambda: auth_emails.send_welcome_email(TO, "דנה", "producer")),
        "ברוכים הבאים למהמקור",
        "שלום דנה,",
    ),
    "owner_invite": (
        _from_sender(
            lambda: auth_emails.send_owner_invite_email(TO, "דנה", BUSINESS, LINK)
        ),
        f"החנות של {BUSINESS_HTML} במהמקור מוכנה, נשאר רק לאשר",
        "היי דנה,",
    ),
    "staff_invite": (
        _from_sender(lambda: staff_emails.send_staff_invite_email(TO, BUSINESS, LINK)),
        f"הזמנה לטפל בהזמנות של {BUSINESS_HTML} במהמקור",
        "שלום,",
    ),
    "owner_detached": (
        _from_sender(
            lambda: owner_detach.send_owner_detached_email(TO, "דנה", BUSINESS)
        ),
        f"החשבון כבר לא מחובר לחנות של {BUSINESS_HTML} במהמקור",
        "היי דנה,",
    ),
    "approved": (
        lambda sent: _producer_approved_html(BUSINESS, "bakery"),
        f"העסק &quot;{BUSINESS_HTML}&quot; אושר במהמקור",
        "היי,",
    ),
    "rejected": (
        lambda sent: _producer_rejected_html(BUSINESS, "חסר פרט"),
        f"בקשת ההצטרפות של &quot;{BUSINESS_HTML}&quot; לא אושרה בשלב זה",
        f"שלום {BUSINESS_HTML},",
    ),
}


@pytest.mark.parametrize("case", CASES)
def test_the_heading_says_what_the_email_is_about(case, sent):
    render, heading, greeting = CASES[case]
    html = render(sent)

    found = _HEADING.findall(html)
    assert len(found) == 1, found
    assert not _GREETING.match(found[0]), f"the heading is only a greeting: {found[0]}"
    assert found[0] == heading

    # The greeting is still there, once, under the heading.
    assert html.count(greeting) == 1
    assert html.index(greeting) > html.index(found[0])


@pytest.mark.parametrize("case", CASES)
def test_the_inbox_preview_does_not_repeat_the_heading(case, sent):
    """The preview line is the first sentence of the body, as in the emails
    sent from plain text. Without it an inbox shows the heading again."""
    render, heading, _ = CASES[case]
    html = render(sent)
    preview = re.search(r"mso-hide:all;[^>]*>(.*?)</div>", html)
    assert preview, "no preview line"
    assert preview.group(1).strip() and preview.group(1) != heading
    assert "<b>" not in preview.group(1)


def test_the_staff_invite_button_does_not_read_as_approving_an_order(sent):
    """«לאישור ההזמנה» is the order emails' label for approving an order."""
    html = CASES["staff_invite"][0](sent)
    assert ">לאישור ההצטרפות</a>" in html
    assert "לאישור ההזמנה" not in html
