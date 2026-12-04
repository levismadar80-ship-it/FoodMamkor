"""
Module:   test_meh2109_customer_connection_ends
Purpose:  How a customer MCP connection is capped, refused and ended: the
          per-customer cap, one row per app, refresh after each reason a
          connection ends, the switch at code exchange, and the walls between
          the owner and customer audiences at token and authorize time.
Related:  tests/test_meh2109_customer_server.py (the happy paths) ·
          backend/app/services/oauth_server.py
History:  MEH-2109 step 2b, from the rule-5a review of 04/12/2026.
"""

from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

import pytest

from app.models.oauth import OAuthGrant
from app.services import oauth_server
from tests.conftest import auth_header
from tests.test_meh2109_customer_server import (
    _connect_customer,
    _customer,
    _mcp,
    _params,
)
from tests.test_owner_mcp_oauth import (
    FORM,
    REDIRECT,
    _code,
    _owner,
    _pkce,
    _register,
)

CUSTOMER_RESOURCE = oauth_server.resource_url(oauth_server.CUSTOMER)


@pytest.fixture
def customer_on(monkeypatch):
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")


def _customer_code(client, user, client_id):
    verifier, challenge = _pkce()
    r = client.post(
        "/oauth/authorize/approve",
        json=_params(client_id, challenge),
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    code = parse_qs(urlsplit(r.json()["redirect_to"]).query)["code"][0]
    return code, verifier


def _exchange(client, client_id, code, verifier, resource):
    return client.post(
        "/oauth/token",
        data={
            "grant_type": "authorization_code",
            "code": code,
            "client_id": client_id,
            "redirect_uri": REDIRECT,
            "code_verifier": verifier,
            "resource": resource,
        },
        headers=FORM,
    )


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


def _rows(db, user):
    db.expire_all()
    return db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).count()


def test_an_eleventh_app_pushes_out_the_least_recently_used(client, db, customer_on):
    user = _customer(db)
    tokens = []
    for i in range(oauth_server.MAX_CONNECTIONS + 1):
        # A registration is its name + redirect: same name = same app.
        client_id = _register(client, name=f"App {i}").json()["client_id"]
        code, verifier = _customer_code(client, user, client_id)
        r = _exchange(client, client_id, code, verifier, CUSTOMER_RESOURCE)
        tokens.append(r.json())
    assert _rows(db, user) == oauth_server.MAX_CONNECTIONS
    assert _mcp(client, "/mcp/customer", tokens[0]["access_token"]).status_code == 401
    assert _mcp(client, "/mcp/customer", tokens[-1]["access_token"]).status_code == 200


def test_the_same_app_twice_keeps_one_row(client, db, customer_on):
    user = _customer(db)
    client_id = _register(client).json()["client_id"]
    for _ in range(2):
        code, verifier = _customer_code(client, user, client_id)
        r = _exchange(client, client_id, code, verifier, CUSTOMER_RESOURCE)
        assert r.status_code == 200, r.text
    assert _rows(db, user) == 1


def _block(user):
    user.is_blocked = True


def _change_password(user):
    user.password_changed_at = datetime.now(timezone.utc) + timedelta(seconds=1)


def _sign_out_everywhere(user):
    user.token_version = (user.token_version or 0) + 1


@pytest.mark.parametrize(
    "end", [_block, _change_password, _sign_out_everywhere], ids=lambda f: f.__name__
)
def test_a_refresh_after_the_connection_ended_is_refused(client, db, customer_on, end):
    user = _customer(db)
    client_id, tokens = _connect_customer(client, user)
    end(user)
    db.commit()
    r = _refresh(client, client_id, tokens["refresh_token"])
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_grant"
    assert _rows(db, user) == 0


def test_a_refresh_while_switched_off_ends_the_connection(client, db, monkeypatch):
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")
    user = _customer(db)
    client_id, tokens = _connect_customer(client, user)
    monkeypatch.delenv("MCP_CUSTOMER_ENABLED")
    r = _refresh(client, client_id, tokens["refresh_token"])
    assert r.json()["error"] == "invalid_grant"
    assert _rows(db, user) == 0


def test_a_code_exchanged_after_the_switch_went_off_is_refused(client, db, monkeypatch):
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")
    user = _customer(db)
    client_id = _register(client).json()["client_id"]
    code, verifier = _customer_code(client, user, client_id)
    monkeypatch.delenv("MCP_CUSTOMER_ENABLED")
    r = _exchange(client, client_id, code, verifier, CUSTOMER_RESOURCE)
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_grant"
    assert _rows(db, user) == 0


def test_a_code_exchanged_after_the_customer_was_blocked_is_refused(
    client, db, customer_on
):
    user = _customer(db)
    client_id = _register(client).json()["client_id"]
    code, verifier = _customer_code(client, user, client_id)
    user.is_blocked = True
    db.commit()
    r = _exchange(client, client_id, code, verifier, CUSTOMER_RESOURCE)
    assert r.json()["error"] == "invalid_grant"
    assert _rows(db, user) == 0


def test_a_customer_code_cannot_be_exchanged_for_the_owner_server(
    client, db, customer_on
):
    user = _customer(db)
    client_id = _register(client).json()["client_id"]
    code, verifier = _customer_code(client, user, client_id)
    r = _exchange(client, client_id, code, verifier, oauth_server.resource_url())
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_target"


def test_an_owner_code_cannot_be_exchanged_for_the_customer_server(
    client, db, customer_on
):
    owner, _ = _owner(db)
    client_id = _register(client).json()["client_id"]
    verifier, challenge = _pkce()
    code = _code(client, owner, client_id, challenge)
    r = _exchange(client, client_id, code, verifier, CUSTOMER_RESOURCE)
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_target"


@pytest.mark.parametrize(
    "resource", [oauth_server.resource_url(), None], ids=["owner", "no-resource"]
)
def test_order_scopes_are_refused_outside_the_customer_server(
    client, customer_on, resource
):
    client_id = _register(client).json()["client_id"]
    params = _params(client_id, _pkce()[1], resource=resource)
    if resource is None:
        del params["resource"]
    check = client.post("/oauth/authorize/check", json=params)
    assert check.json()["ok"] is False
    assert "invalid_scope" in check.json()["redirect_to"]


def test_the_metadata_lists_order_scopes_only_while_switched_on(client, monkeypatch):
    monkeypatch.delenv("MCP_CUSTOMER_ENABLED", raising=False)
    off = client.get("/.well-known/oauth-authorization-server").json()
    assert "orders:read" not in off["scopes_supported"]
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")
    on = client.get("/.well-known/oauth-authorization-server").json()
    assert {"orders:read", "orders:write"} <= set(on["scopes_supported"])


def test_a_customer_token_still_works_after_the_switch_returns(client, db, monkeypatch):
    # The switch suspends; only a refresh or exchange while off deletes.
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")
    user = _customer(db)
    _, tokens = _connect_customer(client, user)
    monkeypatch.delenv("MCP_CUSTOMER_ENABLED")
    assert _mcp(client, "/mcp/customer", tokens["access_token"]).status_code == 404
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")
    assert _mcp(client, "/mcp/customer", tokens["access_token"]).status_code == 200
