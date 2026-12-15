"""15/12 (Baymard «no results page») — a guess is not a match.

When no business matches the words, /producers?q= still answers with the
meaning-based guess (MEH-4369). The page showed it under «תוצאות עבור "…"»,
so a failed search looked like a success. The response now says which kind
of rows it holds (X-Search-Related: 1), and the page says «לא מצאנו» first.
"""

from app.services import semantic_search
from conftest import make_producer


def test_meaning_guess_is_marked_related(client, db, monkeypatch):
    dairy = make_producer(db, name="משק החלב", city="חיפה")
    db.commit()
    monkeypatch.setattr(semantic_search, "rank", lambda db, text, top_k=50: [(dairy.id, 0.9)])
    r = client.get("/producers", params={"q": "zzzzqq"})
    assert r.status_code == 200
    assert [p["name"] for p in r.json()] == ["משק החלב"]
    assert r.headers.get("X-Search-Related") == "1"


def test_word_match_is_not_marked(client, db, monkeypatch):
    make_producer(db, name="משק החלב", city="חיפה")
    db.commit()

    def boom(*_a, **_k):
        raise AssertionError("semantic fallback reached")

    monkeypatch.setattr(semantic_search, "rank", boom)
    r = client.get("/producers", params={"q": "החלב"})
    assert len(r.json()) == 1
    assert "X-Search-Related" not in r.headers


def test_nothing_at_all_is_not_marked(client, db, monkeypatch):
    make_producer(db, name="משק החלב", city="חיפה")
    db.commit()
    monkeypatch.setattr(semantic_search, "rank", lambda db, text, top_k=50: [])
    r = client.get("/producers", params={"q": "zzzzqq"})
    assert r.json() == []
    assert "X-Search-Related" not in r.headers
