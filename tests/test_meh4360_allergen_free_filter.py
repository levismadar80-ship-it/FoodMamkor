"""MEH-4360 — GET /producers?allergen_free=… for the «התאמה אישית» quiz.

A business matches when ONE of its products is declared free of EVERY asked
allergen: a filled list (or «אין אלרגנים»), the code in neither «מכיל» nor
«עלול להכיל», not a draft. A product with no list never counts — the owner said
nothing, and nothing is not "free of".

Fixture:
    safe_both     — one product, allergens [gluten]: free of peanuts AND sesame
    split         — product A has sesame, product B has peanuts: no ONE product
                    is free of both, so it matches each code alone, not the pair
    trace         — allergens [gluten], may_contain [peanuts]
    declared_none — no_allergens = True, allergens NULL
    unfilled      — allergens NULL, no_allergens False
    draft_only    — allergens [gluten] on a draft product
"""

import uuid

import pytest

from app.models.models import Product
from conftest import make_producer


def _product(db, producer, name, **cols):
    db.add(Product(id=uuid.uuid4(), producer_id=producer.id, name=name, **cols))


@pytest.fixture
def world(db):
    safe_both = make_producer(db, name="מאפה בטוח", city="חולון")
    _product(db, safe_both, "לחם", allergens=["gluten"])

    split = make_producer(db, name="מאפה מפוצל", city="חולון")
    _product(db, split, "חלה", allergens=["sesame"])
    _product(db, split, "עוגיה", allergens=["peanuts"])

    trace = make_producer(db, name="עוגיות השוק", city="חולון")
    _product(db, trace, "עוגיות", allergens=["gluten"], may_contain=["peanuts"])

    declared_none = make_producer(db, name="ירקות טריים", city="חולון")
    _product(db, declared_none, "מלפפון", no_allergens=True)

    unfilled = make_producer(db, name="עוגיות הרחוב", city="חולון")
    _product(db, unfilled, "עוגיות קוקוס")

    draft_only = make_producer(db, name="טיוטה", city="חולון")
    _product(db, draft_only, "לחם", allergens=["gluten"], is_draft=True)
    db.commit()


def _names(client, *codes):
    resp = client.get("/producers", params={"allergen_free": list(codes)})
    assert resp.status_code == 200, resp.text
    return {r["name"] for r in resp.json()}


def test_one_code(client, world):
    # trace says «עלול להכיל בוטנים»; unfilled said nothing; a draft is unseen.
    assert _names(client, "peanuts") == {"מאפה בטוח", "מאפה מפוצל", "ירקות טריים"}


def test_two_codes_need_one_product_free_of_both(client, world):
    # split has a sesame-free product and a peanut-free product, but no product
    # free of both: someone allergic to both has nothing safe there.
    assert _names(client, "peanuts", "sesame") == {"מאפה בטוח", "ירקות טריים"}


def test_contains_excludes(client, world):
    assert "מאפה מפוצל" in _names(client, "eggs")
    assert "מאפה מפוצל" in _names(client, "sesame")  # its עוגיה has no sesame
    assert "מאפה בטוח" not in _names(client, "gluten")


def test_absent_param_filters_nothing(client, world):
    resp = client.get("/producers")
    assert {r["name"] for r in resp.json()} >= {"עוגיות הרחוב", "עוגיות השוק"}


@pytest.mark.parametrize("bad", [["peanut"], ["PEANUTS"], ["peanuts", "x"]])
def test_unknown_code_is_422(client, bad):
    resp = client.get("/producers", params={"allergen_free": bad})
    assert resp.status_code == 422
    assert resp.json()["detail"]["code"] == "allergen_code_unknown"
    assert resp.json()["detail"]["message"] == "קוד אלרגן לא מוכר"


def test_too_many_codes_is_422(client):
    resp = client.get("/producers", params={"allergen_free": ["peanuts"] * 16})
    assert resp.status_code == 422


def test_combines_with_city(client, db, world):
    other = make_producer(db, name="מאפה חיפה", city="חיפה")
    _product(db, other, "לחם", allergens=["gluten"])
    db.commit()
    resp = client.get(
        "/producers", params={"allergen_free": ["peanuts"], "city": "חיפה"}
    )
    assert {r["name"] for r in resp.json()} == {"מאפה חיפה"}
