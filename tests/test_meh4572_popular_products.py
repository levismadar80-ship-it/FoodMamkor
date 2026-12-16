"""MEH-4572: «הכי מוזמנים» — the products a business's customers order most.

The business page reads `popular_product_ids` from its own payload, so the chip
is there in the first frame (workflow rule 44). Only orders the business took
count, once per order, in the last 60 days, and a product needs two orders.
"""

from datetime import timedelta

from _test_meh3263_order_route__common import Shop, flag_on, stored_order  # noqa: F401

import pytest

from app.config import settings
from app.models.product_orders import ProductOrderItem
from app.services.popular_products import popular_product_ids
from app.utils.clock import utc_now


def _order(db, shop, products, status="handed", days_ago=1, qty=1):
    start = utc_now() - timedelta(days=days_ago)
    order = stored_order(
        db, shop, status, slot_start=start, slot_end=start + timedelta(hours=1)
    )
    for product in products:
        db.add(
            ProductOrderItem(
                order_id=order.id,
                product_id=product.id,
                name=product.name,
                unit_price_agorot=1000,
                qty=qty,
            )
        )
    db.commit()
    return order


def test_most_ordered_first_and_a_single_order_is_not_enough(db):
    shop = Shop(db)
    for _ in range(3):
        _order(db, shop, [shop.cheese])
    for _ in range(2):
        _order(db, shop, [shop.bread])
    _order(db, shop, [shop.wine])  # one order: not popular
    assert popular_product_ids(db, shop.producer.id) == [
        str(shop.cheese.id),
        str(shop.bread.id),
    ]


def test_a_big_quantity_in_one_order_counts_once(db):
    shop = Shop(db)
    _order(db, shop, [shop.wine], qty=40)
    _order(db, shop, [shop.bread])
    _order(db, shop, [shop.bread])
    assert popular_product_ids(db, shop.producer.id) == [str(shop.bread.id)]


def test_orders_the_business_did_not_take_do_not_count(db):
    shop = Shop(db)
    for status in ("pending", "declined", "cancelled", "expired", "no_show"):
        _order(db, shop, [shop.bread], status=status)
    _order(db, shop, [shop.cheese], status="confirmed")
    _order(db, shop, [shop.cheese], status="ready")
    assert popular_product_ids(db, shop.producer.id) == [str(shop.cheese.id)]


def test_old_orders_and_other_businesses_do_not_count(db):
    shop, other = Shop(db), Shop(db)
    _order(db, shop, [shop.bread], days_ago=70)
    _order(db, shop, [shop.bread], days_ago=65)
    _order(db, other, [other.bread])
    _order(db, other, [other.bread])
    assert popular_product_ids(db, shop.producer.id) == []


def test_at_most_four(db):
    shop = Shop(db)
    from app.models import Product

    extra = [Product(producer_id=shop.producer.id, name=f"מוצר {i}", price_min=5) for i in range(3)]
    db.add_all(extra)
    db.commit()
    for product in [shop.bread, shop.cheese, shop.wine, *extra]:
        _order(db, shop, [product])
        _order(db, shop, [product])
    assert len(popular_product_ids(db, shop.producer.id)) == 4


@pytest.fixture
def site_orders(monkeypatch, flag_on):  # noqa: F811 — the fixture above
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def test_the_business_page_carries_them_while_it_takes_orders(client, db, site_orders):
    shop = Shop(db)
    _order(db, shop, [shop.bread])
    _order(db, shop, [shop.bread])
    body = client.get(f"/producers/{shop.id}").json()
    assert body["takes_site_orders"] is True, body.get("takes_site_orders")
    assert body["popular_product_ids"] == [str(shop.bread.id)]


def test_no_site_orders_no_list(client, db, site_orders):
    shop = Shop(db, enabled=False)
    _order(db, shop, [shop.bread])
    _order(db, shop, [shop.bread])
    body = client.get(f"/producers/{shop.id}").json()
    assert body["popular_product_ids"] == []
