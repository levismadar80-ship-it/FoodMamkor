"""«היסטוריית ההזמנה»: GET /producers/me/product-orders/{id}/history.

Every status change of one order, oldest first: to what, who (a kind, and the
first name of the account when the business moved it), when.

Discrimination: drop the order filter → the two-orders case goes red (it sees
the other order's rows); order newest-first → the order case goes red; return
the full name → the first-name case goes red; drop the ownership check → the
other-business case goes 200; leak a buyer's or admin's name → the actor case
goes red (only "business" carries a name).
"""

from datetime import timedelta

from app.models.product_orders import ProductOrderEvent
from app.utils.clock import utc_now
from tests._test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    flag_on,
    stored_order,
)
from tests.conftest import make_user


def _url(order) -> str:
    return f"/producers/me/product-orders/{order.id}/history"


def _event(db, order, to_status, actor, minutes, **extra):
    user = extra.get("user")
    db.add(
        ProductOrderEvent(
            order_id=order.id,
            from_status=extra.get("from_status"),
            to_status=to_status,
            actor=actor,
            actor_user_id=user.id if user is not None else None,
            created_at=utc_now() - timedelta(minutes=minutes),
        )
    )
    db.commit()


def test_an_order_with_no_rows_has_an_empty_history(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop)
    res = client.get(_url(order), headers=shop.headers)
    assert res.status_code == 200
    assert res.json() == {"events": []}
    assert res.headers["cache-control"] == "no-store"


def test_oldest_first_with_who_and_when(client, db, flag_on):
    shop = Shop(db)
    shop.owner.name = "דנה לוי"
    db.commit()
    order = stored_order(db, shop, "ready")
    _event(db, order, "pending", "customer", 90)
    _event(db, order, "confirmed", "business", 60, user=shop.owner, from_status="pending")
    _event(db, order, "ready", "system", 5, from_status="confirmed")
    events = client.get(_url(order), headers=shop.headers).json()["events"]
    assert [e["to_status"] for e in events] == ["pending", "confirmed", "ready"]
    assert [e["actor"] for e in events] == ["customer", "business", "system"]
    # First name only, and only for the business's own people.
    assert [e["actor_name"] for e in events] == [None, "דנה", None]
    assert events[0]["at"].endswith(("Z", "+00:00"))


def test_an_admin_and_a_buyer_account_carry_no_name(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "cancelled")
    admin = make_user(db, role="admin", email="admin-h@example.com", name="ספיר")
    buyer = make_user(db, email="buyer-h@example.com", name="יוסי כהן")
    _event(db, order, "pending", "customer", 30, user=buyer)
    _event(db, order, "cancelled", "admin", 10, user=admin, from_status="pending")
    events = client.get(_url(order), headers=shop.headers).json()["events"]
    assert [e["actor_name"] for e in events] == [None, None]


def test_only_this_orders_rows(client, db, flag_on):
    shop = Shop(db)
    order, other = stored_order(db, shop), stored_order(db, shop)
    _event(db, order, "pending", "customer", 10)
    _event(db, other, "pending", "customer", 9)
    _event(db, other, "declined", "business", 8, user=shop.owner)
    events = client.get(_url(order), headers=shop.headers).json()["events"]
    assert len(events) == 1


def test_another_business_gets_404(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    order = stored_order(db, other)
    _event(db, order, "pending", "customer", 10)
    res = client.get(_url(order), headers=shop.headers)
    assert res.status_code == 404


def _staff_of(db, shop, name="נועה כהן"):
    from app.models.producer_staff import ProducerStaff
    from tests.conftest import auth_header

    person = make_user(db, email=f"staff-{shop.id[:6]}@example.com", name=name)
    db.add(
        ProducerStaff(
            producer_id=shop.producer.id,
            user_id=person.id,
            invited_email=person.email,
            expires_at=utc_now() + timedelta(days=7),
            status="active",
        )
    )
    db.commit()
    return person, auth_header(person)


def test_staff_reads_an_open_order_and_is_named_by_first_name(client, db, flag_on):
    shop = Shop(db)
    person, headers = _staff_of(db, shop)
    order = stored_order(db, shop, "confirmed")
    _event(db, order, "confirmed", "business", 5, user=person)
    res = client.get(_url(order), headers=headers)
    assert res.status_code == 200
    assert [e["actor_name"] for e in res.json()["events"]] == ["נועה"]


def test_staff_gets_404_for_an_order_closed_over_a_week_ago(client, db, flag_on):
    shop = Shop(db)
    _, headers = _staff_of(db, shop)
    order = stored_order(db, shop, "handed", closed_at=utc_now() - timedelta(days=8))
    _event(db, order, "handed", "business", 60 * 24 * 8, user=shop.owner)
    assert client.get(_url(order), headers=headers).status_code == 404
    # The owner still sees it.
    assert client.get(_url(order), headers=shop.headers).status_code == 200


def test_a_business_move_with_no_account_left_carries_no_name(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "declined")
    _event(db, order, "declined", "business", 5)
    (event,) = client.get(_url(order), headers=shop.headers).json()["events"]
    assert event["actor"] == "business"
    assert event["actor_name"] is None
