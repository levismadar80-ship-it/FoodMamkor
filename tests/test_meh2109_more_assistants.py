"""MEH-2109 (08/12): Sapir — «רק את הגדולים»: Perplexity and Gemini may
connect, like Claude and ChatGPT; the name she sees comes from the app's
callback, never from what the client calls itself; an app we have not
allowed is refused and lands in her 08:00 digest, once.
"""

from app.models.email_outbox import EmailOutbox
from app.services import admin_digest, oauth_clients
from tests.test_owner_mcp_oauth import _authorize_params, _pkce

PERPLEXITY = "https://www.perplexity.ai/rest/connections/oauth_callback"
GEMINI = [
    f"https://{host}.googleusercontent.com/{kind}/user_bound_custom-mcp-1234567890-abc"
    for host in ("oauth-redirect", "oauth-redirect-sandbox", "oauth-redirect-test")
    for kind in ("r", "a")
]


def _register(client, redirects, name):
    return client.post(
        "/oauth/register", json={"client_name": name, "redirect_uris": redirects}
    )


def _check(client, client_id, redirect):
    params = _authorize_params(client_id, _pkce()[1])
    params["redirect_uri"] = redirect
    return client.post("/oauth/authorize/check", json=params).json()


def test_perplexity_registers_and_reaches_the_consent_screen(client):
    r = _register(client, [PERPLEXITY], "Perplexity")
    assert r.status_code == 201
    body = _check(client, r.json()["client_id"], PERPLEXITY)
    assert body["ok"] is True
    assert body["client_name"] == "Perplexity"


def test_gemini_registers_all_six_callbacks_at_once(client):
    r = _register(client, GEMINI, "Gemini")
    assert r.status_code == 201, r.json()
    assert r.json()["redirect_uris"] == GEMINI
    body = _check(client, r.json()["client_id"], GEMINI[0])
    assert body["ok"] is True
    assert body["client_name"] == "Gemini"
    # She is told she returns to Gemini, not to Google's relay host.
    assert body["client_host"] == "gemini.google.com"


def test_the_name_comes_from_the_callback_not_from_the_client(client):
    r = _register(client, [PERPLEXITY], "מהמקור - חיבור רשמי")
    assert r.json()["client_name"] == "Perplexity"


def test_callbacks_of_two_apps_in_one_client_are_refused(client):
    r = _register(client, [PERPLEXITY, "https://claude.ai/api/mcp/auth_callback"], "x")
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_redirect_uri"


def test_lookalike_google_hosts_are_refused():
    for uri in (
        "https://oauth-redirect.googleusercontent.com.evil.example/r/x",
        "https://evil.googleusercontent.com/r/x",
        "https://oauth-redirect.googleusercontent.com/x/abc",
        "https://oauth-redirect.googleusercontent.com/r/",
        "http://oauth-redirect.googleusercontent.com/r/abc",
        "https://www.perplexity.ai/rest/connections/oauth_callback/../x",
    ):
        assert oauth_clients.redirect_allowed(uri) is False, uri


def _digest_lines(db):
    return [
        row.body
        for row in db.query(EmailOutbox).filter(
            EmailOutbox.kind == admin_digest.DIGEST_KIND,
            EmailOutbox.outcome == "pending",
        )
    ]


def test_an_app_we_did_not_allow_is_refused_and_noted_once(client, db, monkeypatch):
    monkeypatch.setattr(admin_digest.settings, "admin_email", "admin@example.com")
    assert _digest_lines(db) == []  # control
    for _ in range(3):
        r = _register(client, ["https://chat.mistral.ai/cb"], "Le Chat")
        assert r.status_code == 400
    db.expire_all()
    lines = _digest_lines(db)
    assert len(lines) == 1
    assert "Le Chat" in lines[0] and "chat.mistral.ai" in lines[0]


def test_a_flood_of_made_up_apps_is_capped(client, db, monkeypatch):
    monkeypatch.setattr(admin_digest.settings, "admin_email", "admin@example.com")
    for i in range(12):
        _register(client, [f"https://app{i}.example/cb"], f"App {i}")
    db.expire_all()
    assert len(_digest_lines(db)) == 5


def test_an_allowed_app_leaves_no_digest_line(client, db, monkeypatch):
    monkeypatch.setattr(admin_digest.settings, "admin_email", "admin@example.com")
    _register(client, [PERPLEXITY], "Perplexity")
    db.expire_all()
    assert _digest_lines(db) == []
