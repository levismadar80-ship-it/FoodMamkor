"""MEH-4467: the links in our emails are built and read in one place.

Five emails had their own copy of the «unsubscribe» header, and five routes
their own copy of the landing address. Links already sent must keep working,
so the exact old shapes are written out here.
"""

from pathlib import Path

import pytest
from joserfc import jwt as jose_jwt
from joserfc.jwk import OctKey

from app.config import settings
from app.services import unsubscribe_links
from app.services import email_link_token, weekly_owner_summary

APP = Path(__file__).resolve().parents[1] / "backend" / "app"
SHOP = "7a3c1f0e-0000-4000-8000-000000000001"


def _signed(payload):
    key = OctKey.import_key(settings.secret_key.encode())
    return jose_jwt.encode({"alg": settings.algorithm}, payload, key)


def test_links_already_sent_still_open():
    old = _signed({"sub": "a@example.com", "scope": "newsletter_unsubscribe"})
    assert unsubscribe_links.create_unsubscribe_token("a@example.com") == old
    assert unsubscribe_links.decode_unsubscribe_token(old) == "a@example.com"
    old = _signed({"sub": SHOP, "scope": "weekly_summary_unsubscribe"})
    assert weekly_owner_summary.create_unsubscribe_token(SHOP) == old
    assert str(weekly_owner_summary.decode_unsubscribe_token(old)) == SHOP


@pytest.mark.parametrize(
    "payload",
    [
        {"sub": SHOP, "scope": "access"},
        {"sub": SHOP},
        {"scope": "weekly_summary_unsubscribe"},
        {"sub": "", "scope": "weekly_summary_unsubscribe"},
        {"sub": "", "scope": "newsletter_unsubscribe"},
    ],
)
def test_any_other_token_stops_nothing(payload):
    token = _signed(payload)
    assert unsubscribe_links.decode_unsubscribe_token(token) is None
    assert weekly_owner_summary.decode_unsubscribe_token(token) is None


def test_the_header_and_the_page_keep_their_shape(monkeypatch):
    monkeypatch.setattr(settings, "frontend_url", "https://site.example/")
    assert email_link_token.token_page("/stop", "a&b") == (
        "https://site.example/stop?token=a%26b"
    )
    assert email_link_token.one_click_headers("/stop/one-click", "a.b") == {
        "List-Unsubscribe": "<https://site.example/api/stop/one-click?token=a.b>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }


def test_nothing_builds_the_header_by_itself():
    writers = [
        path.relative_to(APP).as_posix()
        for path in APP.rglob("*.py")
        if '"List-Unsubscribe-Post":' in path.read_text(encoding="utf-8")
    ]
    assert writers == ["services/email_link_token.py"]
