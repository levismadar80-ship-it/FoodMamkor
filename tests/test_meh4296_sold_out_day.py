"""MEH-4296 — «נגמר» on a product for one day, from «מה להכין».

POST /producers/me/product-orders/sold-out takes the product off every open
order of that Israel day and lowers the total; an order that held only it is
closed with the ordinary message (declined while waiting, cancelled once
confirmed). Cells: 0 orders / 1 / many; handed and cancelled orders untouched;
another day untouched; a proposal waiting and a priced weighed line skipped;
order staff can, another business cannot; the product is marked «אזל כרגע»
by the owner only.
"""

from datetime import timedelta

from app.models.models import Product
from app.models.product_orders import (
    ProductOrder,
    ProductOrderEvent,
    ProductOrderItem,
    ProductOrderNotification,
)
from fastapi import HTTPException

from app.models.product_order_payments import ProductOrderPayment
from app.services import product_order_actions as actions
from app.services.product_daily_stock import israel_day
from app.utils.clock import utc_now
from tests._test_meh3263_order_route__common import (  # noqa: F401 — fixture
    Shop,
    flag_on,
    stored_order,
)
from tests.conftest import auth_header
from tests.test_producer_staff import _staff, mails  # noqa: F401 — fixture

SOLD_OUT = "/producers/me/product-orders/sold-out"
BREAD, CAKE = 2800, 9000


def _line(product, price, qty=1, **over):
    return ProductOrderItem(
        product_id=product.id, name=str(product.name), unit_price_agorot=price, qty=qty, **over
    )


def _order(db, shop, status, lines, **over):
    total = sum(ln.unit_price_agorot * ln.qty for ln in lines)
    order = stored_order(db, shop, status, estimated_total_agorot=total, **over)
    order.items = lines
    db.commit()
    return order


def _cake(db, shop):
    cake = Product(producer_id=shop.producer.id, name="עוגת גבינה", price_min=90, price_max=90)
    db.add(cake)
    db.commit()
    return cake


def _day(order) -> str:
    return israel_day(order.slot_start).isoformat()


def _post(client, headers, product, day):
    return client.post(SOLD_OUT, json={"product_id": str(product.id), "day": day}, headers=headers)


def _fresh(db, order) -> ProductOrder:
    db.expire_all()
    return db.get(ProductOrder, order.id)


def _owed(db, order) -> int:
    return db.query(ProductOrderNotification).filter_by(order_id=order.id).count()


def test_no_order_holds_it_tells_her_and_sends_nothing(client, db, flag_on):
    shop = Shop(db)
    day = israel_day(utc_now() + timedelta(days=1)).isoformat()
    res = _post(client, shop.headers, shop.bread, day)
    assert res.status_code == 200, res.text
    body = res.json()
    assert (body["changed"], body["closed"], body["skipped"]) == ([], [], 0)
    assert body["marked"] is True
    db.expire_all()
    assert db.get(Product, shop.bread.id).in_stock is False
    assert db.query(ProductOrderNotification).count() == 0


def test_one_order_loses_the_line_and_the_total_goes_down(client, db, flag_on):
    shop = Shop(db)
    cake = _cake(db, shop)
    order = _order(db, shop, "pending", [_line(shop.bread, BREAD, 2), _line(cake, CAKE)])
    res = _post(client, shop.headers, shop.bread, _day(order))
    assert res.status_code == 200, res.text
    assert [o["id"] for o in res.json()["changed"]] == [str(order.id)]
    stored = _fresh(db, order)
    assert stored.status == "pending"  # still hers to approve, without the bread
    assert [i.name for i in stored.items] == ["עוגת גבינה"]
    assert stored.estimated_total_agorot == CAKE
    assert _owed(db, order) == 0  # no template for a line change: her WhatsApp


def test_many_orders_change_or_close_and_closed_ones_get_the_usual_message(client, db, flag_on):
    shop = Shop(db)
    cake = _cake(db, shop)
    mixed = _order(db, shop, "confirmed", [_line(shop.bread, BREAD), _line(cake, CAKE)], pickup_code="1234")
    only_waiting = _order(db, shop, "pending", [_line(shop.bread, BREAD, 3)])
    only_confirmed = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)], pickup_code="4321")
    handed = _order(db, shop, "handed", [_line(shop.bread, BREAD), _line(cake, CAKE)])
    cancelled = _order(db, shop, "cancelled", [_line(shop.bread, BREAD), _line(cake, CAKE)])
    res = _post(client, shop.headers, shop.bread, _day(mixed))
    assert res.status_code == 200, res.text
    body = res.json()
    assert [o["id"] for o in body["changed"]] == [str(mixed.id)]
    assert sorted(o["id"] for o in body["closed"]) == sorted([str(only_waiting.id), str(only_confirmed.id)])
    assert body["skipped"] == 0
    assert _fresh(db, mixed).status == "confirmed"
    assert _fresh(db, mixed).estimated_total_agorot == CAKE
    assert (_fresh(db, only_waiting).status, _fresh(db, only_confirmed).status) == ("declined", "cancelled")
    assert _owed(db, only_waiting) >= 1 and _owed(db, only_confirmed) >= 1
    for untouched in (handed, cancelled):
        assert len(_fresh(db, untouched).items) == 2
        assert _owed(db, untouched) == 0


def test_another_day_is_left_alone(client, db, flag_on):
    shop = Shop(db)
    cake = _cake(db, shop)
    today = _order(db, shop, "pending", [_line(shop.bread, BREAD), _line(cake, CAKE)])
    later = utc_now() + timedelta(days=3)
    other_day = _order(
        db, shop, "pending", [_line(shop.bread, BREAD), _line(cake, CAKE)],
        slot_start=later, slot_end=later + timedelta(hours=1),
    )
    res = _post(client, shop.headers, shop.bread, _day(today))
    assert [o["id"] for o in res.json()["changed"]] == [str(today.id)]
    assert len(_fresh(db, other_day).items) == 2


def test_a_proposal_and_a_priced_weighed_line_are_skipped(client, db, flag_on):
    shop = Shop(db)
    cake = _cake(db, shop)
    proposed = _order(db, shop, "change_proposed", [_line(shop.cheese, 11000), _line(cake, CAKE)])
    weighed = _order(
        db, shop, "confirmed",
        [_line(shop.cheese, 11000, price_is_estimate=True), _line(cake, CAKE)],
        final_total_agorot=21500, pickup_code="5555",
    )
    res = _post(client, shop.headers, shop.cheese, _day(proposed))
    assert res.status_code == 200, res.text
    assert (res.json()["changed"], res.json()["skipped"]) == ([], 2)
    assert len(_fresh(db, proposed).items) == 2
    assert _fresh(db, weighed).final_total_agorot == 21500


def test_a_priced_order_with_an_exact_line_lowers_both_totals(client, db, flag_on):
    shop = Shop(db)
    cake = _cake(db, shop)
    order = _order(
        db, shop, "confirmed",
        [_line(shop.cheese, 11000, price_is_estimate=True), _line(cake, CAKE)],
        final_total_agorot=21500, pickup_code="6666",
    )
    _post(client, shop.headers, cake, _day(order))
    stored = _fresh(db, order)
    assert (stored.estimated_total_agorot, stored.final_total_agorot) == (11000, 21500 - CAKE)


def test_a_total_agreed_without_the_product_is_not_lowered_again(client, db, flag_on):
    """MEH-4467: the buyer accepted a lower sum «without the bread»; the bread
    line stays on the order, and «נגמר» took its price off a second time."""
    shop = Shop(db)
    cake = _cake(db, shop)
    agreed = _order(
        db, shop, "confirmed", [_line(shop.bread, BREAD, 2), _line(cake, CAKE)],
        final_total_agorot=CAKE, pickup_code="8888",
    )
    res = _post(client, shop.headers, shop.bread, _day(agreed))
    assert res.status_code == 200, res.text
    assert (res.json()["changed"], res.json()["skipped"]) == ([], 1)
    stored = _fresh(db, agreed)
    assert (stored.final_total_agorot, len(stored.items)) == (CAKE, 2)


def test_a_weighed_order_agreed_at_a_sum_is_not_lowered_again(client, db, flag_on):
    """The same with a weighed line beside it: the sum came from a proposal the
    buyer accepted, not from the scale."""
    shop = Shop(db)
    order = _order(
        db, shop, "confirmed",
        [_line(shop.cheese, 11000, price_is_estimate=True), _line(shop.bread, BREAD, 2)],
        final_total_agorot=11500, pickup_code="9999",
    )
    db.add(ProductOrderEvent(order_id=order.id, from_status="change_proposed",
                             to_status="confirmed", actor="customer"))
    db.commit()
    res = _post(client, shop.headers, shop.bread, _day(order))
    assert (res.json()["changed"], res.json()["skipped"]) == ([], 1)
    assert _fresh(db, order).final_total_agorot == 11500


def test_a_confirmed_order_at_its_own_price_lowers_both_totals(client, db, flag_on):
    """Every confirmed order carries a final total; one equal to its lines is
    not an agreement of its own."""
    shop = Shop(db)
    cake = _cake(db, shop)
    order = _order(
        db, shop, "confirmed", [_line(shop.bread, BREAD, 2), _line(cake, CAKE)],
        final_total_agorot=2 * BREAD + CAKE, pickup_code="1212",
    )
    res = _post(client, shop.headers, shop.bread, _day(order))
    assert [o["id"] for o in res.json()["changed"]] == [str(order.id)]
    stored = _fresh(db, order)
    assert (stored.estimated_total_agorot, stored.final_total_agorot) == (CAKE, CAKE)


def test_order_staff_clear_the_orders_but_not_the_menu(client, db, flag_on, mails):
    shop = Shop(db)
    cake = _cake(db, shop)
    order = _order(db, shop, "pending", [_line(shop.bread, BREAD), _line(cake, CAKE)])
    person = _staff(client, db, shop, mails)
    res = _post(client, auth_header(person), shop.bread, _day(order))
    assert res.status_code == 200, res.text
    assert res.json()["marked"] is False
    assert len(_fresh(db, order).items) == 1
    assert db.get(Product, shop.bread.id).in_stock is not False


def test_another_business_product_is_a_404_and_touches_nothing(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    cake = _cake(db, other)
    theirs = _order(db, other, "pending", [_line(other.bread, BREAD), _line(cake, CAKE)])
    res = _post(client, shop.headers, other.bread, _day(theirs))
    assert res.status_code == 404
    assert len(_fresh(db, theirs).items) == 2
    assert db.get(Product, other.bread.id).in_stock is not False


def test_a_past_day_is_refused_in_hebrew(client, db, flag_on):
    shop = Shop(db)
    day = israel_day(utc_now() - timedelta(days=2)).isoformat()
    res = _post(client, shop.headers, shop.bread, day)
    assert res.status_code == 422
    assert res.json()["detail"]["code"] == "sold_out_day_out_of_range"


def test_a_day_far_ahead_is_refused_not_a_500(client, db, flag_on):
    shop = Shop(db)
    for day in ("9999-12-31", israel_day(utc_now() + timedelta(days=200)).isoformat()):
        res = _post(client, shop.headers, shop.bread, day)
        assert res.status_code == 422, day


def test_a_ready_order_loses_the_line_too(client, db, flag_on):
    shop = Shop(db)
    cake = _cake(db, shop)
    order = _order(db, shop, "ready", [_line(shop.bread, BREAD), _line(cake, CAKE)], pickup_code="7777")
    res = _post(client, shop.headers, shop.bread, _day(order))
    assert [o["id"] for o in res.json()["changed"]] == [str(order.id)]
    assert _fresh(db, order).status == "ready"


def test_an_order_with_a_payment_is_left_for_her_card(client, db, flag_on):
    shop = Shop(db)
    cake = _cake(db, shop)
    marked = _order(db, shop, "confirmed", [_line(shop.bread, BREAD), _line(cake, CAKE)],
                    pickup_code="1111", paid_at=utc_now())
    logged = _order(db, shop, "confirmed", [_line(shop.bread, BREAD), _line(cake, CAKE)], pickup_code="2222")
    db.add(ProductOrderPayment(order_id=logged.id, amount_agorot=1000, method="cash",
                               paid_on=israel_day(utc_now())))
    db.commit()
    res = _post(client, shop.headers, shop.bread, _day(marked))
    assert (res.json()["changed"], res.json()["skipped"]) == ([], 2)
    assert len(_fresh(db, marked).items) == 2 and len(_fresh(db, logged).items) == 2


def test_only_a_priced_weighed_line_is_closed_not_skipped(client, db, flag_on):
    shop = Shop(db)
    order = _order(db, shop, "confirmed", [_line(shop.cheese, 11000, price_is_estimate=True)],
                   final_total_agorot=12100, pickup_code="3333")
    res = _post(client, shop.headers, shop.cheese, _day(order))
    assert [o["id"] for o in res.json()["closed"]] == [str(order.id)]
    assert _fresh(db, order).status == "cancelled"


def test_a_refused_close_leaves_that_order_only(client, db, flag_on, monkeypatch):
    """A move refused for one order (its savepoint rolls back) does not stop or
    undo the others."""
    shop = Shop(db)
    cake = _cake(db, shop)
    first = _order(db, shop, "pending", [_line(shop.bread, BREAD)])
    second = _order(db, shop, "pending", [_line(shop.bread, BREAD), _line(cake, CAKE)])
    real = actions.business_simple_move

    def refuse(db_, order_id, *args):
        real(db_, order_id, *args)  # the move happens, then is refused
        raise HTTPException(status_code=409, detail="x")

    monkeypatch.setattr(actions, "business_simple_move", refuse)
    res = _post(client, shop.headers, shop.bread, _day(first))
    assert res.status_code == 200, res.text
    assert (res.json()["closed"], res.json()["skipped"]) == ([], 1)
    assert [o["id"] for o in res.json()["changed"]] == [str(second.id)]
    assert _fresh(db, first).status == "pending"
    assert _owed(db, first) == 0
    assert [i.name for i in _fresh(db, second).items] == ["עוגת גבינה"]
