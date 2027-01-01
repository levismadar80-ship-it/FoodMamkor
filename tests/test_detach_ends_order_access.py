"""A business that changed hands does not keep the old owner's people (MEH-4467).

The admin's «ניתוק בעלים» ended the old owner's own access, her calendar link
and her hand-over links, but her staff member and the address that got a copy
of every order were let back in the moment the next owner joined.
"""

# ruff: noqa: F811 — fixtures reused from other test files are injected by name.
import pytest
from fastapi import HTTPException

from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    flag_on,
    send,
    sent,
)
from app.models.catalog_sync import CatalogConnection
from app.models.order_destinations import ProducerOrderDestination
from app.models.producer_staff import ProducerStaff
from app.models.product_orders import ProducerOrderSettings, ProductOrder
from app.models.models import User
from app.services.business_owner import lock_as_owner
from app.utils.clock import utc_now
from test_meh4424_order_destinations import add_destination, deliveries
from test_producer_staff import (  # noqa: F401 — fixtures
    ACCEPT,
    ORDERS,
    _invite,
    _staff,
    _token,
    mails,
)
from tests.conftest import auth_header, make_user


def _detach(client, db, shop):
    admin = make_user(db, role="admin", email="admin@example.com")
    return client.post(
        f"/admin/producers/{shop.id}/detach-owner",
        json={
            "confirm_name": shop.producer.name,
            "expected_owner_user_id": str(shop.owner.id),
        },
        headers=auth_header(admin),
    )


def _hand_over(client, db, shop, detach=True):
    """The admin detaches the owner; another account takes the business."""
    if detach:
        done = _detach(client, db, shop)
        assert done.status_code == 200, done.text
    db.expire_all()
    new_owner = make_user(db, role="producer", email="new-owner@example.com")
    new_owner.producer_id = shop.producer.id
    new_owner.is_producer = True
    # Ordering went off with the old owner; the next one switches it on, under
    # her own number.
    row = db.get(ProducerOrderSettings, shop.producer.id)
    row.enabled, row.business_id_number = True, "587654321"
    db.commit()
    return new_owner


def test_her_staff_member_stays_out_when_the_next_owner_joins(
    client, db, flag_on, mails
):
    shop, other = Shop(db), Shop(db)
    person = _staff(client, db, shop, mails)
    elsewhere = _staff(client, db, other, mails)
    _hand_over(client, db, shop)
    assert client.get(ORDERS, headers=auth_header(person)).status_code == 403
    # control: another business's staff is untouched
    assert client.get(ORDERS, headers=auth_header(elsewhere)).status_code == 200


def test_an_invite_she_sent_does_not_open_the_next_owners_orders(
    client, db, flag_on, mails
):
    shop = Shop(db)
    person = make_user(db, email="invited@example.com")
    assert _invite(client, shop, person.email).status_code == 200
    token = _token(mails)
    new_owner = _hand_over(client, db, shop)
    late = client.post(ACCEPT, json={"token": token}, headers=auth_header(person))
    assert late.status_code == 404
    assert db.query(ProducerStaff).count() == 0
    # The next owner can invite the same person herself.
    shop.headers = auth_header(new_owner)
    assert _invite(client, shop, person.email).status_code == 200


def test_her_copy_address_hears_of_no_order_of_the_next_owner(
    client, db, flag_on, sent
):
    shop, other = Shop(db), Shop(db)
    gone = add_destination(db, shop)
    kept = add_destination(db, other)
    _hand_over(client, db, shop)
    assert send(client, shop, sent).status_code == 201
    order = db.query(ProductOrder).one()
    assert deliveries(db, order.id) == []
    assert db.get(ProducerOrderDestination, gone.id).removed_at is not None
    assert db.get(ProducerOrderDestination, kept.id).removed_at is None


def test_the_sheet_her_products_were_read_from_is_disconnected(client, db):
    shop, other = Shop(db), Shop(db)
    theirs, kept = (
        CatalogConnection(
            producer_id=business.producer.id,
            kind="sheet",
            source_url="https://docs.google.com/spreadsheets/d/x",
            source_key="x",
            is_primary=True,
            consent_at=utc_now(),
        )
        for business in (shop, other)
    )
    db.add_all([theirs, kept])
    db.commit()
    headers = auth_header(_hand_over(client, db, shop))
    seen = client.get("/producers/me/catalog-connections", headers=headers)
    assert (seen.status_code, seen.json()) == (200, [])
    again = client.post(
        f"/producers/me/catalog-connections/{theirs.id}/run", headers=headers
    )
    assert again.status_code == 409, again.text
    db.refresh(kept)
    assert (kept.status, kept.is_primary) == ("active", True)


def test_no_buyer_is_sent_to_pay_the_owner_who_left(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    said = {
        "methods": ["bit"],
        "timing": "advance",
        "note": "ביט ל-050-1234567",
        "link": "https://pay.example.com/her",
    }
    for business in (shop, other):
        business.producer.payment_info = dict(said)
    db.commit()
    assert _detach(client, db, shop).status_code == 200
    db.expire_all()
    assert shop.producer.payment_info == {
        "methods": ["bit"],
        "timing": "advance",
        "note": None,
    }
    row = db.get(ProducerOrderSettings, shop.producer.id)
    assert (row.enabled, row.business_id_number) == (False, None)
    # control: another business keeps taking orders under its own number
    kept = db.get(ProducerOrderSettings, other.producer.id)
    assert (kept.enabled, kept.business_id_number) == (True, "512345679")
    assert other.producer.payment_info == said


@pytest.mark.parametrize(
    "module, path, body",
    [
        ("producer_staff", "staff", {"email": "late@example.com"}),
        (
            "producer_me_order_destinations",
            "order-destinations",
            {"channel": "email", "address": "late@example.com"},
        ),
    ],
)
def test_both_routes_ask_again_under_the_lock(
    client, db, flag_on, mails, monkeypatch, module, path, body
):
    """The detach that lands between the sign-in check and the write."""
    shop = Shop(db)

    def detached_meanwhile(session, user, not_found):
        session.query(User).filter(User.id == user.id).update(
            {"producer_id": None}, synchronize_session=False
        )
        lock_as_owner(session, user, not_found)

    monkeypatch.setattr(f"app.routers.{module}.lock_as_owner", detached_meanwhile)
    r = client.post(f"/producers/me/{path}", json=body, headers=shop.headers)
    assert r.status_code == 404, r.text
    assert db.query(ProducerStaff).count() == 0
    assert db.query(ProducerOrderDestination).count() == 0


def test_a_product_list_on_its_way_while_she_is_detached_is_not_kept(
    client, db, monkeypatch
):
    shop = Shop(db)

    def detached_meanwhile(session, user, not_found):
        session.query(User).filter(User.id == user.id).update(
            {"producer_id": None}, synchronize_session=False
        )
        lock_as_owner(session, user, not_found)

    monkeypatch.setattr(
        "app.routers.catalog_connections.lock_as_owner", detached_meanwhile
    )
    r = client.post(
        "/producers/me/catalog-connections/csv",
        files={"file": ("list.csv", "שם,מחיר\nלחם,20\n".encode(), "text/csv")},
        data={"consent": "true"},
        headers=shop.headers,
    )
    assert r.status_code == 404, r.text
    assert db.query(CatalogConnection).count() == 0


def test_a_request_on_its_way_while_she_is_detached_lets_no_one_in(client, db):
    """`user` as the request read it before the detach; the row says otherwise."""
    shop = Shop(db)
    lock_as_owner(db, shop.owner, "gone")  # control: the owner passes
    db.query(User).filter(User.id == shop.owner.id).update(
        {"producer_id": None}, synchronize_session=False
    )
    assert shop.owner.producer_id is not None
    with pytest.raises(HTTPException) as refused:
        lock_as_owner(db, shop.owner, "gone")
    assert refused.value.status_code == 404
