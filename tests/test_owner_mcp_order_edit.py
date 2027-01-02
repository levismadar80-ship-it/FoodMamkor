"""Owner MCP `edit_order_items` (services/mcp_owner_order_edit.py, 26/12/2026).

An AI app the owner connected changes the products of a confirmed order.
Cells: the preview shows the real result and writes nothing; the token applies
exactly it; a line not named stays; qty 0 takes a line off; a pending order,
another business's order, a read-only call and a stale token are refused; the
customer gets no message and the answer says so.
"""

import uuid

import pytest

from app.models.catalog import ProductVariant
from app.models.product_orders import ProductOrder, ProductOrderEvent, ProductOrderNotification
from tests._test_order_messages__common import order_messages_on  # noqa: F401 — fixture
from _test_meh3263_order_route__common import Shop
from test_order_edit_lines import BREAD, CAKE, _cake, _line, _order
from test_owner_mcp_orders import _error, _ok, _shop_and_token, flag_on  # noqa: F401 — fixture
from test_owner_mcp_oauth import _call

TOOL = "edit_order_items"


def _two_lines(db, shop, status="confirmed"):
    cake = _cake(db, shop)
    return _order(db, shop, status, [_line(shop.bread, BREAD, 2), _line(cake, CAKE)])


def _held(db, order):
    db.expire_all()
    row = db.get(ProductOrder, order.id)
    return {line.name: line.qty for line in row.items}, row.estimated_total_agorot


def _line_id(client, token, order, name):
    detail = _ok(_call(client, token, "get_order", {"order_id": str(order.id)}))
    return next(i["line_id"] for i in detail["items"] if i["name"] == name)


def _confirm(args, preview):
    return {**args, "confirm": True, "confirm_token": preview["confirm_token"]}


def test_the_preview_shows_the_result_and_the_token_applies_it(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    order = _two_lines(db, shop)
    bread = str(shop.bread.name)
    before = _held(db, order)
    args = {
        "order_id": str(order.id),
        "change_lines": [{"line_id": _line_id(client, token, order, bread), "qty": 3}],
        "add_free_lines": [{"name": "קופסת מתנה", "qty": 1, "unit_price_agorot": 1500}],
    }
    preview = _ok(_call(client, token, TOOL, args))
    total = BREAD * 3 + CAKE + 1500
    assert preview["applied"] is False
    assert preview["order_after"]["total_agorot"] == total
    assert preview["order"]["total_agorot"] == before[1]
    assert _held(db, order) == before
    assert db.query(ProductOrderEvent).filter_by(order_id=order.id).count() == 0

    done = _ok(_call(client, token, TOOL, _confirm(args, preview)))
    assert done["applied"] is True
    assert "does not message the customer" in done["next_step"]
    held, now = _held(db, order)
    assert held == {bread: 3, "עוגת גבינה": 1, "קופסת מתנה": 1}
    assert now == total
    assert db.query(ProductOrderEvent).filter_by(order_id=order.id).count() == 1
    assert db.query(ProductOrderNotification).filter_by(order_id=order.id).count() == 0


def test_qty_zero_takes_a_line_off_and_the_rest_stay(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    order = _two_lines(db, shop)
    args = {
        "order_id": str(order.id),
        "change_lines": [{"line_id": _line_id(client, token, order, "עוגת גבינה"), "qty": 0}],
    }
    preview = _ok(_call(client, token, TOOL, args))
    _ok(_call(client, token, TOOL, _confirm(args, preview)))
    assert _held(db, order) == ({str(shop.bread.name): 2}, BREAD * 2)


def test_a_used_token_does_not_apply_twice(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    order = _two_lines(db, shop)
    args = {
        "order_id": str(order.id),
        "add_free_lines": [{"name": "קופסת מתנה", "qty": 1, "unit_price_agorot": 0}],
    }
    preview = _ok(_call(client, token, TOOL, args))
    _ok(_call(client, token, TOOL, _confirm(args, preview)))
    after = _held(db, order)
    assert "current preview" in _error(_call(client, token, TOOL, _confirm(args, preview)))
    assert _held(db, order) == after


def test_what_the_dashboard_refuses_the_preview_refuses(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    pending = _two_lines(db, shop, "pending")
    free = [{"name": "קופסת מתנה", "qty": 1, "unit_price_agorot": 1500}]
    before = _held(db, pending)
    said = _error(
        _call(client, token, TOOL, {"order_id": str(pending.id), "add_free_lines": free})
    )
    assert "אי אפשר לשנות" in said
    assert _held(db, pending) == before

    open_order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD, 2)])
    mine = {"order_id": str(open_order.id)}
    only = _line_id(client, token, open_order, str(shop.bread.name))
    empty = {**mine, "change_lines": [{"line_id": only, "qty": 0}]}
    assert "לפחות מוצר אחד" in _error(_call(client, token, TOOL, empty))
    gone = {**mine, "change_lines": [{"line_id": str(uuid.uuid4()), "qty": 1}]}
    assert "השתנתה בינתיים" in _error(_call(client, token, TOOL, gone))
    twice = {**mine, "change_lines": [{"line_id": only, "qty": 1}, {"line_id": only, "qty": 4}]}
    assert "same line twice" in _error(_call(client, token, TOOL, twice))
    assert "at least one" in _error(_call(client, token, TOOL, mine))


def test_another_business_cannot_be_reached(client, db, flag_on):  # noqa: F811
    _, token = _shop_and_token(client, db)
    theirs = _two_lines(db, Shop(db))
    args = {
        "order_id": str(theirs.id),
        "add_free_lines": [{"name": "קופסת מתנה", "qty": 1, "unit_price_agorot": 1500}],
    }
    assert "No order" in _error(_call(client, token, TOOL, args))


def test_a_size_is_added_by_the_id_the_product_list_gives(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD, 2)])
    cake = _cake(db, shop)
    db.add(ProductVariant(product_id=cake.id, name="גדולה", price_agorot=12000))
    db.commit()
    listed = _ok(_call(client, token, "list_my_products"))["products"]
    size = next(p for p in listed if p["id"] == str(cake.id))["sizes"][0]
    assert (size["name"], size["price_agorot"]) == ("גדולה", 12000)
    added = {"product_id": str(cake.id), "variant_id": size["variant_id"], "qty": 1}
    args = {"order_id": str(order.id), "add_products": [added]}
    preview = _ok(_call(client, token, TOOL, args))
    assert preview["order_after"]["total_agorot"] == BREAD * 2 + 12000
    _ok(_call(client, token, TOOL, _confirm(args, preview)))
    assert _held(db, order)[0] == {str(shop.bread.name): 2, "עוגת גבינה": 1}


@pytest.mark.parametrize(("source", "told"), [("site", True), ("owner", False)])
def test_once_it_is_on_the_answer_says_who_tells_the_customer(  # noqa: PLR0913
    client, db, flag_on, order_messages_on, source, told  # noqa: F811
):
    """MEH-4467: the site messages the customer of its own order; an order the
    business added itself is hers to tell about."""
    shop, token = _shop_and_token(client, db)
    order = _two_lines(db, shop)
    order.source = source
    db.commit()
    args = {
        "order_id": str(order.id),
        "add_free_lines": [{"name": "קופסת מתנה", "unit_price_agorot": 500, "qty": 1}],
    }
    preview = _ok(_call(client, token, TOOL, args))
    done = _ok(_call(client, token, TOOL, _confirm(args, preview)))
    assert ("next_step" in done) is not told
    owed = db.query(ProductOrderNotification).filter_by(order_id=order.id)
    assert [row.kind for row in owed] == ["edited"] * told
