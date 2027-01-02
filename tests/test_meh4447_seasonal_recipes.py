"""MEH-4447 — GET /recipes/in-season, the home page «מתכונים מהעונה» block.

A recipe is listed when it is published and approved, and its business is a
live business (``is_business()``) whose season mark ``in_season_until`` is
today or later on the Israel calendar. Newest first, at most six.
"""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from app.models.models import ProducerRecipe
from app.routers import producer_recipes
from app.utils.clock import israel_today
from conftest import make_producer


def _producer(db, *, season_days: int | None, status: str = "approved"):
    producer = make_producer(db, name=f"משק {uuid4().hex[:6]}", status=status)
    producer.slug = producer.slug or f"farm-{uuid4().hex[:8]}"
    producer.in_season_until = (
        None if season_days is None else israel_today() + timedelta(days=season_days)
    )
    db.commit()
    return producer


def _recipe(db, producer, title, *, status="approved", published=True, created_at=None):
    db.add(
        ProducerRecipe(
            producer_id=producer.id,
            title=title,
            ingredients="א" * 20,
            instructions="ב" * 20,
            moderation_status=status,
            published=published,
            **({"created_at": created_at} if created_at else {}),
        )
    )
    db.commit()


def _titles(client) -> list[str]:
    resp = client.get("/recipes/in-season")
    assert resp.status_code == 200
    return [r["title"] for r in resp.json()]


def test_lists_only_published_approved_recipes_of_in_season_live_businesses(client, db):
    today = _producer(db, season_days=0)
    later = _producer(db, season_days=30)
    expired = _producer(db, season_days=-1)
    unmarked = _producer(db, season_days=None)
    pending_business = _producer(db, season_days=10, status="pending")
    _recipe(db, today, "מרק דלעת")
    _recipe(db, later, "סלט תפוזים")
    _recipe(db, later, "טיוטה", published=False)
    _recipe(db, later, "בבדיקה", status="pending")
    _recipe(db, expired, "עבר העונה")
    _recipe(db, unmarked, "בלי סימון")
    _recipe(db, pending_business, "עסק לא מאושר")

    assert sorted(_titles(client)) == ["מרק דלעת", "סלט תפוזים"]


def test_row_names_the_business(client, db):
    producer = _producer(db, season_days=5)
    _recipe(db, producer, "ריבת תותים")
    (row,) = client.get("/recipes/in-season").json()
    assert row["producer_name"] == producer.name
    assert row["producer_slug"] == producer.slug
    assert set(row) == {"id", "title", "image_url", "producer_slug", "producer_name"}


def test_newest_first_and_capped(client, db):
    producer = _producer(db, season_days=5)
    # Explicit, distinct timestamps: the order must not rest on commit timing.
    base = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)
    for i in range(producer_recipes.SEASONAL_RECIPES_LIMIT + 2):
        _recipe(db, producer, f"מתכון {i}", created_at=base + timedelta(minutes=i))
    titles = _titles(client)
    assert len(titles) == producer_recipes.SEASONAL_RECIPES_LIMIT
    assert titles[0] == f"מתכון {producer_recipes.SEASONAL_RECIPES_LIMIT + 1}"


def test_business_without_a_slug_is_left_out(client, db):
    # The recipe page is /<slug>/recipes/<id>: no slug, no page to link to.
    producer = _producer(db, season_days=5)
    producer.slug = None
    db.commit()
    _recipe(db, producer, "בלי כתובת")
    assert _titles(client) == []


def test_empty_when_no_business_is_in_season(client, db):
    _recipe(db, _producer(db, season_days=None), "מתכון")
    assert _titles(client) == []


def test_public_refs_give_every_published_recipe_of_a_live_business(client, db):
    """GET /recipes/public, the sitemap's one read (MEH-4467): the same rule as
    the business's own list, with no season and no cap."""
    live = _producer(db, season_days=None)
    other = _producer(db, season_days=-1)
    pending_business = _producer(db, season_days=10, status="pending")
    for n in range(producer_recipes.SEASONAL_RECIPES_LIMIT + 1):
        _recipe(db, live, f"מתכון {n}")
    _recipe(db, other, "סלט")
    _recipe(db, other, "טיוטה", published=False)
    _recipe(db, other, "בבדיקה", status="pending")
    _recipe(db, pending_business, "עסק לא מאושר")

    resp = client.get("/recipes/public")
    assert resp.status_code == 200
    rows = resp.json()
    assert all(set(row) == {"id", "producer_slug"} for row in rows)

    def own_list(producer):
        return {
            r["id"] for r in client.get(f"/producers/{producer.slug}/recipes").json()
        }

    for producer in (live, other):
        listed = {r["id"] for r in rows if r["producer_slug"] == producer.slug}
        assert listed == own_list(producer)
    assert len(rows) == producer_recipes.SEASONAL_RECIPES_LIMIT + 2
