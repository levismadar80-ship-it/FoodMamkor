"""MEH-4242 — public text an approved business types that had no AI check,
now held to the same contract as its products (approved_edit_moderation):

| surface                               | new text, REJECTED | unchanged | pending |
|---------------------------------------|--------------------|-----------|---------|
| product variants (names)              | 422, no row        | no AI     | no AI   |
| product groups (names)                | 422, groups kept   | no AI     |         |
| pickup point (label/address/hours/note)| 422, no row       | no AI     |         |
| rescue bag «בדרך כלל» items           | 422, nothing saved | no AI     |         |
| PUT /producers/me: stores, questions,  | 422               | no AI     |         |
|   offer headline, zone names, notes    |                    |           |         |

The content_checks guard (test_meh4242_content_checks.py) holds the
declarations; these tests hold the behaviour behind four of them.
"""

from __future__ import annotations

from unittest.mock import patch
from uuid import uuid4

import pytest
from conftest import auth_header, make_producer, make_user

from app.models.catalog import Product, ProductVariant
from app.models.models import ProducerLocation, RescueTypicalItems
from app.routers import rescue as rescue_module
from app.services import approved_edit_moderation as aem

MODERATE = "app.services.approved_edit_moderation.moderate"
NOTIFY = "app.services.approved_edit_moderation.notify_admin_content_edit"


def _owner(db, status="approved"):
    producer = make_producer(db, name="משק הבדיקות", status=status, city="חיפה")
    user = make_user(db, role="producer", email=f"o4242-{uuid4().hex[:6]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return producer, user


def _product(db, producer):
    product = Product(producer_id=producer.id, name="ריבת תות", price_min=30)
    db.add(product)
    db.commit()
    db.refresh(product)
    return product


# ── the helper itself ─────────────────────────────────────────────────────


def test_only_new_entries_reach_the_ai():
    texts = aem.new_list_texts(["גדול", "קטן"], [" קטן", "בינוני", "גדול", "בינוני"], "variants")
    assert texts == {"וריאציה 1": "בינוני"}


def test_an_unchanged_or_reordered_list_costs_no_ai_call():
    with patch(MODERATE) as ai:
        aem.check_or_reject(aem.new_list_texts(["א", "ב"], ["ב", "א"], "variants"), "x")
    ai.assert_not_called()


# ── variants ──────────────────────────────────────────────────────────────


class TestVariants:
    def _put(self, client, user, product, names):
        return client.put(
            f"/products/{product.id}/variants",
            json={"variants": [{"name": n} for n in names]},
            headers=auth_header(user),
        )

    def test_rejected_name_is_422_and_nothing_is_saved(self, client, db):
        producer, user = _owner(db)
        product = _product(db, producer)
        with patch(MODERATE, return_value="REJECTED") as ai, patch(NOTIFY):
            resp = self._put(client, user, product, ["גדול"])
        assert resp.status_code == 422, resp.text
        ai.assert_called_once_with({"וריאציה 1": "גדול"}, "variant_content")
        assert db.query(ProductVariant).count() == 0

    def test_flagged_name_is_saved_with_one_admin_line(self, client, db):
        producer, user = _owner(db)
        product = _product(db, producer)
        with patch(MODERATE, return_value="FLAGGED"), patch(NOTIFY) as ping:
            resp = self._put(client, user, product, ["גדול"])
        assert resp.status_code == 200, resp.text
        assert ping.call_args.args[1] == ["variants"]

    def test_unchanged_names_cost_no_ai_call(self, client, db):
        producer, user = _owner(db)
        product = _product(db, producer)
        db.add(ProductVariant(product_id=product.id, name="גדול", position=0))
        db.commit()
        with patch(MODERATE) as ai:
            resp = self._put(client, user, product, ["גדול"])
        assert resp.status_code == 200, resp.text
        ai.assert_not_called()

    def test_pending_business_is_not_checked(self, client, db):
        producer, user = _owner(db, status="pending")
        product = _product(db, producer)
        with patch(MODERATE) as ai:
            self._put(client, user, product, ["גדול"])
        ai.assert_not_called()


# ── product groups ────────────────────────────────────────────────────────


def test_rejected_group_name_keeps_the_old_groups(client, db):
    producer, user = _owner(db)
    producer.product_groups = [{"id": "g1", "name": "מאפים"}]
    db.commit()
    with patch(MODERATE, return_value="REJECTED") as ai, patch(NOTIFY):
        resp = client.put(
            "/producers/me/product-groups",
            json={"groups": [{"id": "g1", "name": "מאפים"}, {"name": "שם פוגעני"}]},
            headers=auth_header(user),
        )
    assert resp.status_code == 422, resp.text
    ai.assert_called_once_with({"קבוצת מוצרים 1": "שם פוגעני"}, "product_group_content")
    db.refresh(producer)
    assert producer.product_groups == [{"id": "g1", "name": "מאפים"}]


# ── pickup points ─────────────────────────────────────────────────────────


def _pickup(**extra):
    body = {"kind": "pickup", "label": "שכונת אלונים", "city": "חיפה", "lat": 32.79, "lng": 34.98}
    body.update(extra)
    return body


class TestLocations:
    def test_rejected_label_is_422_and_no_point_is_created(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value="REJECTED") as ai, patch(NOTIFY):
            resp = client.post(
                "/producers/me/locations",
                json=_pickup(pickup_note="ליד הדלת הירוקה"),
                headers=auth_header(user),
            )
        assert resp.status_code == 422, resp.text
        assert ai.call_args.args == (
            {"label": "שכונת אלונים", "pickup_note": "ליד הדלת הירוקה"},
            "location_content",
        )
        assert db.query(ProducerLocation).count() == 0

    def test_edit_checks_only_the_changed_field(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value="APPROVED"):
            loc = client.post(
                "/producers/me/locations", json=_pickup(), headers=auth_header(user)
            ).json()
        with patch(MODERATE, return_value="APPROVED") as ai:
            resp = client.put(
                f"/producers/me/locations/{loc['id']}",
                json={"label": "שכונת אלונים", "opening_hours": "א-ה 8-16"},
                headers=auth_header(user),
            )
        assert resp.status_code == 200, resp.text
        ai.assert_called_once_with({"opening_hours": "א-ה 8-16"}, "location_content")


# ── rescue bag «בדרך כלל» ─────────────────────────────────────────────────


@pytest.fixture
def rescue_on(monkeypatch):
    monkeypatch.setattr(rescue_module, "rescue_bags_enabled", lambda: True)
    monkeypatch.setattr(rescue_module, "rescue_cities", lambda: ("חיפה",))


def test_rejected_typical_item_saves_nothing(client, db, rescue_on):
    _, user = _owner(db)
    with patch(MODERATE, return_value="REJECTED") as ai, patch(NOTIFY):
        resp = client.put(
            "/producers/me/rescue/typical-items",
            json={"items": ["לחם", "שם פוגעני"]},
            headers=auth_header(user),
        )
    assert resp.status_code == 422, resp.text
    assert ai.call_args.args[1] == "rescue_items_content"
    assert db.query(RescueTypicalItems).count() == 0


# ── PUT /producers/me: the fields the old check missed ───────────────────


class TestProducerPage:
    def _put(self, client, user, body):
        return client.put("/producers/me", json=body, headers=auth_header(user))

    def test_new_partner_store_and_payment_note_are_checked(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value="REJECTED") as ai, patch(NOTIFY):
            resp = self._put(
                client,
                user,
                {
                    "partner_stores": ["מכולת השכונה"],
                    "payment_info": {"methods": ["cash"], "note": "תשלום במזומן בלבד"},
                },
            )
        assert resp.status_code == 422, resp.text
        texts = ai.call_args.args[0]
        assert "מכולת השכונה" in texts.values()
        assert "תשלום במזומן בלבד" in texts.values()

    def test_offer_headline_is_checked(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value="REJECTED") as ai, patch(NOTIFY):
            resp = self._put(
                client,
                user,
                {
                    "active_offer": {
                        "offer_type": "custom",
                        "headline": "מבצע פוגעני",
                        "expires_at": "2099-01-01",
                    }
                },
            )
        assert resp.status_code == 422, resp.text
        assert ai.call_args.args[0][aem.OFFER_HEADLINE] == "מבצע פוגעני"

    def test_an_untouched_page_save_costs_no_ai_call(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE) as ai:
            resp = self._put(client, user, {"instagram": "mehamakor_test"})
        assert resp.status_code == 200, resp.text
        ai.assert_not_called()
