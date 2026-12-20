"""MEH-4137 — the staff invite page says which address the invite went to.

A person who opens the invite link while signed out used to be sent to
/register with no hint of which address to use. She signed up with another
one, and accept refused with a 403 that did not say which. Now a token-keyed
preview names the business and the masked invited address, and the 403 names
the masked address too. Every case sends a request and reads what came back.
"""

from datetime import datetime, timedelta, timezone

import pytest

from app.models.producer_staff import ProducerStaff
from app.routers import producer_staff as staff_module
from app.routers.producer_staff import _LINK_INVALID
from tests._test_meh3263_order_route__common import Shop, flag_on  # noqa: F401
from tests.conftest import auth_header, make_user
from app.api_errors import detail_text

INVITES = "/producers/me/staff"
ACCEPT = "/staff-invites/accept"
PREVIEW = "/staff-invites/preview"


@pytest.fixture
def mails(monkeypatch):
    out: list[tuple[str, str, str]] = []
    monkeypatch.setattr(
        staff_module,
        "send_staff_invite_email",
        lambda to, business, link, test_cause=False: out.append((to, business, link)),
    )
    return out


def _token(mails) -> str:
    return mails[-1][2].rsplit("/", 1)[1]


def _invite(client, shop, email):
    r = client.post(INVITES, json={"email": email}, headers=shop.headers)
    assert r.status_code == 200, r.text
    return r


def test_a_guest_reads_the_business_and_the_masked_address(client, db, flag_on, mails):
    shop = Shop(db)
    _invite(client, shop, "orders.team@farm-example.com")
    r = client.post(PREVIEW, json={"token": _token(mails)})
    assert r.status_code == 200, r.text
    assert r.json() == {
        "business_name": shop.producer.name,
        "invited_email": "o***@farm-example.com",
    }
    # The full address appears nowhere in the answer.
    assert "orders.team" not in r.text


def test_the_preview_changes_nothing(client, db, flag_on, mails):
    shop = Shop(db)
    person = make_user(db, email="keeps@example.com")
    _invite(client, shop, person.email)
    token = _token(mails)
    assert client.post(PREVIEW, json={"token": token}).status_code == 200
    assert client.post(PREVIEW, json={"token": token}).status_code == 200
    row = db.query(ProducerStaff).one()
    assert row.status == "pending"
    # The link still works for the person it was sent to.
    r = client.post(ACCEPT, json={"token": token}, headers=auth_header(person))
    assert r.status_code == 200, r.text


def test_a_used_link_has_no_preview(client, db, flag_on, mails):
    shop = Shop(db)
    person = make_user(db, email="used@example.com")
    _invite(client, shop, person.email)
    token = _token(mails)
    assert (
        client.post(
            ACCEPT, json={"token": token}, headers=auth_header(person)
        ).status_code
        == 200
    )
    r = client.post(PREVIEW, json={"token": token})
    assert r.status_code == 404
    assert detail_text(r.json()["detail"]) == _LINK_INVALID
    assert "used@" not in r.text


def test_an_expired_link_has_no_preview(client, db, flag_on, mails):
    shop = Shop(db)
    _invite(client, shop, "late@example.com")
    db.query(ProducerStaff).update(
        {"expires_at": datetime.now(timezone.utc) - timedelta(seconds=1)}
    )
    db.commit()
    r = client.post(PREVIEW, json={"token": _token(mails)})
    assert r.status_code == 404
    assert detail_text(r.json()["detail"]) == _LINK_INVALID


def test_a_withdrawn_invite_has_no_preview(client, db, flag_on, mails):
    shop = Shop(db)
    _invite(client, shop, "gone@example.com")
    row_id = db.query(ProducerStaff.id).scalar()
    assert client.delete(f"{INVITES}/{row_id}", headers=shop.headers).status_code == 204
    r = client.post(PREVIEW, json={"token": _token(mails)})
    assert r.status_code == 404
    assert detail_text(r.json()["detail"]) == _LINK_INVALID


def test_a_made_up_token_has_no_preview(client, db, flag_on, mails):
    r = client.post(PREVIEW, json={"token": "x" * 43})
    assert r.status_code == 404
    assert detail_text(r.json()["detail"]) == _LINK_INVALID


def test_the_wrong_address_refusal_names_the_masked_invited_address(
    client, db, flag_on, mails
):
    shop = Shop(db)
    _invite(client, shop, "invited@example.com")
    stranger = make_user(db, email="stranger@example.com")
    r = client.post(
        ACCEPT, json={"token": _token(mails)}, headers=auth_header(stranger)
    )
    assert r.status_code == 403
    detail = r.json()["detail"]
    assert "i***@example.com" in detail
    assert "invited@" not in detail
    assert db.query(ProducerStaff).one().status == "pending"
