"""MEH-3180: «סיכום החודש» tells a business how many orders it accepted and then
cancelled itself. Only its own cancellations, and nothing while switched off."""

from datetime import date

import pytest

from app import pricing
from app.models.product_orders import ProductOrderEvent
from app.utils.clock import utc_now
from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import Shop
from tests.test_order_month_report import MONTH, _order

flag_on = route.flag_on
DAY = date(2026, 12, 3)


@pytest.fixture
def shown(monkeypatch):
    monkeypatch.setattr(pricing, "CANCELLATIONS_SHOWN", True)


def _cancelled(db, shop, actor="business", day=DAY, **over):
    order = _order(
        db, shop, day, status="cancelled", **{"confirmed_at": utc_now(), **over}
    )
    db.add(
        ProductOrderEvent(
            order_id=order.id,
            from_status="confirmed",
            to_status="cancelled",
            actor=actor,
        )
    )
    db.commit()


def _numbers(client, shop):
    res = client.get(MONTH, params={"month": "2026-12"}, headers=shop.headers)
    assert res.status_code == 200, res.text
    got = res.json()
    return got["accepted_orders"], got["cancelled_by_business"]


def test_counts_what_the_business_accepted_and_cancelled(client, db, flag_on, shown):
    shop = Shop(db)
    _order(db, shop, DAY, confirmed_at=utc_now())
    _order(db, shop, DAY, status="no_show", confirmed_at=utc_now())
    _cancelled(db, shop)
    assert _numbers(client, shop) == (3, 1)


@pytest.mark.parametrize("actor", ["customer", "system", "admin"])
def test_a_cancel_by_someone_else_is_not_the_business_s(
    client, db, flag_on, shown, actor
):
    shop = Shop(db)
    _cancelled(db, shop, actor=actor)
    assert _numbers(client, shop) == (1, 0)


def test_what_is_not_in_the_count(client, db, flag_on, shown):
    shop = Shop(db)
    _cancelled(db, Shop(db))  # another business
    _cancelled(db, shop, day=date(2026, 11, 3))  # another month
    _cancelled(db, shop, source="owner")  # its own phone order
    _cancelled(db, shop, confirmed_at=None)  # never accepted
    assert _numbers(client, shop) == (0, 0)


def test_no_numbers_while_it_is_switched_off(client, db, flag_on):
    shop = Shop(db)
    _cancelled(db, shop)
    assert pricing.CANCELLATIONS_SHOWN is False
    assert _numbers(client, shop) == (None, None)
