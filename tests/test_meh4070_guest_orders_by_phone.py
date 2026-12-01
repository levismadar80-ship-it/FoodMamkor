"""
Module:   test_meh4070_guest_orders_by_phone
Purpose:  A guest order (user_id NULL) placed to the phone an account has
          verified belongs to that account in every buyer read: «ההזמנות שלי»,
          the order page by id, its cancel, and the menu gate. Cells: verified ×
          (her guest order · another account's order on the same phone · a
          guest order on another phone), and unverified / no phone / the phone
          changed after it was verified; a guest order placed AFTER her
          verification (the number may have changed hands) is not hers;
          account deletion releases what she was shown.
Related:  backend/app/services/product_order_buyer_scope.py
History:  MEH-4070 (creation)
"""

from datetime import timedelta

import pytest

from app.models.product_orders import ProductOrder
from app.routers import product_orders as orders_module
from app.services.product_order_buyer_scope import verified_order_phone
from app.services.product_order_phone import canonical_phone
from app.services.product_order_privacy import DELETED_BUYER_NAME, release_buyer_orders
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_producer, make_user, verify_phone

STORED = "972501234567"  # the canonical form product_order_create stores
OTHER_STORED = "972529876543"


@pytest.fixture
def orders_on(monkeypatch):
    monkeypatch.setattr(orders_module, "product_orders_enabled", lambda: True)


def _order(db, producer, *, user=None, phone=STORED, status="pending", placed_ago=timedelta(hours=1), **over):
    """placed_ago: how long before NOW the order was placed. _buyer verifies at
    NOW, so the default is an order placed before she verified."""
    now = utc_now()
    order = ProductOrder(
        created_at=now - placed_ago,
        producer_id=producer.id,
        user_id=user.id if user is not None else None,
        customer_name="דנה לוי",
        customer_phone=phone,
        fulfilment="pickup",
        slot_start=now + timedelta(days=2),
        slot_end=now + timedelta(days=2, hours=1),
        estimated_total_agorot=5600,
        status=status,
        **over,
    )
    db.add(order)
    db.commit()
    db.refresh(order)
    return order


def _buyer(db, email, *, phone="050-123-4567", verified=True):
    user = make_user(db, email=email)
    user.phone = phone
    if verified:
        verify_phone(user)
    db.commit()
    return user


def _listed(client, user):
    r = client.get("/users/me/product-orders", headers=auth_header(user))
    assert r.status_code == 200, r.text
    return {o["id"] for o in r.json()["orders"]}


def _any(client, user):
    r = client.get("/users/me/orders/any", headers=auth_header(user))
    assert r.status_code == 200, r.text
    return r.json()["any"]


def test_verified_phone_lists_her_guest_order_and_not_others(client, db, orders_on):
    shop = make_producer(db, name="מאפיית בדיקה 4070")
    me = _buyer(db, "dana4070@example.com")
    someone = make_user(db, email="someone4070@example.com")
    guest = _order(db, shop)
    signed_in = _order(db, shop, user=me, phone=OTHER_STORED)
    theirs = _order(db, shop, user=someone)  # same phone, another account's order
    other_phone = _order(db, shop, phone=OTHER_STORED)  # a guest on another phone
    listed = _listed(client, me)
    assert str(guest.id) in listed
    assert str(signed_in.id) in listed
    assert str(theirs.id) not in listed
    assert str(other_phone.id) not in listed


@pytest.mark.parametrize(
    ("phone", "verified"),
    [("050-123-4567", False), (None, False)],
    ids=["unverified", "no-phone"],
)
def test_without_a_verified_phone_guest_orders_stay_hidden(
    client, db, orders_on, phone, verified
):
    shop = make_producer(db, name="מאפייה 4070 ב")
    me = _buyer(db, f"nv4070{verified}{phone is None}@example.com", phone=phone, verified=verified)
    guest = _order(db, shop)
    assert str(guest.id) not in _listed(client, me)
    assert _any(client, me) is False


def test_phone_changed_after_verifying_no_longer_matches(client, db, orders_on):
    """A new number without a new code is not verified (is_verified reads the
    stamp of the CURRENT phone; changing the phone clears it)."""
    shop = make_producer(db, name="מאפייה 4070 ג")
    me = _buyer(db, "changed4070@example.com")
    guest = _order(db, shop)
    assert str(guest.id) in _listed(client, me)
    me.phone = "052-987-6543"
    me.phone_verified_at = None  # what a phone change does (user_phone_verify.clear)
    db.commit()
    assert str(guest.id) not in _listed(client, me)


def test_menu_gate_counts_a_guest_order_on_her_phone(client, db, orders_on):
    shop = make_producer(db, name="מאפייה 4070 ד")
    me = _buyer(db, "gate4070@example.com")
    assert _any(client, me) is False
    _order(db, shop)
    assert _any(client, me) is True


def test_order_page_by_id_and_cancel(client, db, orders_on):
    shop = make_producer(db, name="מאפייה 4070 ה")
    me = _buyer(db, "cancel4070@example.com")
    guest = _order(db, shop)
    read = client.post(
        "/product-orders/status",
        json={"order_id": str(guest.id)},
        headers=auth_header(me),
    )
    assert read.status_code == 200, read.text
    assert read.json()["status"] == "pending"
    cancelled = client.post(
        "/product-orders/status/cancel",
        json={"order_id": str(guest.id)},
        headers=auth_header(me),
    )
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["status"] == "cancelled"


def test_another_account_cannot_open_it_by_id(client, db, orders_on):
    shop = make_producer(db, name="מאפייה 4070 ו")
    stranger = _buyer(db, "stranger4070@example.com", phone="052-987-6543")
    guest = _order(db, shop)
    r = client.post(
        "/product-orders/status",
        json={"order_id": str(guest.id)},
        headers=auth_header(stranger),
    )
    assert r.status_code == 404


def test_the_stored_form_is_what_order_creation_stores(db):
    """The seed above hard-codes STORED; this ties it to the creation path, so
    a drift between the two canonical forms goes red here."""
    assert canonical_phone("050-123-4567") == STORED
    me = _buyer(db, "helper4070@example.com", verified=False)
    assert verified_order_phone(me) is None
    verify_phone(me)
    db.commit()
    assert verified_order_phone(me) == STORED


def test_a_guest_order_placed_after_she_verified_is_not_hers(client, db, orders_on):
    """A stamp never expires: the number may have passed to someone else since.
    Account A verified it long ago; the new holder orders as a guest today."""
    shop = make_producer(db, name="מאפייה 4070 ז")
    stale = _buyer(db, "stale4070@example.com")
    before = _order(db, shop, placed_ago=timedelta(hours=1))
    after = _order(db, shop, placed_ago=timedelta(seconds=-5))  # placed after the stamp
    listed = _listed(client, stale)
    assert str(before.id) in listed
    assert str(after.id) not in listed
    r = client.post("/product-orders/status", json={"order_id": str(after.id)}, headers=auth_header(stale))
    assert r.status_code == 404
    r = client.post("/product-orders/status/cancel", json={"order_id": str(after.id)}, headers=auth_header(stale))
    assert r.status_code == 404


def test_strangers_cannot_cancel_and_an_unverified_same_phone_cannot_open(client, db, orders_on):
    shop = make_producer(db, name="מאפייה 4070 ח")
    guest = _order(db, shop)
    stranger = _buyer(db, "stranger4070b@example.com", phone="052-987-6543")
    same_unverified = _buyer(db, "same4070@example.com", verified=False)
    r = client.post("/product-orders/status/cancel", json={"order_id": str(guest.id)}, headers=auth_header(stranger))
    assert r.status_code == 404
    r = client.post("/product-orders/status", json={"order_id": str(guest.id)}, headers=auth_header(same_unverified))
    assert r.status_code == 404
    db.refresh(guest)
    assert guest.status == "pending"


def test_accept_change_on_her_guest_order(client, db, orders_on):
    shop = make_producer(db, name="מאפייה 4070 ט")
    me = _buyer(db, "accept4070@example.com")
    guest = _order(db, shop, status="change_proposed", proposed_total_agorot=5000, proposal_note="אין חלה, יש לחמניות")
    r = client.post("/product-orders/status/accept-change", json={"order_id": str(guest.id)}, headers=auth_header(me))
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "confirmed"


def test_a_guest_order_closed_over_30_days_ago_is_not_listed(client, db, orders_on):
    shop = make_producer(db, name="מאפייה 4070 י")
    me = _buyer(db, "closed4070@example.com")
    old = _order(db, shop, status="handed", placed_ago=timedelta(days=40), closed_at=utc_now() - timedelta(days=31))
    recent = _order(db, shop, status="handed", placed_ago=timedelta(days=10), closed_at=utc_now() - timedelta(days=9))
    listed = _listed(client, me)
    assert str(old.id) not in listed
    assert str(recent.id) in listed
    # MEH-4122: her own account's orders have no window; a guest order matched
    # by phone keeps it — by id too, and in the menu gate.
    page = client.post("/product-orders/status", json={"order_id": str(old.id)}, headers=auth_header(me))
    assert page.status_code == 404


def test_menu_gate_counts_her_own_old_order_but_not_an_old_guest_one(client, db, orders_on):
    """MEH-4122: the «ההזמנות שלי» gate counts the same set the list shows."""
    shop = make_producer(db, name="מאפייה 4122")
    me = _buyer(db, "gate4122@example.com")
    _order(db, shop, status="handed", placed_ago=timedelta(days=60), closed_at=utc_now() - timedelta(days=50))
    assert _any(client, me) is False  # only an old guest order on her phone
    mine = make_user(db, email="gate4122b@example.com")
    _order(db, shop, user=mine, phone=OTHER_STORED, status="handed", placed_ago=timedelta(days=60), closed_at=utc_now() - timedelta(days=50))
    assert _any(client, mine) is True


def test_deleting_the_account_releases_the_guest_orders_she_was_shown(db, orders_on):
    shop = make_producer(db, name="מאפייה 4070 יא")
    me = _buyer(db, "delete4070@example.com")
    hers = _order(db, shop)
    later = _order(db, shop, placed_ago=timedelta(seconds=-5))  # not shown to her: left alone
    other_phone = _order(db, shop, phone=OTHER_STORED)
    assert release_buyer_orders(db, me.id) == 1
    db.commit()
    for order in (hers, later, other_phone):
        db.refresh(order)
    assert (hers.status, hers.customer_name, hers.customer_phone) == ("cancelled", DELETED_BUYER_NAME, "")
    assert (later.status, later.customer_phone) == ("pending", STORED)
    assert other_phone.customer_phone == OTHER_STORED
