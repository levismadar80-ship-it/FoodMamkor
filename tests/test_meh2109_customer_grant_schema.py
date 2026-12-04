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
    with pytest.raises(IntegrityError):
        _grant(db, user, "owner")
    db.rollback()


def test_a_customer_grant_naming_a_business_is_refused_by_the_database(db):
    user, producer = _owner(db)
    with pytest.raises(IntegrityError):
        _grant(db, user, "customer", producer.id)
    db.rollback()


def test_an_unknown_audience_is_refused_by_the_database(db):
    user = make_user(db, email=f"c{uuid.uuid4().hex[:8]}@example.com")
    with pytest.raises(IntegrityError):
        _grant(db, user, "admin")
    db.rollback()


def test_a_new_owner_approval_is_written_as_an_owner_grant(db):
    user, producer = _owner(db)
    _grant(db, user, "owner", producer.id)
    row = db.query(OAuthGrant).filter(OAuthGrant.user_id == user.id).one()
    assert row.audience == "owner"
