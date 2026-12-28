"""MEH-4199 — the business's prepay link on a site order.

The buyer's order page shows «לתשלום» when the business takes payment ahead
(a stored link with an advance or deposit timing, MEH-3895), the order was
taken on and is not marked paid (is_owed, MEH-3962), and the amount is final:
an estimated price without a final total would ask for a wrong amount.
"""

from datetime import timedelta

import pytest

from app.models.product_orders import ProductOrderItem
from app.services import product_order_paid as paid_module
from app.services.product_order_views import buyer_view
from app.utils.clock import utc_now
from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import Shop, stored_order

flag_on = route.flag_on
LINK = "https://www.bitpay.co.il/app/me/ABC"


@pytest.fixture(autouse=True)
def _cutoff(monkeypatch):
    monkeypatch.setattr(
        paid_module, "OWED_HANDED_SINCE", utc_now() - timedelta(days=30)
    )


def _shop(db, timing="advance", link=LINK):
    shop = Shop(db)
    shop.producer.payment_info = {"methods": ["bit"], "timing": timing, "link": link}
    db.commit()
    return shop


def _line(db, order, estimate=False):
    db.add(
        ProductOrderItem(
            order_id=order.id,
            name="גבינה",
            unit_price_agorot=5600,
            price_is_estimate=estimate,
            qty=1,
        )
    )
    db.commit()
    db.refresh(order)


@pytest.mark.parametrize("timing", ["advance", "deposit"])
def test_a_confirmed_unpaid_order_shows_the_link(db, flag_on, timing):
    shop = _shop(db, timing)
    order = stored_order(db, shop, "confirmed")
    view = buyer_view(db, order)
    assert view["prepay_link"] == LINK
    assert view["prepay_timing"] == timing


@pytest.mark.parametrize(
    "status", ["pending", "change_proposed", "cancelled", "declined", "expired"]
)
def test_an_order_not_taken_on_shows_none(db, flag_on, status):
    order = stored_order(db, _shop(db), status)
    assert buyer_view(db, order)["prepay_link"] is None


def test_a_paid_order_shows_none(db, flag_on):
    order = stored_order(db, _shop(db), "confirmed", paid_at=utc_now())
    assert buyer_view(db, order)["prepay_link"] is None


def test_paying_at_pickup_or_no_link_shows_none(db, flag_on):
    at_pickup = stored_order(db, _shop(db, timing="on_pickup"), "confirmed")
    no_link = stored_order(db, _shop(db, link=None), "confirmed")
    assert buyer_view(db, at_pickup)["prepay_link"] is None
    assert buyer_view(db, no_link)["prepay_link"] is None


def test_an_estimate_shows_the_link_only_once_the_total_is_final(db, flag_on):
    shop = _shop(db)
    order = stored_order(db, shop, "confirmed")
    _line(db, order, estimate=True)
    assert buyer_view(db, order)["prepay_link"] is None
    order.final_total_agorot = 6100
    db.commit()
    assert buyer_view(db, order)["prepay_link"] == LINK


def test_a_handed_unpaid_order_still_shows_it(db, flag_on):
    order = stored_order(db, _shop(db), "handed", handed_at=utc_now())
    assert buyer_view(db, order)["prepay_link"] == LINK
