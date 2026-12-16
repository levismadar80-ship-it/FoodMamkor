"""MEH-4296 — «אישור» or «מוכנה» on several ticked orders at once.

POST /producers/me/product-orders/bulk runs each ticked order through the same
move as its own button (product_order_actions, the one writer of `status`
through product_order_state), one by one. An order the move is not open to is
left as it was and counted as skipped; the others move. Cells: 0 ids / 1 / many,
a mix with orders that cannot move, another business's order, order staff, the
list cap.
"""

from fastapi import HTTPException

from app.models.product_orders import ProductOrder, ProductOrderNotification
from app.services import product_order_actions as actions
from app.schemas.product_order_buy import BULK_ORDERS_DETAIL, BULK_ORDERS_MAX
from tests._test_meh3263_order_route__common import (  # noqa: F401 — fixture
    Shop,
    flag_on,
    stored_order,
)
from tests.conftest import auth_header
from tests.test_producer_staff import _staff, mails  # noqa: F401 — fixture

BULK = "/producers/me/product-orders/bulk"


def _bulk(client, headers, action, orders):
    return client.post(
        BULK,
        json={"action": action, "order_ids": [str(o.id) for o in orders]},
        headers=headers,
    )


def _status(db, order) -> str:
    db.expire_all()
    return db.get(ProductOrder, order.id).status


def test_no_order_ticked_is_refused(client, db, flag_on):
    shop = Shop(db)
    res = client.post(BULK, json={"action": "confirm", "order_ids": []}, headers=shop.headers)
    assert res.status_code == 422


def test_one_order_is_confirmed_with_its_usual_message(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "pending")
    res = _bulk(client, shop.headers, "confirm", [order])
    assert res.status_code == 200, res.text
    body = res.json()
    assert (body["skipped"], [o["id"] for o in body["orders"]]) == (0, [str(order.id)])
    assert body["orders"][0]["status"] == "confirmed"
    assert res.headers["cache-control"] == "no-store"
    assert _status(db, order) == "confirmed"
    # The same message its own «לאשר» writes: the buyer's «אושרה».
    owed = db.query(ProductOrderNotification).filter_by(order_id=order.id).count()
    assert owed >= 1


def test_many_orders_move_and_the_ones_that_cannot_are_counted(client, db, flag_on):
    shop = Shop(db)
    waiting = [stored_order(db, shop, "pending") for _ in range(3)]
    already = stored_order(db, shop, "confirmed")  # «לאשר» is not open to it
    proposed = stored_order(db, shop, "change_proposed")  # the buyer answers it
    res = _bulk(client, shop.headers, "confirm", [*waiting, already, proposed])
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["skipped"] == 2
    assert sorted(o["id"] for o in body["orders"]) == sorted(str(o.id) for o in waiting)
    assert [_status(db, o) for o in waiting] == ["confirmed"] * 3
    assert (_status(db, already), _status(db, proposed)) == ("confirmed", "change_proposed")


def test_ready_moves_accepted_orders_only(client, db, flag_on):
    shop = Shop(db)
    accepted = [stored_order(db, shop, "confirmed", pickup_code=f"48{i}1") for i in range(2)]
    waiting = stored_order(db, shop, "pending")
    res = _bulk(client, shop.headers, "ready", [*accepted, waiting])
    assert res.status_code == 200, res.text
    assert res.json()["skipped"] == 1
    assert [_status(db, o) for o in accepted] == ["ready", "ready"]
    assert _status(db, waiting) == "pending"


def test_a_day_order_waits_for_its_hour(client, db, flag_on):
    """An order with no hour yet needs the hour agreed on its own card."""
    shop = Shop(db)
    day_order = stored_order(db, shop, "pending", time_coordinated=True)
    plain = stored_order(db, shop, "pending")
    res = _bulk(client, shop.headers, "confirm", [day_order, plain])
    assert res.json()["skipped"] == 1
    assert (_status(db, day_order), _status(db, plain)) == ("pending", "confirmed")


def test_another_business_order_is_skipped_and_untouched(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    theirs = stored_order(db, other, "pending")
    mine = stored_order(db, shop, "pending")
    res = _bulk(client, shop.headers, "confirm", [theirs, mine])
    assert res.status_code == 200
    assert res.json()["skipped"] == 1
    assert [o["id"] for o in res.json()["orders"]] == [str(mine.id)]
    assert _status(db, theirs) == "pending"


def test_order_staff_can_confirm_several(client, db, flag_on, mails):
    shop = Shop(db)
    orders = [stored_order(db, shop, "pending") for _ in range(2)]
    person = _staff(client, db, shop, mails)
    res = _bulk(client, auth_header(person), "confirm", orders)
    assert res.status_code == 200, res.text
    assert [_status(db, o) for o in orders] == ["confirmed", "confirmed"]


def test_a_repeated_id_counts_once(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "pending")
    res = _bulk(client, shop.headers, "confirm", [order, order])
    assert (res.json()["skipped"], len(res.json()["orders"])) == (0, 1)


def test_more_than_the_cap_is_refused_in_hebrew(client, db, flag_on):
    shop = Shop(db)
    ids = [str(stored_order(db, shop, "pending").id)] * (BULK_ORDERS_MAX + 1)
    res = client.post(BULK, json={"action": "confirm", "order_ids": ids}, headers=shop.headers)
    assert res.status_code == 422
    assert BULK_ORDERS_DETAIL in res.text


def test_an_unknown_action_is_refused(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "pending")
    res = _bulk(client, shop.headers, "handed", [order])
    assert res.status_code == 422
    assert _status(db, order) == "pending"



def test_a_refusal_after_the_move_rolls_back_that_order_only(client, db, flag_on, monkeypatch):
    """Each order moves in its own savepoint. A refusal raised after the
    status moved and its messages were queued (as assign_pickup_code does
    when no code is left) takes back that order's move and messages; the
    orders around it keep theirs."""
    shop = Shop(db)
    first, unlucky, last = (stored_order(db, shop, "pending") for _ in range(3))
    real = actions.assign_pickup_code

    def assign(session, order):
        if order.id == unlucky.id:
            raise HTTPException(status_code=409, detail="no code left")
        return real(session, order)

    monkeypatch.setattr(actions, "assign_pickup_code", assign)
    res = _bulk(client, shop.headers, "confirm", [first, unlucky, last])
    assert res.status_code == 200, res.text
    assert res.json()["skipped"] == 1
    owed = {o.id: db.query(ProductOrderNotification).filter_by(order_id=o.id).count() for o in (first, unlucky, last)}
    assert owed[unlucky.id] == 0
    assert owed[first.id] >= 1
    assert owed[last.id] >= 1
    assert [_status(db, o) for o in (first, unlucky, last)] == ["confirmed", "pending", "confirmed"]
