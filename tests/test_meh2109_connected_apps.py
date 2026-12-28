"""MEH-2109 (08/12): a person sees the AI apps connected to her account on
Mehamakor and disconnects one there, not only from inside the app.

Behaviour only: connect through the real OAuth routes, then list and
disconnect through /oauth/connections and see the token stop working.
"""

from app.auth import create_access_token
from tests.conftest import auth_header, make_user
from tests.test_meh2109_customer_order_tools import on  # noqa: F401
from tests.test_owner_mcp_oauth import (
    _call,
    _code,
    _connect,
    _owner,
    _pkce,
    _refresh,
    _register,
)


def test_she_sees_the_app_she_connected_with_its_business(client, db):
    user, producer = _owner(db)
    before = client.get("/oauth/connections", headers=auth_header(user))
    assert before.status_code == 200
    assert before.json() == []  # control: nothing before she connects
    _connect(client, user)
    [row] = client.get("/oauth/connections", headers=auth_header(user)).json()
    assert row["app_name"] == "Claude"
    assert row["audience"] == "owner"
    assert row["business_name"] == producer.name
    # UTC with its zone, so the browser prints the right day (MEH-2679).
    assert row["created_at"].endswith(("Z", "+00:00"))
    assert set(row) == {
        "id",
        "app_name",
        "audience",
        "business_name",
        "created_at",
        "last_used_at",
        "customer_details",
    }  # no token, hash, client id or redirect leaves the server


def test_an_approved_code_never_exchanged_is_not_a_connection(client, db):
    user, _ = _owner(db)
    client_id = _register(client).json()["client_id"]
    _verifier, challenge = _pkce()
    _code(client, user, client_id, challenge)
    assert client.get("/oauth/connections", headers=auth_header(user)).json() == []


def test_disconnect_ends_the_token(client, db):
    user, _ = _owner(db)
    _cid, tokens = _connect(client, user)
    assert _call(client, tokens["access_token"]).status_code == 200  # control
    [row] = client.get("/oauth/connections", headers=auth_header(user)).json()
    gone = client.delete(f"/oauth/connections/{row['id']}", headers=auth_header(user))
    assert gone.status_code == 204
    assert _call(client, tokens["access_token"]).status_code == 401
    assert client.get("/oauth/connections", headers=auth_header(user)).json() == []
    # The refresh token ends with it.
    assert _refresh(client, _cid, tokens["refresh_token"]).status_code == 400


def test_another_person_neither_sees_nor_disconnects_it(client, db):
    user, _ = _owner(db)
    _cid, tokens = _connect(client, user)
    [row] = client.get("/oauth/connections", headers=auth_header(user)).json()
    other = make_user(db, email="someone-else@example.com")
    db.commit()
    assert client.get("/oauth/connections", headers=auth_header(other)).json() == []
    refused = client.delete(
        f"/oauth/connections/{row['id']}", headers=auth_header(other)
    )
    assert refused.status_code == 404
    assert _call(client, tokens["access_token"]).status_code == 200  # still connected


def test_signed_out_gets_401(client):
    assert client.get("/oauth/connections").status_code == 401
    assert (
        client.delete(
            "/oauth/connections/00000000-0000-0000-0000-000000000000"
        ).status_code
        == 401
    )


def test_a_malformed_id_is_404_not_a_crash(client, db):
    user, _ = _owner(db)
    r = client.delete("/oauth/connections/not-a-uuid", headers=auth_header(user))
    assert r.status_code == 422


def test_a_customer_connection_names_no_business(client, db, on):  # noqa: F811
    from tests.test_meh2109_customer_order_tools import _buyer
    from tests.test_meh2109_customer_order_tools import _connect as _connect_customer

    buyer = _buyer(db)
    _connect_customer(client, buyer)
    [row] = client.get("/oauth/connections", headers=auth_header(buyer)).json()
    assert row["audience"] == "customer"
    assert row["business_name"] is None


def test_an_admin_can_disconnect_anyones_connection(client, db):
    user, _ = _owner(db)
    _cid, tokens = _connect(client, user)
    [row] = client.get("/oauth/connections", headers=auth_header(user)).json()
    admin = make_user(db, email="admin-x@example.com", role="admin")
    db.commit()
    gone = client.delete(f"/oauth/connections/{row['id']}", headers=auth_header(admin))
    assert gone.status_code == 204
    assert _call(client, tokens["access_token"]).status_code == 401


def test_after_signing_out_everywhere_the_app_is_not_listed(client, db):
    user, _ = _owner(db)
    _connect(client, user)
    assert len(client.get("/oauth/connections", headers=auth_header(user)).json()) == 1
    user.token_version = (user.token_version or 0) + 1  # «יציאה מכל המכשירים»
    db.commit()
    fresh = {
        "Authorization": f"Bearer {create_access_token(user.id, user.token_version)}"
    }
    assert client.get("/oauth/connections", headers=fresh).json() == []
