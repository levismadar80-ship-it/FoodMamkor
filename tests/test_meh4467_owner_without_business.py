"""MEH-4467: an account the admin detached still has the producer role, and no
business. Adding a product or a place answered 500 (a NULL producer_id); it is
the same 404 her other screens give. Her lists stay empty, not refused."""

import uuid
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.services.business_owner import own_business_id
from app.services.product_order_guards import NO_BUSINESS_DETAIL
from tests.conftest import auth_header, make_user

PRODUCT = {"name": "לחם מחמצת", "price_min": 20, "price_unit": "unit"}
PLACE = {"kind": "pickup", "city": "חיפה", "address": "הנמל 1"}


def test_the_business_is_hers_or_a_404():
    mine = uuid.uuid4()
    assert own_business_id(SimpleNamespace(producer_id=mine)) == mine
    with pytest.raises(HTTPException) as refused:
        own_business_id(SimpleNamespace(producer_id=None))
    assert refused.value.status_code == 404
    assert refused.value.detail == NO_BUSINESS_DETAIL


@pytest.mark.parametrize(
    ("path", "body"), [("products", PRODUCT), ("locations", PLACE)]
)
def test_adding_without_a_business_is_a_404(client, db, path, body):
    owner = make_user(db, role="producer", email="detached@example.com")
    r = client.post(f"/producers/me/{path}", json=body, headers=auth_header(owner))
    assert r.status_code == 404, r.text


def test_her_list_of_places_is_empty(client, db):
    owner = make_user(db, role="producer", email="detached@example.com")
    r = client.get("/producers/me/locations", headers=auth_header(owner))
    assert (r.status_code, r.json()) == (200, [])
