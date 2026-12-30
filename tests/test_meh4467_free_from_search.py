"""MEH-4467 — «בלי X» in search means the text says «בלי X», not that «בלי» and
X are both somewhere in it.

On production (30/12/2026) «בלי בוטנים» found a shop that writes «בלי מלח» on
one product and sells peanuts in another, and «בלי ביצים» found egg farms. The
shops below are shaped like the real ones; the names are made up.
"""

import uuid

import pytest

from app.models.models import Product
from app.services import llm_query_fallback, semantic_search
from app.services.natural_search import parse_query
from app.services.search_service import SearchFilters, search
from app.services.spelling import correct_query
from conftest import make_category, make_producer


def _shop(db, name, description="", products=(), **cols):
    shop = make_producer(db, name=name, **cols)
    shop.description = description
    for product in products:
        product_name, text = product if isinstance(product, tuple) else (product, "")
        db.add(
            Product(
                id=uuid.uuid4(),
                producer_id=shop.id,
                name=product_name,
                description=text,
            )
        )
    db.commit()
    return shop


def _found(client, q):
    listing = client.get("/producers", params={"q": q})
    dropdown = client.get("/search", params={"q": q, "as_typed": True})
    assert listing.status_code == dropdown.status_code == 200
    names = {r["name"] for r in listing.json()}
    assert names == {r["name"] for r in dropdown.json()["producers"]}
    return names


def _products(client, q):
    resp = client.get("/search", params={"q": q, "as_typed": True})
    return {p["name"] for p in resp.json()["products"]}


# ── what must not be found ──────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("q", "description", "products"),
    [
        ("בלי בוטנים", "", [("תערובת", "קלויה בלי מלח"), "בוטנים לא קלויים"]),
        ("בלי ביצים", "ביצי מרעה, בלי הורמונים", ["ביצים אורגניות"]),
        ("בלי חלב", "קינוחים בלי אפייה וחלב טרי", []),
        ("ללא גלוטן", "ללא חומרים משמרים. בכוסמין יש גלוטן.", []),
        ("ללא לקטוז", "ללא סוכר, עם לקטוז", []),
        ("ללא תוספת סוכר", "ללא שמן ובתוספת סוכר חום", []),
        ("ללא חיטה", "ללא חומרים משמרים, קמח חיטה מלא", []),
        # a warning or a denial is not a claim
        ("צליאק", "לא מתאים לחולי צליאק", []),
        ("אלרגיה לאגוזים", "לא מתאים לאנשים עם אלרגיה לאגוזים", []),
        ("ללא גלוטן", "אין לנו כרגע מוצרים ללא גלוטן", []),
        ("ללא גלוטן", "המטבח אינו נטול גלוטן", []),
        # a longer word, one kind of milk, a list that can be read two ways
        ("ללא חלב", "ללא חלבון מן החי", []),
        ("ללא חלב", "גבינות ללא חלב פרה", []),
        ("בלי ביצים", "ללא סוכר וביצי חופש", []),
    ],
)
def test_the_words_apart_are_not_a_claim(client, db, q, description, products):
    _shop(db, "חנות אחת", description, products)
    assert _found(client, q) == set()
    assert _products(client, q) == set()


# ── what must stay found ────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "q",
    [
        "ללא גלוטן",
        "בלי גלוטן",
        "ללא-גלוטן",
        "gluten free",
        "צליאק",
        "לצליאקים",
        "אלרגיה לגלוטן",
    ],
)
@pytest.mark.parametrize(
    "text",
    [
        "מארז זוגי ללא גלוטן",
        "עוגה נטולת גלוטן, טרייה",
        "קמח מלא ללא־גלוטן",
        "ללא סוכר וללא גלוטן",
        "Gluten-Free cake",
        "לא מתוק, ללא גלוטן",
    ],
)
def test_a_claim_is_found_however_it_is_typed(client, db, q, text):
    _shop(db, "חנות אחת", "", [text])
    assert _found(client, q) == {"חנות אחת"}
    assert _products(client, q) == {text}


def test_a_denial_hides_only_the_claim_it_denies(client, db):
    _shop(db, "חנות אחת", "העוגיות ללא גלוטן. המטבח אינו נטול גלוטן.")
    assert _found(client, "ללא גלוטן") == {"חנות אחת"}


def test_a_claim_without_a_mark_is_found(client, db):
    _shop(db, "מאפייה", "לחם ללא שמרים", [])
    _shop(db, "אחרת", "ללא סוכר, עם שמרים", [])
    assert _found(client, "בלי שמרים") == {"מאפייה"}


# ── reading the query ───────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("q", "codes"),
    [
        ("בלי גלוטן וחלב", ["gluten_free", "milk"]),
        ("בלי גלוטן, חלב", ["gluten_free", "milk"]),
        ("ללא גלוטן וללא ביצים", ["gluten_free", "eggs"]),
        ("בלי ביצים או חלב ובוטנים", ["eggs", "milk", "peanuts"]),
        ("dairy free", ["milk"]),
        ("ללא חיטה", ["חיטה"]),
        ("ללא־חיטה", ["חיטה"]),
    ],
)
def test_every_avoided_thing_is_read_as_avoided(q, codes):
    assert [g.code for g in parse_query(q).groups] == codes


def test_a_product_after_the_phrase_is_still_a_product():
    groups = parse_query("בלי גלוטן ולחם").groups
    assert [g.kind for g in groups] == ["diet", "text"]


def test_a_misspelt_word_after_bli_is_still_corrected(db):
    _shop(db, "חנות", "", ["ממרח בוטנים"])
    assert correct_query(db, "בלי בותנים") == "בלי בוטנים"


# ── the looser answers may not loosen it ────────────────────────────────────


def test_meaning_and_model_answers_keep_the_allergy(db, monkeypatch):
    bakery = make_category(db, name="עוגות")
    eggs = _shop(db, "עוגות עם ביצים", "", ["עוגת ביצים"], category=bakery)
    free = _shop(db, "קונדיטוריה", "", ["טארט ללא ביצים"], category=bakery)
    asked = SearchFilters(search_q="פבלובה בלי ביצים")

    monkeypatch.setattr(
        semantic_search, "rank", lambda db, text: [(eggs.id, 0.9), (free.id, 0.5)]
    )
    assert [r.name for r in search(db, asked)[0]] == ["קונדיטוריה"]

    monkeypatch.setattr(semantic_search, "rank", lambda db, text: [])
    monkeypatch.setattr(llm_query_fallback, "phrases_for", lambda q: ("עוגות",))
    assert [r.name for r in search(db, asked)[0]] == ["קונדיטוריה"]
