"""«עריכת ההזמנה» (26/12/2026, from Shopify's order edit).

PUT /producers/me/product-orders/{id}/lines: the business keeps lines (with
new quantities), takes lines off and adds menu or free lines on an open
order; the total moves by exactly what changed and one event row records it.
Cells: a quantity up / a line off / a menu line and a free line added; the
final price moves with it, and a priced estimate needs a new one; nothing
left, a closed order, a proposal waiting, a stale line id, a twin line and
the day's limit are refused whole; staff can, another business cannot; no
message is owed to the buyer; no change writes no event.
"""

import uuid

import pytest
from app.models.models import Product
from app.models.product_order_payments import ProductOrderPayment
from app.models.product_orders import (
    ProductOrder,
    ProductOrderEvent,
    ProductOrderItem,
    ProductOrderNotification,
)
from app.services import product_multi_buy, product_order_edit
from app.services.product_daily_stock import israel_day
from app.services.product_order_views import buyer_view
from app.utils.clock import israel_today, utc_now
from sqlalchemy.orm import object_session

from tests._test_meh3263_order_route__common import (  # noqa: F401 — fixture
    Shop,
    flag_on,
    stored_order,
)
from tests._test_order_messages__common import order_messages_on  # noqa: F401 — fixture
from tests.conftest import auth_header
from tests.test_producer_staff import _staff, mails  # noqa: F401 — fixture

BREAD, CAKE = 2800, 9000
SOLD_OUT = "/producers/me/product-orders/sold-out"


def _url(order) -> str:
    return f"/producers/me/product-orders/{order.id}/lines"


def _line(product, price, qty=1, **over):
    return ProductOrderItem(
        product_id=product.id,
        name=str(product.name),
        unit_price_agorot=price,
        qty=qty,
        **over,
    )


def _order(db, shop, status, lines, **over):
    total = sum(ln.unit_price_agorot * ln.qty for ln in lines)
    order = stored_order(db, shop, status, estimated_total_agorot=total, **over)
    order.items = lines
    db.commit()
    return order


def _cake(db, shop):
    cake = Product(
        producer_id=shop.producer.id, name="עוגת גבינה", price_min=90, price_max=90
    )
    db.add(cake)
    db.commit()
    return cake


def _fresh(db, order) -> ProductOrder:
    db.expire_all()
    return db.get(ProductOrder, order.id)


def _keep(order, **qty_by_name):
    return [
        {"line_id": str(line.id), "qty": qty_by_name.get(line.name, line.qty)}
        for line in order.items
        if qty_by_name.get(line.name, line.qty)
    ]


def _lines_now(order):
    object_session(order).expire_all()
    return [{"line_id": str(line.id), "qty": line.qty} for line in order.items]


def _send(client, order, body, headers, seen=None):
    """The edit, from a form opened on the order as it is (or as `seen`)."""
    body = {"seen": _lines_now(order) if seen is None else seen, **body}
    return client.put(_url(order), json=body, headers=headers)


def _edits(db, order) -> list[ProductOrderEvent]:
    return (
        db.query(ProductOrderEvent)
        .filter(
            ProductOrderEvent.order_id == order.id,
            ProductOrderEvent.from_status == ProductOrderEvent.to_status,
        )
        .all()
    )


def test_a_quantity_up_moves_the_total_and_logs_one_event(client, db, flag_on):
    shop = Shop(db)
    order = _order(
        db, shop, "confirmed", [_line(shop.bread, BREAD)], pickup_code="1234"
    )
    res = _send(client, order, {"keep": _keep(order, **{"חלה": 3})}, shop.headers)
    assert res.status_code == 200, res.text
    assert res.json()["items"][0]["qty"] == 3
    assert res.json()["items"][0]["id"] == str(order.items[0].id)
    stored = _fresh(db, order)
    assert stored.status == "confirmed"
    assert stored.estimated_total_agorot == 3 * BREAD
    events = _edits(db, order)
    assert len(events) == 1 and "חלה" in events[0].note
    # No approved template for a changed order: her own WhatsApp tells the buyer.
    assert db.query(ProductOrderNotification).filter_by(order_id=order.id).count() == 0


def test_a_line_off_and_a_menu_line_and_a_free_line_added(client, db, flag_on):
    shop = Shop(db)
    cake = _cake(db, shop)
    order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD), _line(cake, CAKE)])
    keep = [k for k in _keep(order) if k["line_id"] == str(order.items[1].id)]
    body = {
        "keep": keep,
        "items": [{"product_id": str(shop.bread.id), "qty": 2, "note": "פרוסה"}],
        "free_items": [{"name": "קופסת עוגיות", "qty": 1, "unit_price_agorot": 3500}],
    }
    res = _send(client, order, body, shop.headers)
    assert res.status_code == 200, res.text
    stored = _fresh(db, order)
    names = sorted(i.name for i in stored.items)
    assert names == sorted(["עוגת גבינה", "חלה", "קופסת עוגיות"])
    assert stored.estimated_total_agorot == CAKE + 2 * BREAD + 3500


def test_a_set_final_price_moves_with_the_change(client, db, flag_on):
    shop = Shop(db)
    order = _order(
        db,
        shop,
        "confirmed",
        [_line(shop.bread, BREAD, 2)],
        final_total_agorot=2 * BREAD - 600,
        pickup_code="1234",
    )
    res = _send(client, order, {"keep": _keep(order, **{"חלה": 1})}, shop.headers)
    assert res.status_code == 200, res.text
    assert _fresh(db, order).final_total_agorot == BREAD - 600


def test_an_estimate_with_a_set_final_price_needs_a_new_one(client, db, flag_on):
    shop = Shop(db)
    weighed = _line(shop.cheese, 13000, price_is_estimate=True, price_unit="kg")
    order = _order(
        db,
        shop,
        "confirmed",
        [_line(shop.bread, BREAD), weighed],
        final_total_agorot=14000,
        pickup_code="1234",
    )
    keep = _keep(order, **{"גבינה": 2})
    refused = _send(client, order, {"keep": keep}, shop.headers)
    assert refused.status_code == 409
    assert refused.json()["detail"]["code"] == "order_edit_needs_final_total"
    done = _send(
        client, order, {"keep": keep, "final_total_agorot": 30000}, shop.headers
    )
    assert done.status_code == 200, done.text
    assert _fresh(db, order).final_total_agorot == 30000


def test_refused_whole_nothing_left_closed_proposal_stale_twin(client, db, flag_on):
    shop = Shop(db)
    order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    empty = _send(client, order, {"keep": []}, shop.headers)
    assert empty.json()["detail"]["code"] == "order_edit_empty"
    stale = _send(
        client,
        order,
        {"keep": [{"line_id": str(uuid.uuid4()), "qty": 1}]},
        shop.headers,
    )
    assert stale.json()["detail"]["code"] == "order_edit_line_gone"
    twin = _send(
        client,
        order,
        {"keep": _keep(order), "items": [{"product_id": str(shop.bread.id), "qty": 1}]},
        shop.headers,
    )
    assert twin.json()["detail"]["code"] == "order_edit_twin_line"
    for status in ("pending", "handed", "change_proposed", "cancelled"):
        other = _order(db, shop, status, [_line(shop.bread, BREAD)])
        res = _send(client, other, {"keep": _keep(other, **{"חלה": 2})}, shop.headers)
        assert res.status_code == 409, status
        assert res.json()["detail"]["code"] == "order_edit_closed"
    stored = _fresh(db, order)
    assert [(i.name, i.qty) for i in stored.items] == [("חלה", 1)]
    assert stored.estimated_total_agorot == BREAD
    assert _edits(db, order) == []


def test_the_days_limit_counts_the_new_lines_once(client, db, flag_on):
    shop = Shop(db)
    shop.bread.daily_limit = 3
    order = _order(
        db, shop, "confirmed", [_line(shop.bread, BREAD, 2)], pickup_code="1234"
    )
    fits = _send(client, order, {"keep": _keep(order, **{"חלה": 3})}, shop.headers)
    assert fits.status_code == 200, fits.text
    over = _send(
        client, order, {"keep": _keep(_fresh(db, order), **{"חלה": 4})}, shop.headers
    )
    assert over.status_code == 409
    assert _fresh(db, order).items[0].qty == 3


def test_no_change_writes_nothing(client, db, flag_on):
    shop = Shop(db)
    order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    res = _send(client, order, {"keep": _keep(order)}, shop.headers)
    assert res.status_code == 200, res.text
    assert _edits(db, order) == []


def test_staff_can_and_another_business_cannot(client, db, flag_on, mails):
    shop = Shop(db)
    order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    person = _staff(client, db, shop, mails)
    res = _send(
        client, order, {"keep": _keep(order, **{"חלה": 2})}, auth_header(person)
    )
    assert res.status_code == 200, res.text
    stranger = Shop(db)
    other = _send(client, order, {"keep": _keep(order, **{"חלה": 5})}, stranger.headers)
    assert other.status_code == 404
    assert _fresh(db, order).items[0].qty == 2


def test_a_request_outside_the_menu_is_not_edited(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(
        db, shop, "confirmed", is_custom=True, guests=8, pickup_code="1234"
    )
    body = {"items": [{"product_id": str(shop.bread.id), "qty": 1}]}
    res = _send(client, order, body, shop.headers)
    assert res.json()["detail"]["code"] == "order_edit_closed"


def test_the_history_says_what_changed(client, db, flag_on):
    shop = Shop(db)
    order = _order(
        db, shop, "confirmed", [_line(shop.bread, BREAD)], pickup_code="1234"
    )
    _send(client, order, {"keep": _keep(order, **{"חלה": 3})}, shop.headers)
    res = client.get(_url(order).replace("/lines", "/history"), headers=shop.headers)
    assert [e["edit_note"] for e in res.json()["events"]] == ["חלה: כמות 3 במקום 1"]


def test_alcohol_needs_the_buyers_own_age_declaration(client, db, flag_on):
    shop = Shop(db, alcohol_licensed=True)
    order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    body = {
        "keep": _keep(order),
        "items": [{"product_id": str(shop.wine.id), "qty": 1}],
    }
    res = _send(client, order, body, shop.headers)
    assert res.status_code == 409
    assert res.json()["detail"]["code"] == "order_edit_alcohol"
    assert len(_fresh(db, order).items) == 1


@pytest.mark.parametrize(
    "logged, qty, still_paid",
    [
        (None, 3, False),  # marked by hand for the old price, now dearer
        (None, 1, True),  # and cheaper: still covered
        (2 * BREAD, 3, False),
        (3 * BREAD, 3, True),
        (BREAD // 2, 1, True),  # a deposit, then marked by hand: cheaper still holds
    ],
)
def test_the_paid_mark_follows_the_new_total(
    client, db, flag_on, logged, qty, still_paid
):
    shop = Shop(db)
    order = _order(
        db,
        shop,
        "confirmed",
        [_line(shop.bread, BREAD, 2)],
        pickup_code="1234",
        paid_at=utc_now(),
    )
    if logged:
        db.add(
            ProductOrderPayment(
                order_id=order.id,
                amount_agorot=logged,
                method="cash",
                paid_on=israel_today(),
            )
        )
        db.commit()
    res = _send(client, order, {"keep": _keep(order, **{"חלה": qty})}, shop.headers)
    assert res.status_code == 200, res.text
    assert (_fresh(db, order).paid_at is not None) is still_paid


def test_an_order_is_changed_a_bounded_number_of_times(
    client, db, flag_on, monkeypatch
):
    monkeypatch.setattr(product_order_edit, "MAX_EDITS_PER_ORDER", 1)
    shop = Shop(db)
    order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    first = _send(client, order, {"keep": _keep(order, **{"חלה": 2})}, shop.headers)
    assert first.status_code == 200
    second = _send(client, order, {"keep": _keep(order, **{"חלה": 5})}, shop.headers)
    assert second.json()["detail"]["code"] == "order_edit_too_many_edits"


def test_a_form_opened_before_another_change_is_refused(client, db, flag_on):
    """Two people edit at once: the second must not undo the first."""
    shop = Shop(db)
    order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    seen, keep = _lines_now(order), _keep(order, **{"חלה": 2})
    gift = [{"name": "קופסת מתנה", "qty": 1, "unit_price_agorot": 1500}]
    first = _send(
        client, order, {"keep": _keep(order), "free_items": gift}, shop.headers
    )
    assert first.status_code == 200, first.text
    second = _send(client, order, {"keep": keep}, shop.headers, seen=seen)
    assert second.status_code == 409
    assert second.json()["detail"]["code"] == "order_edit_line_gone"
    assert {line.name for line in _fresh(db, order).items} == {"חלה", "קופסת מתנה"}


def test_a_full_day_still_lets_the_order_shrink(client, db, flag_on):
    shop = Shop(db)
    cake = _cake(db, shop)
    order = _order(
        db, shop, "confirmed", [_line(shop.bread, BREAD, 5), _line(cake, CAKE)]
    )
    shop.bread.daily_limit = 3
    db.commit()
    less = _send(client, order, {"keep": _keep(order, **{"חלה": 4})}, shop.headers)
    assert less.status_code == 200, less.text
    no_cake = [k for k in _lines_now(order) if k["qty"] == 4]
    assert _send(client, order, {"keep": no_cake}, shop.headers).status_code == 200
    more = _send(client, order, {"keep": [{**no_cake[0], "qty": 5}]}, shop.headers)
    assert more.json()["detail"]["code"] == "order_edit_day_limit"


def test_a_price_alone_says_so_in_the_history(client, db, flag_on):
    shop = Shop(db)
    order = _order(
        db, shop, "confirmed", [_line(shop.bread, BREAD)], final_total_agorot=BREAD
    )
    body = {"keep": _keep(order), "final_total_agorot": 3000}
    assert _send(client, order, body, shop.headers).status_code == 200
    assert "30" in _edits(db, order)[0].note
    # The same price again changes nothing, so nobody is told (MEH-4467).
    assert _send(client, order, body, shop.headers).status_code == 200
    assert len(_edits(db, order)) == 1


def _deal_order(db, shop, qty, saving):
    """An order whose bread was bought at «3 ב-70»."""
    shop.bread.multi_buy_qty, shop.bread.multi_buy_price_agorot = 3, 7000
    line = _line(shop.bread, BREAD, qty=qty, discount_agorot=saving)
    order = _order(db, shop, "confirmed", [line], pickup_code="1234")
    order.estimated_total_agorot = qty * BREAD - saving
    db.commit()
    return order


@pytest.mark.parametrize(
    ("qty", "total"), [(2, 2 * BREAD), (4, 7000 + BREAD), (6, 14000)]
)
def test_a_quantity_deal_is_counted_again_for_the_new_quantity(
    client, db, flag_on, qty, total
):
    shop = Shop(db)
    order = _deal_order(db, shop, 3, 3 * BREAD - 7000)
    res = _send(client, order, {"keep": _keep(order, **{"חלה": qty})}, shop.headers)
    assert res.status_code == 200, res.text
    assert _fresh(db, order).estimated_total_agorot == total


def test_a_deal_the_edit_did_not_touch_keeps_its_saving(client, db, flag_on):
    """The deal ended since; adding a cake leaves the bread as it was sold."""
    shop = Shop(db)
    cake = _cake(db, shop)
    order = _deal_order(db, shop, 3, 3 * BREAD - 7000)
    shop.bread.multi_buy_qty = shop.bread.multi_buy_price_agorot = None
    db.commit()
    body = {"keep": _keep(order), "items": [{"product_id": str(cake.id), "qty": 1}]}
    res = _send(client, order, body, shop.headers)
    assert res.status_code == 200, res.text
    assert _fresh(db, order).estimated_total_agorot == 7000 + CAKE
    assert _fresh(db, order).items[0].discount_agorot == 3 * BREAD - 7000


SALE = 2000  # what the bread cost while its sale ran


@pytest.mark.parametrize("deal", ["set", "percent"])
def test_a_line_bought_in_a_sale_gets_no_deal_on_top(client, db, flag_on, deal):
    shop = Shop(db)
    order = _order(
        db, shop, "confirmed", [_line(shop.bread, SALE, qty=2)], pickup_code="1234"
    )
    if deal == "set":
        shop.bread.multi_buy_qty, shop.bread.multi_buy_price_agorot = 3, 7000
    else:
        shop.bread.qty_discounts = [{"min_qty": 3, "percent": 10}]
    db.commit()
    res = _send(client, order, {"keep": _keep(order, **{"חלה": 3})}, shop.headers)
    assert res.status_code == 200, res.text
    assert _fresh(db, order).estimated_total_agorot == 3 * SALE
    assert _fresh(db, order).items[0].discount_agorot == 0


def test_a_sale_line_stays_out_of_the_set_the_new_units_make(db):
    """Bought with an add-on, so the new units are a line of their own."""
    shop = Shop(db)
    shop.bread.multi_buy_qty, shop.bread.multi_buy_price_agorot = 3, 7000
    addon = [{"group": "תוספות", "name": "שומשום", "price_agorot": 900, "qty": 1}]
    lines = [
        _line(shop.bread, SALE + 900, qty=2, options=addon),
        _line(shop.bread, BREAD, qty=3),
    ]
    product_multi_buy.apply(lines, {shop.bread.id: shop.bread})
    assert [line.discount_agorot for line in lines] == [0, 3 * BREAD - 7000]


def test_a_free_line_leaves_the_saving_of_a_deleted_product(client, db, flag_on):
    """Neither has a product: the free line is not a reason to price the other."""
    shop = Shop(db)
    order = _deal_order(db, shop, 3, 3 * BREAD - 7000)
    order.items[0].product_id = None
    db.commit()
    body = {
        "keep": _keep(order),
        "free_items": [{"name": "קופסה", "qty": 1, "unit_price_agorot": 500}],
    }
    res = _send(client, order, body, shop.headers)
    assert res.status_code == 200, res.text
    assert _fresh(db, order).items[0].discount_agorot == 3 * BREAD - 7000
    assert _fresh(db, order).estimated_total_agorot == 7000 + 500


def test_once_it_is_on_an_edit_owes_the_buyer_one_whatsapp(
    client,
    db,
    flag_on,
    order_messages_on,  # noqa: F811
):
    """ORDER_UPDATES_LIVE (MEH-4467, Sapir 29/12/2026)."""
    shop = Shop(db)
    lines = [_line(shop.bread, BREAD)]
    order = _order(db, shop, "confirmed", lines, final_total_agorot=BREAD)
    body = {"keep": _keep(order), "final_total_agorot": 3000}
    assert _send(client, order, body, shop.headers).status_code == 200
    [owed] = db.query(ProductOrderNotification).filter_by(order_id=order.id)
    assert (owed.kind, owed.channel) == ("edited", "whatsapp")


def test_what_is_put_back_leaves_only_the_rest_as_ran_out(client, db, flag_on):
    """MEH-4821: three loaves ran out and one is put back: two are still off.
    All three back: nothing is off. They run out again: three, not six."""
    shop = Shop(db)
    order = _order(
        db,
        shop,
        "confirmed",
        [_line(shop.bread, BREAD, 3), _line(_cake(db, shop), CAKE)],
        pickup_code="1234",
    )

    def still_off():
        rows = buyer_view(db, _fresh(db, order))["removed_items"]
        return [(row["name"], row["qty"]) for row in rows]

    def runs_out():
        day = israel_day(order.slot_start).isoformat()
        body = {"product_id": str(shop.bread.id), "day": day}
        assert client.post(SOLD_OUT, json=body, headers=shop.headers).is_success

    def put_back(qty):
        db.get(Product, shop.bread.id).in_stock = True  # more came out of the oven
        db.commit()
        on_menu = [k for k in _keep(order) if k["line_id"] not in bread_lines()]
        item = {"product_id": str(shop.bread.id), "qty": qty}
        res = _send(client, order, {"keep": on_menu, "items": [item]}, shop.headers)
        assert res.status_code == 200, res.text

    def bread_lines():
        return {str(i.id) for i in order.items if i.name == str(shop.bread.name)}

    runs_out()
    assert still_off() == [(str(shop.bread.name), 3)]
    put_back(1)
    assert still_off() == [(str(shop.bread.name), 2)]
    put_back(3)
    assert still_off() == []
    runs_out()
    assert still_off() == [(str(shop.bread.name), 3)]
