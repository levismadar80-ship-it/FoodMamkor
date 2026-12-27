"""refs MEH-2109: «מה להכין» and «סיכום החודש» through the owner's AI tools.

Discrimination: drop the producer filter → the isolation case goes red; send
the month's payment rows as they are → the customer's name appears and the
last case goes red; compute a figure in the tool instead of taking the
dashboard's → the comparison with the dashboard's own routes goes red.
"""

from datetime import datetime, timedelta

import pytest
from app.config import settings
from app.models.product_order_payments import ProductOrderPayment
from app.models.product_orders import ProductOrderItem
from app.services import product_daily_stock
from app.utils.clock import israel_today, utc_now
from _test_meh3263_order_route__common import Shop, stored_order
from test_meh2109_owner_mcp_product_setup import setup  # noqa: F401
from test_owner_mcp_orders import _error, _ok, flag_on  # noqa: F401

PREP, MONTH = "get_prep_list", "get_month_summary"


@pytest.fixture
def s(setup):  # noqa: F811
    return setup


def _order(s, status="confirmed", qty=2, price=2000, shop=None, **over):
    order = stored_order(
        s.db,
        shop or s.shop,
        status,
        estimated_total_agorot=qty * price,
        customer_name="דנה לוי",
        **over,
    )
    s.db.add(
        ProductOrderItem(
            order_id=order.id, name="לחם מחמצת", qty=qty, unit_price_agorot=price
        )
    )
    s.db.commit()
    return order


def _pay(s, order, amount, method, day=None):
    s.db.add(
        ProductOrderPayment(
            order_id=order.id,
            amount_agorot=amount,
            method=method,
            paid_on=day or israel_today(),
        )
    )
    s.db.commit()


def test_prep_adds_up_orders_and_keeps_waiting_apart(s):
    start = utc_now() + timedelta(days=1)
    for status, qty in (("confirmed", 2), ("ready", 3), ("pending", 4)):
        _order(s, status, qty, slot_start=start)
    _order(s, "cancelled", 50, slot_start=start)
    _order(s, "confirmed", 60, shop=Shop(s.db), slot_start=start)
    out = _ok(s.call(PREP, {}))
    assert out["today"] == israel_today().isoformat()
    (day,) = out["days"]
    (line,) = day["products"]
    assert (line["name"], line["confirmed"], line["waiting"]) == ("לחם מחמצת", 5, 4)
    assert day["group_buys"] == day["rescue_bags"] == []
    assert "דנה" not in str(out)


def test_prep_names_group_buys_and_rescue_bags(s, monkeypatch):
    start = utc_now().replace(microsecond=0)
    day = {
        "day": israel_today(),
        "lines": [],
        "group_buys": [
            {
                "title": "שמן מהבציר",
                "product_name": "שמן זית",
                "unit": "ליטר",
                "units": 30,
                "funded": True,
                "id": "internal",
            }
        ],
        "bags": [
            {
                "item_name": "מארז לחם",
                "qty_total": 5,
                "reserved": 3,
                "pickup_start": start,
                "pickup_end": start + timedelta(hours=1),
            }
        ],
    }
    monkeypatch.setattr(product_daily_stock, "prep_list", lambda *a: [day])
    (out,) = _ok(s.call(PREP, {}))["days"]
    (group,), (bag,) = out["group_buys"], out["rescue_bags"]
    assert (group["product_name"], group["units"]) == ("שמן זית", 30)
    assert "id" not in group
    assert (bag["name"], bag["bags"], bag["reserved"]) == ("מארז לחם", 5, 3)
    assert datetime.fromisoformat(bag["pickup_start"]) == start
    assert bag["pickup_end"] > bag["pickup_start"]


def test_prep_with_nothing_to_prepare(s):
    assert _ok(s.call(PREP, {}))["days"] == []


def test_cost_and_what_is_left_count_only_orders_with_a_cost(s):
    order = _order(s, "handed", 2, slot_start=utc_now())
    order.items[0].unit_materials_agorot = 500
    order.items[0].unit_labour_agorot = 300
    _order(s, "handed", 1, slot_start=utc_now())
    out = _ok(s.call(MONTH, {}))
    # 2 × (5 + 3) of the first order; the second has no cost.
    assert (out["cost"].split()[0], out["left"].split()[0]) == ("16", "24")
    assert out["orders_without_cost"] == 1


def test_month_is_the_dashboards_own_report_without_who_paid(s):
    from app.services.billing_summary import Month
    from app.services.product_order_month_report import month_report

    now = utc_now()
    first = _order(s, "handed", 2, slot_start=now)
    second = _order(s, "confirmed", 1, slot_start=now)
    _order(s, "cancelled", 9, slot_start=now)
    _order(s, "handed", 9, shop=Shop(s.db), slot_start=now)
    _pay(s, first, 1500, "bit")
    _pay(s, first, 2500, "bit")
    _pay(s, second, 1000, "cash")
    out = _ok(s.call(MONTH, {}))
    report = month_report(s.db, s.shop.producer.id, Month.current())
    assert out["month"] == Month.current().label()
    assert (out["orders"], report["orders"]) == (2, 2)
    assert report["total_agorot"] == 6000 and out["total"].startswith("60 ")
    assert report["received_agorot"] == 5000 and out["received"].startswith("50 ")
    assert [
        (r["method"], r["payments"], r["total"].split()[0])
        for r in out["received_by_method"]
    ] == [("bit", 2, "40"), ("cash", 1, "10")]
    assert out["top_products"][0]["qty"] == 3
    # No product has a cost: said, not guessed.
    assert out.get("cost") is None and out.get("left") is None
    assert out["orders_without_cost"] == 2
    assert "דנה" not in str(out)


def test_an_empty_month_and_another_month(s):
    order = _order(s, "handed", slot_start=utc_now())
    _pay(s, order, 4000, "cash")
    out = _ok(s.call(MONTH, {"month": "2026-01"}))
    assert (out["month"], out["orders"]) == ("2026-01", 0)
    assert out["received_by_method"] == out["top_products"] == []


@pytest.mark.parametrize("month", ["2026-13", "2026", "12-2026", ""])
def test_a_month_that_is_not_one_is_refused(s, month):
    assert "YYYY-MM" in _error(s.call(MONTH, {"month": month}))


@pytest.mark.parametrize("tool", [PREP, MONTH])
def test_refused_while_ordering_is_off(s, monkeypatch, tool):
    monkeypatch.setattr(settings, "product_orders_enabled", False, raising=False)
    assert "not switched on" in _error(s.call(tool, {}))
