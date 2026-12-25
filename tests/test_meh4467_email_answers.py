"""MEH-4467: who an answer to an email reaches, and what the server fetches.

The default (every email → the support mailbox) is in
test_submission_confirmation_email.py; the staging guard that drops it is in
test_meh3402_outbound_guard.py.
"""

from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.config import settings
from app.routers import marketing
from app.services.oauth_verifiers import upload_google_avatar_or_none


def _calls(monkeypatch):
    sent = []
    monkeypatch.setattr(
        marketing, "send_email", lambda *args, **kw: sent.append((args, kw))
    )
    return sent


def test_answering_a_contact_message_writes_to_the_visitor(monkeypatch):
    sent = _calls(monkeypatch)
    monkeypatch.setattr(settings, "contact_email", "contact@sample.co.il")
    msg = SimpleNamespace(id="1", name="דנה", email="dana@sample.co.il", message="שאלה")
    marketing._send_contact_email(msg, "שאלה כללית")
    assert sent[0][1]["reply_to"] == "dana@sample.co.il"


def test_the_newsletter_welcome_has_a_one_click_unsubscribe(monkeypatch):
    """Like every other email to a list, so Gmail shows its own button."""
    sent = _calls(monkeypatch)
    marketing._send_newsletter_welcome("dana@sample.co.il")
    headers = sent[0][1]["headers"]
    assert headers["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert "/newsletter/unsubscribe/one-click?token=" in headers["List-Unsubscribe"]


@pytest.mark.parametrize(
    "url",
    [
        "http://lh3.googleusercontent.com/a.jpg",
        "https://169.254.169.254/latest/meta-data",
        "https://googleusercontent.com.evil.example/a.jpg",
        "https://evilgoogleusercontent.com/a.jpg",
        "https://9.8.7.6.bc.googleusercontent.com/a.jpg",
        "https://lh3.googleusercontent.com@evil.example/a.jpg",
        "https://[::1].googleusercontent.com/a.jpg",
    ],
)
def test_a_profile_photo_is_fetched_from_google_only(url, monkeypatch):
    monkeypatch.setattr(settings, "cloudinary_cloud_name", "test-cloud")
    with patch("httpx.stream") as stream:
        assert upload_google_avatar_or_none(url) is None
    stream.assert_not_called()
