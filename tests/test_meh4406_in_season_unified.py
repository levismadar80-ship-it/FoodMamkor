"""
Module:   test_meh4406_in_season_unified
Purpose:  One meaning of "in season now" across the site: `?in_season=true`
          and `/recipes/in-season` match the editor's mark OR the calendar
          season of the business's category (the same rule as the card's
          «בעונה» badge, cert_badges.SEASON_MONTHS).
Touches:  The test DB via `db`; HTTP through `client`.
Related:  backend/app/services/cert_badges.py (in_season_now_clause);
          backend/app/services/producer_listing.py (the in_season branch);
          backend/app/routers/producer_recipes.py (list_in_season_recipes).
History:  MEH-4406 (creation, 14/12: the season hub, one definition).
"""

import json
from datetime import date
from pathlib import Path
from uuid import uuid4

from conftest import make_category, make_producer

from app.models.models import Category, ProducerRecipe
from app.services import cert_badges

SEPTEMBER = date(2026, 9, 10)
JUNE = date(2026, 6, 10)
DECEMBER = date(2026, 12, 2)


def _freeze(monkeypatch, day):
    monkeypatch.setattr(cert_badges, "israel_today", lambda: day)


def _category(db, slug):
    """One category per slug: `categories.slug` is unique (uq_categories_slug)."""
    cat = db.query(Category).filter(Category.slug == slug).first()
    if cat is None:
        cat = make_category(db, name=f"קטגוריה {uuid4().hex[:6]}")
        cat.slug = slug
        db.commit()
    return cat


def _in_category(db, *, name, slug, description="Test producer"):
    cat = _category(db, slug)
    p = make_producer(db, name=name, category=cat)
    p.description = description
    p.slug = f"biz-{uuid4().hex[:8]}"
    db.commit()
    return p


def _names(client, params):
    r = client.get("/producers", params=params)
    assert r.status_code == 200, r.text
    return {row["name"] for row in r.json()}


def test_honey_is_in_season_in_september_without_a_mark(db, client, monkeypatch):
    _freeze(monkeypatch, SEPTEMBER)
    _in_category(db, name="מכוורת הגליל", slug="honey")
    assert "מכוורת הגליל" in _names(client, {"in_season": "true"})
    assert "מכוורת הגליל" not in _names(client, {"in_season": "false"})


def test_honey_is_out_of_season_in_june(db, client, monkeypatch):
    _freeze(monkeypatch, JUNE)
    _in_category(db, name="מכוורת הגליל", slug="honey")
    assert "מכוורת הגליל" not in _names(client, {"in_season": "true"})
    assert "מכוורת הגליל" in _names(client, {"in_season": "false"})


def test_oil_needs_the_olive_in_its_own_words(db, client, monkeypatch):
    _freeze(monkeypatch, DECEMBER)
    _in_category(db, name="בית בד", slug="oil", description="שמן זית כתית")
    _in_category(db, name="שמן שומשום", slug="oil", description="טחינה ושמן")
    names = _names(client, {"in_season": "true"})
    assert "בית בד" in names
    assert "שמן שומשום" not in names
    assert "שמן שומשום" in _names(client, {"in_season": "false"})


def test_the_editor_mark_still_counts_out_of_the_calendar(db, client, monkeypatch):
    _freeze(monkeypatch, JUNE)
    p = make_producer(db, name="תאנים")
    p.in_season_until = date(2026, 7, 1)
    db.commit()
    assert "תאנים" in _names(client, {"in_season": "true"})


def test_in_season_recipes_include_a_calendar_season_business(db, client, monkeypatch):
    _freeze(monkeypatch, SEPTEMBER)
    honey = _in_category(db, name="מכוורת", slug="honey")
    other = _in_category(db, name="מאפייה", slug="bread")
    for p, title in ((honey, "עוגת דבש"), (other, "לחם")):
        db.add(
            ProducerRecipe(
                producer_id=p.id,
                title=title,
                ingredients="א" * 20,
                instructions="ב" * 20,
                moderation_status="approved",
                published=True,
            )
        )
    db.commit()
    titles = [r["title"] for r in client.get("/recipes/in-season").json()]
    assert titles == ["עוגת דבש"]


def test_the_page_note_names_the_months_the_code_uses():
    # Reads message text on purpose: no code renders the months, the note
    # spells them out, and nothing else ties the two (review of #6505).
    he = json.loads((Path(__file__).resolve().parents[1] / "frontend/messages/he.json").read_text("utf-8"))
    note = he["season_page"]["businesses_note"]
    assert cert_badges.SEASON_MONTHS["honey"] == frozenset({8, 9})
    assert cert_badges.SEASON_MONTHS["oil"] == frozenset({11, 12, 1})
    assert "דבש באוגוסט ובספטמבר" in note
    assert "שמן זית מנובמבר עד ינואר" in note
