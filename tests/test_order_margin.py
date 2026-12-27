"""
Module:   test_order_margin
Purpose:  MEH-3962 — «נשאר לכם» on the owner's order: the goods total less
          what the lines cost the business, from the cost copied onto each
          line when the order was placed.
Touches:  product_order_items.unit_*_agorot (revision fd1da04f4c60).
Cells:    the copy at ordering · a later edit of the product leaves the
          order alone · the figure on the business view only · no figure when
          a line has no cost, is a size, is weighed, the price is not final,
          or the order was refused · the final total wins over the estimate ·
          the CHECK holds without the schema.
"""

from types import SimpleNamespace as NS

import pytest
from hypothesis import given
from hypothesis import strategies as st
from sqlalchemy.exc import IntegrityError

from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import Shop, send, stored_order
from app.models.product_orders import ProductOrderItem
from app.services.product_order_margin import line_cost, order_margin
from app.services.product_order_views import buyer_view

flag_on = route.flag_on
sent = route.sent

ORDERS = "/producers/me/product-orders"


def _line(**over):
    fields = {
        "qty": 2,
        "unit_price_agorot": 2800,
        "price_unit": "unit",
        "price_is_estimate": False,
        "unit_materials_agorot": 1200,
        "unit_labour_agorot": 800,
    }
    fields.update(over)
    return NS(**fields)


def _order(*lines, **over):
    fields = {
        "status": "confirmed",
        "items": list(lines) or [_line()],
        "estimated_total_agorot": 5600,
        "final_total_agorot": None,
    }
    fields.update(over)
    return NS(**fields)


# --- the figure (no database) -------------------------------------------------


def test_left_is_the_goods_less_materials_and_work():
    assert order_margin(_order()) == {
        "materials_agorot": 2400,
        "labour_agorot": 1600,
        "left_agorot": 1600,
    }


def test_one_part_of_the_cost_is_enough():
    margin = order_margin(_order(_line(unit_labour_agorot=None)))
    assert margin == {"materials_agorot": 2400, "labour_agorot": 0, "left_agorot": 3200}


def test_a_loss_reads_as_a_negative_figure():
    margin = order_margin(_order(_line(unit_materials_agorot=4000)))
    assert margin is not None and margin["left_agorot"] == 5600 - 8000 - 1600


def test_the_final_total_wins_over_the_estimate():
    order = _order(_line(price_is_estimate=True), final_total_agorot=5000)
    margin = order_margin(order)
    assert margin is not None and margin["left_agorot"] == 5000 - 4000


def test_a_discount_in_the_final_total_is_exact():
    margin = order_margin(_order(final_total_agorot=5000))
    assert margin is not None and margin["left_agorot"] == 5000 - 4000


@given(
    qty=st.integers(min_value=1, max_value=99),
    price=st.integers(min_value=0, max_value=1_000_000),
    materials=st.one_of(st.none(), st.integers(min_value=0, max_value=1_000_000)),
    labour=st.integers(min_value=0, max_value=1_000_000),
)
def test_the_parts_always_add_up_to_the_goods(qty, price, materials, labour):
    line = _line(
        qty=qty,
        unit_price_agorot=price,
        unit_materials_agorot=materials,
        unit_labour_agorot=labour,
    )
    goods = price * qty
    margin = order_margin(_order(line, estimated_total_agorot=goods))
    assert margin is not None
    assert (
        margin["left_agorot"] + margin["materials_agorot"] + margin["labour_agorot"]
        == goods
    )
    assert margin["materials_agorot"] == (materials or 0) * qty
    assert margin["labour_agorot"] == labour * qty


@pytest.mark.parametrize(
    "order",
    [
        _order(_line(), _line(unit_materials_agorot=None, unit_labour_agorot=None)),
        _order(_line(price_unit="kg")),
        _order(_line(price_unit="100g")),
        _order(_line(price_is_estimate=True)),
        _order(status="declined"),
        _order(status="cancelled"),
        _order(status="expired"),
        _order(status="no_show"),
        _order(final_total_agorot=7000),
        _order(items=[]),
    ],
    ids=[
        "a line without cost",
        "weighed by the kilo",
        "weighed by 100 g",
        "price not final",
        "declined",
        "cancelled",
        "expired",
        "not collected",
        "a total raised above the lines",
        "a custom request",
    ],
)
def test_no_figure_when_it_would_be_a_guess(order):
    assert order_margin(order) is None


def test_a_size_line_copies_its_own_cost_and_never_the_products():
    product = NS(cost_materials_agorot=1200, cost_labour_agorot=800)
    assert line_cost(product, NS(id="v", cost_agorot=3000)) == {
        "unit_materials_agorot": 3000,
        "unit_labour_agorot": None,
    }
    assert line_cost(product, NS(id="v", cost_agorot=None)) == {
        "unit_materials_agorot": None,
        "unit_labour_agorot": None,
    }
    assert line_cost(product, None) == {
        "unit_materials_agorot": 1200,
        "unit_labour_agorot": 800,
    }


# --- through the routes -------------------------------------------------------


def test_the_cost_is_copied_at_ordering_and_kept(client, db, flag_on, sent):
    shop = Shop(db)
    shop.bread.cost_materials_agorot = 1000
    shop.bread.cost_labour_agorot = 500
    db.commit()
    res = send(client, shop, sent)  # 2 × חלה at 28 ₪
    assert res.status_code == 201, res.text
    order_id = res.json()["id"]
    line = db.query(ProductOrderItem).filter_by(order_id=order_id).one()
    assert (line.unit_materials_agorot, line.unit_labour_agorot) == (1000, 500)

    # The owner raises the cost tomorrow: this order still says what it was.
    shop.bread.cost_materials_agorot = 2000
    db.commit()
    mine = client.get(ORDERS, headers=shop.headers).json()["orders"]
    margin = next(o for o in mine if o["id"] == order_id)["margin"]
    assert margin == {
        "materials_agorot": 2000,
        "labour_agorot": 1000,
        "left_agorot": 2600,
    }


def test_a_product_without_cost_gives_no_figure(client, db, flag_on, sent):
    shop = Shop(db)
    res = send(client, shop, sent)
    assert res.status_code == 201, res.text
    mine = client.get(ORDERS, headers=shop.headers).json()["orders"]
    assert next(o for o in mine if o["id"] == res.json()["id"])["margin"] is None


def test_order_staff_never_see_the_figure(client, db, flag_on, sent):
    from datetime import timedelta

    from app.models.producer_staff import ProducerStaff
    from app.utils.clock import utc_now
    from tests.conftest import auth_header, make_user

    shop = Shop(db)
    shop.bread.cost_materials_agorot = 1000
    db.commit()
    res = send(client, shop, sent)
    assert res.status_code == 201, res.text
    person = make_user(db, email="staff-margin@example.com", name="נועה כהן")
    db.add(
        ProducerStaff(
            producer_id=shop.producer.id,
            user_id=person.id,
            invited_email=person.email,
            expires_at=utc_now() + timedelta(days=7),
            status="active",
        )
    )
    db.commit()
    owner = client.get(ORDERS, headers=shop.headers).json()["orders"]
    staff = client.get(ORDERS, headers=auth_header(person)).json()["orders"]
    assert owner[0]["margin"] is not None
    assert staff and staff[0]["margin"] is None


def test_the_buyer_never_sees_the_figure(db):
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed")
    db.add(
        ProductOrderItem(
            order_id=order.id,
            name="חלה",
            unit_price_agorot=2800,
            qty=2,
            unit_materials_agorot=1000,
            unit_labour_agorot=500,
        )
    )
    db.commit()
    view = buyer_view(db, order)
    assert "margin" not in view
    assert view["items"]
    for line in view["items"]:
        assert not [
            key
            for key in line
            if key.startswith(("unit_materials", "unit_labour", "cost_"))
        ]


@pytest.mark.parametrize("column", ["unit_materials_agorot", "unit_labour_agorot"])
@pytest.mark.parametrize("value", [-1, 1_000_001])
def test_the_database_refuses_a_line_cost_out_of_range(db, column, value):
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed")
    db.add(
        ProductOrderItem(
            order_id=order.id,
            name="חלה",
            unit_price_agorot=2800,
            qty=1,
            **{column: value},
        )
    )
    with pytest.raises(IntegrityError, match=f"product_order_items_{column}_check"):
        db.commit()
    db.rollback()


def test_a_payment_reply_hides_the_figure_from_staff(client, db, flag_on, sent):
    # The payments routes answer with the order too: the owner sees the
    # figure there, order staff do not (Fable on E2: _done needs the access).
    from datetime import timedelta

    from app.models.producer_staff import ProducerStaff
    from app.utils.clock import israel_today, utc_now
    from tests.conftest import auth_header, make_user

    shop = Shop(db)
    shop.bread.cost_materials_agorot = 1000
    db.commit()
    res = send(client, shop, sent)
    assert res.status_code == 201, res.text
    order_id = res.json()["id"]
    from app.models.product_orders import ProductOrder

    db.query(ProductOrder).filter_by(id=order_id).one().status = "confirmed"
    person = make_user(db, email="staff-pay@example.com", name="נועה כהן")
    db.add(
        ProducerStaff(
            producer_id=shop.producer.id,
            user_id=person.id,
            invited_email=person.email,
            expires_at=utc_now() + timedelta(days=7),
            status="active",
        )
    )
    db.commit()
    body = {
        "amount_agorot": 1000,
        "method": "cash",
        "paid_on": israel_today().isoformat(),
    }
    mine = client.post(f"{ORDERS}/{order_id}/payments", json=body, headers=shop.headers)
    theirs = client.post(
        f"{ORDERS}/{order_id}/payments", json=body, headers=auth_header(person)
    )
    assert mine.status_code == 200, mine.text
    assert theirs.status_code == 200, theirs.text
    assert mine.json()["margin"] is not None
    assert theirs.json()["margin"] is None
