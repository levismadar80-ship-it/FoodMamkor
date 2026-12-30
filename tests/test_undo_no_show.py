"""A «הלקוח לא הגיע» marked by mistake is undone by the business (MEH-4770).

The order goes back to the status it was marked from; the no-show count and
the ninety-day phone block read the status, so they follow.
"""

from datetime import timedelta

import pytest

from app.models.product_orders import (
    ProductOrder,
    ProductOrderEvent,
    ProductOrderNotification,
)
from app.services import product_order_actions as actions
from app.services import product_order_create as create_module
from app.services import product_order_no_show as no_show
from app.services.product_order_privacy import release_buyer_orders
from app.services.product_order_state import Actor, InvalidTransition, reopen_no_show
from app.utils.clock import utc_now
from tests import test_meh3263_order_route as route
from tests.conftest import make_user
from tests.test_meh3263_order_route import PHONE_STORED, Shop, stored_order
from tests.test_order_history import _staff_of

flag_on = route.flag_on
URL = "/producers/me/product-orders"


def _past(**over):
    start = utc_now() - timedelta(hours=3)
    return {"slot_start": start, "slot_end": start + timedelta(hours=1), **over}


def _marked(client, db, shop, was="confirmed", **over):
    """An order the business itself marked through the route, log row included."""
    order = stored_order(db, shop, was, **_past(**over))
    res = client.post(f"{URL}/{order.id}/no-show", headers=shop.headers)
    assert (res.status_code, res.json()["status"]) == (200, "no_show"), res.text
    db.refresh(order)  # the route wrote through its own session
    return order


def _undo(client, shop, order):
    return client.post(f"{URL}/{order.id}/undo-no-show", headers=shop.headers)


@pytest.mark.parametrize("was", ["confirmed", "ready"])
def test_the_order_goes_back_to_where_it_was(client, db, flag_on, was):
    shop = Shop(db)
    order = _marked(client, db, shop, was, pickup_code="4321")
    confirmed_at = order.confirmed_at
    res = client.post(
        f"/producers/me/product-orders/{order.id}/undo-no-show", headers=shop.headers
    )
    assert res.status_code == 200, res.text
    assert res.json()["status"] == was
    db.refresh(order)
    assert order.closed_at is None
    assert order.confirmed_at == confirmed_at
    assert order.pickup_code == "4321"
    moves = [
        (e.from_status, e.to_status, e.actor, e.actor_user_id)
        for e in db.query(ProductOrderEvent).order_by(ProductOrderEvent.created_at)
    ]
    assert moves == [
        (was, "no_show", "business", shop.owner.id),
        ("no_show", was, "business", shop.owner.id),
    ]
    # The buyer already heard this order was confirmed: a correction is silent.
    assert db.query(ProductOrderNotification).count() == 0
    # ...and the business finishes the order as usual.
    done = client.post(f"{URL}/{order.id}/handed", json={}, headers=shop.headers)
    assert (done.status_code, done.json()["status"]) == (200, "handed")


def test_the_phone_block_lifts_with_the_undo(client, db, flag_on):
    shop = Shop(db)
    orders = [_marked(client, db, shop) for _ in range(create_module.NO_SHOW_LIMIT)]
    now = utc_now()
    with pytest.raises(create_module.HTTPException) as blocked:
        create_module._check_phone_standing(db, PHONE_STORED, now)
    assert blocked.value.detail == create_module.PHONE_BLOCKED_DETAIL
    assert _undo(client, shop, orders[0]).status_code == 200
    db.expire_all()
    create_module._check_phone_standing(db, PHONE_STORED, now)


def test_staff_marks_close_the_order_but_never_block_the_phone(client, db, flag_on):
    """MEH-4467: only the owner's own marks count toward the ninety days."""
    shop = Shop(db)
    _, headers = _staff_of(db, shop)
    orders = []
    for _ in range(create_module.NO_SHOW_LIMIT + 1):
        order = stored_order(db, shop, "confirmed", **_past())
        res = client.post(f"{URL}/{order.id}/no-show", headers=headers)
        assert (res.status_code, res.json()["status"]) == (200, "no_show"), res.text
        orders.append(order)
    db.expire_all()
    now = utc_now()
    create_module._check_phone_standing(db, PHONE_STORED, now)
    # The owner puts right what the staff marked: the last mark decides.
    for order in orders[: create_module.NO_SHOW_LIMIT]:
        assert _undo(client, shop, order).status_code == 200
        res = client.post(f"{URL}/{order.id}/no-show", headers=shop.headers)
        assert res.status_code == 200, res.text
    db.expire_all()
    with pytest.raises(create_module.HTTPException) as blocked:
        create_module._check_phone_standing(
            db, PHONE_STORED, now + timedelta(minutes=1)
        )
    assert blocked.value.detail == create_module.PHONE_BLOCKED_DETAIL


def test_another_business_owner_marks_still_add_up(client, db, flag_on):
    """The block is site-wide: one owner's mark at each of two businesses."""
    for shop in (Shop(db), Shop(db)):
        _marked(client, db, shop)
    db.expire_all()
    with pytest.raises(create_module.HTTPException):
        create_module._check_phone_standing(db, PHONE_STORED, utc_now())


def test_a_code_taken_meanwhile_is_replaced(client, db, flag_on):
    shop = Shop(db)
    order = _marked(client, db, shop, pickup_code="4321")
    other = stored_order(db, shop, "confirmed", pickup_code="4321")
    assert _undo(client, shop, order).status_code == 200
    db.expire_all()
    codes = {o.id: o.pickup_code for o in db.query(ProductOrder)}
    assert codes[other.id] == "4321"
    assert codes[order.id] not in (None, "4321")


@pytest.mark.parametrize(
    "current", ["pending", "confirmed", "ready", "handed", "declined", "cancelled"]
)
def test_only_a_no_show_can_be_undone(client, db, flag_on, current):
    shop = Shop(db)
    order = stored_order(db, shop, current, **_past(pickup_code="4321"))
    assert _undo(client, shop, order).status_code == 409
    db.refresh(order)
    assert (order.status, order.pickup_code) == (current, "4321")


def test_a_second_undo_is_refused(client, db, flag_on):
    shop = Shop(db)
    order = _marked(client, db, shop)
    assert _undo(client, shop, order).status_code == 200
    assert _undo(client, shop, order).status_code == 409


def test_order_staff_can_undo_and_the_log_names_them(client, db, flag_on):
    shop = Shop(db)
    order = _marked(client, db, shop)
    person, headers = _staff_of(db, shop)
    res = client.post(
        f"/producers/me/product-orders/{order.id}/undo-no-show", headers=headers
    )
    assert (res.status_code, res.json()["status"]) == (200, "confirmed"), res.text
    undone = db.query(ProductOrderEvent).filter_by(from_status="no_show").one()
    assert undone.actor_user_id == person.id


def test_an_order_of_a_deleted_account_stays_closed(client, db, flag_on):
    shop = Shop(db)
    buyer = make_user(db, email="left@example.com")
    order = _marked(client, db, shop, user_id=buyer.id, pickup_code="4321")
    # The API marked it in its own session; without this the test's copy is still «confirmed».
    db.expire_all()
    release_buyer_orders(db, buyer.id)
    db.commit()
    assert _undo(client, shop, order).status_code == 409
    db.refresh(order)
    assert (order.status, order.pickup_code) == ("no_show", None)


def test_another_business_gets_404(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    order = _marked(client, db, shop)
    assert _undo(client, other, order).status_code == 404
    db.refresh(order)
    assert order.status == "no_show"


def test_signed_out_gets_401(client, db, flag_on):
    shop = Shop(db)
    order = _marked(client, db, shop)
    res = client.post(f"/producers/me/product-orders/{order.id}/undo-no-show")
    assert res.status_code == 401
    db.refresh(order)
    assert order.status == "no_show"


def test_confirm_and_ready_still_refuse_a_no_show(client, db, flag_on):
    shop = Shop(db)
    order = _marked(client, db, shop)
    for action in ("confirm", "ready"):
        res = client.post(f"{URL}/{order.id}/{action}", json={}, headers=shop.headers)
        assert res.status_code == 409, action
    db.refresh(order)
    assert order.status == "no_show"


def test_neither_the_buyer_nor_the_system_may_undo(client, db, flag_on):
    shop = Shop(db)
    order = _marked(client, db, shop)
    db.refresh(order)
    for kind in ("customer", "system"):
        with pytest.raises(InvalidTransition) as refused:
            reopen_no_show(db, order, Actor(kind))
        assert refused.value.forbidden
    assert actions.lock_order(db, order.id).status == "no_show"


def test_a_gift_whose_address_was_erased_does_not_come_back(client, db, flag_on):
    """MEH-4876: there is nowhere left to deliver it to."""
    shop = Shop(db)
    order = _marked(client, db, shop, fulfilment="delivery", delivery_address="הגפן 3")
    order.closed_at = utc_now() - timedelta(days=31)
    order.delivery_address = None
    db.commit()
    res = _undo(client, shop, order)
    assert res.status_code == 409, res.text
    assert res.json()["detail"]["code"] == "order_delivery_erased"
    db.refresh(order)
    assert order.status == "no_show"


@pytest.mark.parametrize(
    ("days", "over"),
    [
        (10, {"fulfilment": "delivery"}),  # never had an address: not erased
        (31, {"fulfilment": "pickup"}),
        (31, {"fulfilment": "delivery", "delivery_address": "הגפן 3"}),
    ],
)
def test_only_an_erased_delivery_is_kept_closed(client, db, flag_on, days, over):
    shop = Shop(db)
    order = _marked(client, db, shop, **over)
    order.closed_at = utc_now() - timedelta(days=days)
    db.commit()
    assert _undo(client, shop, order).status_code == 200
    db.refresh(order)
    assert order.status != "no_show"


def test_marking_an_old_order_again_does_not_start_the_ninety_days_over(
    client, db, flag_on
):
    """MEH-4900: the ninety days run from the day of the order."""
    shop = Shop(db)
    long_ago = utc_now() - no_show.NO_SHOW_WINDOW - timedelta(days=2)
    for _ in range(create_module.NO_SHOW_LIMIT):
        order = _marked(client, db, shop)
        order.slot_start, order.slot_end = long_ago, long_ago + timedelta(hours=1)
    db.commit()
    create_module._check_phone_standing(db, PHONE_STORED, utc_now())
