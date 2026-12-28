"""MEH-4095 — natural multi-word search.

Sapir's screenshot (1/12/2026): «משלוח שמן זית אשדוד» answered «אין תוצאות»
while three olive-oil businesses deliver to Ashdod. The query is a product
(שמן זית), a place (אשדוד) and a way to receive it (משלוח); every word had to
appear in a business's text. These tests pin the new reading on both search
paths: the hero dropdown (GET /search) and the results page (GET /producers).

Fixture (one world for every test):
    nationwide  — olive oil, delivers to the whole country (no area rows)
    to_ashdod   — olive oil, delivers to Ashdod by an area row
    far_oil     — olive oil in Kiryat Shmona, no delivery, a pickup point there
    ashdod_bread— IN Ashdod, sells bread only
    eggs        — product «ביצים חופש»
    challah     — product «חלות שבת»; its name and description never say חלה
"""

import uuid

from app.models.models import Product, ProducerLocation
from app.services.natural_search import fallback_queries, parse_query
from conftest import make_producer

QUERY = "משלוח שמן זית אשדוד"


def _product(db, producer, name):
    db.add(Product(id=uuid.uuid4(), producer_id=producer.id, name=name, description=""))


def _world(db):
    nationwide = make_producer(db, name="משק הגבעה", city="בנימינה-גבעת עדה")
    nationwide.offers_delivery = True
    nationwide.delivery_nationwide = True
    _product(db, nationwide, "שמן זית כתית")

    to_ashdod = make_producer(
        db, name="כרם הדרום", city="גדרה", delivery_cities=["אשדוד"]
    )
    _product(db, to_ashdod, "שמן זית")

    far_oil = make_producer(db, name="בית הבד הצפוני", city="קריית שמונה")
    _product(db, far_oil, "שמן זית")
    db.add(
        ProducerLocation(
            producer_id=far_oil.id,
            kind="pickup",
            city="קריית שמונה",
            label="נקודת איסוף",
            lat=33.2,
            lng=35.57,
        )
    )

    ashdod_bread = make_producer(db, name="מאפיית החוף", city="אשדוד")
    _product(db, ashdod_bread, "לחם כפרי")

    eggs = make_producer(db, name="לול המושב", city="פרדס חנה-כרכור")
    _product(db, eggs, "ביצים חופש")

    challah = make_producer(db, name="מאפיית השבת", city="חולון")
    _product(db, challah, "חלות שבת")
    db.commit()
    return {
        "nationwide": nationwide.name,
        "to_ashdod": to_ashdod.name,
        "far_oil": far_oil.name,
        "ashdod_bread": ashdod_bread.name,
        "eggs": eggs.name,
        "challah": challah.name,
    }


def _dropdown(client, q, **params):
    resp = client.get("/search", params={"q": q, **params})
    assert resp.status_code == 200, resp.text
    return resp.json()


def _names(rows):
    return {r["name"] for r in rows}


def _listing(client, q):
    resp = client.get("/producers", params={"q": q})
    assert resp.status_code == 200, resp.text
    return _names(resp.json())


# ── the screenshot ──────────────────────────────────────────────────────────


class TestScreenshotQuery:
    def test_dropdown_finds_both_olive_oil_businesses_reaching_ashdod(self, client, db):
        w = _world(db)
        body = _dropdown(client, QUERY)
        assert _names(body["producers"]) == {w["nationwide"], w["to_ashdod"]}
        assert body["corrected_query"] is None  # the full query matched

    def test_dropdown_products_come_only_from_those_businesses(self, client, db):
        w = _world(db)
        body = _dropdown(client, QUERY)
        sellers = {p["producer_name"] for p in body["products"]}
        assert sellers == {w["nationwide"], w["to_ashdod"]}

    def test_dropdown_offers_the_named_city(self, client, db):
        _world(db)
        assert "אשדוד" in _dropdown(client, QUERY)["cities"]

    def test_results_page_matches_the_dropdown(self, client, db):
        w = _world(db)
        assert _listing(client, QUERY) == {w["nationwide"], w["to_ashdod"]}

    def test_located_in_the_city_counts_without_the_product(self, client, db):
        """The bakery is IN Ashdod but sells no olive oil — AND still holds."""
        w = _world(db)
        assert w["ashdod_bread"] not in _listing(client, "שמן זית אשדוד")
        assert w["ashdod_bread"] in _listing(client, "לחם אשדוד")


# ── how the city is written ─────────────────────────────────────────────────


class TestCitySpellings:
    def test_prefix_hyphen_and_abbreviation_reach_tel_aviv(self, client, db):
        w = _world(db)
        for q in ("שמן זית בתל אביב", "שמן זית תל-אביב", 'שמן זית ת"א'):
            # Only the nationwide business reaches Tel Aviv.
            assert _listing(client, q) == {w["nationwide"]}, q

    def test_a_place_is_never_dropped(self, client, db):
        """«גבינה חיפה» rule (MEH-1664 test_5): no answer from another city,
        even in the dropdown, which may drop words."""
        _world(db)
        body = _dropdown(client, "לחם קריית שמונה")
        assert body["producers"] == []
        assert body["corrected_query"] is None


# ── delivery / pickup / filler words ────────────────────────────────────────


class TestIntentWords:
    def test_delivery_word_filters_to_businesses_that_deliver(self, client, db):
        w = _world(db)
        assert _listing(client, "שמן זית משלוחים") == {w["nationwide"], w["to_ashdod"]}
        assert _listing(client, "שמן זית עד הבית") == {w["nationwide"], w["to_ashdod"]}

    def test_pickup_phrase_filters_to_a_pickup_point(self, client, db):
        w = _world(db)
        assert _listing(client, "שמן זית איסוף עצמי") == {w["far_oil"]}

    def test_filler_words_do_not_empty_the_search(self, client, db):
        w = _world(db)
        oil = {w["nationwide"], w["to_ashdod"], w["far_oil"]}
        assert _listing(client, "שמן זית קרוב אליי") == oil
        assert _listing(client, "איפה קונים שמן זית") == oil

    def test_a_query_of_only_filler_is_searched_as_typed(self, client, db):
        _world(db)
        assert _listing(client, "איפה") == set()


# ── singular / plural ───────────────────────────────────────────────────────


class TestNumber:
    def test_singular_finds_plural(self, client, db):
        w = _world(db)
        assert _listing(client, "ביצה") == {w["eggs"]}
        assert _listing(client, "חלה") == {w["challah"]}

    def test_dropdown_finds_a_business_by_its_product(self, client, db):
        """Before MEH-4095 the dropdown's business group read name +
        description + tagline only."""
        w = _world(db)
        assert _names(_dropdown(client, "חלה")["producers"]) == {w["challah"]}


# ── fallback in the dropdown only ───────────────────────────────────────────


class TestFallback:
    def test_dropdown_drops_the_last_words_and_says_so(self, client, db):
        w = _world(db)
        body = _dropdown(client, "שמן זית מעולה במיוחד")
        assert body["corrected_query"] == "שמן זית"
        assert _names(body["producers"]) == {
            w["nationwide"],
            w["to_ashdod"],
            w["far_oil"],
        }

    def test_dropdown_fallback_keeps_the_city(self, client, db):
        """Review finding: the named city used to count as a hit, so a miss
        with a city never reached the fallback."""
        w = _world(db)
        body = _dropdown(client, "שמן זית מעולה אשדוד")
        assert body["corrected_query"] == "שמן זית אשדוד"
        assert _names(body["producers"]) == {w["nationwide"], w["to_ashdod"]}
        assert "אשדוד" in body["cities"]

    def test_search_as_typed_skips_the_fallback(self, client, db):
        _world(db)
        body = _dropdown(client, "שמן זית מעולה במיוחד", as_typed=True)
        assert body["producers"] == []
        assert body["corrected_query"] is None

    def test_results_page_never_swaps_the_query_silently(self, client, db):
        _world(db)
        assert _listing(client, "שמן זית מעולה במיוחד") == set()


# ── the parser itself (no DB) ───────────────────────────────────────────────


class TestParse:
    def test_screenshot_query_groups(self):
        parsed = parse_query(QUERY)
        assert [(g.kind, " ".join(g.words)) for g in parsed.groups] == [
            ("delivery", "משלוח"),
            ("text", "שמן"),
            ("text", "זית"),
            ("city", "אשדוד"),
        ]
        assert parsed.city == "אשדוד"

    def test_city_spellings_resolve_to_one_name(self):
        for q in ("בתל אביב", "תל-אביב", 'ת"א'):
            assert parse_query(q).city == "תל אביב-יפו", q

    def test_a_word_inside_a_longer_word_is_not_a_city(self):
        assert parse_query("מלודיה").city is None

    def test_fallback_order_keeps_city_and_one_text_word(self):
        # The first candidate is MEH-3415's other-keyboard reading; the
        # word drops follow, city kept to the end.
        candidates = list(fallback_queries("משלוח שמן זית אשדוד"))
        assert candidates[1:] == ["משלוח שמן אשדוד", "שמן אשדוד"]


# ── stage 2: regions and English words ──────────────────────────────────────


class TestRegionsAndEnglish:
    def test_region_word_reaches_its_cities(self, client, db):
        w = _world(db)
        # Kiryat Shmona is in «הצפון»; the nationwide one reaches it too.
        assert _listing(client, "שמן זית בגליל") == {w["nationwide"], w["far_oil"]}
        # Ashdod is in «הדרום»: located there, or delivering there.
        assert _listing(client, "שמן זית נגב") == {w["nationwide"], w["to_ashdod"]}

    def test_region_word_alone_lists_the_region(self, client, db):
        w = _world(db)
        assert w["ashdod_bread"] in _listing(client, "נגב")
        assert w["far_oil"] not in _listing(client, "נגב")

    def test_english_word_reads_as_hebrew(self, client, db):
        w = _world(db)
        assert _listing(client, "olive oil") == {
            w["nationwide"],
            w["to_ashdod"],
            w["far_oil"],
        }
        assert _listing(client, "eggs") == {w["eggs"]}

    def test_english_text_as_typed_still_matches(self, client, db):
        shop = make_producer(db, name="Shira's Cakes", city="חולון")
        db.commit()
        assert shop.name in _listing(client, "Shira's cakes")

    def test_parse_region_and_english(self):
        parsed = parse_query("honey בנגב")
        kinds = [g.kind for g in parsed.groups]
        assert kinds == ["text", "region"]
        assert parsed.text_words == ["דבש"]
        assert "אשדוד" in parsed.place_cities


def test_the_same_diet_twice_is_one_condition():
    groups = parse_query("טבעוני טבעוני ללא גלוטן טבעוני ללא גלוטן").groups
    assert [(g.kind, g.code) for g in groups] == list(
        dict.fromkeys((g.kind, g.code) for g in groups)
    )
    assert len(groups) == 2
