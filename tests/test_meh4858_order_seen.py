"""MEH-4858 — «בית העסק ראה את הבקשה».

POST /producers/me/product-orders/seen stamps `seen_at` the first time the
owner's or staff's board shows a pending order; the buyer's view carries only
`seen_by_business`. Cells: 0 ids / 1 / many with orders that must not be
stamped (moved, already seen, another business's), staff, an admin, the cap.
"""

from datetime import timedelta

from app.models.product_orders import ProductOrder
from app.schemas.product_order_buy import BULK_ORDERS_MAX
from app.services.product_order_views import buyer_view
from app.utils.clock import utc_now
from tests._test_meh3263_order_route__common import (  # noqa: F401 — fixture
    Shop,
    flag_on,
    stored_order,
)
from tests.conftest import auth_header, make_user
from tests.test_producer_staff import _staff, mails  # noqa: F401 — fixture

SEEN = "/producers/me/product-orders/seen"


def _post(client, headers, orders):
    return client.post(SEEN, json={"order_ids": [str(o.id) for o in orders]}, headers=headers)


def _seen_at(db, order):
    db.expire_all()
    return db.get(ProductOrder, order.id).seen_at


def test_no_order_is_refused(client, db, flag_on):
    shop = Shop(db)
    assert client.post(SEEN, json={"order_ids": []}, headers=shop.headers).status_code == 422


def test_one_pending_order_is_stamped_and_the_buyer_is_told(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "pending")
    changed = order.updated_at
    assert buyer_view(db, order)["seen_by_business"] is False
    res = _post(client, shop.headers, [order])
    assert res.status_code == 200, res.text
    assert res.json() == {"seen": 1}
    assert res.headers["cache-control"] == "no-store"
    assert _seen_at(db, order) is not None
    # A look is not a change: the assistants' confirm tokens hold updated_at.
    assert db.get(ProductOrder, order.id).updated_at == changed
    seen = buyer_view(db, db.get(ProductOrder, order.id))
    assert seen["seen_by_business"] is True
    assert "seen_at" not in seen  # the orders guide promises owners this


def test_only_pending_unseen_orders_of_this_business_are_stamped(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    waiting = [stored_order(db, shop, "pending") for _ in range(2)]
    moved = stored_order(db, shop, "confirmed")
    earlier = utc_now() - timedelta(hours=3)
    seen_before = stored_order(db, shop, "pending", seen_at=earlier)
    theirs = stored_order(db, other, "pending")
    res = _post(client, shop.headers, [*waiting, moved, seen_before, theirs])
    assert res.json() == {"seen": 2}
    assert all(_seen_at(db, o) is not None for o in waiting)
    assert (_seen_at(db, moved), _seen_at(db, theirs)) == (None, None)
    assert abs(_seen_at(db, seen_before) - earlier) < timedelta(seconds=1)  # first time kept


def test_order_staff_count_as_the_business(client, db, flag_on, mails):
    shop = Shop(db)
    order = stored_order(db, shop, "pending")
    person = _staff(client, db, shop, mails)
    assert _post(client, auth_header(person), [order]).json() == {"seen": 1}


def test_an_admin_look_is_not_the_business_seeing_it(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "pending")
    admin = make_user(db, role="admin", email="seen-admin@example.com")
    assert _post(client, auth_header(admin), [order]).status_code == 403
    assert _seen_at(db, order) is None


def test_the_list_is_capped(client, db, flag_on):
    shop = Shop(db)
    res = client.post(
        SEEN,
        json={"order_ids": [str(shop.producer.id)] * (BULK_ORDERS_MAX + 1)},
        headers=shop.headers,
    )
    assert res.status_code == 422
