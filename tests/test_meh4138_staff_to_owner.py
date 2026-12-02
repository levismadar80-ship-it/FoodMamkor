"""MEH-4138 — an account that becomes a business owner stops holding staff seats.

Its active membership already ended (MEH-3526). Now a PENDING invite sent to
its address ends too: it used to stay in the inviter's team list, count toward
the 5 seats, and give 409 when opened. Every case goes through a real route
(the business registration upgrade) or the shared helper the three owner
routes call, and reads the stored rows and the inviter's list.
"""

import pytest

from app.models.producer_staff import ProducerStaff
from app.routers import producer_staff as staff_module
from app.services.staff_membership import end_staff_membership
from tests._test_meh3263_order_route__common import Shop, flag_on  # noqa: F401
from tests.conftest import auth_header, make_user, valid_producer_register_payload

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
    _invite(client, other, "BOTH@example.com")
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
