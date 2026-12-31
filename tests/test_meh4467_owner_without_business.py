"""MEH-4467: an account the admin detached still has the producer role, and no
business. Adding a product or a place answered 500 (a NULL producer_id); it is
the same 404 her other screens give. Her lists stay empty, not refused.

The sweep at the end asks every owner route, so a new one is covered when it is
added."""

import importlib.util
import sys
import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest
import resend
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.main import app
from app.models import ProducerLocation, Product
from app.models.catalog_sync import CatalogConnection

from app.services.business_owner import own_business_id
from app.services.product_order_guards import NO_BUSINESS_DETAIL
from tests.conftest import auth_header, make_user

# REUSES: tests/test_meh4242_content_checks.py — load the route collector.
_SPEC = importlib.util.spec_from_file_location(
    "action_map",
    Path(__file__).resolve().parent.parent / "scripts" / "release" / "action_map.py",
)
am = importlib.util.module_from_spec(_SPEC)
sys.modules.setdefault("action_map", am)
_SPEC.loader.exec_module(am)

PRODUCT = {"name": "לחם מחמצת", "price_min": 20, "price_unit": "unit"}
PLACE = {"kind": "pickup", "city": "חיפה", "address": "הנמל 1"}
# The writes that need a full body to get past validation.
BODIES = {
    ("POST", "/producers/me/products"): PRODUCT,
    ("PUT", "/producers/me/products/{product_id}"): PRODUCT,
    ("PUT", "/producers/me/products/{product_id}/sale"): {
        "price_agorot": 1500,
        "ends_at": "2030-01-01T00:00:00Z",
    },
    ("POST", "/producers/me/locations"): PLACE,
    ("PUT", "/producers/me/locations/{location_id}"): {"label": "דוכן בשוק"},
}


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


def _dep_names(dependant):
    for sub in dependant.dependencies:
        yield getattr(sub.call, "__name__", "")
        yield from _dep_names(sub)


def _owner_routes():
    return sorted(
        {
            (method, path)
            for methods, path, _endpoint, dependant in am._iter_api_routes(app)
            if "require_producer" in set(_dep_names(dependant))
            for method in methods
        }
    )


def test_the_sweep_sees_the_owner_routes():
    assert set(BODIES) <= set(_owner_routes())


def test_no_owner_route_fails_without_a_business(db, monkeypatch):
    monkeypatch.setattr(resend.Emails, "send", staticmethod(lambda *_a: {}))
    headers = auth_header(make_user(db, role="producer", email="detached@example.com"))
    client = TestClient(app, raise_server_exceptions=False)
    broken = []
    for method, path in _owner_routes():
        url = path
        while "{" in url:
            start, end = url.index("{"), url.index("}")
            url = url[:start] + str(uuid.uuid4()) + url[end + 1 :]
        body = BODIES.get((method, path), {})
        sent = {} if method in ("GET", "DELETE") else {"json": body}
        answer = client.request(method, url, headers=headers, **sent)
        if answer.status_code == 500 or (
            (method, path) in BODIES and answer.status_code not in (403, 404)
        ):
            broken.append((method, path, answer.status_code, answer.text[:200]))
    assert broken == []
    for model in (Product, ProducerLocation, CatalogConnection):
        assert db.query(model).count() == 0
