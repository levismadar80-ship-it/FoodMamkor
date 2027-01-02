"""MEH-4821: a connected AI app names the sum the site names.

Both apps (the customer's and the business's) said the price of the products as
`total`, so an order with a delivery fee looked cheaper than what was paid.
"""

import pytest

from _test_meh3263_order_route__common import stored_order
from app.services import mcp_customer_orders, mcp_owner_orders
from app.services.mcp_output_docs import OUTPUT_DOCS
from app.services.product_order_payments import to_pay_agorot
from test_meh3263_order_route import Shop
from test_owner_mcp_oauth import _call
import test_owner_mcp_orders as owner_orders
from test_owner_mcp_orders import _error, _ok, _shop_and_token

flag_on = owner_orders.flag_on

FEE = 1500


def _both(db, order):
    """The order as the business's app and as the customer's app say it."""
    return (
        mcp_owner_orders._order_detail(order),
        mcp_customer_orders._order_out(db, order),
    )


@pytest.mark.parametrize("final", [None, 0, 7000])
@pytest.mark.parametrize("fee", [0, FEE])
def test_total_is_what_she_pays_and_goods_are_beside_it(db, final, fee):
    order = stored_order(
        db,
        Shop(db),
        fulfilment="delivery" if fee else "pickup",
        estimated_total_agorot=5600,
        final_total_agorot=final,
        delivery_fee_agorot=fee,
    )
    goods = 5600 if final is None else final
    listed = mcp_owner_orders._order_summary(order)
    for said in (*_both(db, order), listed):
        assert said["total_agorot"] == to_pay_agorot(order) == goods + fee
        assert said["goods_agorot"] == goods
        assert said["delivery_fee_agorot"] == fee
        assert said["total"] == mcp_owner_orders._shekels(goods + fee)


@pytest.mark.parametrize("offered", [None, 0, 6000])
def test_an_offer_includes_the_fee_and_stays_empty_when_only_time_moves(db, offered):
    order = stored_order(
        db,
        Shop(db),
        "change_proposed",
        fulfilment="delivery",
        delivery_fee_agorot=FEE,
        proposed_total_agorot=offered,
    )
    want = None if offered is None else offered + FEE
    for said in _both(db, order):
        assert said["proposal"]["total_agorot"] == want
        assert said["proposal"]["total"] == mcp_owner_orders._shekels(want)


def test_the_app_is_told_which_sum_is_which():
    """An app that sends `total` back as the final price would add the fee twice."""
    tools = {t["name"]: t for t in mcp_owner_orders.ORDER_TOOLS}
    for name, field in (
        ("confirm_order", "final_total_agorot"),
        ("propose_order_change", "total_agorot"),
    ):
        told = tools[name]["inputSchema"]["properties"][field]["description"]
        assert "products only, before delivery" in told
    for name in ("get_order", "get_my_order"):
        assert "delivery fee included" in OUTPUT_DOCS[name]["total"]


def test_the_preview_of_a_new_price_says_what_the_customer_will_pay(
    client, db, flag_on
):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, fulfilment="delivery", delivery_fee_agorot=FEE)
    args = {"order_id": str(order.id), "total_agorot": 6000, "note": "המחיר עלה"}
    shown = _ok(_call(client, token, "propose_order_change", args))
    assert shown["will_apply"]["total_agorot"] == 6000
    assert shown["customer_pays_agorot"] == 6000 + FEE
    done = _ok(
        _call(
            client,
            token,
            "propose_order_change",
            {**args, "confirm": True, "confirm_token": shown["confirm_token"]},
        )
    )
    assert done["order"]["proposal"]["total_agorot"] == shown["customer_pays_agorot"]
    plain = stored_order(db, shop, idempotency_key="0" * 32)
    shown = _ok(_call(client, token, "confirm_order", {"order_id": str(plain.id)}))
    assert "customer_pays" not in shown


def test_a_price_the_confirmation_would_refuse_is_refused_at_the_preview(
    client, db, flag_on
):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)  # a fixed price, so none may be set
    args = {"order_id": str(order.id), "final_total_agorot": 5000}
    assert _error(_call(client, token, "confirm_order", args))
    db.refresh(order)
    assert order.final_total_agorot is None
