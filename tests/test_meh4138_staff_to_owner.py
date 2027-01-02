"""MEH-4138 — an account that becomes a business owner stops holding staff seats.

Its active membership already ended (MEH-3526). Now a PENDING invite sent to
its address ends too: it used to stay in the inviter's team list, count toward
the 5 seats, and give 409 when opened. Each owner route is driven for real
(business registration upgrade, page claim, owner invite on an existing
account and on a new one, and email verification), and the test reads the
stored rows and the inviter's list. An address the account has not proved
never ends anything.
"""

import pytest

from datetime import timedelta

from app.services import one_time_secret
from app.models.producer_staff import ProducerStaff
from app.models import User
from app.routers import producer_staff as staff_module
from app.utils.clock import utc_now
from app.services.staff_membership import end_staff_membership
from tests._test_meh3263_order_route__common import Shop, flag_on  # noqa: F401
from tests.conftest import (
    auth_header,
    make_producer,
    make_user,
    valid_producer_register_payload,
)
from test_meh3256_owner_invite_existing import _accept as accept_existing
from test_meh3256_owner_invite_existing import _arm, _invited
from test_producer_owner_invite import INVITE_EMAIL, accept_invite

INVITES = "/producers/me/staff"
ACCEPT = "/staff-invites/accept"


@pytest.fixture
def mails(monkeypatch):
    out: list[tuple[str, str, str]] = []
    monkeypatch.setattr(
        staff_module,
        "send_staff_invite_email",
        lambda to, business, link, test_cause=False: out.append((to, business, link)),
    )
    return out


def _invite(client, shop, email):
    r = client.post(INVITES, json={"email": email}, headers=shop.headers)
    assert r.status_code == 200, r.text


def _upgrade(client, user):
    body = valid_producer_register_payload() | {
        "producer_name": "משק חדש",
        "phone": "0521234567",
    }
    for field in ("email", "name", "password"):
        body.pop(field, None)
    r = client.post("/auth/register/producer", json=body, headers=auth_header(user))
    assert r.status_code == 200, r.text


def test_registering_a_business_ends_a_pending_invite_to_that_address(
    client, db, flag_on, mails
):
    shop = Shop(db)
    person = make_user(db, email="Dana.Staff@example.com", role="consumer")
    _invite(client, shop, "dana.staff@example.com")
    _upgrade(client, person)
    db.expire_all()
    assert db.query(ProducerStaff).count() == 0
    assert client.get(INVITES, headers=shop.headers).json()["staff"] == []


def test_an_invite_to_another_address_is_left_alone(client, db, flag_on, mails):
    shop = Shop(db)
    person = make_user(db, email="owner-to-be@example.com", role="consumer")
    _invite(client, shop, "someone-else@example.com")
    _upgrade(client, person)
    db.expire_all()
    row = db.query(ProducerStaff).one()
    assert row.status == "pending"
    assert row.invited_email == "someone-else@example.com"


def test_the_helper_ends_both_the_active_row_and_pending_invites(
    client, db, flag_on, mails
):
    """Claim and owner-invite accept call the same helper with the account."""
    shop, other = Shop(db), Shop(db)
    person = make_user(db, email="both@example.com")
    _invite(client, shop, person.email)
    r = client.post(
        ACCEPT,
        json={"token": mails[-1][2].rsplit("/", 1)[1]},
        headers=auth_header(person),
    )
    assert r.status_code == 200, r.text
    _invite(client, other, "both@example.com")
    assert end_staff_membership(db, person.id, person.email) == 2
    db.commit()
    db.expire_all()
    rows = db.query(ProducerStaff).all()
    assert [r.status for r in rows] == ["revoked"]
    assert client.get(INVITES, headers=other.headers).json()["staff"] == []


def test_without_an_address_only_the_active_row_ends(client, db, flag_on, mails):
    shop = Shop(db)
    _invite(client, shop, "kept@example.com")
    person = make_user(db, email="kept@example.com")
    assert end_staff_membership(db, person.id) == 0
    db.commit()
    assert db.query(ProducerStaff).one().status == "pending"


def _pending(db):
    db.expire_all()
    return db.query(ProducerStaff).filter(ProducerStaff.status == "pending").count()


def test_a_mixed_case_stored_address_still_matches(client, db, flag_on, mails):
    """The invite route lowercases; a row written another way must match too."""
    shop = Shop(db)
    _invite(client, shop, "mixed@example.com")
    db.query(ProducerStaff).update({ProducerStaff.invited_email: "Mixed@Example.COM"})
    db.commit()
    person = make_user(db, email="mixed@example.com", role="consumer")
    _upgrade(client, person)
    assert _pending(db) == 0


def test_an_unverified_upgrade_keeps_the_invite_until_the_address_is_proved(
    client, db, flag_on, mails
):
    shop = Shop(db)
    _invite(client, shop, "late@example.com")
    person = make_user(
        db, email="late@example.com", role="consumer", email_verified=False
    )
    _upgrade(client, person)
    assert _pending(db) == 1

    db.expire_all()
    user = db.get(User, person.id)
    user.email_verify_token = one_time_secret.token_hash("dummy-verify-4138")
    user.email_verify_expires = utc_now() + timedelta(hours=1)
    db.commit()
    r = client.post("/auth/verify-email", json={"token": "dummy-verify-4138"})
    assert r.status_code == 200, r.text
    assert _pending(db) == 0
    assert client.get(INVITES, headers=shop.headers).json()["staff"] == []


def test_verifying_a_consumer_address_leaves_invites_alone(client, db, flag_on, mails):
    shop = Shop(db)
    _invite(client, shop, "still-consumer@example.com")
    person = make_user(
        db, email="still-consumer@example.com", role="consumer", email_verified=False
    )
    person.email_verify_token = one_time_secret.token_hash("dummy-verify-4138b")
    person.email_verify_expires = utc_now() + timedelta(hours=1)
    db.commit()
    r = client.post("/auth/verify-email", json={"token": "dummy-verify-4138b"})
    assert r.status_code == 200, r.text
    assert _pending(db) == 1


def test_claiming_a_page_ends_a_pending_invite(client, db, flag_on, mails, monkeypatch):
    for name in (
        "notify_producer_registered",
        "score_producer",
        "notify_admin_draft_claimed",
        "send_welcome_email",
    ):
        monkeypatch.setattr(f"app.services.draft_claimed_sends.{name}", lambda *a, **k: None)
    shop = Shop(db)
    _invite(client, shop, "claimer@example.com")
    admin = make_user(db, role="admin")
    draft = make_producer(db, status="draft")
    r = client.post(
        f"/admin/producers/{draft.id}/claim-link", headers=auth_header(admin)
    )
    assert r.status_code == 200, r.text
    code = r.json()["url"].rsplit("/", 1)[1]
    person = make_user(db, email="claimer@example.com", role="consumer")
    r = client.post(
        "/producer-claim",
        json={"token": code, "declaration_accepted": True, "terms_accepted": True},
        headers=auth_header(person),
    )
    assert r.status_code == 200, r.text
    assert _pending(db) == 0


def test_an_owner_invite_on_an_existing_account_ends_a_pending_invite(
    client, db, flag_on, mails
):
    shop = Shop(db)
    _invite(client, shop, "existing-owner@example.com")
    _producer, token = _invited(client, db)
    person = make_user(db, email="existing-owner@example.com", role="consumer")
    code = _arm(client, token, person)[2]
    r = accept_existing(client, token, person, code)
    assert r.status_code == 200, r.text
    assert _pending(db) == 0


def test_an_owner_invite_that_creates_the_account_ends_a_pending_invite(
    client, db, flag_on, mails
):
    shop = Shop(db)
    _invite(client, shop, INVITE_EMAIL)
    _invite(client, shop, "bystander@example.com")
    _producer, token = _invited(client, db)
    r = accept_invite(client, token)
    assert r.status_code == 200, r.text
    db.expire_all()
    assert [r.invited_email for r in db.query(ProducerStaff).all()] == [
        "bystander@example.com"
    ]
