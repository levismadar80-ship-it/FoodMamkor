"""MEH-4575 — where a site order came from.

The order body may carry `channel` (from `?src=` on the business link). A
known value is stored; an unknown one is dropped, never refused. The owner's
«סיכום החודש» counts the month's site orders by channel, her own orders
left out.
"""

from datetime import date

from app.models.product_orders import ProductOrder
from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import Shop, send
from tests.test_order_month_report import MONTH, _order

flag_on = route.flag_on
sent = route.sent


def _stored(db, res):
    assert res.status_code in (200, 201), res.text
    return db.query(ProductOrder).one()


def test_a_known_channel_is_stored(client, db, flag_on, sent):
    shop = Shop(db)
    order = _stored(db, send(client, shop, sent, channel="WA"))
    assert order.channel == "wa"
    assert order.source == "site"


def test_an_unknown_channel_is_dropped_and_the_order_still_goes(
    client, db, flag_on, sent
):
    shop = Shop(db)
    order = _stored(db, send(client, shop, sent, channel="tiktok"))
    assert order.channel is None


def test_no_channel_is_null(client, db, flag_on, sent):
    shop = Shop(db)
    assert _stored(db, send(client, shop, sent)).channel is None


def test_the_month_counts_site_orders_by_channel(client, db, flag_on):
    shop = Shop(db)
    day = date(2026, 12, 3)
    _order(db, shop, day, channel="qr")
    _order(db, shop, day, channel="qr")
    _order(db, shop, day, channel="wa")
    _order(db, shop, day)  # a site order with no known way in
    _order(db, shop, day, source="owner")  # the business typed it: not counted
    _order(db, shop, day, status="declined", channel="ig")  # not a sale
    res = client.get(MONTH, params={"month": "2026-12"}, headers=shop.headers)
    assert res.status_code == 200, res.text
    assert res.json()["channels"] == {"qr": 2, "wa": 1, "ig": 0, "fb": 0, "other": 1}


def test_an_empty_month_counts_zero_everywhere(client, db, flag_on):
    res = client.get(MONTH, params={"month": "2026-12"}, headers=Shop(db).headers)
    assert res.json()["channels"] == {"qr": 0, "wa": 0, "ig": 0, "fb": 0, "other": 0}


def test_an_owner_order_stores_no_channel(client, db, flag_on):
    """The business typed it: a channel in its body says nothing about her
    customers and is not kept."""
    from tests.test_meh4200_owner_order import _add

    shop = Shop(db)
    res = _add(client, shop, channel="qr")
    assert res.status_code == 201, res.text
    assert db.query(ProductOrder).one().channel is None


def test_odd_channel_values(client, db, flag_on, sent):
    shop = Shop(db)
    assert _stored(db, send(client, shop, sent, channel=" qr ")).channel == "qr"
