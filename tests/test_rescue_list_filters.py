"""The /rescue filter chips (04/12/2026) read three fields off each bag's
business: a verified, unexpired kashrut certificate; «הכל טבעוני»; and the
primary category's slug. The chips themselves are tested in
frontend/__tests__/rescue-filters.test.js.
"""

# ruff: noqa: F811 — fixtures reused from test_rescue.py are injected by name.
from datetime import timedelta

from app.models.models import Category, ProducerCategory
from app.utils.clock import utc_now
from test_rescue import _seed_offer, rescue_on, shop  # noqa: F401


def _row(client):
    [row] = client.get("/rescue/offers").json()
    return row["producer"]


def test_a_plain_business_carries_no_filter_traits(client, db, shop, rescue_on):
    producer = shop["location"].producer
    producer.kosher = "כשר"  # free text: never enough for the chip
    producer.vegan_scope = "some"
    _seed_offer(db, shop["location"])
    db.commit()

    row = _row(client)
    assert row["kosher_verified"] is False
    assert row["vegan_all"] is False


def test_verified_kashrut_and_all_vegan_are_carried(client, db, shop, rescue_on):
    producer = shop["location"].producer
    producer.kashrut_verified_at = utc_now()
    producer.kashrut_expires_at = utc_now() + timedelta(days=30)
    producer.vegan_scope = "all"
    _seed_offer(db, shop["location"])
    db.commit()

    row = _row(client)
    assert row["kosher_verified"] is True
    assert row["vegan_all"] is True


def test_an_expired_certificate_is_not_kosher(client, db, shop, rescue_on):
    producer = shop["location"].producer
    producer.kashrut_verified_at = utc_now() - timedelta(days=400)
    producer.kashrut_expires_at = utc_now() - timedelta(days=1)
    _seed_offer(db, shop["location"])
    db.commit()

    assert _row(client)["kosher_verified"] is False


def test_the_primary_category_slug_is_carried(client, db, shop, rescue_on):
    producer = shop["location"].producer
    db.query(ProducerCategory).filter(
        ProducerCategory.producer_id == producer.id
    ).delete()
    bread = Category(name="לחמים ואפייה בדיקה", emoji="🍞", slug="bread-test-rescue")
    db.add(bread)
    db.flush()
    db.add(ProducerCategory(producer_id=producer.id, category_id=bread.id, position=0))
    _seed_offer(db, shop["location"])
    db.commit()

    assert _row(client)["category_slug"] == "bread-test-rescue"


def test_the_list_carries_the_review_count_for_the_card_rating(
    client, db, shop, rescue_on
):
    producer = shop["location"].producer
    producer.avg_rating = 4.6
    producer.reviews_count = 12
    _seed_offer(db, shop["location"])
    db.commit()

    row = _row(client)
    assert row["avg_rating"] == 4.6
    assert row["reviews_count"] == 12


def test_a_verified_certificate_with_no_expiry_is_kosher(client, db, shop, rescue_on):
    producer = shop["location"].producer
    producer.kashrut_verified_at = utc_now()
    producer.kashrut_expires_at = None
    _seed_offer(db, shop["location"])
    db.commit()

    assert _row(client)["kosher_verified"] is True
