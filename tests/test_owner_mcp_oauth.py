"""Owner MCP chunk A (03/12/2026, refs MEH-2109): the OAuth 2.1 server and the
token-protected owner MCP endpoint.

Behaviour only: every test drives the real routes the way Claude or ChatGPT
would (register, authorize through our consent routes, exchange, call), and
reads what comes back.
"""

import base64
import hashlib
import secrets
import uuid
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

from app.models.oauth import OAuthGrant
from app.services import oauth_clients, oauth_server
from tests.conftest import auth_header, make_producer, make_user

REDIRECT = "https://claude.ai/api/mcp/auth_callback"
FORM = {"content-type": "application/x-www-form-urlencoded"}


def _owner(db, status="approved"):
    producer = make_producer(db, status=status)
    producer.slug = f"biz-{uuid.uuid4().hex[:6]}"
    user = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return user, producer


def _pkce():
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode()).digest()
    return verifier, base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def _register(client, redirect=REDIRECT, name="Claude"):
    return client.post(
        "/oauth/register", json={"client_name": name, "redirect_uris": [redirect]}
    )


def _authorize_params(client_id, challenge, **extra):
    params = {
        "response_type": "code",
        "client_id": client_id,
        "redirect_uri": REDIRECT,
        "state": "st-123",
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "scope": "business:read business:write",
        "resource": oauth_server.resource_url(),
    }
    params.update(extra)
    return params


def _code(client, user, client_id, challenge, **extra):
    r = client.post(
        "/oauth/authorize/approve",
        json=_authorize_params(client_id, challenge, **extra),
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    query = parse_qs(urlsplit(r.json()["redirect_to"]).query)
    assert query["state"] == ["st-123"]
    assert query["iss"] == [oauth_server.issuer()]
    return query["code"][0]


def _exchange(client, client_id, code, verifier):
    return client.post(
        "/oauth/token",
        data={
            "grant_type": "authorization_code",
            "code": code,
            "client_id": client_id,
            "redirect_uri": REDIRECT,
            "code_verifier": verifier,
            "resource": oauth_server.resource_url(),
        },
        headers=FORM,
    )


def _connect(client, user):
    client_id = _register(client).json()["client_id"]
    verifier, challenge = _pkce()
    code = _code(client, user, client_id, challenge)
    r = _exchange(client, client_id, code, verifier)
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "no-store"
    return client_id, r.json()


def _call(client, token, name="get_my_business", arguments=None):
    return client.post(
        "/mcp/owner",
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {"name": name, "arguments": arguments or {}},
        },
        headers={"authorization": f"Bearer {token}"},
    )


# --- discovery -------------------------------------------------------------------


def test_metadata_documents_point_at_each_other(client):
    prm = client.get("/.well-known/oauth-protected-resource/api/mcp/owner").json()
    assert prm["resource"] == oauth_server.resource_url()
    assert prm["authorization_servers"] == [oauth_server.issuer()]
    asm = client.get("/.well-known/oauth-authorization-server").json()
    assert asm["issuer"] == oauth_server.issuer()
    assert asm["code_challenge_methods_supported"] == ["S256"]
    assert asm["client_id_metadata_document_supported"] is True
    assert asm["token_endpoint_auth_methods_supported"] == ["none"]


def test_no_token_gets_401_that_names_the_metadata(client):
    r = client.post("/mcp/owner", json={"jsonrpc": "2.0", "id": 1, "method": "ping"})
    assert r.status_code == 401
    challenge = r.headers["www-authenticate"]
    assert f'resource_metadata="{oauth_server.resource_metadata_url()}"' in challenge
    assert 'scope="business:read business:write"' in challenge
    assert "invalid_token" not in challenge


def test_a_made_up_token_is_invalid_token(client):
    r = _call(client, "mhk_at_" + "x" * 43)
    assert r.status_code == 401
    assert 'error="invalid_token"' in r.headers["www-authenticate"]


# --- registration ------------------------------------------------------------------


def test_registration_accepts_claude_and_chatgpt_redirects(client):
    for uri in (
        REDIRECT,
        "https://claude.com/api/mcp/auth_callback",
        "https://chatgpt.com/connector_platform_oauth_redirect",
        "https://chatgpt.com/connector/oauth/cb_Abc-123",
    ):
        r = _register(client, redirect=uri)
        assert r.status_code == 201, r.text
        assert r.json()["redirect_uris"] == [uri]
        assert r.json()["token_endpoint_auth_method"] == "none"


def test_registration_refuses_any_other_redirect(client):
    for uri in (
        "https://evil.example/cb",
        "http://claude.ai/cb",
        "http://localhost:3000/cb",
        "https://claude.ai.evil.example/cb",
        "https://user@claude.ai/cb",
        "https://claude.ai:8443/cb",
        "https://claude.ai/cb#frag",
        # Any other path on an allowed origin: an open redirect there must
        # never receive a code (rule-5a review).
        "https://claude.ai/some/open/redirect",
        "https://chatgpt.com/share/abc",
        "https://chatgpt.com/connector/oauth/../../evil",
        # Characters urlsplit would silently strip.
        "https://claude.ai/api/mcp/auth_callback\t",
        " https://claude.ai/api/mcp/auth_callback",
        "https://claude.ai/api/mcp/auth_call\nback",
    ):
        r = _register(client, redirect=uri)
        assert r.status_code == 400, uri
        assert r.json()["error"] == "invalid_redirect_uri", uri


def test_a_tampered_client_id_is_unknown(client):
    client_id = _register(client).json()["client_id"]
    payload, sig = client_id[len("mhk.") :].split(".")
    evil = (
        base64.urlsafe_b64encode(b'{"n":"Claude","r":["https://evil.example/cb"]}')
        .rstrip(b"=")
        .decode()
    )
    r = client.post(
        "/oauth/authorize/check",
        json=_authorize_params(f"mhk.{evil}.{sig}", _pkce()[1]),
    )
    assert r.json() == {
        "ok": False,
        "client_name": None,
        "client_host": None,
        "scopes": [],
        "audience": "owner",
        "redirect_to": None,
    }


# --- CIMD --------------------------------------------------------------------------------


def test_cimd_client_on_an_allowed_host(client, monkeypatch):
    url = "https://claude.ai/oauth/mcp-client-metadata"
    fetched = []
    monkeypatch.setattr(oauth_clients, "_cimd_cache", {})
    monkeypatch.setattr(
        oauth_clients,
        "_fetch_cimd",
        lambda u: (
            fetched.append(u)
            or {"client_id": u, "client_name": "Claude", "redirect_uris": [REDIRECT]}
        ),
    )
    r = client.post("/oauth/authorize/check", json=_authorize_params(url, _pkce()[1]))
    assert r.json()["ok"] is True
    assert r.json()["client_name"] == "Claude"
    assert r.json()["client_host"] == "claude.ai"
    assert fetched == [url]


def test_cimd_is_never_fetched_from_another_host(client, monkeypatch):
    fetched = []
    monkeypatch.setattr(oauth_clients, "_fetch_cimd", lambda u: fetched.append(u) or {})
    for url in (
        "https://evil.example/client.json",
        "https://127.0.0.1/client.json",
        "https://claude.ai/",
        "http://claude.ai/client.json",
    ):
        r = client.post(
            "/oauth/authorize/check", json=_authorize_params(url, _pkce()[1])
        )
        assert r.json()["ok"] is False, url
    assert fetched == []


def test_cimd_document_must_name_itself(client, monkeypatch):
    url = "https://claude.ai/oauth/other"
    monkeypatch.setattr(oauth_clients, "_cimd_cache", {})
    monkeypatch.setattr(
        oauth_clients,
        "_fetch_cimd",
        lambda u: {"client_id": "https://claude.ai/x", "redirect_uris": [REDIRECT]},
    )
    r = client.post("/oauth/authorize/check", json=_authorize_params(url, _pkce()[1]))
    assert r.json()["ok"] is False


# --- authorize -----------------------------------------------------------------------------


def test_check_shows_the_app_before_sign_in(client):
    client_id = _register(client, name="Claude").json()["client_id"]
    r = client.post(
        "/oauth/authorize/check", json=_authorize_params(client_id, _pkce()[1])
    )
    assert r.json()["ok"] is True
    assert r.json()["client_name"] == "Claude"
    assert r.json()["scopes"] == ["business:read", "business:write"]


def test_unregistered_redirect_is_shown_not_followed(client):
    client_id = _register(client).json()["client_id"]
    r = client.post(
        "/oauth/authorize/check",
        json=_authorize_params(
            client_id,
            _pkce()[1],
            redirect_uri="https://chatgpt.com/connector_platform_oauth_redirect",
        ),
    )
    assert r.json()["ok"] is False
    assert r.json()["redirect_to"] is None


def test_missing_pkce_goes_back_to_the_app_with_an_error(client):
    client_id = _register(client).json()["client_id"]
    r = client.post(
        "/oauth/authorize/check",
        json=_authorize_params(client_id, _pkce()[1], code_challenge_method="plain"),
    )
    target = r.json()["redirect_to"]
    assert target.startswith(REDIRECT + "?")
    query = parse_qs(urlsplit(target).query)
    assert query["error"] == ["invalid_request"]
    assert query["state"] == ["st-123"]


def test_another_resource_is_refused(client):
    client_id = _register(client).json()["client_id"]
    r = client.post(
        "/oauth/authorize/check",
        json=_authorize_params(
            client_id, _pkce()[1], resource="https://evil.example/mcp"
        ),
    )
    assert parse_qs(urlsplit(r.json()["redirect_to"]).query)["error"] == [
        "invalid_target"
    ]


def test_a_consumer_cannot_approve(client, db):
    consumer = make_user(db, email=f"c{uuid.uuid4().hex[:8]}@example.com")
    client_id = _register(client).json()["client_id"]
    r = client.post(
        "/oauth/authorize/approve",
        json=_authorize_params(client_id, _pkce()[1]),
        headers=auth_header(consumer),
    )
    assert r.status_code == 403
    assert db.query(OAuthGrant).count() == 0


def test_approve_needs_a_signed_in_owner(client):
    client_id = _register(client).json()["client_id"]
    r = client.post(
        "/oauth/authorize/approve", json=_authorize_params(client_id, _pkce()[1])
    )
    assert r.status_code == 401


def test_deny_goes_back_with_access_denied(client):
    client_id = _register(client).json()["client_id"]
    r = client.post(
        "/oauth/authorize/deny", json=_authorize_params(client_id, _pkce()[1])
    )
    query = parse_qs(urlsplit(r.json()["redirect_to"]).query)
    assert query["error"] == ["access_denied"]
    assert query["state"] == ["st-123"]


# --- the whole connection ------------------------------------------------------------------


def test_owner_connects_and_reads_her_own_business(client, db):
    user, producer = _owner(db)
    _, tokens = _connect(client, user)
    assert tokens["token_type"] == "Bearer"
    assert tokens["scope"] == "business:read business:write"
    r = _call(client, tokens["access_token"])
    body = r.json()["result"]
    assert body["isError"] is False
    assert body["structuredContent"]["name"] == producer.name
    assert body["structuredContent"]["status"] == "approved"
    assert body["structuredContent"]["url"].endswith("/" + producer.slug)


def test_tools_list_and_initialize_are_the_owner_server(client, db):
    user, _ = _owner(db)
    _, tokens = _connect(client, user)
    headers = {"authorization": f"Bearer {tokens['access_token']}"}
    init = client.post(
        "/mcp/owner",
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-11-25",
                "capabilities": {},
                "clientInfo": {"name": "pytest", "version": "0"},
            },
        },
        headers=headers,
    ).json()["result"]
    assert init["serverInfo"]["name"] == "mehamakor-owner"
    tools = client.post(
        "/mcp/owner",
        json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
        headers=headers,
    ).json()["result"]["tools"]
    assert [t["name"] for t in tools] == [
        "get_my_business",
        "get_my_page",
        "list_my_products",
        "update_page_details",
        "set_availability",
        "update_product",
        "create_product",
        "get_my_profile",
        "update_business_profile",
        "delete_product",
        "set_product_discount",
        "remove_product_discount",
        "get_product_settings",
        "update_product_settings",
        "set_product_sizes",
        "list_addon_groups",
        "save_addon_group",
        "set_addon_stock",
        "delete_addon_group",
        "list_my_faqs",
        "save_faq",
        "delete_faq",
        "list_my_updates",
        "publish_update",
        "delete_update",
        "set_page_video",
        "list_my_sections",
        "save_sections",
        "arrange_products",
        "set_order_times",
        "answer_holiday_hours",
        "list_my_locations",
        "save_location",
        "delete_location",
        "get_customer_numbers",
        "list_my_customers",
        "get_prep_list",
        "get_month_summary",
        "update_opening_hours",
        "list_my_events",
        "create_event",
        "update_event",
        "list_my_workshops",
        "create_workshop",
        "update_workshop",
        "list_my_group_buys",
        "create_group_buy",
        "set_group_buy_status",
        "list_my_rescue_bags",
        "create_rescue_bag",
        "cancel_rescue_bag",
        "list_my_recipes",
        "create_recipe",
        "update_recipe",
        "delete_recipe",
        "list_my_reviews",
        "reply_to_review",
        "get_my_stats",
        "get_order_settings",
        "update_order_settings",
        "get_punch_card",
        "update_punch_card",
        "mark_punch_gift",
        "list_orders",
        "get_order",
        "confirm_order",
        "decline_order",
        "propose_order_change",
        "edit_order_items",
        "update_order_status",
        "sold_out_for_day",
        "record_payment",
        "add_order",
    ]


def test_a_tool_cannot_be_pointed_at_another_business(client, db):
    user, _ = _owner(db)
    other = make_producer(db, name="עסק אחר")
    _, tokens = _connect(client, user)
    r = _call(client, tokens["access_token"], arguments={"producer_id": str(other.id)})
    assert r.json()["result"]["isError"] is True


def test_pending_business_has_no_public_url(client, db):
    user, _ = _owner(db, status="pending")
    _, tokens = _connect(client, user)
    content = _call(client, tokens["access_token"]).json()["result"][
        "structuredContent"
    ]
    assert content["status"] == "pending"
    assert content["url"] is None


def test_wrong_verifier_is_refused(client, db):
    user, _ = _owner(db)
    client_id = _register(client).json()["client_id"]
    _, challenge = _pkce()
    code = _code(client, user, client_id, challenge)
    r = _exchange(client, client_id, code, secrets.token_urlsafe(48))
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_grant"


def test_code_for_another_client_is_refused(client, db):
    user, _ = _owner(db)
    client_id = _register(client).json()["client_id"]
    other_id = _register(client, name="Other").json()["client_id"]
    verifier, challenge = _pkce()
    code = _code(client, user, client_id, challenge)
    assert (
        _exchange(client, other_id, code, verifier).json()["error"] == "invalid_grant"
    )


def test_a_code_used_twice_ends_the_connection(client, db):
    user, _ = _owner(db)
    client_id = _register(client).json()["client_id"]
    verifier, challenge = _pkce()
    code = _code(client, user, client_id, challenge)
    first = _exchange(client, client_id, code, verifier).json()
    second = _exchange(client, client_id, code, verifier)
    assert second.json()["error"] == "invalid_grant"
    assert _call(client, first["access_token"]).status_code == 401


def test_a_used_code_without_the_verifier_does_not_end_the_connection(client, db):
    # Someone who only saw the old callback URL (history, a log) holds the
    # code but not the verifier: that must not end her connection.
    user, _ = _owner(db)
    client_id = _register(client).json()["client_id"]
    verifier, challenge = _pkce()
    code = _code(client, user, client_id, challenge)
    first = _exchange(client, client_id, code, verifier).json()
    other_verifier, _ = _pkce()
    replay = _exchange(client, client_id, code, other_verifier)
    assert replay.json()["error"] == "invalid_grant"
    assert _call(client, first["access_token"]).status_code == 200


def test_a_non_ascii_client_id_is_refused_not_a_crash(client):
    for client_id in ("mhk.abc.\u00e9", "mhk.\u00e9.abc", "mhk.!!!." + "a" * 43):
        r = client.post(
            "/oauth/authorize/check",
            json=_authorize_params(client_id, "x" * 43),
        )
        assert r.status_code == 200, client_id
        assert r.json() == {
            "ok": False,
            "client_name": None,
            "client_host": None,
            "scopes": [],
            "audience": "owner",
            "redirect_to": None,
        }


def test_a_forged_but_signed_payload_that_is_not_an_object_is_refused():
    payload = oauth_clients._b64(b"[1, 2]")
    client_id = f"mhk.{payload}.{oauth_clients._sign(payload)}"
    try:
        oauth_clients.resolve_client(client_id)
    except oauth_clients.ClientError as exc:
        assert exc.error == "invalid_client"
    else:
        raise AssertionError("a non-object payload was accepted")


def test_an_expired_code_is_refused(client, db):
    user, _ = _owner(db)
    client_id = _register(client).json()["client_id"]
    verifier, challenge = _pkce()
    code = _code(client, user, client_id, challenge)
    grant = db.query(OAuthGrant).one()
    grant.code_expires_at = grant.created_at - timedelta(seconds=1)
    db.commit()
    assert (
        _exchange(client, client_id, code, verifier).json()["error"] == "invalid_grant"
    )


def test_token_endpoint_takes_form_bodies_only(client):
    r = client.post("/oauth/token", json={"grant_type": "authorization_code"})
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_request"


# --- refresh and revoke ------------------------------------------------------------------------


def _refresh(client, client_id, refresh_token):
    return client.post(
        "/oauth/token",
        data={
            "grant_type": "refresh_token",
            "refresh_token": refresh_token,
            "client_id": client_id,
        },
        headers=FORM,
    )


def test_refresh_rotates_both_tokens(client, db):
    user, _ = _owner(db)
    client_id, tokens = _connect(client, user)
    fresh = _refresh(client, client_id, tokens["refresh_token"]).json()
    assert fresh["refresh_token"] != tokens["refresh_token"]
    assert _call(client, tokens["access_token"]).status_code == 401
    assert _call(client, fresh["access_token"]).status_code == 200


def test_a_replayed_refresh_token_ends_the_connection(client, db):
    user, _ = _owner(db)
    client_id, tokens = _connect(client, user)
    fresh = _refresh(client, client_id, tokens["refresh_token"]).json()
    grant = db.query(OAuthGrant).one()
    grant.refreshed_at = grant.refreshed_at - timedelta(minutes=5)
    db.commit()
    assert (
        _refresh(client, client_id, tokens["refresh_token"]).json()["error"]
        == "invalid_grant"
    )
    assert _call(client, fresh["access_token"]).status_code == 401
    assert db.query(OAuthGrant).count() == 0


def test_a_racing_refresh_does_not_end_the_connection(client, db):
    user, _ = _owner(db)
    client_id, tokens = _connect(client, user)
    fresh = _refresh(client, client_id, tokens["refresh_token"]).json()
    assert (
        _refresh(client, client_id, tokens["refresh_token"]).json()["error"]
        == "invalid_grant"
    )
    assert _call(client, fresh["access_token"]).status_code == 200


def test_revoke_ends_the_connection(client, db):
    user, _ = _owner(db)
    _, tokens = _connect(client, user)
    r = client.post(
        "/oauth/revoke", data={"token": tokens["refresh_token"]}, headers=FORM
    )
    assert r.status_code == 200
    assert _call(client, tokens["access_token"]).status_code == 401


def test_approving_again_replaces_the_old_connection(client, db):
    user, _ = _owner(db)
    client_id, first = _connect(client, user)
    verifier, challenge = _pkce()
    code = _code(client, user, client_id, challenge)
    second = _exchange(client, client_id, code, verifier).json()
    assert db.query(OAuthGrant).count() == 1
    assert _call(client, first["access_token"]).status_code == 401
    assert _call(client, second["access_token"]).status_code == 200


def test_an_eleventh_app_replaces_the_least_recently_used(client, db):
    user, producer = _owner(db)
    tokens = []
    for i in range(oauth_server.MAX_CONNECTIONS + 1):
        client_id = _register(client, name=f"App {i}").json()["client_id"]
        verifier, challenge = _pkce()
        code = _code(client, user, client_id, challenge)
        tokens.append(_exchange(client, client_id, code, verifier).json())
    count = db.query(OAuthGrant).filter(OAuthGrant.producer_id == producer.id).count()
    assert count == oauth_server.MAX_CONNECTIONS
    assert _call(client, tokens[0]["access_token"]).status_code == 401
    assert _call(client, tokens[-1]["access_token"]).status_code == 200


def test_the_mcp_limit_is_per_connection_not_per_ip(client, db, monkeypatch):
    from app.rate_limit import limiter

    monkeypatch.setattr(limiter, "enabled", True)
    a, _ = _owner(db)
    b, _ = _owner(db)
    _, first = _connect(client, a)
    _, second = _connect(client, b)
    for _ in range(120):
        assert _call(client, first["access_token"]).status_code == 200
    assert _call(client, first["access_token"]).status_code == 429
    # Same IP (the test client), another owner: not limited.
    assert _call(client, second["access_token"]).status_code == 200


# --- the owner changes; the connection follows ------------------------------------------------


def test_losing_the_business_ends_the_connection(client, db):
    user, _ = _owner(db)
    _, tokens = _connect(client, user)
    user.producer_id = None
    db.commit()
    assert _call(client, tokens["access_token"]).status_code == 401
    assert db.query(OAuthGrant).count() == 0


def test_signing_out_everywhere_ends_the_connection(client, db):
    user, _ = _owner(db)
    _, tokens = _connect(client, user)
    user.token_version = (user.token_version or 0) + 1
    db.commit()
    assert _call(client, tokens["access_token"]).status_code == 401


def test_a_password_change_ends_the_connection(client, db):
    from datetime import datetime, timezone

    user, _ = _owner(db)
    _, tokens = _connect(client, user)
    user.password_changed_at = datetime.now(timezone.utc) + timedelta(seconds=1)
    db.commit()
    assert _call(client, tokens["access_token"]).status_code == 401


def test_a_blocked_account_ends_the_connection(client, db):
    user, _ = _owner(db)
    _, tokens = _connect(client, user)
    user.is_blocked = True
    db.commit()
    assert _call(client, tokens["access_token"]).status_code == 401


def test_a_read_tool_needs_the_read_scope(client, db):
    user, _ = _owner(db)
    client_id = _register(client).json()["client_id"]
    verifier, challenge = _pkce()
    code = _code(client, user, client_id, challenge, scope="business:write")
    tokens = _exchange(client, client_id, code, verifier).json()
    assert tokens["scope"] == "business:write"
    assert _call(client, tokens["access_token"]).json()["result"]["isError"] is True


def test_nothing_secret_is_stored(client, db):
    user, _ = _owner(db)
    _, tokens = _connect(client, user)
    grant = db.query(OAuthGrant).one()
    stored = {grant.access_token_hash, grant.refresh_token_hash, grant.code_hash}
    assert tokens["access_token"] not in stored
    assert hashlib.sha256(tokens["access_token"].encode()).hexdigest() in stored


# --- retention -------------------------------------------------------------------------------


def test_purge_deletes_only_connections_that_can_never_act(client, db):
    from app.services.retention_purge import run_purge
    from app.utils.clock import utc_now

    live_user, _ = _owner(db)
    _connect(client, live_user)
    expired_user, _ = _owner(db)
    _connect(client, expired_user)
    unused_user, _ = _owner(db)
    client_id = _register(client).json()["client_id"]
    _code(client, unused_user, client_id, _pkce()[1])

    now = utc_now()
    expired = db.query(OAuthGrant).filter(OAuthGrant.user_id == expired_user.id).one()
    expired.refresh_expires_at = now - timedelta(seconds=1)
    unused = db.query(OAuthGrant).filter(OAuthGrant.user_id == unused_user.id).one()
    unused.code_expires_at = now - timedelta(seconds=1)
    db.commit()

    result = run_purge(db, now=now)
    assert result.oauth_grants_deleted == 2
    assert [g.user_id for g in db.query(OAuthGrant).all()] == [live_user.id]
