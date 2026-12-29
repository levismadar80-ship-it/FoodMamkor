"""Refs MEH-4896 (27/12/2026): the owner's AI app sets and removes the discount
of a product, under the dashboard's rules. Behaviour through /mcp/owner.
"""

from datetime import timedelta

import pytest
from app.models import Product, ProductVariant
from app.utils.clock import israel_today, utc_now
from _test_meh3263_order_route__common import Shop
from test_owner_mcp_oauth import _call, _connect
from test_owner_mcp_orders import _error, _ok

SET = "set_product_discount"
REMOVE = "remove_product_discount"


@pytest.fixture
def owner(client, db):
    """A business whose challah has cost 30 for longer than 30 days."""
    shop = Shop(db)
    bread = shop.bread
    bread.price_min, bread.price_max, bread.price_unit = 30, None, "unit"
    db.commit()
    bread.price_changed_at = utc_now() - timedelta(days=60)
    db.commit()
    _, tokens = _connect(client, shop.owner)
    return shop, tokens["access_token"]


def _day(ahead):
    return (israel_today() + timedelta(days=ahead)).isoformat()


def _sale(shop, **over):
    base = {"kind": "sale", "price_ils": 22, "last_day": _day(7)}
    return {"product_id": str(shop.bread.id), **base, **over}


def _deal(shop, **over):
    base = {"kind": "set", "units": 3, "price_ils": 75}
    return {"product_id": str(shop.bread.id), **base, **over}


def _steps(shop, *pairs):
    steps = [{"from_units": units, "percent": percent} for units, percent in pairs]
    return {
        "product_id": str(shop.bread.id),
        "kind": "quantity_percent",
        "steps": steps,
    }


def _do(client, token, tool, args):
    preview = _ok(_call(client, token, tool, args))
    assert preview["preview"] is True and preview["applied"] is False
    confirm = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    return preview, _ok(_call(client, token, tool, confirm))


def _saved(db, shop):
    db.expire_all()
    return db.get(Product, shop.bread.id)


def test_a_preview_shows_the_sale_and_saves_nothing(client, db, owner):
    shop, token = owner
    preview = _ok(_call(client, token, SET, _sale(shop)))
    assert preview["before"] == {"discount": None}
    assert preview["after"]["discount"] == {
        "kind": "sale",
        "price_ils": "22",
        "regular_price_ils": "30",
        "percent": None,
        "last_day": _day(7),
        "applies_now": True,
    }
    assert "30 days" in preview["note"]
    saved = _saved(db, shop)
    assert saved.sale_ends_at is None and saved.sale_price_agorot is None


def test_a_confirmed_sale_is_what_the_owner_sees_in_her_list(client, db, owner):
    shop, token = owner
    _, done = _do(client, token, SET, _sale(shop))
    assert done["applied"] is True
    assert _saved(db, shop).sale_price_agorot == 2200
    listed = _ok(_call(client, token, "list_my_products", {}))["products"]
    bread = next(p for p in listed if p["id"] == str(shop.bread.id))
    assert bread["discount"]["price_ils"] == "22"


@pytest.mark.parametrize(
    ("args", "shown"),
    [
        (_deal, {"kind": "set", "units": 3, "price_ils": "75", "applies_now": True}),
        (
            lambda shop: _steps(shop, (5, 10), (10, 15)),
            {
                "kind": "quantity_percent",
                "steps": [
                    {"from_units": 5, "percent": 10},
                    {"from_units": 10, "percent": 15},
                ],
                "applies_now": True,
            },
        ),
    ],
)
def test_quantity_prices_are_set_and_taken_off(client, db, owner, args, shown):
    shop, token = owner
    preview, done = _do(client, token, SET, args(shop))
    assert preview["after"]["discount"] == shown == done["product"]["discount"]
    off, _ = _do(client, token, REMOVE, {"product_id": str(shop.bread.id)})
    assert off["before"]["discount"] == shown
    assert off["after"] == {"discount": None}
    saved = _saved(db, shop)
    assert saved.multi_buy_qty is None and saved.qty_discounts is None


def test_removing_a_sale_ends_it_now(client, db, owner):
    shop, token = owner
    _do(client, token, SET, _sale(shop))
    _do(client, token, REMOVE, {"product_id": str(shop.bread.id)})
    assert _saved(db, shop).sale_ends_at <= utc_now()
    # A new one waits 30 days, as in the dashboard.
    assert "30 יום" in _error(_call(client, token, SET, _sale(shop)))


def test_one_discount_at_a_time(client, db, owner):
    shop, token = owner
    _do(client, token, SET, _deal(shop))
    assert REMOVE in _error(_call(client, token, SET, _sale(shop)))
    _do(client, token, SET, _deal(shop, units=4, price_ils=90))
    assert _saved(db, shop).multi_buy_qty == 4


@pytest.mark.parametrize(
    "over",
    [
        {"price_ils": 30},  # not below the regular price
        {"last_day": _day(31)},
        {"last_day": _day(-1)},
        {"last_day": "soon"},
        {"percent": 10},  # a price and a percent
        {"units": 3},  # an argument of another kind
        {"kind": "gift"},
    ],
)
def test_a_sale_the_rules_refuse_fails_at_the_preview(client, db, owner, over):
    shop, token = owner
    _error(_call(client, token, SET, _sale(shop, **over)))
    assert _saved(db, shop).sale_ends_at is None


def test_the_last_day_the_tool_promises_is_accepted(client, db, owner):
    shop, token = owner
    _do(client, token, SET, _sale(shop, last_day=_day(29)))
    assert _saved(db, shop).sale_ends_at is not None


def test_a_percent_sale_on_options_names_no_one_price(client, db, owner):
    shop, token = owner
    changed = utc_now() - timedelta(days=60)
    for name, price in (("קטן", 3000), ("גדול", 6000)):
        db.add(ProductVariant(product_id=shop.bread.id, name=name, price_agorot=price))
    db.commit()
    bread = _saved(db, shop)
    bread.price_changed_at = changed
    for option in bread.variants:
        option.price_changed_at = changed
    db.commit()
    args = {"product_id": str(shop.bread.id), "kind": "sale", "percent": 20}
    preview = _ok(_call(client, token, SET, {**args, "last_day": _day(7)}))
    shown = preview["after"]["discount"]
    assert shown["percent"] == 20
    assert shown["price_ils"] is None and shown["regular_price_ils"] is None


def test_a_set_that_saves_nothing_and_falling_steps_are_refused(client, db, owner):
    shop, token = owner
    _error(_call(client, token, SET, _deal(shop, price_ils=90)))
    _error(_call(client, token, SET, _steps(shop, (5, 15), (10, 10))))
    saved = _saved(db, shop)
    assert saved.multi_buy_qty is None and saved.qty_discounts is None


def test_a_yes_to_an_old_price_does_not_open_a_sale(client, db, owner):
    shop, token = owner
    args = _sale(shop)
    preview = _ok(_call(client, token, SET, args))
    bread = _saved(db, shop)
    bread.price_min = 40
    db.commit()
    confirm = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    assert "preview" in _error(_call(client, token, SET, confirm))
    assert _saved(db, shop).sale_ends_at is None


def test_a_token_is_good_for_its_own_numbers_only(client, db, owner):
    shop, token = owner
    preview = _ok(_call(client, token, SET, _sale(shop)))
    confirm = {"confirm": True, "confirm_token": preview["confirm_token"]}
    _error(_call(client, token, SET, {**_sale(shop, price_ils=10), **confirm}))
    assert _saved(db, shop).sale_ends_at is None


def test_another_business_product_is_not_found(client, db, owner):
    shop, token = owner
    other = str(Shop(db).bread.id)
    for tool, args in ((SET, _sale(shop)), (REMOVE, {})):
        text = _error(_call(client, token, tool, {**args, "product_id": other}))
        assert "No product with that id" in text


def test_nothing_to_remove_is_said(client, db, owner):
    shop, token = owner
    text = _error(_call(client, token, REMOVE, {"product_id": str(shop.bread.id)}))
    assert "no discount" in text


def test_a_price_change_says_that_it_ends_the_sale(client, db, owner):
    shop, token = owner
    _do(client, token, SET, _sale(shop))
    change = {"product_id": str(shop.bread.id)}
    preview = _ok(
        _call(client, token, "update_product", {**change, "price_min_ils": 35})
    )
    assert "ends the sale" in preview["note"]
    preview = _ok(
        _call(client, token, "update_product", {**change, "name": "חלה קלועה"})
    )
    assert "note" not in preview
