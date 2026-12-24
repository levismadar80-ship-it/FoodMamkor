"""MEH-4467 — a business owner signs in with a passkey alone.

The device is the software authenticator of the admin tests, so every check
runs the real py_webauthn verification.
"""

import time

import pytest

from app.models.admin_passkeys import AdminPasskey, AdminRecoveryCode
from app.routers import owner_passkey as route
from app.services import account_guards, admin_passkey as pk, owner_passkey
from tests.conftest import make_producer, make_user
from tests.test_meh3305_admin_passkeys_routes import (
    ORIGIN,
    PASSWORD,
    RP_ID,
    SoftAuthenticator,
    _h,
    _session,
    b64,
)

URL = "/auth/owner-passkey"


@pytest.fixture(autouse=True)
def on(monkeypatch):
    monkeypatch.setattr(pk, "rp_id", lambda: RP_ID)
    monkeypatch.setattr(pk, "origins", lambda: [ORIGIN])
    monkeypatch.setattr(owner_passkey, "OWNER_PASSKEYS_ON", True)


@pytest.fixture
def client(client):
    """Over https, so the Secure fingerprint cookie travels as in a browser."""
    client.base_url = "https://testserver"
    return client


@pytest.fixture
def mails(monkeypatch):
    sent = []
    monkeypatch.setattr(
        route, "send_passkey_notice", lambda email, **kw: sent.append((email, kw))
    )
    return sent


def _owner(db):
    owner = make_user(db, role="producer")
    owner.producer_id = make_producer(db).id
    db.commit()
    return owner


def _add(client, headers, device, proof=None):
    r = client.post(
        f"{URL}/register/options", json=proof or {"password": PASSWORD}, headers=headers
    )
    assert r.status_code == 200, r.text
    options = r.json()["options"]
    r = client.post(
        f"{URL}/register/verify",
        json={
            "ticket": r.json()["ticket"],
            "credential": device.create(options),
            "name": "הטלפון",
        },
        headers=headers,
    )
    assert r.status_code == 200, r.text
    return r.json(), options


def _answer(client, device, user):
    r = client.post(f"{URL}/login/options")
    assert r.status_code == 200, r.text
    credential = device.get(r.json()["options"])
    credential["response"]["userHandle"] = b64(user.id.bytes)
    return {"ticket": r.json()["ticket"], "credential": credential}


def _sign_in(client, device, user):
    return client.post(f"{URL}/login/verify", json=_answer(client, device, user))


def test_an_owner_adds_a_passkey_and_signs_in_with_it_alone(client, db, mails):
    owner = _owner(db)
    headers = _session(client, owner)
    device = SoftAuthenticator()
    _row, options = _add(client, headers, device)
    # Without a key the device can offer by itself, there is nothing to pick.
    assert options["authenticatorSelection"]["residentKey"] == "required"
    assert mails == [(owner.email, {"added": True, "test_cause": False})]
    # The device that added it, and the others, stay signed in.
    assert client.get("/auth/me", headers=headers).status_code == 200

    client.cookies.clear()
    r = client.post(f"{URL}/login/options")
    assert not r.json()["options"].get("allowCredentials")
    r = _sign_in(client, device, owner)
    assert r.status_code == 200, r.text
    assert "__Secure-Refresh" in r.headers["set-cookie"]
    me = client.get("/auth/me", headers=_h(r.json()["access_token"]))
    assert me.json()["email"] == owner.email
    # The password still works, with no second step.
    assert _session(client, owner)


def test_the_list_says_which_proof_to_ask_for(client, db):
    owner = _owner(db)
    body = client.get(URL, headers=_session(client, owner)).json()
    assert body == {"enabled": True, "passkeys": [], "proofs": ["password"]}
    owner.password_hash, owner.google_id = None, "g-1"
    assert owner_passkey.proofs(owner) == ["google"]
    owner.google_id = None
    assert owner_passkey.proofs(owner) == []


@pytest.mark.parametrize("proof", [{}, {"password": "wrong-password-1"}])
def test_a_session_alone_adds_and_removes_nothing(client, db, mails, proof):
    owner = _owner(db)
    headers = _session(client, owner)
    r = client.post(f"{URL}/register/options", json=proof, headers=headers)
    assert r.status_code == 403
    row, _ = _add(client, headers, SoftAuthenticator())
    r = client.post(f"{URL}/{row['id']}/delete", json=proof, headers=headers)
    assert r.status_code == 403
    assert db.query(AdminPasskey).count() == 1


def test_a_google_account_needs_a_sign_in_of_the_last_minutes(
    client, db, mails, monkeypatch
):
    owner = _owner(db)
    headers = _session(client, owner)
    owner.password_hash, owner.google_id = None, "g-7"
    db.commit()
    now = time.time()
    claims = {"old": ("g-7", now - 3600), "other": ("g-8", now), "ok": ("g-7", now)}
    monkeypatch.setattr(
        account_guards.oauth_verifiers,
        "verify_google_token",
        lambda t: {"sub": claims[t][0], "iat": claims[t][1]},
    )
    for proof in ({}, {"id_token": "old"}, {"id_token": "other"}):
        r = client.post(f"{URL}/register/options", json=proof, headers=headers)
        assert r.status_code == 403, proof
    r = client.post(f"{URL}/register/options", json={"id_token": "ok"}, headers=headers)
    assert r.status_code == 200, r.text


def test_removing_a_device_needs_no_device_and_signs_the_others_out(client, db, mails):
    owner = _owner(db)
    lost = SoftAuthenticator()
    headers = _session(client, owner)
    row, _ = _add(client, headers, lost)
    r = client.post(
        f"{URL}/{row['id']}/delete", json={"password": PASSWORD}, headers=headers
    )
    assert r.status_code == 200, r.text
    assert mails[-1][1]["added"] is False
    assert client.get("/auth/me", headers=headers).status_code == 401
    fresh = _h(r.json()["access_token"])
    assert client.get("/auth/me", headers=fresh).status_code == 200
    r = _sign_in(client, lost, owner)
    assert r.status_code == 401
    assert r.json()["detail"]["code"] == "owner_passkey_unknown"


def test_another_owners_passkey_looks_missing(client, db, mails):
    mine, other = _owner(db), _owner(db)
    row, _ = _add(client, _session(client, other), SoftAuthenticator())
    client.cookies.clear()
    r = client.post(
        f"{URL}/{row['id']}/delete",
        json={"password": PASSWORD},
        headers=_session(client, mine),
    )
    assert r.status_code == 404


@pytest.mark.parametrize("role", ["admin", "consumer"])
def test_the_door_opens_for_owners_only(client, db, mails, role):
    """An admin's passkey is a second step; alone it must open nothing."""
    owner = _owner(db)
    device = SoftAuthenticator()
    _add(client, _session(client, owner), device)
    owner.role = role
    db.commit()
    r = _sign_in(client, device, owner)
    assert r.status_code == 401 and "access_token" not in r.json()


def test_a_blocked_owner_stays_out(client, db, mails):
    owner = _owner(db)
    device = SoftAuthenticator()
    _add(client, _session(client, owner), device)
    owner.is_blocked = True
    db.commit()
    assert _sign_in(client, device, owner).status_code == 401


def test_an_admin_cannot_use_the_owners_routes(client, db):
    admin = make_user(db, role="admin")
    r = client.post(
        f"{URL}/register/options",
        json={"password": PASSWORD},
        headers=_session(client, admin),
    )
    assert r.status_code == 403


def test_the_answer_must_name_the_same_account(client, db, mails):
    owner, other = _owner(db), _owner(db)
    device = SoftAuthenticator()
    _add(client, _session(client, owner), device)
    assert _sign_in(client, device, other).status_code == 401
    answer = _answer(client, device, owner)
    del answer["credential"]["response"]["userHandle"]
    assert client.post(f"{URL}/login/verify", json=answer).status_code == 401


def test_an_answer_works_once_even_after_a_restart(client, db, mails):
    owner = _owner(db)
    device = SoftAuthenticator()
    _add(client, _session(client, owner), device)
    answer = _answer(client, device, owner)
    # A synced passkey keeps no counter, so the counter catches nothing.
    row = db.query(AdminPasskey).one()
    assert client.post(f"{URL}/login/verify", json=answer).status_code == 200
    assert client.post(f"{URL}/login/verify", json=answer).status_code == 401
    pk._spent_tickets.clear()  # what a restart does
    db.refresh(row)
    row.sign_count = 0
    db.commit()
    assert client.post(f"{URL}/login/verify", json=answer).status_code == 401


def test_a_ticket_of_one_door_opens_no_other(client, db, mails):
    owner = _owner(db)
    headers = _session(client, owner)
    device = SoftAuthenticator()
    _add(client, headers, device)
    answer = _answer(client, device, owner)
    r = client.post("/auth/passkey/login/verify", json=answer)
    assert r.status_code == 401
    r = client.post(f"{URL}/register/verify", json=answer, headers=headers)
    assert r.status_code == 400
    options, ticket = pk.registration_options(db, owner)
    r = client.post(
        f"{URL}/login/verify",
        json={"ticket": ticket, "credential": device.get(options)},
    )
    assert r.status_code == 401


def test_off_answers_404_but_a_passkey_can_still_be_removed(
    client, db, mails, monkeypatch
):
    owner = _owner(db)
    headers = _session(client, owner)
    row, _ = _add(client, headers, SoftAuthenticator())
    monkeypatch.setattr(owner_passkey, "OWNER_PASSKEYS_ON", False)
    assert client.get(URL, headers=headers).json()["enabled"] is False
    body = {"password": PASSWORD}
    assert (
        client.post(f"{URL}/register/options", json=body, headers=headers).status_code
        == 404
    )
    assert client.post(f"{URL}/login/options").status_code == 404
    r = client.post(f"{URL}/{row['id']}/delete", json=body, headers=headers)
    assert r.status_code == 200


def test_the_eleventh_passkey_is_refused(client, db, mails, monkeypatch):
    monkeypatch.setattr(pk, "MAX_PASSKEYS", 1)
    owner = _owner(db)
    headers = _session(client, owner)
    _add(client, headers, SoftAuthenticator())
    r = client.post(
        f"{URL}/register/options", json={"password": PASSWORD}, headers=headers
    )
    assert r.status_code == 409


@pytest.mark.parametrize(
    ("before", "after"), [("consumer", "admin"), ("admin", "consumer")]
)
def test_a_role_change_takes_the_passkeys_with_it(client, db, before, after):
    boss = make_user(db, role="admin")
    target = make_user(db, role=before)
    db.add(AdminPasskey(user_id=target.id, credential_id=b"x", public_key=b"pk"))
    db.add(AdminRecoveryCode(user_id=target.id, code_hash="s$h"))
    db.commit()
    version = target.token_version
    r = client.put(
        f"/admin/users/{target.id}/role",
        json={"role": after},
        headers=_session(client, boss),
    )
    assert r.status_code == 200, r.text
    db.refresh(target)
    assert db.query(AdminPasskey).count() == db.query(AdminRecoveryCode).count() == 0
    assert target.token_version == version + 1


def test_the_password_mail_says_passkeys_still_work(db):
    owner = _owner(db)
    assert owner_passkey.count(db, owner) == 0
    db.add(AdminPasskey(user_id=owner.id, credential_id=b"x", public_key=b"pk"))
    db.commit()
    assert owner_passkey.count(db, owner) == 1
