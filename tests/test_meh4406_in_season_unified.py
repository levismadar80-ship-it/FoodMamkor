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


def test_the_admin_hint_names_the_months_the_code_uses():
    # Reads message text on purpose: no code renders the months, the hint
    # spells them out, and nothing else ties the two (review of #6505).
    he = json.loads((Path(__file__).resolve().parents[1] / "frontend/messages/he.json").read_text("utf-8"))
    note = he["admin"]["producers"]["form"]["fields"]["in_season_until_hint"]
    assert cert_badges.SEASON_MONTHS["honey"] == frozenset({8, 9})
    assert cert_badges.SEASON_MONTHS["oil"] == frozenset({11, 12, 1})
    assert "דבש (אוגוסט וספטמבר)" in note
    assert "שמן זית (נובמבר עד ינואר)" in note


# MEH-4406: fruit and vegetables, read from the business's own product names.
def _with_product(db, *, name, slug, product):
    from app.models.catalog import Product

    p = _in_category(db, name=name, slug=slug)
    db.add(Product(producer_id=p.id, name=product))
    db.commit()
    return p


def _row(client, name, params=None):
    rows = client.get("/producers", params=params or {}).json()
    return next(r for r in rows if r["name"] == name)


def test_strawberries_are_in_season_in_december(db, client, monkeypatch):
    _freeze(monkeypatch, DECEMBER)
    _with_product(db, name="משק התותים", slug="fruit", product="תותים מהשדה")
    assert "משק התותים" in _names(client, {"in_season": "true"})
    assert _row(client, "משק התותים")["in_season"] == "fruit"


def test_strawberries_are_out_of_season_in_june(db, client, monkeypatch):
    _freeze(monkeypatch, JUNE)
    _with_product(db, name="משק התותים", slug="fruit", product="תותים מהשדה")
    assert "משק התותים" not in _names(client, {"in_season": "true"})
    assert _row(client, "משק התותים")["in_season"] is None


def test_a_vegetable_crop_wears_the_vegetable_badge(db, client, monkeypatch):
    _freeze(monkeypatch, date(2026, 7, 5))
    _with_product(db, name="ירקות הגליל", slug="veg", product="תירס מתוק")
    assert _row(client, "ירקות הגליל")["in_season"] == "veg"


def test_a_crop_word_outside_fruit_and_veg_does_not_count(db, client, monkeypatch):
    # A bakery's strawberry cake is not a strawberry in season.
    _freeze(monkeypatch, DECEMBER)
    _with_product(db, name="מאפיית הכפר", slug="bread", product="עוגת תותים")
    assert "מאפיית הכפר" not in _names(client, {"in_season": "true"})


def test_crop_kind_reads_the_month_and_the_kind():
    from app.services.produce_season import crop_kind

    assert crop_kind("תותים", 1) == "fruit"
    assert crop_kind("תותים", 7) is None
    assert crop_kind("ארטישוק", 3) == "veg"
    assert crop_kind("דלעות ערמונים", 10) == "veg"
    assert crop_kind("עגבניות שרי", 7) is None  # grown all year: no badge


def test_a_crop_in_the_description_counts_when_no_product_is_listed(
    db, client, monkeypatch
):
    # Real shape (משתלת אוהד, 14/12): no product list, crops in the description.
    _freeze(monkeypatch, DECEMBER)
    p = _in_category(db, name="משתלת הפרי", slug="fruit")
    p.description = "בימים אלה במקרר: פג׳ויה, אבוקדו, פומלה ולימונים."
    db.commit()
    assert "משתלת הפרי" in _names(client, {"in_season": "true"})
    assert _row(client, "משתלת הפרי")["in_season"] == "fruit"


def test_a_word_that_is_also_a_crop_does_not_count_in_the_description(
    db, client, monkeypatch
):
    # «מלון» is a melon and a hotel; in July only a product name may say melon.
    _freeze(monkeypatch, date(2026, 7, 5))
    p = _in_category(db, name="פירות המלון", slug="fruit")
    p.description = "המשק נמצא ליד המלון בקיבוץ."
    db.commit()
    assert "פירות המלון" not in _names(client, {"in_season": "true"})
    assert _row(client, "פירות המלון")["in_season"] is None


def test_crop_kind_in_a_description_skips_words_that_are_also_names():
    from app.services.produce_season import crop_kind

    assert crop_kind("ליד המלון", 7, description=True) is None
    assert crop_kind("מלון כתום", 7) == "fruit"
    assert crop_kind("תמר מגדלת ירקות", 9, description=True) is None
    assert crop_kind("בתותים משתמשים בהדברה ביולוגית", 12, description=True) == "fruit"


def test_the_filter_and_the_badge_agree_in_every_month(db, client, monkeypatch):
    # The SQL clause (the filter) and the Python path (the badge) are two
    # readings of one table; over a whole year, incl. the year-wrapping crops.
    _with_product(db, name="משק השנה", slug="fruit", product="תותים ואבוקדו")
    _with_product(db, name="ירקות השנה", slug="veg", product="תירס")
    for month in range(1, 13):
        _freeze(monkeypatch, date(2026, month, 15))
        listed = _names(client, {"in_season": "true"})
        for name in ("משק השנה", "ירקות השנה"):
            badge = _row(client, name)["in_season"]
            assert (name in listed) is (badge is not None), (month, name)


def test_an_out_of_stock_crop_does_not_count(db, client, monkeypatch):
    from app.models.catalog import Product

    _freeze(monkeypatch, DECEMBER)
    p = _with_product(db, name="משק הגמר", slug="fruit", product="תותים")
    db.query(Product).filter(Product.producer_id == p.id).update({"in_stock": False})
    db.commit()
    assert "משק הגמר" not in _names(client, {"in_season": "true"})
    assert _row(client, "משק הגמר")["in_season"] is None


def test_a_crop_stem_counts_only_at_the_start_of_a_word():
    # Review of #6530: plain substring matching read «מתאנול» as figs and
    # «תותח» as strawberries. A stem counts at a word start, after up to two
    # prefix letters, and a few ordinary words that start with one are ruled out.
    from app.services.produce_season import crop_kind

    assert crop_kind("בתותים משתמשים בהדברה", 12, description=True) == "fruit"
    assert crop_kind("והרימונים", 10) == "fruit"
    assert crop_kind("תותח", 1) is None
    assert crop_kind("מתאנול", 7) is None
    assert crop_kind("תמרוקי טבע", 9) is None
    assert crop_kind("ענבל", 7) is None
    assert crop_kind("ענבים", 7) == "fruit"


def test_a_business_with_no_description_still_lists_by_its_products(
    db, client, monkeypatch
):
    # A NULL description must not turn the whole season test NULL.
    _freeze(monkeypatch, DECEMBER)
    p = _with_product(db, name="משק בלי תיאור", slug="fruit", product="תותים")
    p.description = None
    db.commit()
    assert "משק בלי תיאור" in _names(client, {"in_season": "true"})
    q = _in_category(db, name="משק ריק", slug="fruit")
    q.description = None
    db.commit()
    assert "משק ריק" not in _names(client, {"in_season": "true"})


def test_a_product_the_admin_hid_does_not_count(db, client, monkeypatch):
    from app.models.catalog import Product
    from app.utils.clock import utc_now

    _freeze(monkeypatch, DECEMBER)
    p = _with_product(db, name="משק המוסתר", slug="fruit", product="תותים")
    db.query(Product).filter(Product.producer_id == p.id).update(
        {"hidden_by_admin_at": utc_now()}
    )
    db.commit()
    assert "משק המוסתר" not in _names(client, {"in_season": "true"})
    assert _row(client, "משק המוסתר")["in_season"] is None
