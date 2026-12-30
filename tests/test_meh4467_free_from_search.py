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
from app.utils.clock import utc_now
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
        # the same in English (review of PR 8551), and a question
        ("ללא גלוטן", "Our kitchen is not gluten free", []),
        ("ללא גלוטן", "not a certified gluten-free bakery", []),
        ("בלי בוטנים", "", ["Cookies, not peanut-free"]),
        ("בלי בוטנים", "", ["Cake, isn't peanut free"]),
        ("בלי בוטנים", "", ["non-peanut-free granola"]),
        ("בלי בוטנים", "Peanut-free? Please ask us", []),
        ("ללא גלוטן", "לחם ללא גלוטן? לא אצלנו", []),
        # a claim beside its opposite: the warning wins
        ("בלי בוטנים", "", [("עוגה ללא בוטנים", "עלול להכיל בוטנים")]),
        ("בלי בוטנים", "", [("עוגה ללא בוטנים", "מכיל: חלב, ביצים, בוטנים")]),
        ("בלי בוטנים", "", [("Peanut-free bar", "May contain traces of peanuts")]),
        ("בלי ביצים", "", [("טארט ללא ביצים", "עקבות של ביצים")]),
        ("ללא גלוטן", "אפייה ללא גלוטן. המוצרים מכילים גלוטן", []),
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
        "ללא גלוטן, מכיל חלב וביצים",
        "לא מכיל גלוטן. ללא גלוטן",
        "Gluten free, does not contain gluten",
        "Not too sweet, gluten free",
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


def test_added_sugar_beside_natural_sugars_is_still_a_claim(client, db):
    _shop(db, "ריבות", "", [("ריבה ללא תוספת סוכר", "מכיל סוכרים באופן טבעי")])
    assert _found(client, "ללא סוכר") == {"ריבות"}


@pytest.mark.parametrize("column", ["allergens", "may_contain"])
def test_the_owners_declaration_wins_over_the_text(client, db, column):
    shop = _shop(db, "חנות אחת", "", ["עוגה ללא בוטנים"])
    assert _found(client, "בלי בוטנים") == {"חנות אחת"}
    setattr(shop.products[0], column, ["peanuts"])
    db.commit()
    assert _found(client, "בלי בוטנים") == set()
    assert _products(client, "בלי בוטנים") == set()


# ── one product for everything avoided ──────────────────────────────────────


def test_two_avoided_things_need_one_product(client, db):
    _shop(db, "מפוצלת", "", ["עוגייה ללא גלוטן", "מרק ללא חלב"])
    _shop(db, "מתאימה", "", ["עוגייה ללא גלוטן וללא חלב"])
    _shop(db, "כל החנות", "הכול ללא גלוטן", ["מרק ללא חלב"])
    both = "ללא גלוטן וללא חלב"
    assert _found(client, both) == {"מתאימה", "כל החנות"}
    assert _products(client, both) == {"עוגייה ללא גלוטן וללא חלב"}


def test_marks_and_texts_join_on_one_product_only(client, db):
    split = _shop(db, "מפוצלת", "", ["עוגייה", "מרק ללא חלב"])
    one = _shop(db, "מתאימה", "", ["עוגה ללא חלב"])
    next(p for p in split.products if p.name == "עוגייה").is_gluten_free = True
    one.products[0].is_gluten_free = True
    db.commit()
    assert _found(client, "ללא גלוטן וללא חלב") == {"מתאימה"}


def test_the_shops_claim_does_not_cover_a_product_declared_to_contain_it(client, db):
    shop = _shop(db, "חנות אחת", "עוגיות ללא גלוטן", ["מרק ללא חלב"])
    both = "ללא גלוטן וללא חלב"
    assert _found(client, both) == {"חנות אחת"}
    shop.products[0].allergens = ["gluten"]
    db.commit()
    assert _found(client, both) == set()


@pytest.mark.parametrize("says_it", ["allergens", "may_contain", "description"])
def test_a_shops_claim_needs_a_product_that_agrees(client, db, monkeypatch, says_it):
    """One avoided thing: the shop says «ללא בוטנים», its only product does not."""
    shop = _shop(db, "חנות אחת", "הכול ללא בוטנים", ["עוגה"])
    assert _found(client, "בלי בוטנים") == {"חנות אחת"}
    value = "מכיל: ביצים, בוטנים" if says_it == "description" else ["peanuts"]
    setattr(shop.products[0], says_it, value)
    db.commit()
    assert _found(client, "בלי בוטנים") == set()
    asked = SearchFilters(search_q="פבלובה בלי בוטנים")
    monkeypatch.setattr(semantic_search, "rank", lambda db, text: [(shop.id, 0.9)])
    assert search(db, asked)[0] == []
    monkeypatch.setattr(semantic_search, "rank", lambda db, text: [])
    monkeypatch.setattr(llm_query_fallback, "phrases_for", lambda q: ("עוגה",))
    assert search(db, asked)[0] == []

    # A second product that agrees: the shop has something to offer again.
    fine = Product(id=uuid.uuid4(), producer_id=shop.id, name="עוגיות")
    db.add(fine)
    db.commit()
    assert _found(client, "בלי בוטנים") == {"חנות אחת"}
    # Hidden from the page, it is nothing to offer.
    fine.hidden_by_admin_at = utc_now()
    db.commit()
    assert _found(client, "בלי בוטנים") == set()


def test_a_shop_with_no_products_is_taken_at_its_word(client, db):
    _shop(db, "בלי תפריט", "הכול ללא בוטנים")
    assert _found(client, "בלי בוטנים") == {"בלי תפריט"}


def test_the_looser_answer_also_needs_one_product(db, monkeypatch):
    split = _shop(db, "מפוצלת", "", ["עוגייה ללא גלוטן", "מרק ללא חלב"])
    one = _shop(db, "מתאימה", "", ["טארט ללא גלוטן וללא חלב"])
    asked = SearchFilters(search_q="פבלובה ללא גלוטן וללא חלב")
    monkeypatch.setattr(
        semantic_search, "rank", lambda db, text: [(split.id, 0.9), (one.id, 0.5)]
    )
    assert [r.name for r in search(db, asked)[0]] == ["מתאימה"]
    monkeypatch.setattr(semantic_search, "rank", lambda db, text: [])
    monkeypatch.setattr(llm_query_fallback, "phrases_for", lambda q: ("עוגייה", "טארט"))
    assert [r.name for r in search(db, asked)[0]] == ["מתאימה"]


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
