"""MEH-3962 persona day (15/12): a farm that sells by weight.

A product priced per kilo or per 100 g is ordered in kilos or in 100 g steps.
Before this, every surface printed the count: «3 × עגבניות שרי» for 300 g read
as three boxes to the farmer packing it. Each surface now prints the weight,
from one rule (item_line_text here, weighedAmount in the frontend).
"""

from datetime import timedelta

import pytest

from app.models.product_orders import ProductOrderItem
from app.services import product_daily_stock as ds
from app.services.product_order_outbox import item_line_text
from app.utils.clock import utc_now
from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import Shop, stored_order

flag_on = route.flag_on


@pytest.mark.parametrize(
    ("qty", "unit", "text"),
    [
        (3, "100g", "300 גרם עגבניות"),  # under a kilo: grams
        (10, "100g", "1 ק״ג עגבניות"),  # a whole kilo
        (15, "100g", "1.5 ק״ג עגבניות"),  # over a kilo: one decimal
        (2, "kg", "2 ק״ג עגבניות"),
        (2, "unit", "2 × עגבניות"),
        (2, "box", "2 × עגבניות"),  # counted units keep the count
        (2, None, "2 × עגבניות"),
    ],
)
def test_a_weighed_line_names_its_weight(qty, unit, text):
    assert item_line_text(qty, "עגבניות", unit) == text


def _line(db, order, name, qty, unit):
    db.add(
        ProductOrderItem(
            order_id=order.id,
            name=name,
            unit_price_agorot=800,
            qty=qty,
            price_unit=unit,
        )
    )
    db.commit()


def test_the_calendar_link_prints_the_weight(client, db, flag_on):
    shop = Shop(db)
    start = utc_now().replace(microsecond=0) + timedelta(days=2)
    order = stored_order(
        db,
        shop,
        "confirmed",
        slot_start=start,
        slot_end=start + timedelta(hours=1),
        customer_name="מיכל כהן",
    )
    _line(db, order, "עגבניות שרי", 3, "100g")
    _line(db, order, "תפוחי אדמה", 2, "kg")
    res = client.post("/producers/me/orders-calendar", headers=shop.headers)
    raw = res.json()["url"].rsplit("/", 1)[1].removesuffix(".ics")
    body = client.get(f"/calendar/orders/{raw}.ics").text.replace("\r\n ", "")
    assert "SUMMARY:מיכל · 300 גרם עגבניות שרי\\, 2 ק״ג תפוחי אדמה" in body


def test_the_prep_list_carries_the_unit(db, flag_on):
    shop = Shop(db)
    start = utc_now().replace(microsecond=0) + timedelta(days=1)
    order = stored_order(
        db, shop, "confirmed", slot_start=start, slot_end=start + timedelta(hours=1)
    )
    _line(db, order, "עגבניות שרי", 3, "100g")
    _line(db, order, "חלה", 1, "unit")
    days = ds.prep_list(db, shop.producer.id, ds.israel_day(start))
    units = {line["name"]: line["price_unit"] for day in days for line in day["lines"]}
    assert units == {"עגבניות שרי": "100g", "חלה": "unit"}
