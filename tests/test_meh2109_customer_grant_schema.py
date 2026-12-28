"""MEH-2109 step 2a: oauth_grants carries an audience; a customer grant names no
business and can never open the owner MCP server.

Behaviour only: a grant row written the way the customer flow will write it,
then the same bearer token sent to /mcp/owner; and the CHECK that pairs
audience with producer_id, asked of Postgres itself.
"""

import uuid
from datetime import timedelta

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.oauth import OAuthGrant
from app.services import oauth_server
from app.utils.clock import utc_now
from tests.conftest import make_producer, make_user
from tests.test_owner_mcp_oauth import _connect

CALL = {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {"name": "get_my_business", "arguments": {}},
}


def _grant(db, user, audience, producer_id=None):
    token = oauth_server.ACCESS_PREFIX + uuid.uuid4().hex
    db.add(
        OAuthGrant(
            user_id=user.id,
            producer_id=producer_id,
            audience=audience,
            client_id="https://claude.ai/oauth/claude-code-client-metadata",
            client_name="Claude",
            scope="business:read business:write"
            if audience == "owner"
            else "orders:read orders:write",
            token_version=user.token_version or 0,
            redirect_uri="https://claude.ai/api/mcp/auth_callback",
            access_token_hash=oauth_server.token_hash(token),
            access_expires_at=utc_now() + timedelta(hours=1),
        )
    )
    db.commit()
    return token


def _owner(db):
    producer = make_producer(db)
    user = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    return user, producer


def test_a_customer_token_does_not_open_the_owner_server(client, db):
    # The hardest case: the customer is herself a business owner, so every
    # owner check (role, producer_id) would pass if audience were ignored.
    user, producer = _owner(db)
    token = _grant(db, user, "customer")
    resp = client.post(
        "/mcp/owner", json=CALL, headers={"authorization": f"Bearer {token}"}
    )
    assert resp.status_code == 401
    # Without the audience filter the owner path reads the customer grant,
    # finds no business on it and deletes it; with the filter it never sees
    # it, so the customer's connection survives the attempt.
    survivors = (
        db.query(OAuthGrant)
        .filter(OAuthGrant.user_id == user.id, OAuthGrant.audience == "customer")
        .count()
    )
    assert survivors == 1


def test_an_owner_token_still_opens_the_owner_server(client, db):
    user, producer = _owner(db)
    token = _grant(db, user, "owner", producer.id)
    resp = client.post(
        "/mcp/owner", json=CALL, headers={"authorization": f"Bearer {token}"}
    )
    assert resp.status_code == 200
    assert resp.json()["result"]["isError"] is False, resp.json()


def test_an_owner_grant_without_a_business_is_refused_by_the_database(db):
    user = make_user(db, email=f"c{uuid.uuid4().hex[:8]}@example.com")
    with pytest.raises(IntegrityError, match="oauth_grants_audience_producer_check"):
        _grant(db, user, "owner")
    db.rollback()


def test_a_customer_grant_naming_a_business_is_refused_by_the_database(db):
    user, producer = _owner(db)
    with pytest.raises(IntegrityError, match="oauth_grants_audience_producer_check"):
        _grant(db, user, "customer", producer.id)
    db.rollback()


def test_an_unknown_audience_is_refused_by_the_database(db):
    user = make_user(db, email=f"c{uuid.uuid4().hex[:8]}@example.com")
    with pytest.raises(IntegrityError, match="oauth_grants_audience_check"):
        # 'admin' became valid with the admin MCP (a8d4e2c6f1b3).
        _grant(db, user, "partner")
    db.rollback()


def test_a_new_owner_approval_is_written_as_an_owner_grant(client, db):
    # Through the real consent and token routes, as Claude connects today.
    user, producer = _owner(db)
    _connect(client, user)
    row = db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).one()
    assert row.audience == "owner"
    assert row.producer_id == producer.id


def test_a_grant_written_without_an_audience_is_an_owner_grant(db):
    # What the code deployed before this revision writes: no audience column.
    user, producer = _owner(db)
    db.add(
        OAuthGrant(
            user_id=user.id,
            producer_id=producer.id,
            client_id="https://claude.ai/oauth/claude-code-client-metadata",
            client_name="Claude",
            scope="business:read",
            token_version=0,
            redirect_uri="https://claude.ai/api/mcp/auth_callback",
            access_token_hash=oauth_server.token_hash("x" + uuid.uuid4().hex),
            access_expires_at=utc_now() + timedelta(hours=1),
        )
    )
    db.commit()
    row = db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).one()
    assert row.audience == "owner"
