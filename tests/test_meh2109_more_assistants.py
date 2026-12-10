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


# --- rule-5a review (Fable, 08/12) -------------------------------------------


def test_real_length_gemini_ids_fit_the_consent_step(client):
    # Six distinct 64-character ids (the longest we accept) and a long Hebrew
    # name: the client_id must still fit the 1,024 that AuthorizeParams and
    # oauth_grants.client_id hold, and reach the consent screen.
    import secrets

    alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-"
    redirects = []
    for host in ("oauth-redirect", "oauth-redirect-sandbox", "oauth-redirect-test"):
        for kind in ("r", "a"):
            prefix = "user_bound_custom-mcp-" if kind == "r" else ""
            uid = "a" + "".join(secrets.choice(alphabet) for _ in range(63))
            redirects.append(
                f"https://{host}.googleusercontent.com/{kind}/{prefix}{uid}"
            )
    r = _register(client, redirects, "עוזר " * 20)
    assert r.status_code == 201, r.json()
    client_id = r.json()["client_id"]
    assert len(client_id) <= 1024, len(client_id)
    body = _check(client, client_id, redirects[0])
    assert body["ok"] is True, body
    assert body["client_name"] == "Gemini"


def test_relay_paths_that_are_not_geminis_are_refused():
    for uri in (
        "https://oauth-redirect.googleusercontent.com/r/..",
        "https://oauth-redirect.googleusercontent.com/r/.",
        "https://oauth-redirect.googleusercontent.com/a/..",
        # /r/<project> is Google's general account-linking relay: a
        # developer's own project id is not Gemini.
        "https://oauth-redirect.googleusercontent.com/r/my-own-project",
        "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-.x",
    ):
        assert not oauth_clients.redirect_allowed(uri), uri


def test_a_client_id_issued_before_08_12_still_works():
    import json as _json

    from app.services.admin_passkey import _b64

    payload = _b64(
        _json.dumps(
            {"n": "Claude", "r": ["https://claude.ai/api/mcp/auth_callback"]}
        ).encode()
    )
    old_id = f"{oauth_clients.DCR_PREFIX}{payload}.{oauth_clients._sign(payload)}"
    client = oauth_clients.resolve_client(old_id)
    assert client.name == "Claude"


def test_a_refused_name_cannot_put_a_link_or_a_fake_line_in_her_email(
    client, db, monkeypatch
):
    from app.services.email_layout import text_to_html

    monkeypatch.setattr(admin_digest.settings, "admin_email", "admin@example.com")
    _register(
        client,
        ["https://a.example\nfake line/x", "https://evil.example/cb"],
        "https://evil.example/login ‮<b>x</b>",
    )
    db.expire_all()
    lines = _digest_lines(db)
    assert len(lines) == 1, lines
    line = lines[0]
    assert "://" not in line and "<" not in line and "‮" not in line
    assert "\n" not in line and " " not in line
    assert "<a " not in text_to_html("digest", line)


def test_two_of_our_own_apps_mixed_leave_no_digest_line(client, db, monkeypatch):
    monkeypatch.setattr(admin_digest.settings, "admin_email", "admin@example.com")
    _register(client, [PERPLEXITY, "https://claude.ai/api/mcp/auth_callback"], "x")
    db.expire_all()
    assert _digest_lines(db) == []
