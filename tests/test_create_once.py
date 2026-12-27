"""
Module:   test_create_once
Purpose:  A create whose answer got lost is sent again with the same key and
          stays one row: the second request answers with the first one's row.
          Another key, or none, still creates (a deliberate second bag, an
          older browser), and one owner's key never reaches another's rows.
Related:  backend/app/services/create_once.py, frontend/lib/create-once.js,
          frontend/__tests__/CreateOnce.test.js
History:  2026-12-27 (creation)
"""

# ruff: noqa: F811 — fixtures reused from test_rescue.py are injected by name.

import uuid
from datetime import timedelta

import pytest

from app.models import Event, Experience, Product, ProducerRecipe
from app.models.models import GroupBuy, RescueOffer, RescueOrder
from app.models.producer_faqs import ProducerFaq
from app.utils.clock import israel_today
from tests.conftest import auth_header, make_user
from tests.test_meh4082_event_repeat_weekly import _payload as _event
from tests.test_meh4150_auto_publish import REAL_APPROVED, _ex_payload, _recipe_payload
from tests.test_meh4184_event_groupbuy_moderation import _group_buy
from tests.test_rescue import (  # noqa: F401
    _offer_payload,
    _seed_offer,
    rescue_on,
    shop,
)


def _keyed(user, key):
    return {**auth_header(user), "Idempotency-Key": str(key)}


class TestBagReservation:
    def _post(self, client, offer, headers):
        return client.post(
            "/rescue/orders", json={"offer_id": str(offer.id)}, headers=headers
        )

    def test_same_key_is_one_bag(self, client, db, shop, rescue_on):
        offer = _seed_offer(db, shop["location"])
        buyer = make_user(db, email="lost55@example.com")
        headers = _keyed(buyer, uuid.uuid4())

        first = self._post(client, offer, headers)
        again = self._post(client, offer, headers)

        assert (first.status_code, again.status_code) == (201, 201)
        assert again.json() == first.json()
        db.refresh(offer)
        assert offer.qty_left == 3
        assert db.query(RescueOrder).count() == 1

    def test_another_key_or_none_takes_a_second_bag(self, client, db, shop, rescue_on):
        offer = _seed_offer(db, shop["location"])
        for email, second in (("two55@example.com", uuid.uuid4()), ("old55@x.co", "")):
            buyer = make_user(db, email=email)
            ids = {
                self._post(client, offer, _keyed(buyer, key)).json()["id"]
                for key in (uuid.uuid4(), second)
            }
            assert len(ids) == 2

    def test_a_cancelled_bag_is_not_the_answer(self, client, db, shop, rescue_on):
        offer = _seed_offer(db, shop["location"])
        buyer = make_user(db, email="again55@example.com")
        headers = _keyed(buyer, uuid.uuid4())
        first = self._post(client, offer, headers).json()
        client.post(f"/rescue/orders/{first['id']}/cancel", headers=auth_header(buyer))

        again = self._post(client, offer, headers)

        assert again.status_code == 201
        assert again.json()["status"] == "reserved"
        assert again.json()["id"] != first["id"]

    def test_a_key_is_her_own(self, client, db, shop, rescue_on):
        offer = _seed_offer(db, shop["location"])
        key = uuid.uuid4()
        a, b = (
            self._post(client, offer, _keyed(make_user(db, email=mail), key)).json()
            for mail in ("a55@example.com", "b55@example.com")
        )
        assert a["id"] != b["id"]


# route, body, model
OWNER_CREATES = {
    "product": (
        "/producers/me/products",
        lambda _: {"name": "לחם", "price_min": 30},
        Product,
    ),
    "event": (
        "/events",
        lambda _: _event(israel_today() + timedelta(days=3)),
        Event,
    ),
    "workshop": ("/experiences", lambda _: _ex_payload(), Experience),
    "group_buy": ("/group-buys", lambda _: _group_buy(), GroupBuy),
    "bag": ("/rescue/offers", lambda s: _offer_payload(s["location"]), RescueOffer),
    "recipe": ("/producers/me/recipes", lambda _: _recipe_payload(), ProducerRecipe),
    "question": (
        "/producers/me/faqs",
        lambda _: {"question": "יש חניה?", "answer": "כן, ליד הכניסה"},
        ProducerFaq,
    ),
}


@pytest.fixture
def no_ai(monkeypatch):
    for name in (
        "app.routers.producer_recipes.validate_producer_recipe",
        "app.services.experience_writes.validate_experience",
    ):
        monkeypatch.setattr(name, lambda _: REAL_APPROVED)
    monkeypatch.setattr(
        "app.services.approved_edit_moderation.moderate", lambda *a, **k: REAL_APPROVED
    )


@pytest.mark.parametrize("kind", OWNER_CREATES)
def test_sent_again_is_one_row_with_the_same_answer(
    client, db, shop, rescue_on, no_ai, kind
):
    path, body, model = OWNER_CREATES[kind]
    headers = _keyed(shop["owner"], uuid.uuid4())

    first = client.post(path, json=body(shop), headers=headers)
    again = client.post(path, json=body(shop), headers=headers)

    assert (first.status_code, again.status_code) == (201, 201), first.text
    assert again.json() == first.json()
    assert db.query(model).count() == 1


# A bag has its own rule: one for a point and a day.
@pytest.mark.parametrize("kind", [k for k in OWNER_CREATES if k != "bag"])
def test_a_deliberate_duplicate_is_made(client, db, shop, no_ai, kind):
    path, body, model = OWNER_CREATES[kind]
    for key in (uuid.uuid4(), uuid.uuid4(), ""):
        r = client.post(path, json=body(shop), headers=_keyed(shop["owner"], key))
        assert r.status_code == 201, r.text
    assert db.query(model).count() == 3


def test_a_weekly_series_is_covered_whole(client, db, shop, no_ai):
    start = israel_today() + timedelta(days=3)
    body = _event(start, repeat_weekly_until=(start + timedelta(weeks=3)).isoformat())
    headers = _keyed(shop["owner"], uuid.uuid4())

    first = client.post("/events", json=body, headers=headers)
    again = client.post("/events", json=body, headers=headers)

    assert again.json() == first.json()
    assert again.json()["repeat_count"] == 4
    assert db.query(Event).count() == 4


def test_the_admin_form_for_a_business_is_covered(client, db, shop, no_ai):
    admin = make_user(db, email="admin59@example.com", role="admin")
    path = f"/admin/producers/{shop['producer'].id}/events"
    body = _event(israel_today() + timedelta(days=3), owner_consent=True)
    headers = _keyed(admin, uuid.uuid4())

    first = client.post(path, json=body, headers=headers)
    again = client.post(path, json=body, headers=headers)

    assert first.status_code == 201, first.text
    assert again.json() == first.json()
    assert db.query(Event).count() == 1
