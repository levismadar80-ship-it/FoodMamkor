"""Admin MCP chunks 1–2 (10/12/2026, refs MEH-2109): the admin OAuth audience
and the read-only admin server.

Behaviour only, over HTTP, the way Claude connects: register, authorize with
the admin resource, approve, code exchange with PKCE, then tool calls. Who
may connect (an admin with a passkey, only while MCP_ADMIN_ENABLED is on),
what ends a connection, and that the three audiences never cross.
"""

import uuid
from datetime import timedelta
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import pytest

from app.config import settings
from app.models import Producer
from app.models.admin_ops import OutreachLead
from app.models.admin_passkeys import AdminPasskey
from app.models.oauth import OAuthGrant
from app.services import oauth_server
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_producer, make_user
from tests.test_owner_mcp_oauth import (
    FORM,
    REDIRECT,
    _connect,
    _owner,
    _pkce,
    _register,
)

LIST = {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
ADMIN_TOOLS = {
    "list_pending_businesses",
    "admin_search_businesses",
    "admin_get_business",
    "search_leads",
    "list_audit_log",
    "get_admin_stats",
}


@pytest.fixture
def admin_on(monkeypatch):
    monkeypatch.setenv("MCP_ADMIN_ENABLED", "1")
    # Passkeys count only where WebAuthn is configured (admin_passkey.enabled).
    monkeypatch.setattr(settings, "webauthn_rp_id", "localhost", raising=False)
    monkeypatch.setattr(settings, "webauthn_origin", "http://localhost", raising=False)


@pytest.fixture(autouse=True)
def _no_mail():
    with patch("app.routers.oauth.send_admin_connection_notice") as sent:
        yield sent


def _admin(db, passkey=True, role="admin"):
    user = make_user(db, role=role, email=f"a{uuid.uuid4().hex[:8]}@example.com")
    if passkey:
        db.add(
            AdminPasskey(
                user_id=user.id,
                credential_id=uuid.uuid4().bytes,
                public_key=b"pk",
            )
        )
        db.commit()
    return user


def _params(client_id, challenge, **extra):
    params = {
        "response_type": "code",
        "client_id": client_id,
        "redirect_uri": REDIRECT,
        "state": "st-a",
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "scope": "admin:read admin:write",
        "resource": oauth_server.resource_url(oauth_server.ADMIN),
    }
    params.update(extra)
    return params


def _approve(client, user, client_id=None):
    client_id = client_id or _register(client).json()["client_id"]
    verifier, challenge = _pkce()
    r = client.post(
        "/oauth/authorize/approve",
        json=_params(client_id, challenge),
        headers=auth_header(user),
    )
    return client_id, verifier, r


def _connect_admin(client, user, client_id=None):
    client_id, verifier, r = _approve(client, user, client_id)
    assert r.status_code == 200, r.text
    code = parse_qs(urlsplit(r.json()["redirect_to"]).query)["code"][0]
    r = client.post(
        "/oauth/token",
        data={
            "grant_type": "authorization_code",
            "code": code,
            "client_id": client_id,
            "redirect_uri": REDIRECT,
            "code_verifier": verifier,
            "resource": oauth_server.resource_url(oauth_server.ADMIN),
        },
        headers=FORM,
    )
    assert r.status_code == 200, r.text
    return client_id, r.json()


def _mcp(client, token, body=LIST, path="/mcp/admin"):
    return client.post(path, json=body, headers={"authorization": f"Bearer {token}"})


def _call(client, token, name, arguments=None):
    body = {
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/call",
        "params": {"name": name, "arguments": arguments or {}},
    }
    resp = _mcp(client, token, body)
    assert resp.status_code == 200, resp.text
    return resp.json()["result"]


def _payload(result):
    import json

    assert not result.get("isError"), result
    return json.loads(result["content"][0]["text"])


# --- who may connect -----------------------------------------------------------


def test_an_admin_with_a_passkey_connects_and_lists_the_admin_tools(
    client, db, admin_on, _no_mail
):
    user = _admin(db)
    _, tokens = _connect_admin(client, user)
    resp = _mcp(client, tokens["access_token"])
    assert resp.status_code == 200
    assert {t["name"] for t in resp.json()["result"]["tools"]} == ADMIN_TOOLS
    grant = db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).one()
    assert grant.audience == "admin"
    assert grant.producer_id is None
    assert tokens["expires_in"] == 15 * 60
    _no_mail.assert_called_once()
    assert _no_mail.call_args.args[0] == user.email


def test_a_non_admin_cannot_approve_an_admin_connection(client, db, admin_on, _no_mail):
    owner, _ = _owner(db)
    _, _, r = _approve(client, owner)
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "oauth_not_admin"
    assert db.query(OAuthGrant).filter(OAuthGrant.user_id == owner.id).count() == 0
    _no_mail.assert_not_called()


def test_an_admin_without_a_passkey_cannot_connect(client, db, admin_on):
    user = _admin(db, passkey=False)
    _, _, r = _approve(client, user)
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "oauth_admin_needs_passkey"
    assert db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).count() == 0


def test_passkeys_not_configured_means_no_admin_connection(
    client, db, admin_on, monkeypatch
):
    # A passkey row alone is not enough where WebAuthn is off: then the
    # sign-in never asked for it.
    monkeypatch.setattr(settings, "webauthn_rp_id", "", raising=False)
    user = _admin(db)
    _, _, r = _approve(client, user)
    assert r.status_code == 403


def test_while_the_switch_is_off_there_is_no_admin_server(client, db, monkeypatch):
    monkeypatch.delenv("MCP_ADMIN_ENABLED", raising=False)
    assert client.post("/mcp/admin", json=LIST).status_code == 404
    assert (
        client.get("/.well-known/oauth-protected-resource/api/mcp/admin").status_code
        == 404
    )
    client_id = _register(client).json()["client_id"]
    check = client.post("/oauth/authorize/check", json=_params(client_id, _pkce()[1]))
    assert check.json()["ok"] is False
    assert "invalid_target" in check.json()["redirect_to"]
    meta = client.get("/.well-known/oauth-authorization-server").json()
    assert "admin:read" not in meta["scopes_supported"]


def test_the_check_tells_the_page_it_is_an_admin_connection(client, admin_on):
    client_id = _register(client).json()["client_id"]
    resp = client.post("/oauth/authorize/check", json=_params(client_id, _pkce()[1]))
    assert resp.json()["ok"] is True
    assert resp.json()["audience"] == "admin"
    assert resp.json()["scopes"] == ["admin:read", "admin:write"]


def test_no_token_gets_a_401_naming_the_admin_metadata(client, admin_on):
    resp = client.post("/mcp/admin", json=LIST)
    assert resp.status_code == 401
    header = resp.headers["www-authenticate"]
    assert "/.well-known/oauth-protected-resource/api/mcp/admin" in header
    assert 'scope="admin:read admin:write"' in header
    prm = client.get("/.well-known/oauth-protected-resource/api/mcp/admin").json()
    assert prm["resource"] == oauth_server.resource_url(oauth_server.ADMIN)


# --- the audiences never cross ------------------------------------------------


def test_an_owner_token_does_not_open_the_admin_server(client, db, admin_on):
    owner, _ = _owner(db)
    _, tokens = _connect(client, owner)
    assert _mcp(client, tokens["access_token"]).status_code == 401


def test_an_admin_token_does_not_open_the_owner_server(client, db, admin_on):
    user = _admin(db)
    _, tokens = _connect_admin(client, user)
    assert _mcp(client, tokens["access_token"], path="/mcp/owner").status_code == 401


def test_owner_scopes_are_refused_for_the_admin_server(client, admin_on):
    client_id = _register(client).json()["client_id"]
    resp = client.post(
        "/oauth/authorize/check",
        json=_params(client_id, _pkce()[1], scope="business:write"),
    )
    assert resp.json()["ok"] is False
    assert "invalid_scope" in resp.json()["redirect_to"]


# --- what ends an admin connection --------------------------------------------


def _alive(client, tokens):
    return _mcp(client, tokens["access_token"]).status_code == 200


def test_turning_the_switch_off_ends_every_admin_connection(
    client, db, admin_on, monkeypatch
):
    user = _admin(db)
    _, tokens = _connect_admin(client, user)
    monkeypatch.delenv("MCP_ADMIN_ENABLED")
    assert _mcp(client, tokens["access_token"]).status_code == 404
    monkeypatch.setenv("MCP_ADMIN_ENABLED", "1")
    # The refused call found the switch off only at the route; the grant
    # itself still has to be ended by the next check while it is off.
    monkeypatch.delenv("MCP_ADMIN_ENABLED")
    assert oauth_server.admin_session_for_token(db, tokens["access_token"]) is None


def test_removing_her_passkeys_ends_the_connection(client, db, admin_on):
    user = _admin(db)
    _, tokens = _connect_admin(client, user)
    db.query(AdminPasskey).filter(AdminPasskey.user_id == user.id).delete()
    db.commit()
    assert not _alive(client, tokens)
    assert db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).count() == 0


def test_demotion_ends_the_connection(client, db, admin_on):
    user = _admin(db)
    _, tokens = _connect_admin(client, user)
    user.role = "consumer"
    db.commit()
    assert not _alive(client, tokens)


def test_signing_out_everywhere_ends_the_connection(client, db, admin_on):
    user = _admin(db)
    _, tokens = _connect_admin(client, user)
    user.token_version = (user.token_version or 0) + 1
    db.commit()
    assert not _alive(client, tokens)


def test_refresh_never_stretches_the_admin_connection_past_a_week(client, db, admin_on):
    user = _admin(db)
    client_id, tokens = _connect_admin(client, user)
    grant = db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).one()
    first_expiry = grant.refresh_expires_at
    assert first_expiry - utc_now() <= timedelta(days=7)
    r = client.post(
        "/oauth/token",
        data={
            "grant_type": "refresh_token",
            "refresh_token": tokens["refresh_token"],
            "client_id": client_id,
        },
        headers=FORM,
    )
    assert r.status_code == 200, r.text
    db.refresh(grant)
    assert grant.refresh_expires_at == first_expiry


def test_at_most_two_admin_connections(client, db, admin_on):
    user = _admin(db)
    for name in ("Claude", "ChatGPT", "Claude"):
        client_id = _register(client, name=name).json()["client_id"]
        _connect_admin(client, user, client_id)
    rows = (
        db.query(OAuthGrant)
        .filter(OAuthGrant.user_id == user.id, OAuthGrant.audience == "admin")
        .count()
    )
    assert rows == oauth_server.MAX_ADMIN_CONNECTIONS


# --- the read tools -------------------------------------------------------------


def test_the_review_queue_lists_pending_businesses_only(client, db, admin_on):
    pending = make_producer(db, status="pending")
    live = make_producer(db, status="approved")
    _, tokens = _connect_admin(client, _admin(db))
    out = _payload(_call(client, tokens["access_token"], "list_pending_businesses"))
    ids = {b["id"] for b in out["businesses"]}
    assert str(pending.id) in ids
    assert str(live.id) not in ids
    assert out["count"] == len(out["businesses"])


def test_search_finds_a_draft_by_name(client, db, admin_on):
    draft = make_producer(db, status="draft")
    draft.name = "מאפיית הבדיקה הנדירה"
    db.commit()
    _, tokens = _connect_admin(client, _admin(db))
    out = _payload(
        _call(
            client,
            tokens["access_token"],
            "admin_search_businesses",
            {"query": "הבדיקה הנדירה"},
        )
    )
    assert [b["id"] for b in out["businesses"]] == [str(draft.id)]
    assert out["businesses"][0]["url"] is None  # a draft has no public page


def test_get_business_returns_the_admin_fields(client, db, admin_on):
    producer = make_producer(db, status="approved")
    producer.producer_license_number = "7654321"
    db.commit()
    _, tokens = _connect_admin(client, _admin(db))
    out = _payload(
        _call(
            client,
            tokens["access_token"],
            "admin_get_business",
            {"business_id": str(producer.id)},
        )
    )
    assert out["producer_license_number"] == "7654321"
    assert out["admin_edit_url"].endswith(f"/admin/producers/{producer.id}/edit")


def test_get_business_with_an_unknown_id_is_a_tool_error(client, db, admin_on):
    _, tokens = _connect_admin(client, _admin(db))
    result = _call(
        client,
        tokens["access_token"],
        "admin_get_business",
        {"business_id": str(uuid.uuid4())},
    )
    assert result["isError"] is True


def test_search_leads_by_phone_digits(client, db, admin_on):
    lead = OutreachLead(name="ליד לבדיקה", phone="050-123-4567", status="new")
    other = OutreachLead(name="ליד אחר", phone="052-999-0000", status="new")
    db.add_all([lead, other])
    db.commit()
    _, tokens = _connect_admin(client, _admin(db))
    out = _payload(
        _call(client, tokens["access_token"], "search_leads", {"query": "0501234567"})
    )
    assert [row["name"] for row in out["leads"]] == ["ליד לבדיקה"]


def test_the_read_scope_is_required(client, db, admin_on):
    user = _admin(db)
    _, tokens = _connect_admin(client, user)
    grant = db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).one()
    grant.scope = "admin:write"
    db.commit()
    result = _call(client, tokens["access_token"], "get_admin_stats")
    assert result["isError"] is True


def test_no_tool_writes_anything(client, db, admin_on):
    # Chunk 2 is read-only: every tool says so, and no tool changes a row.
    _, tokens = _connect_admin(client, _admin(db))
    tools = _mcp(client, tokens["access_token"]).json()["result"]["tools"]
    assert all(t["annotations"]["readOnlyHint"] is True for t in tools)
    before = db.query(Producer).count()
    _call(client, tokens["access_token"], "get_admin_stats")
    assert db.query(Producer).count() == before


def test_admin_tool_names_do_not_reuse_another_servers_names():
    # OUTPUT_DOCS is one map keyed by tool name: an admin tool named like a
    # public or owner tool would overwrite that tool's field descriptions.
    from app.services.mcp_admin_tools import TOOLS as ADMIN
    from app.services.mcp_customer_tools import CUSTOMER_SERVER
    from app.services.mcp_owner_tools import OWNER_SERVER
    from app.services.mcp_protocol import PUBLIC_SERVER

    others = {
        t["name"]
        for server in (PUBLIC_SERVER, OWNER_SERVER, CUSTOMER_SERVER)
        for t in server.tools
    }
    assert {t["name"] for t in ADMIN} & others == set()
