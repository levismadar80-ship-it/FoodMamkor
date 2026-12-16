"""MEH-4518 stage B — the business adds a line that is not on its menu («פריט
שלא בתפריט») to an order it takes by phone, WhatsApp or at the stall.

Built on the MEH-3263 / MEH-4200 fixtures. What is held here: a free line
(name, quantity, price) is stored like a catalog line with no product, an
order may be free lines only or mixed, the price is the owner's own and counts
in the total, the bounds answer 422, and only the owner's routes take one.
"""

import uuid

import pytest
from fastapi import HTTPException

from app.models.product_orders import ProductOrder, ProductOrderItem
from app.services import product_daily_stock
from app.utils.clock import utc_now
from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import Shop, slot_of, valid_order_payload

flag_on = route.flag_on
sent = route.sent

URL = "/producers/me/product-orders/manual"
CAKE = {"name": "עוגת יום הולדת", "qty": 1, "unit_price_agorot": 25000}


def _add(client, shop, **over):
    body = valid_order_payload(shop, slot_of(client, shop), None, **over)
    body.pop("code")
    return client.post(URL, json=body, headers=shop.headers)


def _quote(client, shop, **over):
    body = {
        "producer_id": shop.id,
        "items": [{"product_id": str(shop.bread.id), "qty": 1}],
        "fulfilment": "pickup",
        **over,
    }
    return client.post(f"{URL}/quote", json=body, headers=shop.headers)


def _lines(db, order_id) -> list[ProductOrderItem]:
    db.expire_all()
    order = db.get(ProductOrder, uuid.UUID(order_id))
    return sorted(order.items, key=lambda line: line.name)


def test_an_order_of_one_free_line_only(client, db, flag_on):
    shop = Shop(db)
    res = _add(client, shop, items=[], free_items=[CAKE])
    assert res.status_code == 201, res.text
    out = res.json()
    assert [(i["name"], i["qty"], i["product_id"]) for i in out["items"]] == [
        ("עוגת יום הולדת", 1, None)
    ]
    [line] = _lines(db, out["id"])
    assert line.product_id is None and line.variant_id is None
    assert line.unit_price_agorot == 25000
    assert line.price_is_estimate is False
    assert line.price_unit == "unit"
    order = db.get(ProductOrder, uuid.UUID(out["id"]))
    assert order.estimated_total_agorot == order.final_total_agorot == 25000


def test_a_mixed_order_keeps_both_kinds_and_sums_them(client, db, flag_on):
    shop = Shop(db)
    res = _add(
        client,
        shop,
        free_items=[
            CAKE,
            {"name": "  נרות   זיקוקים ", "qty": 3, "unit_price_agorot": 0},
        ],
    )
    assert res.status_code == 201, res.text
    lines = _lines(db, res.json()["id"])
    assert [(ln.name, ln.qty, ln.product_id is None) for ln in lines] == [
        ("חלה", 2, False),
        ("נרות זיקוקים", 3, True),  # spaces collapsed, a zero price is fine
        ("עוגת יום הולדת", 1, True),
    ]
    order = db.get(ProductOrder, uuid.UUID(res.json()["id"]))
    assert order.estimated_total_agorot == 2 * 2800 + 25000


def test_many_free_lines_up_to_the_line_cap(client, db, flag_on):
    shop = Shop(db)
    many = [
        {"name": f"פריט {n}", "qty": 1, "unit_price_agorot": 100} for n in range(29)
    ]
    ok = _add(client, shop, free_items=many)  # 1 catalog line + 29 = 30
    assert ok.status_code == 201, ok.text
    assert len(ok.json()["items"]) == 30
    over = _add(client, shop, free_items=[*many, CAKE])  # 31
    assert over.status_code == 422


def test_an_order_with_no_line_at_all_is_refused(client, db, flag_on):
    shop = Shop(db)
    assert _add(client, shop, items=[], free_items=[]).status_code == 422
    assert _add(client, shop, items=[]).status_code == 422
    assert db.query(ProductOrder).count() == 0


def test_the_bounds_of_a_free_line(client, db, flag_on):
    shop = Shop(db)
    bad = [
        {**CAKE, "name": "א"},  # one letter
        {**CAKE, "name": "   "},
        {**CAKE, "name": "12"},  # no letters
        {**CAKE, "name": "א" * 81},
        {**CAKE, "qty": 0},
        {**CAKE, "qty": 100},
        {**CAKE, "unit_price_agorot": -1},
        {**CAKE, "product_id": str(shop.bread.id)},  # no extra fields
    ]
    for line in bad:
        res = _add(client, shop, items=[], free_items=[line])
        assert res.status_code == 422, (line, res.text)
    good = _add(client, shop, items=[], free_items=[{**CAKE, "name": "פת", "qty": 99}])
    assert good.status_code == 201, good.text


def test_the_total_cap_counts_free_lines(client, db, flag_on):
    shop = Shop(db)
    huge = {"name": "חתונה", "qty": 99, "unit_price_agorot": 10_000_000}
    res = _add(client, shop, items=[], free_items=[huge])
    assert res.status_code in (409, 422), res.text
    assert db.query(ProductOrder).count() == 0


def test_the_quote_counts_free_lines_and_may_be_free_only(client, db, flag_on):
    shop = Shop(db)
    mixed = _quote(client, shop, free_items=[CAKE])
    assert mixed.status_code == 200, mixed.text
    assert mixed.json()["subtotal_agorot"] == 2800 + 25000
    alone = _quote(client, shop, items=[], free_items=[CAKE])
    assert alone.status_code == 200, alone.text
    assert alone.json()["total_agorot"] == 25000
    assert alone.json()["has_estimate"] is False
    assert _quote(client, shop, items=[], free_items=[]).status_code == 422


def test_a_buyer_cannot_send_a_free_line(client, db, flag_on, sent):
    shop = Shop(db)
    res = route.send(client, shop, sent, free_items=[CAKE])
    assert res.status_code == 422
    quote = client.post(
        "/product-orders/quote",
        json={
            "producer_id": shop.id,
            "items": [{"product_id": str(shop.bread.id), "qty": 1}],
            "fulfilment": "pickup",
            "free_items": [CAKE],
        },
    )
    assert quote.status_code == 422
    assert db.query(ProductOrder).count() == 0


def test_the_daily_limit_check_passes_over_a_line_with_no_product(db):
    """A free line (or a line whose product was deleted) on an order whose
    other product has a daily limit: moving the order's slot checks the limit
    of the product and skips the line that has none (no KeyError)."""
    shop = Shop(db)
    shop.bread.daily_limit = 5
    db.commit()
    lines = [
        ProductOrderItem(product_id=None, name="עוגה", unit_price_agorot=100, qty=1),
        ProductOrderItem(
            product_id=shop.bread.id, name="חלה", unit_price_agorot=2800, qty=2
        ),
    ]
    # Within the bread's limit: passes, and the free line is not looked up.
    assert (
        product_daily_stock.refuse_over_limit(db, shop.producer.id, lines, utc_now())
        is None
    )
    # The bread is still checked beside it: over its limit, 409.
    lines[1].qty = 6
    with pytest.raises(HTTPException) as refused:
        product_daily_stock.refuse_over_limit(db, shop.producer.id, lines, utc_now())
    assert refused.value.status_code == 409
