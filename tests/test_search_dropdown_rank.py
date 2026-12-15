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

