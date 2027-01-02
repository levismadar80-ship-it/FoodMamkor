"""MEH-4821: what an AI app tells the owner is what her own screen says.

Each case sends real orders, then asks the tool and the screen's endpoint and
compares the sums, counts and names. A hand-written number sits next to the
comparison, so that two places wrong together do not pass.
"""

# ruff: noqa: F811 — fixtures are imported and then named as arguments
from datetime import datetime, timedelta

from app.models.analytics import ProducerPageView, ProducerWhatsAppClick
from app.models.models import Favorite
from app.utils.clock import ISRAEL_TZ, utc_now

from _test_meh3263_order_route__common import Shop, stored_order
from test_meh2109_customer_details_switch import _switch, s  # noqa: F401
from test_meh2109_owner_mcp_product_setup import setup  # noqa: F401
from test_meh4296_sold_out_day import BREAD, _cake, _day, _line, _order
from test_meh4462_prep_other_tools import _bags, _group, _location
from test_owner_mcp_orders import _ok, flag_on  # noqa: F401
from tests.conftest import make_user
from tests.test_every_group_message import Group

MINE = "/producers/me"
ORDERS = f"{MINE}/product-orders"


def _screen(s, path):
    answer = s.client.get(path, headers=s.shop.headers)
    assert answer.status_code == 200, answer.text
    return answer.json()


def _agorot(words):
    """«86.50 ₪» as 8650."""
    return (
        None if words is None else round(float(words.split()[0].replace(",", "")) * 100)
    )


def _slot():
    start = utc_now() + timedelta(days=2)
    return {"slot_start": start, "slot_end": start + timedelta(hours=1)}


def test_get_month_summary_says_the_months_screen(s):
    # Handed over now: a payment counts in the month it was paid, which is today.
    now = utc_now()
    slot = {"slot_start": now, "slot_end": now + timedelta(minutes=1)}
    bread = s.shop.bread
    cake = _cake(s.db, s.shop)
    two = _order(
        s.db,
        s.shop,
        "confirmed",
        [_line(bread, BREAD, 3), _line(cake, 9000)],
        delivery_fee_agorot=3000,
        **slot,
    )
    one = _order(s.db, s.shop, "handed", [_line(bread, BREAD, 2)], **slot)
    one.items[0].unit_materials_agorot = 500
    one.items[0].unit_labour_agorot = 300
    s.db.commit()
    _order(s.db, s.shop, "cancelled", [_line(cake, 9000, 5)], **slot)
    _order(s.db, s.shop, "declined", [_line(bread, BREAD, 7)], **slot)
    for order, amount, method in ((two, 5000, "bit"), (one, 5600, "cash")):
        paid = s.client.post(
            f"{ORDERS}/{order.id}/payments",
            json={"amount_agorot": amount, "method": method},
            headers=s.shop.headers,
        )
        assert paid.status_code == 200, paid.text
    month = slot["slot_start"].astimezone(ISRAEL_TZ).strftime("%Y-%m")

    screen = _screen(s, f"{ORDERS}/month?month={month}")
    told = _ok(s.call("get_month_summary", {"month": month}))

    assert (screen["orders"], screen["total_agorot"]) == (2, 5 * BREAD + 9000 + 3000)
    assert told["orders"] == screen["orders"]
    # Only the second order has a cost: 2 x (5 + 3), and what is left of it.
    assert (screen["cost_agorot"], screen["left_agorot"]) == (1600, 2 * BREAD - 1600)
    assert told["orders_without_cost"] == screen["without_cost"] == 1
    assert {row["source"]: row["orders"] for row in told["site_orders_by_source"]} == {
        source: n for source, n in screen["channels"].items() if n
    }
    for key in ("total", "received", "cost", "left"):
        assert _agorot(told[key]) == screen[f"{key}_agorot"], key
    assert {
        (row["method"], row["payments"], _agorot(row["total"]))
        for row in told["received_by_method"]
    } == {("bit", 1, 5000), ("cash", 1, 5600)}
    assert [
        (top["name"], top["qty"], _agorot(top["total"])) for top in told["top_products"]
    ] == [
        (top["name"], top["qty"], top["total_agorot"]) for top in screen["top_products"]
    ]


def _bought(s, phone, name, days, status="handed"):
    return stored_order(
        s.db,
        s.shop,
        status,
        customer_phone=phone,
        customer_name=name,
        created_at=utc_now() - timedelta(days=days),
    )


def test_get_customer_numbers_and_list_my_customers_say_the_screens_list(s):
    for days in (95, 80):
        _bought(s, "972520000001", "דנה", days)  # twice, not lately
    for days in (45, 3):
        _bought(s, "972520000002", "רון", days)  # came back
    _bought(s, "972520000003", "נועה", 5)
    _bought(s, "972520000004", "טל", 2, "cancelled")  # never a customer
    _bought(s, "972520000001", "דנה", 1, "declined")  # does not count again
    assert _switch(s, True).status_code == 204

    rows = _screen(s, f"{ORDERS}/customers")["customers"]
    numbers = _ok(s.call("get_customer_numbers", {}))
    named = _ok(s.call("list_my_customers", {}))["customers"]

    assert [(c["name"], c["orders"]) for c in named] == [
        (c["name"], c["order_count"]) for c in rows
    ]
    assert [(c["name"], c["orders"]) for c in named] == [
        ("רון", 2),
        ("נועה", 1),
        ("דנה", 2),
    ]
    assert numbers["customers"] == len(rows) == 3
    assert numbers["ordered_more_than_once"] == sum(c["order_count"] >= 2 for c in rows)
    assert (numbers["ordered_last_30_days"], numbers["quiet_customers"]) == (2, 1)
    assert [c["last_order_date"] for c in named] == [
        datetime.fromisoformat(c["last_order_at"])
        .astimezone(ISRAEL_TZ)
        .date()
        .isoformat()
        for c in rows
    ]
    quiet = _ok(s.call("list_my_customers", {"quiet_days": 60}))["customers"]
    assert [c["name"] for c in quiet] == ["דנה"]


def test_get_my_stats_says_the_numbers_of_the_insights_screen(s, db):
    mine, other = s.shop.producer.id, Shop(db).producer.id
    for ip, city, referrer, producer in (
        ("a", "חדרה", "search", mine),
        ("a", "חדרה", "search", mine),  # the same visitor, once
        ("b", "חיפה", None, mine),
        ("c", "חדרה", None, mine),
        ("d", "חדרה", None, other),
    ):
        db.add(
            ProducerPageView(
                producer_id=producer, viewer_ip_hash=ip, city=city, referrer=referrer
            )
        )
    db.add(ProducerWhatsAppClick(producer_id=mine))
    db.add(Favorite(producer_id=mine, user_id=make_user(db, email="f@example.com").id))
    db.commit()
    group = Group(s.client, db, [], goal=10, producer_id=mine)
    group.owner = s.shop.owner
    group.join("one", 3)
    group.join("two", 2)
    group.join("left", 4)
    group.leave("left")

    screen = _screen(s, f"{MINE}/analytics")
    told = _ok(s.call("get_my_stats", {}))

    assert screen["profile_views"]["last_7d"] == 3
    assert screen["group_buy_joins_30d"]["units"] == 5
    assert screen["follower_count"] == 1
    for key in (
        "profile_views",
        "search_appearances",
        "whatsapp_clicks",
        "contact_clicks",
        "share_visits",
    ):
        for window in ("last_7d", "last_30d", "total"):
            assert told[key][window] == screen[key][window], (key, window)
    for key in (
        "follower_count",
        "new_followers_this_week",
        "average_rating",
        "total_reviews",
        "conversion_rate",
    ):
        assert told[key] == screen[key], key
    for key in ("people", "units"):
        assert told["group_buy_joins_30d"][key] == screen["group_buy_joins_30d"][key]
    assert told["top_cities"] == [
        {"city": row["city"], "count": row["count"]} for row in screen["top_cities"]
    ]


def _lines(days, key):
    return {
        (day["day"], p["name"], p["confirmed"], p["waiting"])
        for day in days
        for p in day.get(key, [])
    }


def _groups(days):
    keys = ("title", "product_name", "unit", "units", "funded")
    return [
        (day["day"], *(g[k] for k in keys[:3]), g["units"], g["funded"])
        for day in days
        for g in day.get("group_buys", [])
    ]


def _bag_rows(days, key, name, count):
    return [
        (
            day["day"],
            b[name],
            b[count],
            b["reserved"],
            datetime.fromisoformat(b["pickup_start"]),
            datetime.fromisoformat(b["pickup_end"]),
        )
        for day in days
        for b in day.get(key, [])
    ]


def test_get_prep_list_says_what_the_prep_screen_says(s):
    bread, slot = s.shop.bread, _slot()
    cake = _cake(s.db, s.shop)
    for status, lines in (
        ("confirmed", [_line(bread, BREAD, 2), _line(cake, 9000)]),
        ("confirmed", [_line(bread, BREAD, 3)]),
        ("pending", [_line(bread, BREAD)]),
        ("cancelled", [_line(bread, BREAD, 8)]),
    ):
        _order(s.db, s.shop, status, lines, **slot)
    day = slot["slot_start"].astimezone(ISRAEL_TZ).date().isoformat()
    _group(s.db, s.shop.producer, 2, units=(2, 3))
    bag = _bags(s.db, _location(s.db, s.shop.producer), 2, total=5, left=2)
    bag.item_name = "מארז לחם"
    s.db.commit()

    screen = _screen(s, f"{MINE}/orders/prep")["days"]
    told = _ok(s.call("get_prep_list", {}))["days"]

    assert _lines(told, "products") == _lines(screen, "lines")
    assert _lines(told, "products") == {(day, bread.name, 5, 1), (day, cake.name, 1, 0)}
    assert _groups(told) == _groups(screen)
    assert [row[4] for row in _groups(screen)] == [5]
    told_bags = _bag_rows(told, "rescue_bags", "name", "bags")
    assert told_bags == _bag_rows(screen, "bags", "item_name", "qty_total")
    assert [row[2:4] for row in told_bags] == [(5, 3)]


def test_sold_out_for_day_says_what_the_screens_button_then_does(s):
    bread, cake, slot = s.shop.bread, _cake(s.db, s.shop), _slot()
    both = [_line(bread, BREAD, 2), _line(cake, 9000)]
    mixed = _order(s.db, s.shop, "confirmed", both, delivery_fee_agorot=3000, **slot)
    only = _order(s.db, s.shop, "confirmed", [_line(bread, BREAD, 3)], **slot)
    asks = _order(
        s.db, s.shop, "confirmed", [_line(bread, BREAD)], runs_out="ask", **slot
    )
    _order(s.db, s.shop, "cancelled", [_line(bread, BREAD)], **slot)
    args = {"product_id": str(bread.id), "day": _day(mixed)}
    before = {o["id"]: o for o in _screen(s, ORDERS)["orders"]}

    told = _ok(s.call("sold_out_for_day", args))
    pressed = s.client.post(f"{ORDERS}/sold-out", json=args, headers=s.shop.headers)
    assert pressed.status_code == 200, pressed.text
    done = pressed.json()

    assert {k: len(done[k]) for k in ("closed", "asked", "changed")} == {
        k: told["counts"][k] for k in ("closed", "asked", "changed")
    }
    assert done["skipped"] == told["counts"]["skipped"] == 0
    assert {o["id"] for o in told["orders"]} == {
        str(mixed.id),
        str(only.id),
        str(asks.id),
    }
    assert [o["id"] for o in done["closed"]] == [str(only.id)]
    for order in told["orders"]:
        shown = before[order["id"]]
        goods = shown["final_total_agorot"] or shown["estimated_total_agorot"]
        assert _agorot(order["total"]) == goods + shown["delivery_fee_agorot"]
