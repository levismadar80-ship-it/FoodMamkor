"""MEH-4562 — the results page (/producers?q=) corrects a misspelt word too.

Before: the hero dropdown corrected «שמן זיית» to «שמן זית» (MEH-1665), but
Enter took the query to /producers?q=, which went from the keyword miss
straight to the meaning-based fallback (MEH-4369). That fallback returns at
most semantic_search.TOP_K businesses, so on production 5 of 9 olive-oil
businesses were lost. Now the spelling step runs first, on the same filters,
and the response says which query the rows are for (X-Corrected-Query), so
the page can show «מציגים תוצאות עבור …» with «לחפש בכל זאת».
"""

import uuid
from urllib.parse import unquote

import pytest

from app.models.models import Product, SearchQuery
from app.services import search_service, semantic_search
from app.services.search_service import SearchFilters, search, search_result
from conftest import make_producer


def _olive_oil(db, n, *, city="חיפה"):
    """n businesses that sell olive oil: more than TOP_K, so a capped
    fallback cannot pass for the full answer."""
    made = []
    for i in range(n):
        p = make_producer(db, name=f"בית הבד {i}", city=city)
        db.add(
            Product(
                id=uuid.uuid4(),
                producer_id=p.id,
                name="שמן זית כתית מעולה",
                description="",
            )
        )
        made.append(p)
    db.commit()
    return made


@pytest.fixture
def no_meaning(monkeypatch):
    """The meaning-based fallback must not be what answers here; fail loudly
    if a test reaches it."""

    def boom(*_a, **_k):
        raise AssertionError("semantic fallback reached")

    monkeypatch.setattr(semantic_search, "rank", boom)


def _names(body):
    return sorted(p["name"] for p in body)


class TestResultsPage:
    def test_typo_finds_the_same_businesses_as_the_word(self, client, db, no_meaning):
        _olive_oil(db, semantic_search.TOP_K + 1)
        exact = client.get("/producers", params={"q": "שמן זית"})
        typo = client.get("/producers", params={"q": "שמן זיית"})
        assert typo.status_code == 200
        assert len(exact.json()) == semantic_search.TOP_K + 1
        assert _names(typo.json()) == _names(exact.json())
        assert typo.headers["X-Total-Count"] == exact.headers["X-Total-Count"]

    def test_second_page_of_a_corrected_search(self, client, db, no_meaning):
        _olive_oil(db, semantic_search.TOP_K + 1)
        pages = [
            client.get("/producers", params={"q": q, "limit": 5, "offset": 5})
            for q in ("שמן זית", "שמן זיית")
        ]
        exact, typo = pages
        assert len(typo.json()) == semantic_search.TOP_K + 1 - 5
        assert _names(typo.json()) == _names(exact.json())
        assert typo.headers["X-Total-Count"] == str(semantic_search.TOP_K + 1)

    def test_missing_space_finds_the_same_businesses(self, client, db, no_meaning):
        _olive_oil(db, semantic_search.TOP_K + 1)
        exact = client.get("/producers", params={"q": "שמן זית"})
        joined = client.get("/producers", params={"q": "שמןזית"})
        assert _names(joined.json()) == _names(exact.json())
        assert unquote(joined.headers["X-Corrected-Query"]) == "שמן זית"

    def test_response_says_which_query_it_searched(self, client, db, no_meaning):
        _olive_oil(db, 2)
        res = client.get("/producers", params={"q": "שמן זיית"})
        assert unquote(res.headers["X-Corrected-Query"]) == "שמן זית"

    def test_exact_query_carries_no_correction(self, client, db, no_meaning):
        _olive_oil(db, 2)
        res = client.get("/producers", params={"q": "שמן זית"})
        assert len(res.json()) == 2
        assert "X-Corrected-Query" not in res.headers

    def test_as_typed_skips_the_correction(self, client, db, monkeypatch):
        _olive_oil(db, 2)
        monkeypatch.setattr(semantic_search, "rank", lambda *_a, **_k: [])
        res = client.get("/producers", params={"q": "שמן זיית", "as_typed": "true"})
        assert res.json() == []
        assert res.headers["X-Total-Count"] == "0"
        assert "X-Corrected-Query" not in res.headers

    def test_other_filters_still_apply(self, client, db, no_meaning):
        _olive_oil(db, 2, city="חיפה")
        _olive_oil(db, 1, city="צפת")
        res = client.get("/producers", params={"q": "שמן זיית", "city": "צפת"})
        assert len(res.json()) == 1
        assert res.json()[0]["city"] == "צפת"

    def test_search_is_logged_once_as_typed(self, client, db, no_meaning):
        _olive_oil(db, 2)
        before = db.query(SearchQuery).count()
        client.get("/producers", params={"q": "שמן זיית"})
        db.expire_all()
        rows = db.query(SearchQuery).order_by(SearchQuery.searched_at).all()
        assert len(rows) == before + 1
        assert (rows[-1].query, rows[-1].results_count) == ("שמן זיית", 0)


class TestSeam:
    def test_spelling_comes_before_meaning(self, db, no_meaning):
        _olive_oil(db, semantic_search.TOP_K + 1)
        found = search_result(db, SearchFilters(search_q="שמן זיית"))
        assert found.total == semantic_search.TOP_K + 1
        assert found.corrected_query == "שמן זית"

    def test_plain_search_gets_the_corrected_rows_too(self, db, no_meaning):
        # The MCP tool calls search(); it gets the full answer as well.
        _olive_oil(db, 3)
        rows, total = search(db, SearchFilters(search_q="שמן זיית"))
        assert total == 3 and len(rows) == 3

    def test_correction_that_finds_nothing_goes_on_to_meaning(self, db, monkeypatch):
        _olive_oil(db, 1, city="חיפה")
        seen = []

        def rank(_db, text):
            seen.append(text)
            return []

        monkeypatch.setattr(semantic_search, "rank", rank)
        # Corrected to «שמן זית», but nothing in צפת sells it.
        found = search_result(db, SearchFilters(search_q="שמן זיית", city="צפת"))
        assert (found.total, found.corrected_query) == (0, None)
        assert seen == ["שמן זיית"]

    def test_spelling_error_fails_open(self, db, monkeypatch):
        _olive_oil(db, 1)

        def broken(*_a, **_k):
            raise RuntimeError("pg_trgm is gone")

        monkeypatch.setattr(search_service, "correct_query", broken)
        monkeypatch.setattr(semantic_search, "rank", lambda *_a, **_k: [])
        found = search_result(db, SearchFilters(search_q="שמן זיית"))
        assert (found.total, found.corrected_query) == (0, None)

    def test_no_text_never_corrects(self, db, monkeypatch):
        _olive_oil(db, 1)

        def spy(*_a, **_k):
            raise AssertionError("spelling ran without text")

        monkeypatch.setattr(search_service, "correct_query", spy)
        found = search_result(db, SearchFilters(city="צפת"))
        assert (found.total, found.corrected_query) == (0, None)
