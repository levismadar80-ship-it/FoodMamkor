"""MEH-4341 — the Haiku step for a search that found nothing
(services/llm_query_fallback.py, chained in search_service.search()).

What these hold:
* without ANTHROPIC_API_KEY nothing calls out and the zero stays zero;
* a keyword hit, or a meaning hit, never reaches the model;
* a zero result is rescued by the model's phrases, in phrase order, with every
  other filter still applied, and the phrases are not logged as searches;
* the "search" ceiling (500 a day) stops new calls; a cached answer still
  serves; a failed call is not cached; an error keeps the zero;
* candidates are taken in turn from each phrase, wide enough that a narrow
  filter finds its match past the first page of names;
* a query with fewer than three letters never asks; case is one cache entry;
* the answer parser drops numbering, the visitor's own text, «אין», empty and
  over-long lines, and keeps at most three.

ai_text.ask is replaced by a fake, so the tests run offline.
"""

import pytest

from app.config import settings
from app.models.models import SearchQuery
from app.services import ai_budget, ai_text, llm_query_fallback, semantic_search
from app.services.search_service import SearchFilters, search
from conftest import make_category, make_producer


@pytest.fixture
def asked(monkeypatch):
    """Every prompt sent; the answer is ANSWER["text"]."""
    seen: list[str] = []
    answer = {"text": "עוגות\nחלות"}

    def fake(prompt, *, tag, max_tokens=600, timeout=None):
        assert timeout == llm_query_fallback.CALL_TIMEOUT_SECONDS
        seen.append(prompt)
        return answer["text"]

    monkeypatch.setattr(ai_text, "ask", fake)
    monkeypatch.setattr(ai_budget, "allow", lambda tier: True)
    # The meaning step off, so only this module can rescue a zero.
    monkeypatch.setattr(semantic_search, "rank", lambda db, text: [])
    llm_query_fallback._clear_phrase_cache()
    seen_answer = (seen, answer)
    yield seen_answer
    llm_query_fallback._clear_phrase_cache()


@pytest.fixture
def key(monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", "test-key")


def _world(db):
    bakery = make_category(db, name="מאפים")
    cheese = make_category(db, name="גבינות")
    challah = make_producer(db, name="חלות של שישי", city="חיפה", category=bakery)
    cake = make_producer(db, name="עוגות הגליל", city="עפולה", category=bakery)
    dairy = make_producer(db, name="מחלבת הגבעה", city="חיפה", category=cheese)
    return challah, cake, dairy


QUERY = "משהו מתוק לשבת"


def test_no_key_no_call_and_zero_stays_zero(db, asked, monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", "")
    _world(db)
    rows, total = search(db, SearchFilters(search_q=QUERY))
    assert (rows, total) == ([], 0)
    assert asked[0] == []


def test_zero_result_is_rescued_in_phrase_order(db, key, asked):
    challah, cake, dairy = _world(db)
    rows, total = search(db, SearchFilters(search_q=QUERY))
    # «עוגות» first, then «חלות»: the model's order, not the alphabet.
    assert [p.id for p in rows] == [cake.id, challah.id]
    assert total == 2
    assert len(asked[0]) == 1
    assert "<query>" + QUERY + "</query>" in asked[0][0]


def test_other_filters_still_apply(db, key, asked):
    challah, cake, _ = _world(db)
    rows, total = search(db, SearchFilters(search_q=QUERY, city="חיפה"))
    assert [p.id for p in rows] == [challah.id]
    assert total == 1


def test_phrases_are_not_logged_as_searches(db, key, asked):
    _world(db)
    search(db, SearchFilters(search_q=QUERY))
    logged = [q.query for q in db.query(SearchQuery).all()]
    assert logged == [QUERY]


def test_keyword_hit_never_asks(db, key, asked):
    _world(db)
    rows, total = search(db, SearchFilters(search_q="מחלבת"))
    assert total == 1
    assert asked[0] == []


def test_meaning_hit_never_asks(db, key, asked, monkeypatch):
    _, _, dairy = _world(db)
    monkeypatch.setattr(semantic_search, "rank", lambda db, text: [(dairy.id, 0.9)])
    rows, total = search(db, SearchFilters(search_q=QUERY))
    assert [p.id for p in rows] == [dairy.id]
    assert asked[0] == []


def test_answer_with_no_match_stays_zero(db, key, asked):
    _world(db)
    asked[1]["text"] = "שוקולד מריר"
    assert search(db, SearchFilters(search_q=QUERY)) == ([], 0)


def test_ceiling_stops_new_calls_but_cache_serves(db, key, asked, monkeypatch):
    _, cake, _ = _world(db)
    asked[1]["text"] = "עוגות"
    assert search(db, SearchFilters(search_q=QUERY))[1] == 1
    tiers: list[str] = []

    def spent(tier):
        tiers.append(tier)
        return False

    monkeypatch.setattr(ai_budget, "allow", spent)
    # The same text: served from the cache, no ceiling read, no call.
    assert [p.id for p in search(db, SearchFilters(search_q=QUERY))[0]] == [cake.id]
    assert tiers == []
    # A new text: the ceiling is read and refuses, the zero stands.
    assert search(db, SearchFilters(search_q="עוד משהו טעים")) == ([], 0)
    assert tiers == ["search"]
    assert len(asked[0]) == 1


def test_failed_call_is_not_cached(db, key, asked):
    _world(db)
    asked[1]["text"] = None
    assert search(db, SearchFilters(search_q=QUERY)) == ([], 0)
    asked[1]["text"] = "עוגות"
    assert search(db, SearchFilters(search_q=QUERY))[1] == 1
    assert len(asked[0]) == 2


def test_error_keeps_the_zero(db, key, asked, monkeypatch):
    _world(db)

    def boom(db, text):
        raise RuntimeError("down")

    monkeypatch.setattr(llm_query_fallback, "rewrite_ids", boom)
    assert search(db, SearchFilters(search_q=QUERY)) == ([], 0)


def test_paging_cuts_the_rescued_list(db, key, asked):
    challah, cake, _ = _world(db)
    rows, total = search(db, SearchFilters(search_q=QUERY, limit=1, offset=1))
    assert [p.id for p in rows] == [challah.id]
    assert total == 2


@pytest.mark.parametrize(
    "answer, expected",
    [
        ("1. עוגות\n2) חלות\n- עוגיות\n• מאפים", ("עוגות", "חלות", "עוגיות")),
        ("אין", ()),
        ("", ()),
        (None, ()),
        ("\u00abעוגות\u00bb.\n\n123\nעוגות", ("עוגות",)),
        ("\"עוגות\".\n\n123\nעוגות", ("עוגות",)),
        (QUERY + "\nעוגות", ("עוגות",)),
        ("א" * 41 + "\nחלות", ("חלות",)),
    ],
)
def test_parse_phrases(answer, expected):
    assert llm_query_fallback.parse_phrases(answer, QUERY) == expected


def test_phrases_take_turns_and_a_city_finds_its_match(db, key, asked):
    bakery = make_category(db, name="מאפים")
    # 25 cake makers in Afula, named so they sort before the Haifa one.
    for i in range(25):
        make_producer(db, name=f"א עוגות {i:02d}", city="עפולה", category=bakery)
    haifa = make_producer(db, name="ת עוגות הכרמל", city="חיפה", category=bakery)
    challah = make_producer(db, name="חלות של שישי", city="עפולה", category=bakery)
    # Phrase 2 is not crowded out by the 26 matches of phrase 1.
    ids = llm_query_fallback.rewrite_ids(db, QUERY)
    assert ids.index(challah.id) == 1
    # The Haifa cake maker sorts 26th by name and is still found.
    rows, total = search(db, SearchFilters(search_q=QUERY, city="חיפה"))
    assert [p.id for p in rows] == [haifa.id]
    assert total == 1


@pytest.mark.parametrize("text", ["ab", "12 34", "א!"])
def test_short_or_letterless_query_never_asks(db, key, asked, text):
    _world(db)
    assert search(db, SearchFilters(search_q=text)) == ([], 0)
    assert asked[0] == []


def test_case_is_one_cache_entry(db, key, asked):
    _world(db)
    search(db, SearchFilters(search_q="Sweet Treats"))
    search(db, SearchFilters(search_q="sweet  treats"))
    assert len(asked[0]) == 1


def test_fast_tier_refused_keeps_the_zero(db, key, asked, monkeypatch):
    _world(db)
    monkeypatch.setattr(ai_text, "ask", lambda *a, **k: None)
    assert search(db, SearchFilters(search_q=QUERY)) == ([], 0)


def test_no_db_transaction_is_open_while_the_model_answers(db, key, asked, monkeypatch):
    _world(db)
    open_during_call: list[bool] = []

    def fake(prompt, *, tag, max_tokens=600, timeout=None):
        open_during_call.append(db.in_transaction())
        return "עוגות"

    monkeypatch.setattr(ai_text, "ask", fake)
    assert search(db, SearchFilters(search_q=QUERY))[1] == 1
    assert open_during_call == [False]


def test_search_tier_is_500_a_day():
    assert ai_budget.DAILY_LIMITS["search"] == 500
