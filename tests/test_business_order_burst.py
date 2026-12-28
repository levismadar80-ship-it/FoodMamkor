"""How fast site orders may reach one business (Refs MEH-4467): a bound on
the rate, on top of the open-orders cap, so one business's board does not
fill to its ceiling in a few minutes."""

import uuid
from datetime import timedelta

import pytest
from fastapi import HTTPException

from app.services import product_order_create as poc
from app.utils.clock import utc_now
from app.models.product_orders import ProductOrder
from tests._test_meh3263_order_route__common import Shop


def _site_order(db, producer_id, *, source="site", age=timedelta(0)):
    now = utc_now()
    o = ProductOrder(
        id=uuid.uuid4(),
        producer_id=producer_id,
        customer_name="x",
        customer_phone="+972500000000",
        fulfilment="pickup",
        status="pending",
        slot_start=now + timedelta(days=1),
        slot_end=now + timedelta(days=1, hours=1),
        estimated_total_agorot=1000,
        idempotency_key=str(uuid.uuid4()),
        status_token_hash=uuid.uuid4().hex,
        source=source,
        created_at=now - age,
    )
    db.add(o)
    db.commit()
    return o


def _refused(db, producer_id) -> bool:
    try:
        poc._check_business_burst(db, producer_id)
    except HTTPException:
        return True
    return False


def test_burst_guard_blocks_once_the_window_is_full(db):
    shop = Shop(db, home=False)
    for _ in range(poc.MAX_ORDERS_PER_BUSINESS_PER_BURST):
        _site_order(db, shop.producer.id)
    with pytest.raises(HTTPException) as exc:
        poc._check_business_burst(db, shop.producer.id)
    assert exc.value.status_code == 429
    assert exc.value.detail == poc.BUSINESS_BUSY_DETAIL


def test_burst_guard_allows_a_normal_rush(db):
    shop = Shop(db, home=False)
    for _ in range(poc.MAX_ORDERS_PER_BUSINESS_PER_BURST - 1):
        _site_order(db, shop.producer.id)
    assert not _refused(db, shop.producer.id)


def test_burst_guard_counts_only_recent_site_orders(db):
    shop = Shop(db, home=False)
    # Owner-entered orders and ones older than the window never count, so a
    # busy day of legitimate, aged, or owner-taken orders does not trip it.
    for _ in range(poc.MAX_ORDERS_PER_BUSINESS_PER_BURST + 5):
        _site_order(db, shop.producer.id, source="owner")
    for _ in range(poc.MAX_ORDERS_PER_BUSINESS_PER_BURST + 5):
        _site_order(
            db,
            shop.producer.id,
            age=poc.BUSINESS_ORDER_BURST_WINDOW + timedelta(minutes=1),
        )
    assert not _refused(db, shop.producer.id)


def test_burst_guard_is_per_business(db):
    a = Shop(db, home=False)
    b = Shop(db, home=False)
    for _ in range(poc.MAX_ORDERS_PER_BUSINESS_PER_BURST):
        _site_order(db, a.producer.id)
    assert _refused(db, a.producer.id)
    assert not _refused(db, b.producer.id)
