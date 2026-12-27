"""MEH-4875 — «אם משהו נגמר»: the buyer's choice in advance.

NULL is the default (take it off). «replace» / «ask» are kept on an order of
two products or more, shown to the business only, and «לסמן שנגמר» leaves
such an order to its card.
"""

from datetime import UTC, datetime

import pytest

from app.models.product_orders import ProductOrder
from app.models.product_order_repeats import ProductOrderRepeat
from app.schemas.product_order_buy import OrderCreateIn
from app.services import mcp_owner_orders
from app.services import product_order_outbox as outbox
from app.services import product_order_repeat as rep
from app.services.product_order_runs_out import runs_out_choice
from app.services.product_order_views import business_view, buyer_view
from tests import test_meh3263_order_route as route
from tests import test_meh4296_sold_out_day as sold
from tests._test_meh3263_order_route__common import Shop, send
from tests.conftest import auth_header, make_user

flag_on = route.flag_on
sent = route.sent


def _two(shop) -> list[dict]:
    return [
        {"product_id": str(shop.bread.id), "qty": 2},
        {"product_id": str(shop.cheese.id), "qty": 1},
    ]


def _placed(client, db, shop, sent, **over) -> ProductOrder:
    res = send(client, shop, sent, **over)
    assert res.status_code == 201, res.text
    assert "runs_out" not in res.json()  # hers to have said, not shown back
    return db.get(ProductOrder, res.json()["id"])


@pytest.mark.parametrize(
    ("asked", "kept"),
    [(None, None), ("remove", None), ("replace", "replace"), ("ask", "ask")],
)
def test_the_choice_is_kept_when_it_is_not_the_default(
    client, db, flag_on, sent, asked, kept
):
    shop = Shop(db)
    over = {} if asked is None else {"runs_out": asked}
    order = _placed(client, db, shop, sent, items=_two(shop), **over)
    assert order.runs_out == kept
    assert business_view(db, order)["runs_out"] == kept
    assert "runs_out" not in buyer_view(db, order)


def test_an_order_of_one_product_keeps_no_choice(client, db, flag_on, sent):
    order = _placed(client, db, Shop(db), sent, runs_out="ask")
    assert order.runs_out is None


def test_an_order_the_business_typed_keeps_no_choice(db):
    shop = Shop(db)
    body = OrderCreateIn.model_construct(items=[], runs_out="ask")
    assert runs_out_choice(body, shop.owner) is None


def test_an_unknown_choice_is_refused(client, db, flag_on, sent):
    shop = Shop(db)
    assert send(client, shop, sent, items=_two(shop), runs_out="x").status_code == 422


@pytest.mark.parametrize(
    ("choice", "line"),
    [
        ("replace", "אם משהו נגמר: להחליף במשהו דומה"),
        ("ask", "אם משהו נגמר: לדבר קודם עם הלקוח"),
        (None, None),
    ],
)
def test_the_new_order_email_says_it(db, choice, line):
    shop = Shop(db)
    order = sold._order(
        db, shop, "pending", [sold._line(shop.bread, 2800)], runs_out=choice
    )
    _t, _s, body = outbox._business_text("new_order", order, datetime.now(UTC))
    assert (line in body) if line else ("נגמר" not in body)


@pytest.mark.parametrize("choice", ["replace", "ask"])
def test_sold_out_waits_for_a_word_with_the_buyer(client, db, flag_on, choice):
    shop = Shop(db)
    cake = sold._cake(db, shop)
    lines = lambda: [sold._line(shop.bread, 2800), sold._line(cake, 9000)]  # noqa: E731
    asked = sold._order(db, shop, "confirmed", lines(), runs_out=choice)
    plain = sold._order(db, shop, "confirmed", lines())
    res = sold._post(client, shop.headers, shop.bread, sold._day(asked))
    body = res.json()
    assert [o["id"] for o in body["changed"]] == [str(plain.id)]
    assert (body["closed"], body["skipped"]) == ([], 0)
    assert [o["id"] for o in body["asked"]] == [str(asked.id)]
    left = sold._fresh(db, asked)
    assert len(left.items) == 2
    assert left.estimated_total_agorot == 11800

    # They spoke, and it comes off this one order.
    body = client.post(
        "/producers/me/product-orders/sold-out",
        json={
            "product_id": str(shop.bread.id),
            "day": str(sold._day(asked)),
            "order_id": str(asked.id),
        },
        headers=shop.headers,
    ).json()
    assert ([o["id"] for o in body["changed"]], body["asked"]) == ([str(asked.id)], [])
    left = sold._fresh(db, asked)
    assert [ln.product_id for ln in left.items] == [cake.id]
    assert left.estimated_total_agorot == 9000


def test_an_order_left_with_one_product_still_waits_for_a_word(client, db, flag_on):
    """Closing it is a bigger step than taking a line off."""
    shop = Shop(db)
    order = sold._order(
        db, shop, "confirmed", [sold._line(shop.bread, 2800)], runs_out="ask"
    )
    day = sold._day(order)
    body = sold._post(client, shop.headers, shop.bread, day).json()
    assert ([o["id"] for o in body["asked"]], body["closed"]) == ([str(order.id)], [])
    one = {"product_id": str(shop.bread.id), "day": str(day), "order_id": str(order.id)}
    url = "/producers/me/product-orders/sold-out"
    # Another business cannot reach it by its id.
    other = client.post(url, json=one, headers=Shop(db).headers)
    assert other.status_code == 404, other.text
    body = client.post(url, json=one, headers=shop.headers).json()
    assert [o["id"] for o in body["closed"]] == [str(order.id)]


def test_the_owners_ai_tools_say_it(db):
    shop = Shop(db)
    order = sold._order(
        db, shop, "pending", [sold._line(shop.bread, 2800)], runs_out="ask"
    )
    assert mcp_owner_orders._order_detail(order)["if_runs_out"] == "ask"


def test_each_week_of_a_repeat_carries_the_choice(client, db, flag_on, sent):
    shop = Shop(db)
    buyer = make_user(db, email="repeat4875@example.com")
    _placed(
        client,
        db,
        shop,
        sent,
        headers=auth_header(buyer),
        items=_two(shop),
        runs_out="ask",
        repeat_weekly=True,
    )
    repeat = db.query(ProductOrderRepeat).one()
    assert repeat.runs_out == "ask"
    assert rep._week_body(repeat, repeat.last_slot_start).runs_out == "ask"
