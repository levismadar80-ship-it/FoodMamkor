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
from app.utils.clock import israel_today, utc_now
from tests.conftest import auth_header, make_producer, make_user
from tests.test_meh3305_admin_passkeys_routes import SoftAuthenticator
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
    # chunk 3a (tests/test_admin_mcp_writes.py)
    "admin_create_lead",
    "admin_update_lead",
    "admin_create_prefill_link",
    "admin_create_draft_business",
    "admin_update_draft_business",
    # chunk 3b-1 (tests/test_admin_mcp_draft_sections.py)
    "admin_update_draft_order_settings",
    "admin_add_draft_product",
    "admin_add_draft_event",
    "admin_create_draft_preview_link",
    "admin_update_draft_product",
    "admin_remove_draft_product",
    "admin_update_draft_event",
    "admin_remove_draft_event",
    "admin_set_draft_images",
    # chunk 3b-2 (tests/test_admin_mcp_outward.py)
    "admin_prepare_owner_invite",
    "admin_prepare_claim_link",
    "admin_prepare_publish_with_consent",
    "admin_prepare_thank_suggester",
    # MEH-297 (tests/test_meh297_admin_scan.py)
    "admin_scan_website",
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


# Each test admin's passkey device, by user id: approving an admin connection
# needs a real assertion of it (Fable review 10/12, finding 4).
DEVICES: dict = {}


def _admin(db, passkey=True, role="admin"):
    user = make_user(db, role=role, email=f"a{uuid.uuid4().hex[:8]}@example.com")
    if passkey:
        device = SoftAuthenticator(origin="http://localhost", rp_id="localhost")
        db.add(
            AdminPasskey(
                user_id=user.id,
                credential_id=device.cred_id,
                public_key=device._cose(),
            )
        )
        db.commit()
        DEVICES[user.id] = device
    return user


def _proof(client, user, device=None):
    """A fresh step-up assertion, as the consent page makes it."""
    opts = client.post("/oauth/authorize/passkey-options", headers=auth_header(user))
    assert opts.status_code == 200, opts.text
    device = device or DEVICES[user.id]
    body = opts.json()
    return {"ticket": body["ticket"], "credential": device.get(body["options"])}


def _params(client_id, challenge, **extra):
    params = {
        "response_type": "code",
        "client_id": client_id,
        "redirect_uri": REDIRECT,
        "state": "st-a",
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "scope": "admin:read",
        "resource": oauth_server.resource_url(oauth_server.ADMIN),
    }
    params.update(extra)
    return params


def _approve(client, user, client_id=None, proof="fresh"):
    client_id = client_id or _register(client).json()["client_id"]
    verifier, challenge = _pkce()
    body = _params(client_id, challenge)
    if proof == "fresh":
        proof = _proof(client, user) if user.id in DEVICES else None
    if proof is not None:
        body["passkey"] = proof
    r = client.post(
        "/oauth/authorize/approve",
        json=body,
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


def test_the_session_alone_cannot_approve_an_admin_connection(
    client, db, admin_on, _no_mail
):
    # A signed-in session (stolen, or signed in by a recovery code) without a
    # fresh passkey assertion connects nothing (Fable review 10/12, finding 4).
    user = _admin(db)
    _, _, r = _approve(client, user, proof=None)
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "oauth_admin_passkey_failed"
    assert db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).count() == 0
    _no_mail.assert_not_called()


def test_another_admins_passkey_does_not_approve(client, db, admin_on):
    user, other = _admin(db), _admin(db)
    _, _, r = _approve(client, user, proof=_proof(client, other))
    assert r.status_code == 403
    assert db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).count() == 0


def test_a_passkey_settings_assertion_does_not_approve(client, db, admin_on):
    # A ticket made for the passkey settings page (purpose step_up) is not
    # one for a connection (Fable re-review 10/12, finding 5).
    user = _admin(db)
    opts = client.post(
        "/auth/passkey/step-up/options", headers=auth_header(user)
    ).json()
    proof = {
        "ticket": opts["ticket"],
        "credential": DEVICES[user.id].get(opts["options"]),
    }
    _, _, r = _approve(client, user, proof=proof)
    assert r.status_code == 403


def test_the_ceremony_route_answers_who_may_not_connect(client, db, admin_on):
    owner, _ = _owner(db)
    r = client.post("/oauth/authorize/passkey-options", headers=auth_header(owner))
    assert r.json()["detail"]["code"] == "oauth_not_admin"
    bare = _admin(db, passkey=False)
    r = client.post("/oauth/authorize/passkey-options", headers=auth_header(bare))
    assert r.json()["detail"]["code"] == "oauth_admin_needs_passkey"


def test_the_boot_sweep_runs_even_when_the_seed_fails(monkeypatch):
    # startup.py runs the sweep before seed(): a failed seed (the realistic
    # boot failure) cannot skip it.
    import seed_data

    from app import startup

    calls = []
    monkeypatch.setattr(
        startup, "_end_admin_connections_if_off", lambda: calls.append(1)
    )

    def boom():
        raise RuntimeError("seed failed")

    monkeypatch.setattr(seed_data, "seed", boom)
    with pytest.raises(RuntimeError):
        startup._run_db_init_sync()
    assert calls == [1]


def test_a_passkey_assertion_approves_once(client, db, admin_on):
    user = _admin(db)
    proof = _proof(client, user)
    _, _, first = _approve(client, user, proof=proof)
    assert first.status_code == 200
    _, _, again = _approve(client, user, proof=proof)
    assert again.status_code == 403


def test_a_passkey_of_the_wrong_site_does_not_approve(client, db, admin_on):
    user = _admin(db)
    elsewhere = SoftAuthenticator(origin="https://evil.example", rp_id="localhost")
    elsewhere.key = DEVICES[user.id].key
    elsewhere.cred_id = DEVICES[user.id].cred_id
    _, _, r = _approve(client, user, proof=_proof(client, user, elsewhere))
    assert r.status_code == 403


def test_passkeys_not_configured_means_no_admin_connection(
    client, db, admin_on, monkeypatch
):
    # A passkey row alone is not enough where WebAuthn is off: then the
    # sign-in never asked for it.
    monkeypatch.setattr(settings, "webauthn_rp_id", "", raising=False)
    user = _admin(db)
    _, _, r = _approve(client, user, proof=None)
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
    assert resp.json()["scopes"] == ["admin:read"]
    # An app that names no scope is offered both (chunk 3a write tools).
    asked_none = _params(client_id, _pkce()[1])
    del asked_none["scope"]
    resp = client.post("/oauth/authorize/check", json=asked_none)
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


def test_a_customer_token_does_not_open_the_admin_server(
    client, db, admin_on, monkeypatch
):
    from tests.test_meh2109_customer_server import _connect_customer, _customer

    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")
    _, tokens = _connect_customer(client, _customer(db))
    assert _mcp(client, tokens["access_token"]).status_code == 401


def test_an_admin_token_does_not_open_the_customer_server(
    client, db, admin_on, monkeypatch
):
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")
    _, tokens = _connect_admin(client, _admin(db))
    resp = _mcp(client, tokens["access_token"], path="/mcp/customer")
    assert resp.status_code == 401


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
    # On again: the connection made before the switch went off stays dead.
    monkeypatch.setenv("MCP_ADMIN_ENABLED", "1")
    assert _mcp(client, tokens["access_token"]).status_code == 401
    assert db.query(OAuthGrant).filter(OAuthGrant.audience == "admin").count() == 0


def test_a_deploy_with_the_switch_off_ends_every_admin_connection(
    client, db, admin_on, monkeypatch
):
    # No request reaches the server while it is off: the boot sweep alone
    # has to end the connection (startup.py runs it after every deploy).
    user = _admin(db)
    client_id, tokens = _connect_admin(client, user)
    monkeypatch.delenv("MCP_ADMIN_ENABLED")
    assert oauth_server.end_admin_connections_if_off(db) == 1
    monkeypatch.setenv("MCP_ADMIN_ENABLED", "1")
    assert _mcp(client, tokens["access_token"]).status_code == 401
    r = client.post(
        "/oauth/token",
        data={
            "grant_type": "refresh_token",
            "refresh_token": tokens["refresh_token"],
            "client_id": client_id,
        },
        headers=FORM,
    )
    assert r.status_code == 400


def test_the_sweep_does_nothing_while_the_switch_is_on(client, db, admin_on):
    _connect_admin(client, _admin(db))
    assert oauth_server.end_admin_connections_if_off(db) == 0
    assert db.query(OAuthGrant).filter(OAuthGrant.audience == "admin").count() == 1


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


def _refresh(client, client_id, tokens):
    return client.post(
        "/oauth/token",
        data={
            "grant_type": "refresh_token",
            "refresh_token": tokens["refresh_token"],
            "client_id": client_id,
        },
        headers=FORM,
    )


def test_a_demoted_account_cannot_refresh(client, db, admin_on):
    user = _admin(db)
    client_id, tokens = _connect_admin(client, user)
    user.role = "consumer"
    db.commit()
    assert _refresh(client, client_id, tokens).status_code == 400
    assert db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).count() == 0


def test_without_a_passkey_the_connection_cannot_refresh(client, db, admin_on):
    user = _admin(db)
    client_id, tokens = _connect_admin(client, user)
    db.query(AdminPasskey).filter(AdminPasskey.user_id == user.id).delete()
    db.commit()
    assert _refresh(client, client_id, tokens).status_code == 400


def test_a_blocked_admin_loses_the_connection(client, db, admin_on):
    user = _admin(db)
    _, tokens = _connect_admin(client, user)
    user.is_blocked = True
    db.commit()
    assert not _alive(client, tokens)


def test_refresh_fails_after_the_week(client, db, admin_on):
    user = _admin(db)
    client_id, tokens = _connect_admin(client, user)
    grant = db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).one()
    grant.refresh_expires_at = utc_now() - timedelta(minutes=1)
    db.commit()
    assert _refresh(client, client_id, tokens).status_code == 400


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
    # Three different apps (a different name is a different client id): the
    # least recently used connection is the one that ends.
    user = _admin(db)
    ids = []
    for name in ("Claude", "ChatGPT", "Perplexity"):
        client_id = _register(client, name=name).json()["client_id"]
        _connect_admin(client, user, client_id)
        ids.append(client_id)
    assert len(set(ids)) == 3
    left = {
        g.client_id
        for g in db.query(OAuthGrant).filter(
            OAuthGrant.user_id == user.id, OAuthGrant.audience == "admin"
        )
    }
    assert left == set(ids[1:])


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
    assert out["businesses"][0].get("url") is None  # a draft has no public page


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


def test_get_business_lists_the_draft_products_events_logo_and_images(
    client, db, admin_on
):
    from app.models import Event, Product

    draft = make_producer(db, status="draft", name="טיוטה")
    draft.logo_url = "https://res.cloudinary.com/demo/image/upload/a/logo.jpg"
    draft.images = ["https://res.cloudinary.com/demo/image/upload/a/1.jpg"]
    product = Product(producer_id=draft.id, name="ריבה")
    event = Event(
        producer_id=draft.id,
        title="סדנה",
        event_date=israel_today() + timedelta(days=5),
        city="חיפה",
        category="טעימות",
    )
    db.add_all([product, event])
    db.commit()
    _, tokens = _connect_admin(client, _admin(db))
    out = _payload(
        _call(
            client,
            tokens["access_token"],
            "admin_get_business",
            {"business_id": str(draft.id)},
        )
    )
    assert out["logo_url"] == draft.logo_url
    assert out["images"] == draft.images
    assert out["products"] == [{"id": str(product.id), "name": "ריבה"}]
    assert out["events"] == [
        {
            "id": str(event.id),
            "title": "סדנה",
            "event_date": event.event_date.isoformat(),
        }
    ]  # start_time null («none was set»): left out of a read tool's answer


def test_get_business_with_an_unknown_id_is_a_tool_error(client, db, admin_on):
    _, tokens = _connect_admin(client, _admin(db))
    result = _call(
        client,
        tokens["access_token"],
        "admin_get_business",
        {"business_id": str(uuid.uuid4())},
    )
    assert result["isError"] is True


@pytest.mark.parametrize("typed", ["0501234567", "050-123-4567", "+972 50-123-4567"])
@pytest.mark.parametrize("stored", ["0501234567", "+972501234567"])
def test_search_finds_a_business_by_phone_in_any_notation(
    client, db, admin_on, stored, typed
):
    make_producer(db, status="approved")
    wanted = make_producer(db, status="approved")
    wanted.phone = stored
    db.commit()
    _, tokens = _connect_admin(client, _admin(db))
    out = _payload(
        _call(
            client, tokens["access_token"], "admin_search_businesses", {"query": typed}
        )
    )
    assert [b["id"] for b in out["businesses"]] == [str(wanted.id)]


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


def test_the_read_tools_write_nothing(client, db, admin_on):
    # The chunk-2 tools say they are read-only, and a call changes no row.
    from app.services.mcp_admin_tools import TOOLS as READ_TOOLS

    _, tokens = _connect_admin(client, _admin(db))
    tools = _mcp(client, tokens["access_token"]).json()["result"]["tools"]
    read_names = {t["name"] for t in READ_TOOLS}
    assert read_names and read_names < {t["name"] for t in tools}
    assert all(
        t["annotations"]["readOnlyHint"] is True
        for t in tools
        if t["name"] in read_names
    )
    before = db.query(Producer).count()
    _call(client, tokens["access_token"], "get_admin_stats")
    assert db.query(Producer).count() == before


def test_admin_tool_names_do_not_reuse_another_servers_names():
    # OUTPUT_DOCS is one map keyed by tool name: an admin tool named like a
    # public or owner tool would overwrite that tool's field descriptions.
    from app.services.mcp_admin_tools import ADMIN_SERVER
    from app.services.mcp_customer_tools import CUSTOMER_SERVER
    from app.services.mcp_owner_tools import OWNER_SERVER
    from app.services.mcp_protocol import PUBLIC_SERVER

    others = {
        t["name"]
        for server in (PUBLIC_SERVER, OWNER_SERVER, CUSTOMER_SERVER)
        for t in server.tools
    }
    assert {t["name"] for t in ADMIN_SERVER.tools} & others == set()
