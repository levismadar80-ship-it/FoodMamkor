"""MEH-4467: the business page says how late an order can be cancelled."""

from _test_meh3263_order_route__common import Shop, flag_on  # noqa: F401

import pytest

from app.config import settings
from app.models.product_orders import ProducerOrderSettings


@pytest.fixture
def site_orders(monkeypatch, flag_on):  # noqa: F811
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def _set_hours(db, shop, hours):
    row = db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).one()
    row.cancel_cutoff_hours = hours
    db.commit()


@pytest.mark.parametrize("hours", [0, 24, 168])
def test_the_page_carries_the_hours_the_business_set(client, db, site_orders, hours):
    shop = Shop(db)
    _set_hours(db, shop, hours)
    body = client.get(f"/producers/{shop.id}").json()
    assert body["takes_site_orders"] is True
    assert body["order_cancel_cutoff_hours"] == hours


def test_a_business_that_takes_no_site_orders_says_nothing(client, db, site_orders):
    shop = Shop(db, enabled=False)
    body = client.get(f"/producers/{shop.id}").json()
    assert body["order_cancel_cutoff_hours"] is None


def test_nothing_while_the_site_flag_is_off(client, db, monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", False, raising=False)
    shop = Shop(db)
    body = client.get(f"/producers/{shop.id}").json()
    assert body["order_cancel_cutoff_hours"] is None
