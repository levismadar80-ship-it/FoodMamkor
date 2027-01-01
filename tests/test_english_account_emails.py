"""
Module:   test_english_account_emails
Purpose:  A customer who acts on the English site (/en) gets the emails about
          her account in English, and their links open English pages. A request
          with no `?locale=` keeps the Hebrew emails.
Touches:  the test database, through the real routes (the sends are replaced).
Does NOT: check that the English says what the Hebrew says: a person read the
          two side by side (the PR). It does check that no text is missing.
Related:  backend/app/services/auth_emails.py, auth_email_copy*.py,
          buyer_language.py, frontend/__tests__/AccountEmailLocale.test.js
History:  MEH-4467 (creation)
"""

import re
from dataclasses import replace

import pytest
import resend

from app.config import settings
from app.data.site_languages import DEFAULT_LANGUAGE, LANGUAGES
from app.models import User
from app.routers import auth as auth_router
from app.routers import users_me
from app.services import auth_email_copy as hebrew
from app.services import auth_emails
from app.services.buyer_language import account_words
from app.services.email_layout import text_to_html
from tests.conftest import auth_header, make_user

HEBREW = re.compile(r"[\u0590-\u05FF]")
OLD = "Zx7Yp9Mq2Lr4"
NEW = "Qw8Er5Ty3Ui6"
SIGN_UP = {
    "terms_accepted": True,
    "email": "dana@example.com",
    "name": "Dana Levi",
    "password": NEW,
}


@pytest.fixture
def sent(monkeypatch):
    """What each sender hands to the mail service: {kind: (subject, text, html)}."""
    out = {}

    def fake(to, subject, body, html=None, kind=None, **_):
        out[kind] = (subject, body, html or text_to_html(subject, body))

    monkeypatch.setattr(settings, "resend_api_key", "test-key")
    # With a key, a route's other emails (to the admin) would call the service.
    monkeypatch.setattr(resend.Emails, "send", lambda _: {"id": "none"})
    # A deleted account also leaves the newsletter list.
    monkeypatch.setattr(resend.Contacts, "get", lambda **_: {})
    monkeypatch.setattr(resend.Contacts, "remove", lambda **_: {})
    monkeypatch.setattr(auth_emails, "send_email", fake)
    return out


# --- one request for each email ---------------------------------------------------


def _sign_up(client, db, q):
    return client.post(f"/auth/register{q}", json=SIGN_UP)


def _taken(client, db, q):
    make_user(db, email=SIGN_UP["email"], name="Dana")
    return client.post(f"/auth/register{q}", json=SIGN_UP)


def _taken_by_google(client, db, q):
    user = make_user(db, email=SIGN_UP["email"], name="Dana")
    user.google_id, user.password_hash = "g-1", None
    db.commit()
    return client.post(f"/auth/register{q}", json=SIGN_UP)


def _oauth(provider):
    return lambda client, db, q: client.post(
        f"/auth/{provider}{q}", json={"id_token": "x", "terms_accepted": True}
    )


def _signed_in(method, path, body=None, **user):
    def ask(client, db, q):
        me = make_user(db, name="Dana Levi", **user)
        return client.request(
            method, f"{path}{q}", json=body, headers=auth_header(me)
        )

    return ask


def _forgot(client, db, q):
    make_user(db, email="dana@example.com", name="Dana")
    return client.post(f"/auth/forgot-password{q}", json={"email": "dana@example.com"})


def _reset(client, db, q):
    _forgot(client, db, "")
    link = _last_link["reset"]
    return client.post(
        f"/auth/reset-password{q}", json={"token": link, "new_password": NEW}
    )


def _move(client, db, q):
    """The old address is told when the link in the new one is used."""
    me = make_user(db, name="Dana Levi")
    # The site writes her language down while she is signed in (users.locale).
    me.locale = q.partition("locale=")[2] or None
    db.commit()
    r = client.patch(
        f"/users/me{q}",
        json={"email": "new@example.com", "current_password": OLD},
        headers=auth_header(me),
    )
    assert r.status_code == 200, r.text
    return client.post("/auth/verify-email", json={"token": _last_link["verify"]})


_last_link = {}

EMAILS = {
    "sign up: verify": (_sign_up, "verify_email"),
    "sign up: welcome": (_sign_up, "welcome"),
    "sign up with Google": (_oauth("google"), "welcome"),
    "sign up with Apple": (_oauth("apple"), "welcome"),
    "address taken": (_taken, "duplicate_signup"),
    "address taken, Google": (_taken_by_google, "duplicate_signup"),
    "verify again": (
        _signed_in("POST", "/auth/resend-verify", email_verified=False),
        "verify_email",
    ),
    "forgot password": (_forgot, "password_reset"),
    "password reset": (_reset, "password_changed"),
    "password changed": (
        _signed_in(
            "PATCH",
            "/users/me/password",
            {"current_password": OLD, "new_password": NEW},
        ),
        "password_changed",
    ),
    "address changed: old": (_move, "email_changed"),
    "address changed: new": (
        _signed_in(
            "PATCH",
            "/users/me",
            {"email": "new@example.com", "current_password": OLD},
        ),
        "verify_email",
    ),
    "account deleted": (
        _signed_in("POST", "/auth/me/delete", {"password": OLD}),
        "account_deleted",
    ),
}


@pytest.fixture(autouse=True)
def _outside(monkeypatch):
    """No network: Google, Apple, and the raw reset token as the mail got it."""
    monkeypatch.setattr(settings, "google_client_id", "id")
    monkeypatch.setattr(settings, "apple_client_id", "id")
    who = {"sub": "s-1", "email": "dana@example.com", "name": "Dana Levi"}
    monkeypatch.setattr(auth_router, "_verify_google_token", lambda _: who)
    monkeypatch.setattr(auth_router, "_verify_apple_token", lambda _: who)
    real = auth_router._send_reset_email

    def reset(email, name, link, **kwargs):
        _last_link["reset"] = link.split("token=")[1]
        real(email, name, link, **kwargs)

    monkeypatch.setattr(auth_router, "_send_reset_email", reset)
    mail = users_me.send_verify_email

    def verify(email, name, token, **kwargs):
        _last_link["verify"] = token
        mail(email, name, token, **kwargs)

    monkeypatch.setattr(users_me, "send_verify_email", verify)


def _ask(client, db, sent, name, query):
    ask, kind = EMAILS[name]
    answer = ask(client, db, query)
    assert answer.status_code in (200, 204), answer.text
    return sent[kind]


@pytest.mark.parametrize("name", list(EMAILS))
def test_the_english_site_sends_it_in_english(client, db, sent, name):
    subject, body, html = _ask(client, db, sent, name, "?locale=en")
    assert not HEBREW.search(subject + body + html)
    assert '<html dir="ltr" lang="en">' in html
    links = re.findall(re.escape(settings.frontend_url) + r"[^\s\"<]*", body + html)
    assert links, "every account email leads somewhere"
    assert all(x.startswith(f"{settings.frontend_url}/en") for x in links), links


@pytest.mark.parametrize("query", ["", "?locale=he", "?locale=fr"])
@pytest.mark.parametrize("name", list(EMAILS))
def test_any_other_page_sends_it_in_hebrew(client, db, sent, name, query):
    subject, body, html = _ask(client, db, sent, name, query)
    assert HEBREW.search(subject) and '<html dir="rtl" lang="he">' in html
    assert "/en" not in body


def test_a_name_that_is_a_web_address_stays_out_of_the_english_greeting(sent):
    auth_emails.send_reset_email("a@b.co", "evil.com Dana", "https://x/y", locale="en")
    auth_emails.send_verify_email("a@b.co", "www.evil.com", "t", locale="en")
    assert sent["password_reset"][1].startswith("Hello Dana,\n")
    assert sent["verify_email"][1].startswith("Hello,\n")


def test_the_password_email_names_the_devices_that_still_sign_in(sent):
    auth_emails.send_password_changed_notice("a@b.co", passkeys=2, locale="en")
    _, body, html = sent["password_changed"]
    assert "Devices on the list: 2." in body
    assert f"{settings.frontend_url}/en/settings" in html


def test_a_business_reads_its_welcome_in_hebrew(sent):
    auth_emails.send_welcome_email("a@b.co", "Dana", "producer", locale="en")
    assert HEBREW.search(sent["welcome"][0])


def test_a_new_language_is_one_entry_and_its_texts(client, db, sent, monkeypatch):
    entry = replace(LANGUAGES["en"], rtl=True, brand="Marque", team="Equipe")
    monkeypatch.setitem(LANGUAGES, "fr", entry)
    _, body, html = _ask(client, db, sent, "forgot password", "?locale=fr")
    assert "/fr/reset-password?token=" in body
    assert '<html dir="rtl" lang="fr">' in html and ">Marque<" in html
    assert db.query(User).one().reset_token


@pytest.mark.parametrize("locale", [k for k in LANGUAGES if k != DEFAULT_LANGUAGE])
def test_no_account_text_is_missing(locale):
    twin = account_words(locale)
    names = {n for n in vars(hebrew) if re.fullmatch(r"[A-Z][A-Z_]+", n)}
    assert names == {n for n in vars(twin) if re.fullmatch(r"[A-Z][A-Z_]+", n)}
    for name in names:
        ours, theirs = getattr(hebrew, name), getattr(twin, name)
        assert not HEBREW.search(theirs), name
        # The same facts are filled in: a missing one is dropped silently.
        assert set(re.findall(r"\{(\w+)\}", ours)) == set(
            re.findall(r"\{(\w+)\}", theirs)
        ), name


def test_a_link_with_no_words_of_its_own_is_named_in_her_language():
    body = "Bring https://x.example/map with you.\n\nhttps://x.example/a"
    html = text_to_html("Title", body, lang="en")
    assert ">Open link<" in html and ">Open<" in html
    assert not HEBREW.search(html)
    hebrew_html = text_to_html("כותרת", body)
    assert ">לקישור<" in hebrew_html and ">לפתיחה<" in hebrew_html
