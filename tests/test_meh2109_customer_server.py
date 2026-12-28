"""MEH-2109 step 2b: the customer MCP server and its OAuth audience.

Behaviour only, over HTTP: a customer connects an app to /api/mcp/customer
the way Claude does (register, authorize with that resource, approve, code
exchange with PKCE), then calls a tool. The two audiences never cross: an
owner's token does not open the customer server and a customer's token does
not open the owner server. The switch MCP_CUSTOMER_ENABLED closes all of it.
"""

import uuid
from urllib.parse import parse_qs, urlsplit

import pytest

from app.models.oauth import OAuthGrant
from app.services import oauth_server
from tests.conftest import auth_header, make_user
from tests.test_owner_mcp_oauth import (
    FORM,
    REDIRECT,
    _connect,
    _owner,
    _pkce,
    _register,
)

LIST = {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}


@pytest.fixture
def customer_on(monkeypatch):
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")


def _customer(db):
    return make_user(db, email=f"c{uuid.uuid4().hex[:8]}@example.com")


def _params(client_id, challenge, **extra):
    params = {
        "response_type": "code",
        "client_id": client_id,
        "redirect_uri": REDIRECT,
        "state": "st-9",
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "scope": "orders:read orders:write",
        "resource": oauth_server.resource_url(oauth_server.CUSTOMER),
    }
    params.update(extra)
    return params


def _connect_customer(client, user):
    client_id = _register(client).json()["client_id"]
    verifier, challenge = _pkce()
    r = client.post(
        "/oauth/authorize/approve",
        json=_params(client_id, challenge),
        headers=auth_header(user),
    )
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
            "resource": oauth_server.resource_url(oauth_server.CUSTOMER),
        },
        headers=FORM,
    )
    assert r.status_code == 200, r.text
    return client_id, r.json()


def _mcp(client, path, token, body=LIST):
    return client.post(path, json=body, headers={"authorization": f"Bearer {token}"})


def test_a_customer_connects_and_lists_the_tools(client, db, customer_on):
    user = _customer(db)
    _, tokens = _connect_customer(client, user)
    resp = _mcp(client, "/mcp/customer", tokens["access_token"])
    assert resp.status_code == 200
    names = {t["name"] for t in resp.json()["result"]["tools"]}
    assert "search_businesses" in names
    grant = db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).one()
    assert grant.audience == "customer"
    assert grant.producer_id is None
    assert tokens["scope"] == "orders:read orders:write"


def test_the_check_tells_the_page_who_the_connection_is_for(client, customer_on):
    client_id = _register(client).json()["client_id"]
    resp = client.post("/oauth/authorize/check", json=_params(client_id, _pkce()[1]))
    assert resp.json()["ok"] is True
    assert resp.json()["audience"] == "customer"


def test_an_owner_token_does_not_open_the_customer_server(client, db, customer_on):
    owner, _ = _owner(db)
    _, tokens = _connect(client, owner)
    assert _mcp(client, "/mcp/customer", tokens["access_token"]).status_code == 401


def test_a_customer_token_does_not_open_the_owner_server(client, db, customer_on):
    # She also owns a business: only the audience keeps the two apart.
    owner, _ = _owner(db)
    _, tokens = _connect_customer(client, owner)
    assert _mcp(client, "/mcp/owner", tokens["access_token"]).status_code == 401
    assert _mcp(client, "/mcp/customer", tokens["access_token"]).status_code == 200


def test_owner_scopes_are_refused_for_the_customer_server(client, customer_on):
    client_id = _register(client).json()["client_id"]
    resp = client.post(
        "/oauth/authorize/check",
        json=_params(client_id, _pkce()[1], scope="business:write"),
    )
    assert resp.json()["ok"] is False
    assert "invalid_scope" in resp.json()["redirect_to"]


def test_no_token_gets_a_401_naming_the_customer_metadata(client, customer_on):
    resp = client.post("/mcp/customer", json=LIST)
    assert resp.status_code == 401
    header = resp.headers["www-authenticate"]
    assert "/.well-known/oauth-protected-resource/api/mcp/customer" in header
    assert 'scope="orders:read orders:write signups:write"' in header
    prm = client.get("/.well-known/oauth-protected-resource/api/mcp/customer").json()
    assert prm["resource"] == oauth_server.resource_url(oauth_server.CUSTOMER)


def test_a_refresh_keeps_a_customer_connection(client, db, customer_on):
    user = _customer(db)
    client_id, tokens = _connect_customer(client, user)
    resp = client.post(
        "/oauth/token",
        data={
            "grant_type": "refresh_token",
            "refresh_token": tokens["refresh_token"],
            "client_id": client_id,
        },
        headers=FORM,
    )
    assert resp.status_code == 200, resp.text
    assert _mcp(client, "/mcp/customer", resp.json()["access_token"]).status_code == 200


def test_a_blocked_customer_loses_the_connection(client, db, customer_on):
    user = _customer(db)
    _, tokens = _connect_customer(client, user)
    user.is_blocked = True
    db.commit()
    assert _mcp(client, "/mcp/customer", tokens["access_token"]).status_code == 401
    assert db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).count() == 0


def test_switched_off_nothing_answers(client, db, monkeypatch):
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")
    user = _customer(db)
    _, tokens = _connect_customer(client, user)
    monkeypatch.delenv("MCP_CUSTOMER_ENABLED")
    assert _mcp(client, "/mcp/customer", tokens["access_token"]).status_code == 404
    assert (
        client.get("/.well-known/oauth-protected-resource/api/mcp/customer").status_code
        == 404
    )
    client_id = _register(client).json()["client_id"]
    check = client.post("/oauth/authorize/check", json=_params(client_id, _pkce()[1]))
    assert check.json()["ok"] is False
    assert "invalid_target" in check.json()["redirect_to"]


def test_an_owner_connection_still_works_unchanged(client, db, customer_on):
    owner, _ = _owner(db)
    _, tokens = _connect(client, owner)
    resp = _mcp(
        client,
        "/mcp/owner",
        tokens["access_token"],
        {
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {"name": "get_my_business", "arguments": {}},
        },
    )
    assert resp.status_code == 200
    assert resp.json()["result"]["isError"] is False
