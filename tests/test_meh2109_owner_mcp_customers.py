"""refs MEH-2109: how many customers she has, and nothing about who they are.

Discrimination: count a declined order → the first case goes red; drop the
producer filter → the isolation case goes red; put a customer's name, phone or
note in the answer → the last case goes red.
"""

from datetime import datetime, time, timedelta

import pytest
from app.models.product_order_notes import ProducerCustomerNote
from app.config import settings
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now
from _test_meh3263_order_route__common import Shop, stored_order
from test_meh2109_owner_mcp_product_setup import setup  # noqa: F401
from test_owner_mcp_orders import _error, _ok, flag_on  # noqa: F401

TOOL = "get_customer_numbers"
WORDS = ("names", "dashboard_url")


@pytest.fixture
def s(setup):  # noqa: F811
    return setup


def _order(s, phone, days, status="handed", producer=None, **over):
    shop = producer or s.shop
    return stored_order(
        s.db,
        shop,
        status,
        customer_phone=phone,
        created_at=utc_now() - timedelta(days=days),
        **over,
    )


def test_every_group_is_counted_once_per_phone(s):
    _order(s, "972520000001", 200)
    _order(s, "972520000001", 100)  # quiet: two orders, long ago
    _order(s, "972520000002", 90)
    _order(s, "972520000002", 3)  # came back
    _order(s, "972520000003", 5)  # new
    _order(s, "972520000006", 9)
    _order(s, "972520000006", 4)  # new too, with two orders
    _order(s, "972520000004", 80)  # one old order: not «quiet»
    _order(s, "972520000005", 1, "declined")  # never a customer
    _order(s, "", 1)  # deleted her account
    out = _ok(s.call(TOOL, {}))
    assert {k: v for k, v in out.items() if k not in WORDS} == {
        "customers": 5,
        "ordered_more_than_once": 3,
        "ordered_last_30_days": 3,
        "first_order_last_30_days": 2,
        "came_back_last_30_days": 1,
        "quiet_customers": 1,
        "quiet_days": 60,
    }
    assert _ok(s.call(TOOL, {"quiet_days": 180}))["quiet_customers"] == 0


def test_no_orders_and_another_business(s):
    other = Shop(s.db)
    _order(s, "972520000001", 5, producer=other)
    assert _ok(s.call(TOOL, {}))["customers"] == 0


@pytest.mark.parametrize("days", [31, 0, 365, "60", True, 60.5])
def test_quiet_days_out_of_range_are_refused(s, days):
    assert "quiet_days" in _error(s.call(TOOL, {"quiet_days": days}))


def test_nothing_about_anyone_is_in_the_answer(s):
    _order(s, "972529876543", 2, customer_name="דנה לוי", note="אלרגית לאגוזים")
    s.db.add(
        ProducerCustomerNote(
            producer_id=s.shop.producer.id, phone="972529876543", note="לקוחה טובה"
        )
    )
    s.db.commit()
    out = _ok(s.call(TOOL, {}))
    assert out["customers"] == 1
    assert all(isinstance(v, int) for k, v in out.items() if k not in WORDS)
    for told in ("דנה", "9876543", "אלרגית", "טובה"):
        assert told not in str(out)


def test_quiet_starts_on_the_israel_day(s):
    """60 calendar days ago is quiet whatever the hour; 59 is not."""
    start = datetime.combine(israel_today(), time(23, 50), ISRAEL_TZ)
    for phone, days in (("972520000001", 60), ("972520000002", 59)):
        for ago in (days, days + 30):
            stored_order(
                s.db,
                s.shop,
                "handed",
                customer_phone=phone,
                created_at=start - timedelta(days=ago),
            )
    assert _ok(s.call(TOOL, {}))["quiet_customers"] == 1


def test_refused_while_ordering_is_off(s, monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", False, raising=False)
    assert "not switched on" in _error(s.call(TOOL, {}))
