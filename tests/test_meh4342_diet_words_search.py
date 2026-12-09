"""MEH-4342 — diet and allergen-free words in the search box.

«עוגה טבעונית» used to be two text words: a business that ticked «טבעוני» on
its cake but never wrote the word was not found. The search now reads the
phrase the way the «טבעוני» chip does (producer_listing.diet_axis_condition),
OR-ed with the words' text, on both search paths: the hero dropdown
(GET /search) and the results page (GET /producers).

Fixture (one world for every test):
    vegan_cake   — «עוגת שוקולד», ticked is_vegan, never writes «טבעוני»
    plain_cake   — «עוגת גבינה», no tag
    gf_bread     — «לחם כוסמין», ticked is_gluten_free, in Haifa
    no_peanuts   — «עוגיות», allergens = [gluten], may_contain NULL
    peanut_trace — «עוגיות», allergens = [gluten], may_contain = [peanuts]
    unfilled     — «עוגיות», allergens NULL («לא ציין»)
    says_vegan   — no tag, but its product's description says «טבעוני»
"""

import uuid

import pytest

from app.models.models import Product
from app.services.natural_search import fallback_queries, parse_query
from conftest import make_producer


def _product(db, producer, name, description="", **cols):
    db.add(
        Product(
            id=uuid.uuid4(),
            producer_id=producer.id,
            name=name,
            description=description,
            **cols,
        )
    )


def _world(db):
    vegan_cake = make_producer(db, name="מאפה הגן", city="חולון")
    _product(db, vegan_cake, "עוגת שוקולד", is_vegan=True)

    plain_cake = make_producer(db, name="קונדיטוריית הכיכר", city="חולון")
    _product(db, plain_cake, "עוגת גבינה")

    gf_bread = make_producer(db, name="מאפיית הכרמל", city="חיפה")
    _product(db, gf_bread, "לחם כוסמין", is_gluten_free=True)

    no_peanuts = make_producer(db, name="עוגיות סבתא", city="רמת גן")
    _product(db, no_peanuts, "עוגיות חמאה", allergens=["gluten"])

    peanut_trace = make_producer(db, name="עוגיות השוק", city="רמת גן")
    _product(
        db, peanut_trace, "עוגיות שיבולת", allergens=["gluten"], may_contain=["peanuts"]
    )

    unfilled = make_producer(db, name="עוגיות הרחוב", city="רמת גן")
    _product(db, unfilled, "עוגיות קוקוס")

    says_vegan = make_producer(db, name="ירוק בצלחת", city="חולון")
    _product(db, says_vegan, "קציצות עדשים", description="הכל טבעוני")
    db.commit()
    return {
        k: v.name
        for k, v in {
            "vegan_cake": vegan_cake,
            "plain_cake": plain_cake,
            "gf_bread": gf_bread,
            "no_peanuts": no_peanuts,
            "peanut_trace": peanut_trace,
            "unfilled": unfilled,
            "says_vegan": says_vegan,
        }.items()
    }


def _dropdown(client, q):
    resp = client.get("/search", params={"q": q})
    assert resp.status_code == 200, resp.text
    return resp.json()


def _listing(client, q):
    resp = client.get("/producers", params={"q": q})
    assert resp.status_code == 200, resp.text
    return {r["name"] for r in resp.json()}


# ── how a query is read ─────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("query", "kind", "code"),
    [
        ("טבעונית", "diet", "vegan"),
        ("vegan", "diet", "vegan"),
        ("צמחוניים", "diet", "vegetarian"),
        ("ללא גלוטן", "diet", "gluten_free"),
        ("ללא-גלוטן", "diet", "gluten_free"),
        ("gluten free", "diet", "gluten_free"),
        ("צליאק", "diet", "gluten_free"),
        ("בלי לקטוז", "diet", "lactose_free"),
        ("ללא תוספת סוכר", "diet", "no_added_sugar"),
        ("בלי בוטנים", "allergen", "peanuts"),
        ("אלרגיה לשומשום", "allergen", "sesame"),
        ("נטול אגוזי עץ", "allergen", "tree_nuts"),
        ("ללא ביצים", "allergen", "eggs"),
    ],
)
def test_phrase_reads_as_its_tag(query, kind, code):
    groups = parse_query(query).groups
    assert [(g.kind, g.code) for g in groups] == [(kind, code)]


@pytest.mark.parametrize("query", ["ביצים חופש", "חלב עיזים", "שוקולד חלב"])
def test_a_bare_allergen_word_is_a_product(query):
    """«ביצים» alone is what she wants to buy, not what she avoids."""
    assert {g.kind for g in parse_query(query).groups} == {"text"}


def test_low_carb_is_not_a_search_tag():
    """MEH-2047 withdrew «דל פחמימות» as a claim."""
    assert {g.kind for g in parse_query("דל פחמימות").groups} == {"text"}


def test_a_diet_phrase_after_five_words_is_kept():
    """The 5-word cap drops plain words, never the medical part."""
    groups = parse_query("עוגת שוקולד מריר ביתית טעימה ללא גלוטן").groups
    assert ("diet", "gluten_free") in [(g.kind, g.code) for g in groups]
    assert sum(len(g.words) for g in groups) <= 5


def test_fallback_never_drops_the_diet_phrase():
    # The first candidate is the other keyboard layout (MEH-3415), not a
    # relaxation; only the Hebrew re-spellings are word drops.
    tried = [
        t
        for t in fallback_queries("עוגה שוקולד מריר ללא גלוטן")
        if any("\u05d0" <= c <= "\u05ea" for c in t)
    ]
    assert len(tried) >= 2, tried
    assert all("ללא גלוטן" in t for t in tried), tried


# ── the results page (GET /producers) ───────────────────────────────────────


class TestListing:
    def test_tagged_business_found_without_the_word(self, client, db):
        w = _world(db)
        assert _listing(client, "עוגה טבעונית") == {w["vegan_cake"]}

    def test_the_words_text_still_counts(self, client, db):
        w = _world(db)
        assert w["says_vegan"] in _listing(client, "טבעוני")
        assert w["vegan_cake"] in _listing(client, "טבעוני")
        assert w["plain_cake"] not in _listing(client, "טבעוני")

    def test_diet_and_city_together(self, client, db):
        w = _world(db)
        assert _listing(client, "ללא גלוטן חיפה") == {w["gf_bread"]}

    def test_allergen_free_needs_the_owners_declaration(self, client, db):
        w = _world(db)
        found = _listing(client, "עוגיות בלי בוטנים")
        assert w["no_peanuts"] in found
        assert w["peanut_trace"] not in found  # «עלול להכיל» בוטנים
        assert w["unfilled"] not in found  # «לא ציין» is not «אין»

    def test_gluten_in_allergens_is_not_gluten_free(self, client, db):
        """«ללא גלוטן» is the diet tag: the bread that ticked it is found
        without the words; cookies that declare «מכיל גלוטן» are not."""
        w = _world(db)
        found = _listing(client, "ללא גלוטן")
        assert w["gf_bread"] in found
        assert not found & {w["no_peanuts"], w["peanut_trace"], w["unfilled"]}

    def test_explicit_no_allergens_counts_as_free(self, client, db):
        """MEH-3445 «אין במוצר אלרגנים מהרשימה», with both lists NULL."""
        biz = make_producer(db, name="ממתקי השדה", city="רמת גן")
        _product(db, biz, "עוגיות טחינה", no_allergens=True)
        db.commit()
        assert "ממתקי השדה" in _listing(client, "עוגיות בלי בוטנים")

    def test_contains_the_allergen_is_excluded(self, client, db):
        """Declared in «מכיל» (allergens), not only «עלול להכיל»."""
        biz = make_producer(db, name="עוגיות הביצה", city="רמת גן")
        _product(db, biz, "עוגיות וניל", allergens=["eggs"])
        no_eggs = make_producer(db, name="עוגיות בלי", city="רמת גן")
        _product(db, no_eggs, "עוגיות קינמון", allergens=["gluten"])
        db.commit()
        found = _listing(client, "עוגיות בלי ביצים")
        assert "עוגיות בלי" in found
        assert "עוגיות הביצה" not in found

    def test_a_draft_product_does_not_count(self, client, db):
        biz = make_producer(db, name="מאפה הטיוטה", city="רמת גן")
        _product(db, biz, "עוגיות פרג", allergens=["gluten"], is_draft=True)
        _product(db, biz, "עוגיות פרג גדולות", allergens=["peanuts"])
        db.commit()
        dropdown = _dropdown(client, "עוגיות בלי בוטנים")
        assert "עוגיות פרג" not in {p["name"] for p in dropdown["products"]}
        assert "מאפה הטיוטה" not in _listing(client, "עוגיות בלי בוטנים")

    def test_matches_the_chip(self, client, db):
        """The word and the «טבעוני» chip read one condition."""
        _world(db)
        chip = client.get("/producers", params={"vegan": "true"}).json()
        assert _listing(client, "vegan") >= {r["name"] for r in chip}


# ── the hero dropdown (GET /search) ─────────────────────────────────────────


class TestDropdown:
    def test_products_filtered_on_the_product_itself(self, client, db):
        _world(db)
        body = _dropdown(client, "עוגה טבעונית")
        assert [p["name"] for p in body["products"]] == ["עוגת שוקולד"]

    def test_diet_word_alone_still_lists_products(self, client, db):
        _world(db)
        names = {p["name"] for p in _dropdown(client, "טבעוני")["products"]}
        assert names == {"עוגת שוקולד", "קציצות עדשים"}

    def test_english_diet_words_filter_products(self, client, db):
        _world(db)
        names = {p["name"] for p in _dropdown(client, "gluten free")["products"]}
        assert names == {"לחם כוסמין"}

    def test_allergen_free_products(self, client, db):
        _world(db)
        names = {p["name"] for p in _dropdown(client, "עוגיות בלי בוטנים")["products"]}
        assert names == {"עוגיות חמאה"}
