"""
Module:   test_meh3216_order_price_changed
Purpose:  An order is never written at a price the form did not show: the sum
          on the button travels with it, and one that changed is refused.
Does NOT: cover the form's own words (frontend/__tests__/OrderSheet.test.jsx).
Related:  backend/app/services/product_order_create.py `_refuse_changed_price`.
History:  MEH-3216 (creation, from the check of Shopify's known faults).
"""

import uuid

import pytest
from app.models.product_orders import ProductOrder

from tests._test_meh3263_order_route__common import *  # noqa: F403
from tests._test_meh3263_order_route__common import (
    Shop,
    code_for,
    slot_of,
    valid_order_payload,
)

pytestmark = pytest.mark.usefixtures("flag_on")


def _quote(client, shop) -> dict:
    body = {
        "producer_id": shop.id,
        "items": [{"product_id": str(shop.bread.id), "qty": 2}],
        "fulfilment": "pickup",
    }
    return client.post("/product-orders/quote", json=body).json()


def _set_price(db, shop, shekels: int) -> None:
    shop.bread.price_min = shop.bread.price_max = shekels
    db.commit()


def test_a_changed_price_is_refused_then_ordered_at_the_new_one(client, db, sent):
    shop = Shop(db)
    seen = _quote(client, shop)
    assert seen["takes_expected_total"] is True
    body = valid_order_payload(
        shop,
        slot_of(client, shop),
        code_for(client, shop, sent),
        expected_total_agorot=seen["total_agorot"],
    )
    _set_price(db, shop, 40)

    refused = client.post("/product-orders", json=body)
    assert refused.status_code == 409, refused.text
    assert refused.json()["detail"]["code"] == "order_price_changed"
    assert db.query(ProductOrder).count() == 0

    # The refusal spent nothing: the same phone code sends the second press.
    body |= {
        "expected_total_agorot": _quote(client, shop)["total_agorot"],
        "idempotency_key": str(uuid.uuid4()),
    }
    sent_again = client.post("/product-orders", json=body)
    assert sent_again.status_code == 201, sent_again.text
    assert db.query(ProductOrder).one().estimated_total_agorot == 8000


def test_a_retry_after_a_lost_answer_finds_its_order(client, db, sent):
    """The order was saved, its answer was lost, and then the price changed:
    the second press must return that order, not say that nothing was sent."""
    shop = Shop(db)
    body = valid_order_payload(
        shop,
        slot_of(client, shop),
        code_for(client, shop, sent),
        expected_total_agorot=_quote(client, shop)["total_agorot"],
    )
    first = client.post("/product-orders", json=body)
    assert first.status_code == 201, first.text
    _set_price(db, shop, 40)
    body["expected_total_agorot"] = 8000
    again = client.post("/product-orders", json=body)
    assert again.status_code == 201, again.text
    assert again.json()["id"] == first.json()["id"]


def test_a_form_that_sends_no_sum_still_orders(client, db, sent):
    shop = Shop(db)
    body = valid_order_payload(
        shop, slot_of(client, shop), code_for(client, shop, sent)
    )
    assert client.post("/product-orders", json=body).status_code == 201
