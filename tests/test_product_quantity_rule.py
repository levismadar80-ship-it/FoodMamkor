"""The fewest units one order may take of a product, and its step.

Cells: no rule / a minimum / a step / both · one line, or the product's lines
together · a buyer is refused by name and with the numbers · the business and
a running weekly repeat are not · the price quote answers · only the owner
writes it, and never one nobody could order by · an AI app reads and sets it.
"""

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.models import ProductVariant
from app.models.product_orders import ProductOrder
from app.services import product_daily_stock
from app.services import product_order_repeat as repeats
from tests.conftest import auth_header, make_user
from tests.test_meh3263_order_route import (  # noqa: F401 — fixtures
    Shop,
    flag_on,
    send,
    sent,
)
from tests.test_meh3933_order_repeats import (  # noqa: F401 — fixtures
    _a_buyer,
    _Clock,
    _one_clock,
    _order,
    _orders,
    _repeats,
    _to_due,
)
from tests.test_meh4200_owner_order import _add
from tests.test_owner_mcp_page_writes import _call, _confirm, _error, _ok, _token


def _rule(db, product, minimum=None, step=None, daily=None):
    product.min_order_qty = minimum
    product.order_qty_step = step
    product.daily_limit = daily
    db.commit()


def _items(product, *qtys):
    return [{"product_id": str(product.id), "qty": qty} for qty in qtys]


@pytest.mark.parametrize(
    "minimum,step,qty,code",
    [
        (None, None, 1, None),
        (6, None, 5, "order_below_product_min"),
        (6, None, 6, None),
        (6, None, 7, None),
        (None, 6, 1, "order_below_product_min"),
        (None, 6, 7, "order_off_product_step"),
        (None, 6, 12, None),
        (12, 6, 6, "order_below_product_min"),
        (12, 6, 15, "order_off_product_step"),
        (12, 6, 18, None),
    ],
)
def test_a_buyers_quantity(client, db, flag_on, sent, minimum, step, qty, code):  # noqa: F811
    shop = Shop(db)
    _rule(db, shop.bread, minimum, step)
    res = send(client, shop, sent, items=_items(shop.bread, qty))
    if code is None:
        assert res.status_code == 201, res.text
        return
    assert res.status_code == 409
    detail = res.json()["detail"]
    assert detail["code"] == code
    assert detail["params"]["name"] == "חלה" and detail["params"]["qty"] == qty
    assert "חלה" in detail["message"]
    assert db.query(ProductOrder).count() == 0


@pytest.mark.parametrize("second,status", [(2, 409), (3, 201)])
def test_two_flavours_are_counted_together(client, db, flag_on, sent, second, status):  # noqa: F811
    shop = Shop(db)
    flavours = [
        ProductVariant(product_id=shop.bread.id, name=name, position=n)
        for n, name in enumerate(("שומשום", "פרג"))
    ]
    db.add_all(flavours)
    _rule(db, shop.bread, 6)
    items = [
        {"product_id": str(shop.bread.id), "variant_id": str(v.id), "qty": qty}
        for v, qty in zip(flavours, (3, second), strict=True)
    ]
    assert send(client, shop, sent, items=items).status_code == status


def test_the_business_writes_the_quantity_it_agreed_on(client, db, flag_on):  # noqa: F811
    shop = Shop(db)
    _rule(db, shop.bread, 6, 6)
    assert _add(client, shop, items=_items(shop.bread, 1)).status_code == 201


def test_a_running_weekly_repeat_keeps_its_quantity(client, db, flag_on, sent):  # noqa: F811
    shop = Shop(db)
    assert _order(client, shop, sent).status_code == 201
    [repeat] = _repeats(db, shop)
    _rule(db, shop.bread, 12)
    _to_due(repeat)
    assert repeats.run_due(db, now=_Clock.now).made == 1
    assert len(_orders(db, shop)) == 2


def test_the_quote_answers_below_the_minimum(client, db, flag_on):  # noqa: F811
    shop = Shop(db)
    _rule(db, shop.bread, 6)
    body = {
        "producer_id": shop.id,
        "fulfilment": "pickup",
        "items": _items(shop.bread, 2),
    }
    assert client.post("/product-orders/quote", json=body).status_code == 200


def test_the_menu_and_the_page_carry_the_rule(client, db, flag_on):  # noqa: F811
    shop = Shop(db)
    _rule(db, shop.bread, 12, 6)
    for url, rows in (
        (f"/producers/{shop.id}/order-menu", "products"),
        (f"/producers/{shop.id}", "products"),
    ):
        got = {p["id"]: p for p in client.get(url).json()[rows]}
        bread, cheese = got[str(shop.bread.id)], got[str(shop.cheese.id)]
        assert (bread["min_order_qty"], bread["order_qty_step"]) == (12, 6)
        assert (cheese["min_order_qty"], cheese["order_qty_step"]) == (None, None)


def _put(client, shop, headers=None, **change):
    body = {"is_orderable": True, "in_stock": True, "contains_alcohol": False}
    return client.put(
        f"/producers/me/products/{shop.bread.id}/ordering",
        json={**body, **change},
        headers=headers if headers is not None else shop.headers,
    )


def test_the_owner_sets_keeps_and_clears_it(client, db, flag_on):  # noqa: F811
    shop = Shop(db)
    saved = _put(client, shop, min_order_qty=12, order_qty_step=6)
    assert saved.status_code == 200, saved.text
    assert (saved.json()["min_order_qty"], saved.json()["order_qty_step"]) == (12, 6)
    # An orders tab loaded before this field existed sends neither.
    assert _put(client, shop).json()["min_order_qty"] == 12
    listed = client.get("/producers/me/products/ordering", headers=shop.headers).json()
    row = next(p for p in listed["products"] if p["id"] == str(shop.bread.id))
    assert (row["min_order_qty"], row["order_qty_step"]) == (12, 6)
    assert _put(client, shop, min_order_qty=None).json()["min_order_qty"] is None


def test_a_rule_nobody_could_order_by_is_refused(client, db, flag_on):  # noqa: F811
    shop = Shop(db)
    _rule(db, shop.bread, 12, 6)
    off = _put(client, shop, min_order_qty=10)
    assert off.status_code == 422
    assert off.json()["detail"]["code"] == "product_min_not_in_steps"
    assert off.json()["detail"]["params"] == {"step": 6, "example": 12}
    above = _put(client, shop, daily_limit=8)
    assert above.status_code == 422
    assert above.json()["detail"]["code"] == "product_min_above_daily"
    # A minimum far off its step: the example is still one the field takes.
    far = _put(client, shop, min_order_qty=60, order_qty_step=50)
    assert far.json()["detail"]["params"] == {"step": 50, "example": 50}
    # A step alone is also the least one order can take.
    assert _put(client, shop, min_order_qty=None, daily_limit=5).status_code == 422
    for bad in (0, 1, 100):
        assert _put(client, shop, min_order_qty=bad).status_code == 422
    db.expire_all()
    assert (shop.bread.min_order_qty, shop.bread.daily_limit) == (12, None)


def test_sizes_that_add_up_to_less_than_the_minimum_are_refused(client, db, flag_on):  # noqa: F811
    shop = Shop(db)
    sizes = [
        ProductVariant(product_id=shop.bread.id, name=name, position=n)
        for n, name in enumerate(("קטן", "גדול"))
    ]
    db.add_all(sizes)
    _rule(db, shop.bread, 6)

    def limits(*values):
        return [
            {"id": str(v.id), "daily_limit": n}
            for v, n in zip(sizes, values, strict=True)
        ]

    low = _put(client, shop, variant_limits=limits(2, 3))
    assert low.status_code == 422
    assert low.json()["detail"]["params"] == {"least": 6, "limit": 5}
    # One size with no limit, or enough over the two, can be ordered.
    assert _put(client, shop, variant_limits=limits(2, None)).status_code == 200
    assert _put(client, shop, variant_limits=limits(3, 3)).status_code == 200


def test_the_product_form_checks_the_same_rule(client, db):
    shop = Shop(db)
    url = f"/producers/me/products/{shop.bread.id}"
    _rule(db, shop.bread, None, 6)
    res = client.put(url, json={"min_order_qty": 10}, headers=shop.headers)
    assert res.json()["detail"]["code"] == "product_min_not_in_steps"
    new = {"name": "עוגייה", "min_order_qty": 10, "order_qty_step": 6}
    made = client.post("/producers/me/products", json=new, headers=shop.headers)
    assert made.status_code == 422


def test_nobody_else_writes_it(client, db, flag_on):  # noqa: F811
    shop, other = Shop(db), Shop(db)
    for headers in (other.headers, auth_header(make_user(db)), {}):
        assert _put(client, shop, headers, min_order_qty=6).status_code in (
            401,
            403,
            404,
        )
    db.refresh(shop.bread)
    assert shop.bread.min_order_qty is None


def test_the_database_holds_the_rule_too(db):
    shop = Shop(db)
    with pytest.raises(IntegrityError):
        _rule(db, shop.bread, 10, 6)
    db.rollback()


@pytest.mark.parametrize(
    "minimum,step,least", [(None, None, 1), (None, 6, 6), (12, 6, 12)]
)
def test_the_least_one_order_takes(db, minimum, step, least):
    shop = Shop(db)
    _rule(db, shop.bread, minimum, step)
    assert product_daily_stock.smallest_order(shop.bread) == least


def test_an_ai_app_of_the_owner_reads_sets_and_clears_it(client, db):
    shop, token = _token(client, db)
    pid = str(shop.bread.id)
    rule = {"min_order_qty": 12, "order_qty_step": 6}
    saved = _ok(_confirm(client, token, "update_product", {"product_id": pid, **rule}))
    assert {k: saved["product"][k] for k in rule} == rule
    _error(
        _call(client, token, "update_product", {"product_id": pid, "min_order_qty": 10})
    )
    _ok(
        _confirm(
            client, token, "update_product", {"product_id": pid, "clear": list(rule)}
        )
    )
    listed = _ok(_call(client, token, "list_my_products", {}))["products"]
    row = next(p for p in listed if p["id"] == pid)
    assert not row.get("min_order_qty") and not row.get("order_qty_step")
