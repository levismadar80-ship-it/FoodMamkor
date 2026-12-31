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
from app.models.product_order_repeats import ProductOrderRepeat
from tests._test_meh3263_order_route__common import (  # noqa: F401 (fixtures)
    Shop,
    code_for,
    flag_on,
    sent,
    valid_order_payload,
)
from tests.conftest import make_user
from tests.test_meh4390_custom_requests import _body as custom_payload


def _site_order(db, producer_id, *, source="site", age=timedelta(0), repeat_id=None):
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
        repeat_id=repeat_id,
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


def test_burst_guard_does_not_count_the_weekly_repeats(db):
    """The hourly job writes many at once, and no buyer pays for that."""
    shop = Shop(db, home=False)
    user = make_user(db, email="weekly@example.com")
    repeat = ProductOrderRepeat(
        producer_id=shop.producer.id,
        user_id=user.id,
        customer_name="x",
        customer_phone="+972500000000",
        fulfilment="pickup",
        items=[],
        last_slot_start=utc_now(),
    )
    db.add(repeat)
    db.commit()
    for _ in range(poc.MAX_ORDERS_PER_BUSINESS_PER_BURST):
        _site_order(db, shop.producer.id, repeat_id=repeat.id)
    assert not _refused(db, shop.producer.id)


@pytest.mark.parametrize("path", ["order", "custom"])
def test_a_full_window_refuses_the_request_itself(
    client,
    db,
    flag_on,  # noqa: F811
    sent,  # noqa: F811
    path,
):
    shop = Shop(db, custom_requests=True, custom_lead_days=3)
    code = code_for(client, shop, sent)
    for _ in range(poc.MAX_ORDERS_PER_BUSINESS_PER_BURST):
        _site_order(db, shop.producer.id)
    if path == "custom":
        body = custom_payload(shop, code)
        res = client.post("/product-orders/custom", json=body)
    else:
        menu = client.get(f"/producers/{shop.id}/order-menu").json()
        # The second one: the first can begin before the order is sent.
        slot = [s for s in menu["slots"] if s["fulfilment"] == "pickup"][1]
        body = valid_order_payload(shop, slot["start"], code)
        res = client.post("/product-orders", json=body)
    assert res.status_code == 429, res.text
    assert res.json()["detail"] == poc.BUSINESS_BUSY_DETAIL
