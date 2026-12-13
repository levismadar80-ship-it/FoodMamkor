"""MEH-4572 — «סיכום החודש» names what sold most that month.

`top_products`: up to five lines of the month's counted orders, grouped by
product and option (a free line by its name), largest sum first.
"""

from datetime import date

from app.models.product_orders import ProductOrderItem
from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import Shop
from tests.test_order_month_report import MONTH, _order

flag_on = route.flag_on


def _add(db, order, name, price, qty=1, variant=None):
    db.add(
        ProductOrderItem(
            order_id=order.id,
            name=name,
            unit_price_agorot=price,
            qty=qty,
            variant_name=variant,
        )
    )
    db.commit()


def _top(client, shop, month="2026-12"):
    res = client.get(MONTH, params={"month": month}, headers=shop.headers)
    assert res.status_code == 200, res.text
    return res.json()["top_products"]


def test_no_orders_no_top_products(client, db, flag_on):
    assert _top(client, Shop(db)) == []


def test_one_product_is_one_row(client, db, flag_on):
    shop = Shop(db)
    _add(db, _order(db, shop, date(2026, 12, 3)), "חלה", 2500, qty=2)
    assert _top(client, shop) == [
        {"name": "חלה", "variant_name": None, "qty": 2, "total_agorot": 5000}
    ]


def test_lines_of_many_orders_add_up_and_the_largest_sum_leads(client, db, flag_on):
    shop = Shop(db)
    a = _order(db, shop, date(2026, 12, 3))
    b = _order(db, shop, date(2026, 12, 4))
    _add(db, a, "חלה", 2500, qty=1)
    _add(db, b, "חלה", 2500, qty=3)
    _add(db, a, "עוגת גבינה", 12000, qty=1)
    _add(db, a, "עוגת גבינה", 9000, qty=1, variant="קטנה")
    got = _top(client, shop)
    assert [
        (r["name"], r["variant_name"], r["qty"], r["total_agorot"]) for r in got
    ] == [
        ("עוגת גבינה", None, 1, 12000),
        ("חלה", None, 4, 10000),
        ("עוגת גבינה", "קטנה", 1, 9000),
    ]


def test_at_most_five_and_refused_orders_are_not_counted(client, db, flag_on):
    shop = Shop(db)
    order = _order(db, shop, date(2026, 12, 3))
    for i in range(7):
        _add(db, order, f"מוצר {i}", 1000 * (i + 1))
    _add(db, _order(db, shop, date(2026, 12, 5), status="declined"), "נדחה", 99900)
    _add(db, _order(db, shop, date(2026, 11, 20)), "נובמבר", 99900)
    got = _top(client, shop)
    assert [r["name"] for r in got] == [
        "מוצר 6",
        "מוצר 5",
        "מוצר 4",
        "מוצר 3",
        "מוצר 2",
    ]
