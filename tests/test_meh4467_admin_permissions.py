"""Refs MEH-4467 — two levels of admin: the owner account and the others.

Before this, any admin could block the owner account (she could not sign in,
and only an admin could undo it) and could make or unmake other admins. Now
only the owner (SUPER_ADMIN_EMAIL) decides who is an admin. Every other admin
keeps all the daily work, blocking a customer or a business owner included.
"""

import pytest

from app.config import settings
from app.models import User
from tests.conftest import auth_header, make_producer, make_user

OWNER = "owner@example.com"
PASSWORD = "Zx7Yp9Mq2Lr4"  # guard-ok: test fixture, make_user default password, not a credential


@pytest.fixture
def people(db, monkeypatch):
    monkeypatch.setattr(settings, "super_admin_email", OWNER)
    return {
        "owner": make_user(db, email=OWNER, role="admin"),
        "helper": make_user(db, email="helper@example.com", role="admin"),
        "other": make_user(db, email="other@example.com", role="admin"),
        "customer": make_user(db, email="customer@example.com", role="consumer"),
    }


def _block(client, actor, target):
    return client.post(f"/admin/users/{target.id}/block", headers=auth_header(actor))


def _role(client, actor, target, role):
    return client.put(
        f"/admin/users/{target.id}/role",
        json={"role": role},
        headers=auth_header(actor),
    )


def _fresh(db, user):
    db.expire_all()
    return db.query(User).filter(User.id == user.id).one()


def test_no_admin_can_block_the_owner(client, db, people):
    r = _block(client, people["helper"], people["owner"])
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "admin_super_admin_block_refused"
    assert not _fresh(db, people["owner"]).is_blocked


def test_an_owner_blocked_before_this_rule_can_be_released(client, db, people):
    people["owner"].is_blocked = True
    db.commit()
    assert _block(client, people["helper"], people["owner"]).status_code == 200
    assert not _fresh(db, people["owner"]).is_blocked


@pytest.mark.parametrize("blocked", [False, True])
def test_only_the_owner_blocks_or_releases_another_admin(client, db, people, blocked):
    people["other"].is_blocked = blocked
    db.commit()
    r = _block(client, people["helper"], people["other"])
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "admin_owner_only"
    assert bool(_fresh(db, people["other"]).is_blocked) is blocked
    assert _block(client, people["owner"], people["other"]).status_code == 200
    assert bool(_fresh(db, people["other"]).is_blocked) is not blocked


def test_any_admin_still_blocks_a_customer(client, db, people):
    assert _block(client, people["helper"], people["customer"]).status_code == 200
    assert _fresh(db, people["customer"]).is_blocked


@pytest.mark.parametrize(
    ("who", "after"), [("customer", "admin"), ("other", "consumer")]
)
def test_only_the_owner_makes_or_unmakes_an_admin(client, db, people, who, after):
    before = people[who].role
    r = _role(client, people["helper"], people[who], after)
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "admin_owner_only"
    assert _fresh(db, people[who]).role == before
    assert _role(client, people["owner"], people[who], after).status_code == 200
    assert _fresh(db, people[who]).role == after


@pytest.mark.parametrize(
    ("who", "expected"), [("owner", True), ("helper", False), ("customer", False)]
)
def test_me_says_who_may_manage_admins(client, people, who, expected):
    r = client.get("/auth/me", headers=auth_header(people[who]))
    assert r.json()["can_manage_admins"] is expected


def test_without_an_owner_configured_any_admin_may(client, db, people, monkeypatch):
    """Dev and tests only: production refuses to boot without the setting."""
    monkeypatch.setattr(settings, "super_admin_email", "")
    assert (
        _role(client, people["helper"], people["customer"], "admin").status_code == 200
    )


def test_deleting_a_business_does_not_take_admin_rights(client, db, people):
    """A legacy row: an admin linked to a business page. Another admin who
    deletes the page unlinks her and nothing more."""
    producer = make_producer(db)
    people["other"].producer_id = producer.id
    people["customer"].producer_id = producer.id
    people["customer"].role = "producer"
    db.commit()

    r = client.delete(
        f"/admin/producers/{producer.id}", headers=auth_header(people["helper"])
    )
    assert r.status_code == 200, r.text
    assert _fresh(db, people["other"]).role == "admin"
    assert _fresh(db, people["other"]).producer_id is None
    assert _fresh(db, people["customer"]).role == "consumer"


@pytest.mark.parametrize("address", ["owner2@example.com", "Owner2@Example.com"])
def test_nobody_moves_onto_the_owner_address(client, db, people, monkeypatch, address):
    """SUPER_ADMIN_EMAIL with no account behind it: an admin who took the
    address would become the owner."""
    monkeypatch.setattr(settings, "super_admin_email", "owner2@example.com")
    r = client.patch(
        "/users/me",
        json={"email": address, "current_password": PASSWORD},
        headers=auth_header(people["helper"]),
    )
    assert r.status_code == 409, r.text
    assert _fresh(db, people["helper"]).email == "helper@example.com"


def test_saving_the_profile_answers_with_the_same_user_as_auth_me(client, people):
    """The site replaces its user with this answer, so a flag missing here hid
    the owner's buttons until the next reload."""
    headers = auth_header(people["owner"])
    saved = client.patch("/users/me", json={"city": "חיפה"}, headers=headers)
    assert saved.status_code == 200, saved.text
    assert saved.json()["can_manage_admins"] is True
    assert saved.json() == client.get("/auth/me", headers=headers).json()
