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

from app.models.models import RescueOrder
from tests.conftest import auth_header, make_user
from tests.test_rescue import _seed_offer, rescue_on, shop  # noqa: F401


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
