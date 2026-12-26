"""MEH-4467 — a business owner signs in with a passkey alone.

The device is the software authenticator of the admin tests, so every check
runs the real py_webauthn verification.
"""

import json
import time
from datetime import timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import User
from app.models.admin_passkeys import AdminPasskey, AdminRecoveryCode
from app.routers import auth as auth_routes
from app.routers import owner_passkey as route
from app.routers import users_me
from app.services import (
    account_guards,
    admin_passkey as pk,
    auth_emails,
    one_time_secret,
    owner_passkey,
)
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_producer, make_user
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


def _give(db, user):
    db.add(AdminPasskey(user_id=user.id, credential_id=user.id.bytes, public_key=b"k"))
    db.commit()


def test_the_count_is_of_working_passkeys_only(db, monkeypatch):
    owner = _owner(db)
    assert owner_passkey.count(db, owner) == 0
    _give(db, owner)
    assert owner_passkey.count(db, owner) == 1
    monkeypatch.setattr(owner_passkey, "OWNER_PASSKEYS_ON", False)
    assert owner_passkey.count(db, owner) == 0


@pytest.mark.parametrize("door", ["profile", "reset"])
def test_the_password_mail_says_passkeys_still_work(client, db, monkeypatch, door):
    owner = _owner(db)
    _give(db, owner)
    told = []
    module = users_me if door == "profile" else auth_routes
    monkeypatch.setattr(
        module, "send_password_changed_notice", lambda *a, **kw: told.append(kw)
    )
    if door == "profile":
        r = client.patch(
            "/users/me/password",
            json={"current_password": PASSWORD, "new_password": "Qw8Rt5Yp3Lk9"},
            headers=_session(client, owner),
        )
    else:
        owner.reset_token = one_time_secret.token_hash("reset-me")
        owner.reset_token_expires_at = utc_now() + timedelta(hours=1)
        db.commit()
        r = client.post(
            "/auth/reset-password",
            json={"token": "reset-me", "new_password": "Qw8Rt5Yp3Lk9"},
        )
    assert r.status_code in (200, 204), r.text
    assert [kw["passkeys"] for kw in told] == [1]


@pytest.mark.parametrize(("n", "said"), [(0, False), (2, True)])
def test_the_password_mail_text(monkeypatch, n, said):
    sent = []
    monkeypatch.setattr(auth_emails, "send_email", lambda *a, **kw: sent.append(a[2]))
    auth_emails.send_password_changed_notice("a@example.com", passkeys=n)
    assert ("עדיין אפשר להיכנס לחשבון בלי סיסמה" in sent[0]) is said
    assert (f"מספר המכשירים ברשימה: {n}." in sent[0]) is said


@pytest.mark.parametrize("added", [True, False])
def test_the_passkey_mail_says_what_happened_and_where_to_look(monkeypatch, added):
    sent = []
    monkeypatch.setattr(
        auth_emails, "send_email", lambda *a, **kw: sent.append((a, kw))
    )
    auth_emails.send_passkey_notice("a@example.com", added=added)
    (to, subject, body), _kw = sent[0]
    assert to == "a@example.com"
    assert ("נוסף לחשבון" in subject) is added
    assert "/settings" in body and "/contact" in body


def test_off_closes_both_last_steps_too(client, db, mails, monkeypatch):
    owner = _owner(db)
    headers = _session(client, owner)
    device = SoftAuthenticator()
    _add(client, headers, device)
    answer = _answer(client, device, owner)
    monkeypatch.setattr(owner_passkey, "OWNER_PASSKEYS_ON", False)
    assert client.post(f"{URL}/login/verify", json=answer).status_code == 404
    r = client.post(f"{URL}/register/verify", json=answer, headers=headers)
    assert r.status_code == 404


def test_an_unverified_address_adds_no_passkey(client, db):
    owner = _owner(db)
    owner.email_verified = False
    db.commit()
    headers = _session(client, owner)
    proof = {"password": PASSWORD}
    r = client.post(f"{URL}/register/options", json=proof, headers=headers)
    assert r.status_code == 403
    r = client.post(
        f"{URL}/register/verify",
        json={"ticket": "t", "credential": {}},
        headers=headers,
    )
    assert r.status_code == 403


def _new(client, headers, device):
    """The body of register/verify, not sent yet."""
    r = client.post(
        f"{URL}/register/options", json={"password": PASSWORD}, headers=headers
    )
    assert r.status_code == 200, r.text
    credential = device.create(r.json()["options"])
    return {"ticket": r.json()["ticket"], "credential": credential}


def test_a_ticket_adds_a_passkey_only_to_its_own_account(client, db, mails):
    mine, other = _owner(db), _owner(db)
    body = _new(client, _session(client, mine), SoftAuthenticator())
    client.cookies.clear()
    r = client.post(
        f"{URL}/register/verify", json=body, headers=_session(client, other)
    )
    assert r.status_code == 400
    assert db.query(AdminPasskey).count() == 0


def test_the_cap_and_a_second_copy_are_refused_at_the_last_step(
    client, db, mails, monkeypatch
):
    headers = _session(client, _owner(db))
    device = SoftAuthenticator()
    first, copy = _new(client, headers, device), _new(client, headers, device)
    r = client.post(f"{URL}/register/verify", json=first, headers=headers)
    assert r.status_code == 200, r.text
    r = client.post(f"{URL}/register/verify", json=copy, headers=headers)
    assert r.status_code == 400
    late = _new(client, headers, SoftAuthenticator())
    monkeypatch.setattr(pk, "MAX_PASSKEYS", 1)
    r = client.post(f"{URL}/register/verify", json=late, headers=headers)
    assert r.status_code == 409
    assert db.query(AdminPasskey).count() == 1


@pytest.mark.parametrize("transports", [5, "usb", [5, "internal"], None])
def test_odd_transports_do_not_break_adding(client, db, mails, transports):
    headers = _session(client, _owner(db))
    body = _new(client, headers, SoftAuthenticator())
    body["credential"]["response"]["transports"] = transports
    r = client.post(f"{URL}/register/verify", json=body, headers=headers)
    assert r.status_code in (200, 400), r.text


def test_a_made_up_answer_is_refused_not_a_crash(client, db, mails):
    owner = _owner(db)
    device = SoftAuthenticator()
    _add(client, _session(client, owner), device)
    good = _answer(client, device, owner)
    crit = b64(json.dumps({"alg": "HS256", "crit": 5}).encode())
    bad = [
        {**good, "ticket": crit + ".e30.x"},
        {**good, "ticket": "x"},
        {**good, "credential": {"id": 5, "response": {"userHandle": 7}}},
        {**good, "credential": {**good["credential"], "response": "x"}},
        {**good, "credential": {**good["credential"], "type": "password"}},
    ]
    for body in bad:
        r = client.post(f"{URL}/login/verify", json=body)
        assert r.status_code == 401, (body, r.text)


def test_the_role_is_read_again_under_the_lock(db):
    owner = _owner(db)
    db.query(User).filter(User.id == owner.id).update(
        {"role": "consumer"}, synchronize_session=False
    )
    with pytest.raises(HTTPException) as refused:
        owner_passkey.lock(db, owner)
    assert refused.value.status_code == 403


def test_the_session_is_made_before_the_passkey_is_released(
    client, db, mails, monkeypatch
):
    """A removal waits for the passkey's row and then retires every session.
    One made after the release would carry the new number and stay alive."""
    owner = _owner(db)
    device = SoftAuthenticator()
    _add(client, _session(client, owner), device)
    answer = _answer(client, device, owner)
    steps = []
    real = route.issue_session

    def mint(*args):
        steps.append("session")
        return real(*args)

    monkeypatch.setattr(route, "issue_session", mint)
    commit = Session.commit
    monkeypatch.setattr(
        Session, "commit", lambda s: (steps.append("commit"), commit(s))
    )
    assert client.post(f"{URL}/login/verify", json=answer).status_code == 200
    assert steps[:2] == ["session", "commit"]


def test_signing_in_ends_the_session_it_replaces(client, db, mails):
    owner = _owner(db)
    device = SoftAuthenticator()
    _add(client, _session(client, owner), device)
    old = {"Cookie": f"__Secure-Refresh={client.cookies.get('__Secure-Refresh')}"}
    client.cookies.clear()
    answer = _answer(client, device, owner)
    r = client.post(f"{URL}/login/verify", json=answer, headers=old)
    assert r.status_code == 200, r.text
    client.cookies.clear()
    assert client.post("/auth/refresh", headers=old).status_code == 401


def test_an_owner_who_loses_the_business_loses_the_passkeys(client, db):
    admin = make_user(db, role="admin")
    owner = _owner(db)
    _give(db, owner)
    r = client.delete(
        f"/admin/producers/{owner.producer_id}", headers=auth_header(admin)
    )
    assert r.status_code == 200, r.text
    assert db.query(AdminPasskey).count() == 0
