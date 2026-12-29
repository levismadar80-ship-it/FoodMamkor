"""15/12 (Baymard autocomplete) — a name match ranks above a description match.

«דבש» listed «דמו גולדן» (honey only in its description) above «כוורת הדבש»,
because every business after the exact name was sorted alphabetically.
"""

from conftest import make_producer


def _names(client, q):
    r = client.get("/search", params={"q": q})
    assert r.status_code == 200
    return [p["name"] for p in r.json()["producers"]]


def test_name_match_before_description_match(client, db):
    body = make_producer(db, name="אאא משק", city="חיפה")
    body.description = "דבש פרחי בר מהגליל"
    make_producer(db, name="כוורת הדבש", city="חיפה")
    db.commit()
    assert _names(client, "דבש") == ["כוורת הדבש", "אאא משק"]


def test_name_start_before_name_middle(client, db):
    make_producer(db, name="אבא של הדבש", city="חיפה")
    make_producer(db, name="דבש הגליל", city="חיפה")
    db.commit()
    assert _names(client, "דבש") == ["דבש הגליל", "אבא של הדבש"]


def _cities(client, q, limit=5):
    r = client.get("/search", params={"q": q, "limit": limit})
    assert r.status_code == 200
    return r.json()["cities"]


def test_the_town_typed_comes_first_and_is_never_cut(client, db):
    # «רמלה» without its ending is «רמל», which is inside all of these.
    others = ["גבע כרמל", "דאלית אל-כרמל", "טירת כרמל", "כרמל", "עין כרמל"]
    make_producer(db, name="משק", city=others[0], delivery_cities=[*others[1:], "רמלה"])
    db.commit()
    assert _cities(client, "רמלה")[0] == "רמלה"
    assert _cities(client, "רמלה", limit=1) == ["רמלה"]
    # Pasted with a hidden mark: the same town.
    assert _cities(client, "\u200fרמלה")[0] == "רמלה"


def test_a_town_that_starts_with_the_text_is_before_one_that_holds_it(client, db):
    make_producer(db, name="משק", city="בית כרמל", delivery_cities=["כרמל", "כרמל יוסף"])
    db.commit()
    assert _cities(client, "כרמל") == ["כרמל", "כרמל יוסף", "בית כרמל"]


def test_a_town_typed_in_english_is_before_one_that_holds_the_text(client, db):
    make_producer(db, name="משק", city="חיפה", delivery_cities=["Big Haifa Road"])
    db.commit()
    assert _cities(client, "Haif") == ["חיפה", "Big Haifa Road"]
