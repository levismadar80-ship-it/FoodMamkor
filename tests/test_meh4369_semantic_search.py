"""MEH-4369 — the meaning-based fallback (services/semantic_search.py).

What these hold:
* without GEMINI_API_KEY nothing calls out and search answers as before;
* the refresh fills a vector per live business, re-embeds only a changed
  document, and never moves updated_at (the public «עודכן לאחרונה»);
* a text search with no keyword hit returns the businesses closest in meaning,
  best first, and every other filter still applies;
* a keyword hit never reaches the fallback; a failed call, an empty result or
  the daily cap leave the zero result as it was;
* the Gemini call: key in a header, 256 normalised floats, a bad shape is None.

The embedder is replaced by a fake that maps a few words to axes, so the
tests run offline and the expected order is known.
"""

import math
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import MagicMock

import httpx
import pytest

from app.config import settings
from app.models import Producer
from app.models.models import Product
from app.services import semantic_search
from app.services.search_service import SearchFilters, search
from conftest import make_category, make_producer

DIM = semantic_search.DIMENSIONS
# word stem -> axis. «מתוק» / «דבש» share the sweet axis; cheese words another.
_AXES = {"מתוק": 0, "דבש": 0, "גבינ": 1, "חלב": 1, "לחם": 2, "מאפ": 2}


class _Posting:
    """Stands in for the module's shared httpx.Client: only `.post`."""

    def __init__(self, post):
        self.post = post


def _fake_vector(text: str) -> tuple[float, ...]:
    vec = [0.0] * DIM
    for stem, axis in _AXES.items():
        if stem in text:
            vec[axis] += 1.0
    vec[DIM - 1] = 0.1  # never the zero vector
    norm = math.sqrt(sum(v * v for v in vec))
    return tuple(v / norm for v in vec)


@pytest.fixture
def calls(monkeypatch):
    seen: list[tuple[list[str], str]] = []

    def fake(texts, task_type, timeout=None):
        seen.append((list(texts), task_type))
        return [_fake_vector(t) for t in texts]

    monkeypatch.setattr(semantic_search, "embed_texts", fake)
    semantic_search._reset_for_tests()
    yield seen
    semantic_search._reset_for_tests()


@pytest.fixture
def key(monkeypatch):
    monkeypatch.setattr(settings, "gemini_api_key", "test-key")


def _world(db):
    honey = make_category(db, name="דבש")
    cheese = make_category(db, name="גבינות")
    hive = make_producer(db, name="מכוורת העמק", city="עפולה", category=honey)
    dairy = make_producer(db, name="מחלבת הגבעה", city="חיפה", category=cheese)
    db.add(
        Product(
            id=uuid.uuid4(), producer_id=hive.id, name="דבש פרחי בר", description=""
        )
    )
    db.add(
        Product(
            id=uuid.uuid4(), producer_id=dairy.id, name="גבינת עיזים", description=""
        )
    )
    db.commit()
    return hive, dairy


# ── off ─────────────────────────────────────────────────────────────────────


def test_no_key_no_call_and_zero_stays_zero(db, monkeypatch, calls):
    # Vectors stored while a key was set, so only the key check stands between
    # this search and a result.
    monkeypatch.setattr(settings, "gemini_api_key", "test-key")
    _world(db)
    semantic_search.refresh_embeddings(db)
    calls.clear()
    monkeypatch.setattr(settings, "gemini_api_key", "")
    assert semantic_search.refresh_embeddings(db) == {"embedded": 0, "stale": 0}
    rows, total = search(db, SearchFilters(search_q="משהו מתוק לשבת"))
    assert (rows, total) == ([], 0)
    assert calls == []


def test_embed_texts_without_key_never_posts(monkeypatch):
    monkeypatch.setattr(settings, "gemini_api_key", "")

    def boom(*a, **k):
        raise AssertionError("posted without a key")

    monkeypatch.setattr(semantic_search, "_http_client", lambda: _Posting(boom))
    assert semantic_search.embed_texts(["דבש"], "RETRIEVAL_QUERY") is None


# ── refresh ─────────────────────────────────────────────────────────────────


def test_refresh_fills_once_and_keeps_updated_at(db, key, calls):
    hive, dairy = _world(db)
    before = {
        p.id: p.updated_at
        for p in db.query(Producer).filter(Producer.id.in_([hive.id, dairy.id]))
    }

    assert semantic_search.refresh_embeddings(db) == {"embedded": 2, "stale": 2}
    assert [t for _, t in calls] == ["RETRIEVAL_DOCUMENT"]
    db.expire_all()
    for p in db.query(Producer).filter(Producer.id.in_([hive.id, dairy.id])):
        assert len(p.search_embedding) == DIM
        assert p.search_embedding_hash == semantic_search.document_hash(
            semantic_search.document_text(p)
        )
        assert p.updated_at == before[p.id], "an embedding is not a business edit"

    # Nothing changed -> nothing re-embedded.
    assert semantic_search.refresh_embeddings(db) == {"embedded": 0, "stale": 0}

    # One description edited -> exactly that business again.
    db.query(Producer).filter(Producer.id == dairy.id).update(
        {"description": "גבינות קשות מחלב עיזים"}
    )
    db.commit()
    assert semantic_search.refresh_embeddings(db) == {"embedded": 1, "stale": 1}


def test_refresh_respects_the_per_run_limit(db, key, calls):
    _world(db)
    assert semantic_search.refresh_embeddings(db, limit=1) == {
        "embedded": 1,
        "stale": 2,
    }
    assert semantic_search.refresh_embeddings(db, limit=1) == {
        "embedded": 1,
        "stale": 1,
    }


def test_refresh_failed_call_writes_nothing(db, key, monkeypatch):
    _world(db)
    monkeypatch.setattr(
        semantic_search, "embed_texts", lambda texts, task_type, timeout=None: None
    )
    assert semantic_search.refresh_embeddings(db) == {"embedded": 0, "stale": 2}
    assert (
        db.query(Producer).filter(Producer.search_embedding.is_not(None)).count() == 0
    )


# ── search fallback ─────────────────────────────────────────────────────────


def test_zero_keyword_result_falls_back_to_meaning(db, key, calls):
    hive, dairy = _world(db)
    semantic_search.refresh_embeddings(db)
    rows, total = search(db, SearchFilters(search_q="משהו מתוק לשבת"))
    assert [p.id for p in rows] == [hive.id]
    assert total == 1
    assert calls[-1] == (["משהו מתוק לשבת"], "RETRIEVAL_QUERY")


def test_fallback_orders_best_first(db, key, calls, monkeypatch):
    monkeypatch.setattr(semantic_search, "MIN_SCORE", 0.3)
    hive, dairy = _world(db)
    semantic_search.refresh_embeddings(db)
    # Both axes asked, cheese twice -> dairy first; both above a 0.3 floor.
    rows, _ = search(db, SearchFilters(search_q="גבינה וחלב ומשהו מתוק"))
    assert [p.id for p in rows] == [dairy.id, hive.id]


def test_other_filters_still_apply(db, key, calls):
    _world(db)
    semantic_search.refresh_embeddings(db)
    # The honey business is in עפולה; asking for חיפה leaves nothing.
    rows, total = search(db, SearchFilters(search_q="משהו מתוק לשבת", city="חיפה"))
    assert (rows, total) == ([], 0)


def test_keyword_hit_never_reaches_the_fallback(db, key, calls):
    hive, _ = _world(db)
    semantic_search.refresh_embeddings(db)
    calls.clear()
    rows, total = search(db, SearchFilters(search_q="מכוורת"))
    assert [p.id for p in rows] == [hive.id] and total == 1
    assert calls == []


def test_paging_cuts_the_ranked_list(db, key, calls, monkeypatch):
    monkeypatch.setattr(semantic_search, "MIN_SCORE", 0.3)
    hive, dairy = _world(db)
    semantic_search.refresh_embeddings(db)
    q = "גבינה וחלב ומשהו מתוק"
    rows, total = search(db, SearchFilters(search_q=q, limit=1, offset=1))
    assert [p.id for p in rows] == [hive.id]
    assert total == 2


def test_nothing_close_enough_stays_zero(db, key, calls):
    _world(db)
    semantic_search.refresh_embeddings(db)
    assert search(db, SearchFilters(search_q="ירקות אורגניים")) == ([], 0)


def test_failed_query_call_stays_zero(db, key, calls, monkeypatch):
    _world(db)
    semantic_search.refresh_embeddings(db)
    monkeypatch.setattr(
        semantic_search, "embed_texts", lambda texts, task_type, timeout=None: None
    )
    assert search(db, SearchFilters(search_q="משהו מתוק")) == ([], 0)


def test_daily_cap_stops_new_calls_but_cache_still_serves(db, key, calls, monkeypatch):
    hive, _ = _world(db)
    semantic_search.refresh_embeddings(db)
    # The real embed_texts (it holds the cap), with the network faked.
    posts = []

    def fake_post(url, json, headers, timeout):
        posts.append(json)
        text = json["requests"][0]["content"]["parts"][0]["text"]
        return _Resp({"embeddings": [{"values": list(_fake_vector(text))}]})

    monkeypatch.undo()
    monkeypatch.setattr(settings, "gemini_api_key", "test-key")
    monkeypatch.setattr(semantic_search, "_http_client", lambda: _Posting(fake_post))
    monkeypatch.setattr(semantic_search, "DAILY_CALL_CAP", 1)
    monkeypatch.setattr(semantic_search, "REFRESH_RESERVE", 0)
    semantic_search._reset_for_tests()
    assert [p.id for p in search(db, SearchFilters(search_q="משהו מתוק"))[0]] == [
        hive.id
    ]
    assert search(db, SearchFilters(search_q="עוד משהו מתוק")) == ([], 0)
    assert len(posts) == 1, "over the cap no call is made"
    # The first query is cached, so it still answers.
    assert [p.id for p in search(db, SearchFilters(search_q="משהו  מתוק"))[0]] == [
        hive.id
    ]


def test_cap_resets_on_the_next_israel_day(monkeypatch, key):
    from datetime import date

    monkeypatch.setattr(semantic_search, "DAILY_CALL_CAP", 1)
    semantic_search._reset_for_tests()
    monkeypatch.setattr(semantic_search, "israel_today", lambda: date(2026, 12, 6))
    assert semantic_search._take_daily_call() is True
    assert semantic_search._take_daily_call() is False
    monkeypatch.setattr(semantic_search, "israel_today", lambda: date(2026, 12, 7))
    assert semantic_search._take_daily_call() is True
    semantic_search._reset_for_tests()


def test_a_day_of_searches_leaves_calls_for_new_businesses(monkeypatch, key):
    """MEH-4900: a search nobody answers must not stop the refresh job."""
    monkeypatch.setattr(semantic_search, "DAILY_CALL_CAP", 3)
    monkeypatch.setattr(semantic_search, "REFRESH_RESERVE", 1)
    semantic_search._reset_for_tests()
    assert [semantic_search._take_daily_call(True) for _ in range(3)] == [
        True,
        True,
        False,
    ]
    assert semantic_search._take_daily_call() is True
    assert semantic_search._take_daily_call() is False
    semantic_search._reset_for_tests()


def test_refresh_skips_a_failed_chunk_and_goes_on(db, key, monkeypatch, calls):
    _world(db)
    monkeypatch.setattr(semantic_search, "BATCH_SIZE", 1)
    answers = iter([None, "ok"])

    def flaky(texts, task_type, timeout=None):
        return None if next(answers) is None else [_fake_vector(t) for t in texts]

    monkeypatch.setattr(semantic_search, "embed_texts", flaky)
    assert semantic_search.refresh_embeddings(db) == {"embedded": 1, "stale": 2}


def test_fallback_error_keeps_the_zero(db, key, calls, monkeypatch):
    _world(db)
    semantic_search.refresh_embeddings(db)

    def broken(db, text, top_k=semantic_search.RANK_CAP):
        raise RuntimeError("db gone")

    monkeypatch.setattr(semantic_search, "rank", broken)
    assert search(db, SearchFilters(search_q="משהו מתוק")) == ([], 0)


def test_fallback_with_sort(db, key, calls):
    hive, dairy = _world(db)
    semantic_search.refresh_embeddings(db)
    rows, total = search(db, SearchFilters(search_q="משהו מתוק לשבת", sort="newest"))
    assert [p.id for p in rows] == [hive.id] and total == 1


def test_nan_from_gemini_is_rejected(monkeypatch, key):
    semantic_search._reset_for_tests()
    monkeypatch.setattr(
        semantic_search,
        "_http_client",
        lambda: _Posting(
            lambda *a, **k: _Resp(
                {"embeddings": [{"values": [float("nan")] + [1.0] * (DIM - 1)}]}
            )
        ),
    )
    assert semantic_search.embed_texts(["דבש"], "RETRIEVAL_QUERY") is None


# ── the Gemini call ─────────────────────────────────────────────────────────


class _Resp:
    def __init__(self, payload, status=200):
        self._payload, self.status_code = payload, status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise httpx.HTTPStatusError("x", request=None, response=None)

    def json(self):
        return self._payload


def test_embed_call_shape(monkeypatch, key):
    semantic_search._reset_for_tests()
    sent = {}

    def fake_post(url, json, headers, timeout):
        sent.update(url=url, json=json, headers=headers)
        return _Resp({"embeddings": [{"values": [3.0, 4.0] + [0.0] * (DIM - 2)}]})

    monkeypatch.setattr(semantic_search, "_http_client", lambda: _Posting(fake_post))
    [vec] = semantic_search.embed_texts(["דבש"], "RETRIEVAL_QUERY")
    assert sent["headers"] == {"x-goog-api-key": "test-key"}
    assert "test-key" not in sent["url"]
    req = sent["json"]["requests"][0]
    assert req["outputDimensionality"] == DIM and req["taskType"] == "RETRIEVAL_QUERY"
    assert vec[:2] == (0.6, 0.8)


@pytest.mark.parametrize(
    "payload,status",
    [
        ({"embeddings": [{"values": [1.0] * 10}]}, 200),  # wrong size
        ({"embeddings": []}, 200),  # missing row
        ({"error": "quota"}, 429),  # free-tier limit
    ],
)
def test_embed_call_bad_answer_is_none(monkeypatch, key, payload, status):
    semantic_search._reset_for_tests()
    monkeypatch.setattr(
        semantic_search,
        "_http_client",
        lambda: _Posting(lambda *a, **k: _Resp(payload, status)),
    )
    assert semantic_search.embed_texts(["דבש"], "RETRIEVAL_QUERY") is None


def test_document_text_reads_the_public_fields(db):
    hive, _ = _world(db)
    text = semantic_search.document_text(hive)
    assert "מכוורת העמק" in text and "עפולה" in text
    assert "דבש פרחי בר" in text and "קטגוריות: " in text


def _vector_at(score: float, side_axis: int) -> list[float]:
    """A unit vector whose dot product with the «מתוק» query is `score`."""
    query = _fake_vector("מתוק")
    side = [0.0] * DIM
    side[side_axis] = 1.0
    # Gram-Schmidt: the part of `side` orthogonal to the query.
    along = sum(q * s for q, s in zip(query, side))
    ortho = [s - along * q for q, s in zip(query, side)]
    norm = math.sqrt(sum(v * v for v in ortho))
    ortho = [v / norm for v in ortho]
    rest = math.sqrt(1 - score * score)
    return [score * q + rest * o for q, o in zip(query, ortho)]


def test_a_catalog_that_all_clears_the_floor_keeps_only_the_standouts(db, key, calls):
    # The staging shape of 07/12: every business above MIN_SCORE, one clearly
    # closer. A fixed floor returned all of them, in a new order.
    scores = [0.93, 0.62, 0.61, 0.6, 0.6, 0.59, 0.59, 0.58, 0.58, 0.57]
    assert min(scores) >= semantic_search.MIN_SCORE
    ids = []
    for n, score in enumerate(scores):
        p = make_producer(db, name=f"עסק {n}", city="חיפה")
        p.search_embedding = _vector_at(score, side_axis=10 + n)
        ids.append(p.id)
    db.commit()
    ranked = semantic_search.rank(db, "מתוק")
    assert [pid for pid, _ in ranked] == [ids[0]]


def test_too_few_scores_leave_only_the_raw_floor(db, key, calls):
    # Under five businesses the spread means nothing: the cut is open and only
    # MIN_SCORE decides (0.6 kept, 0.5 not).
    assert semantic_search._score_cutoff([0.9, 0.6]) == -math.inf
    assert semantic_search._score_cutoff([]) == -math.inf
    ids = _seed_scores(db, [0.9, 0.6, 0.5])
    assert [pid for pid, _ in semantic_search.rank(db, "מתוק")] == ids[:2]


def test_a_standout_below_the_raw_floor_is_not_kept(db, key, calls):
    # One clearly closer business, but its raw score is under MIN_SCORE.
    _seed_scores(db, [0.5] + [0.2] * 9)
    assert semantic_search.rank(db, "מתוק") == []


def _seed_scores(db, scores, cities=None):
    ids = []
    for n, score in enumerate(scores):
        city = cities[n] if cities else "חיפה"
        p = make_producer(db, name=f"עסק {n}", city=city)
        p.search_embedding = _vector_at(score, side_axis=10 + n)
        ids.append(p.id)
    db.commit()
    return ids


def test_several_standouts_are_all_kept_best_first(db, key, calls):
    scores = [0.93, 0.91, 0.9] + [0.6] * 9
    ids = _seed_scores(db, scores)
    ranked = semantic_search.rank(db, "מתוק")
    assert [pid for pid, _ in ranked] == ids[:3]


def test_cutoff_is_mean_plus_one_sigma():
    scores = [0.3, 0.1, 0.05, 0.0, 0.0, 0.0]
    mean = sum(scores) / len(scores)
    sigma = math.sqrt(sum((s - mean) ** 2 for s in scores) / len(scores))
    cut = semantic_search._score_cutoff(scores)
    assert cut == pytest.approx(mean + sigma)
    # Centred scores sit near 0, so no fixed floor applies to them.
    assert 0.1 < cut < 0.3


def _unit(parts: dict[int, float]) -> list[float]:
    vec = [0.0] * DIM
    for axis, value in parts.items():
        vec[axis] = value
    norm = math.sqrt(sum(v * v for v in vec))
    return [v / norm for v in vec]


def _bank_centre(topics=range(5), common=200) -> tuple[float, ...]:
    """The centre _centre() would build from category names that are one
    query per topic, each sharing the common direction like real queries."""
    bank = [_unit({t: 1.0, common: 2.0}) for t in topics]
    return tuple(sum(column) / len(bank) for column in zip(*bank))


def test_a_business_close_to_everything_does_not_top_every_query(
    db, key, calls, monkeypatch
):
    # The staging shape of 13/12: every vector shares one common direction
    # (axis 200), and one business («hub») leans on it far more than on any
    # topic. Its raw score beats the true match for «מתוק»; centring removes it.
    common = 200
    sweet = [make_producer(db, name=f"מתוק {n}", city="חיפה") for n in range(2)]
    for n, p in enumerate(sweet):
        p.search_embedding = _unit({0: 1.0, 10 + n: 0.5, common: 0.8})
    for topic in range(1, 5):
        for n in range(2):
            p = make_producer(db, name=f"נושא {topic}-{n}", city="חיפה")
            p.search_embedding = _unit(
                {topic: 1.0, 20 + 2 * topic + n: 0.5, common: 0.8}
            )
    hub = make_producer(db, name="קרוב לכולם", city="חיפה")
    hub.search_embedding = _unit({0: 0.3, 1: 0.3, 2: 0.3, 3: 0.3, 4: 0.3, common: 2.0})
    db.commit()
    query = tuple(_unit({0: 1.0, common: 2.0}))
    monkeypatch.setattr(semantic_search, "_query_vector", lambda text: query)
    monkeypatch.setattr(semantic_search, "_centre", lambda db: _bank_centre())

    raw = {
        p.id: sum(q * v for q, v in zip(query, p.search_embedding))
        for p in [hub, *sweet]
    }
    assert raw[hub.id] > max(raw[p.id] for p in sweet)  # the hub wins on raw score

    ranked = [pid for pid, _ in semantic_search.rank(db, "מתוק")]
    assert set(ranked) == {p.id for p in sweet}


def test_equal_scores_keep_nothing(db, key, calls):
    _seed_scores(db, [0.7] * 6)
    assert semantic_search.rank(db, "מתוק") == []


def test_filters_run_before_the_shown_cut(db, key, calls):
    # Nine standouts; the Haifa one is ninth, past TOP_K. Cutting to TOP_K
    # before the city filter would leave 0 for a Haifa search.
    scores = [0.95, 0.945, 0.94, 0.935, 0.93, 0.925, 0.92, 0.915, 0.91] + [0.56] * 21
    cities = ["תל אביב"] * 8 + ["חיפה"] + ["תל אביב"] * 21
    ids = _seed_scores(db, scores, cities)
    assert semantic_search.TOP_K == 8
    rows, total = search(db, SearchFilters(search_q="משהו מתוק", city="חיפה"))
    assert [p.id for p in rows] == [ids[8]] and total == 1


def test_score_log_never_carries_the_query(db, key, calls, caplog):
    _seed_scores(db, [0.93] + [0.6] * 9)
    with caplog.at_level("INFO", logger=semantic_search.logger.name):
        semantic_search.rank(db, "מתוק ייחודי-לבדיקה")
    assert "[SEMANTIC] scored=10" in caplog.text
    assert "ייחודי-לבדיקה" not in caplog.text and "מתוק" not in caplog.text


def test_a_catalog_mostly_of_one_kind_never_shows_the_odd_one_out(
    db, key, calls, monkeypatch
):
    # Six cheese makers, a hive and two others: the businesses' own mean IS
    # cheese, and centring on it put the hive (raw 0.67, over the floor) first
    # for a cheese query (reviewer, 13/12). The centre comes from the category
    # names, so the hive never shows. Known limit of mean + 1σ, not of the
    # centre: when most of the catalog matches, nothing stands out and the 0
    # stays.
    for n in range(6):
        p = make_producer(db, name=f"גבינות {n}", city="חיפה")
        p.search_embedding = _unit({1: 1.0, 30 + n: 0.3 + 0.05 * n, 200: 0.8})
    hive = make_producer(db, name="כוורת", city="חיפה")
    hive.search_embedding = _unit({0: 1.0, 40: 0.4, 200: 1.2})
    for topic in (2, 3):
        p = make_producer(db, name=f"נושא {topic}", city="חיפה")
        p.search_embedding = _unit({topic: 1.0, 60 + topic: 0.4, 200: 0.8})
    db.commit()
    query = tuple(_unit({1: 1.0, 200: 2.0}))
    assert sum(q * v for q, v in zip(query, hive.search_embedding)) > (
        semantic_search.MIN_SCORE
    )
    monkeypatch.setattr(semantic_search, "_query_vector", lambda text: query)
    monkeypatch.setattr(semantic_search, "_centre", lambda db: _bank_centre())
    ranked = [pid for pid, _ in semantic_search.rank(db, "גבינה")]
    assert hive.id not in ranked


def test_centre_is_built_once_from_the_category_names(db, key, calls):
    for name in ["א", "ב", "ג", "ד"]:
        make_category(db, name=f"קטגוריה {name}")
    assert semantic_search._centre(db) is None  # four names: too few
    assert calls == []
    make_category(db, name="קטגוריה ה")
    first = semantic_search._centre(db)
    assert first is not None and len(first) == DIM
    assert semantic_search._centre(db) == first
    assert len(calls) == 1 and calls[0][1] == "RETRIEVAL_QUERY"
    assert sorted(calls[0][0]) == sorted(f"קטגוריה {n}" for n in "אבגדה")


def test_without_the_centre_nothing_is_returned_and_google_gets_a_rest(
    db, key, calls, monkeypatch
):
    # Staging 29/12: Google's quota was used up, the raw scores were used in
    # place of the centred ones, and a search for random letters showed 6
    # unrelated businesses. Every such search also asked for the centre again.
    _seed_scores(db, [0.9, 0.6, 0.6, 0.6, 0.6, 0.6])
    for n in range(5):
        make_category(db, name=f"קטגוריה {n}")
    db.commit()
    asked: list[list[str]] = []

    def quota_used_up(texts, task_type, timeout=None):
        asked.append(list(texts))
        return None if len(texts) > 1 else [_fake_vector(t) for t in texts]

    monkeypatch.setattr(semantic_search, "embed_texts", quota_used_up)
    now = [1000.0]
    monkeypatch.setattr(semantic_search.time, "monotonic", lambda: now[0])
    assert semantic_search.rank(db, "מתוק") == []
    assert len(asked) == 2  # the query, the centre
    assert semantic_search.rank(db, "דבש") == []
    assert len(asked) == 2  # resting: no call at all
    now[0] += semantic_search._CENTRE_RETRY_SECONDS
    assert semantic_search.rank(db, "דבש") == []
    assert len(asked) == 4  # asked again after the rest
    # Google answers again: after the next rest the search finds as before.
    monkeypatch.setattr(
        semantic_search, "embed_texts", lambda t, *a, **k: [_fake_vector(x) for x in t]
    )
    assert semantic_search.rank(db, "דבש") == []  # still resting
    now[0] += semantic_search._CENTRE_RETRY_SECONDS
    assert len(semantic_search.rank(db, "דבש")) == 1


def test_searches_at_the_same_moment_ask_for_the_centre_once(monkeypatch, key):
    names = [(f"קטגוריה {n}",) for n in range(5)]
    db = MagicMock()
    db.execute.return_value.all.return_value = names
    asked: list[int] = []
    inside = threading.Event()
    go_on = threading.Event()

    def slow_refusal(texts, task_type, timeout=None):
        asked.append(len(texts))
        inside.set()
        assert go_on.wait(10)
        return None

    monkeypatch.setattr(semantic_search, "embed_texts", slow_refusal)
    semantic_search._reset_for_tests()

    def ask():
        try:
            return semantic_search._centre(db)
        except semantic_search.CentreUnavailable:
            return "unavailable"

    try:
        with ThreadPoolExecutor(max_workers=4) as pool:
            first = pool.submit(ask)
            assert inside.wait(10)
            others = [pool.submit(ask) for _ in range(3)]
            go_on.set()
            answers = [f.result(timeout=10) for f in [first, *others]]
    finally:
        semantic_search._reset_for_tests()
    assert answers == ["unavailable"] * 4
    assert asked == [5]


def test_without_the_centre_words_that_match_are_still_found(
    client, db, key, calls, monkeypatch
):
    hive, _ = _world(db)
    for n in range(5):
        make_category(db, name=f"קטגוריה {n}")
    db.commit()

    def refuses(db):
        raise semantic_search.CentreUnavailable

    monkeypatch.setattr(semantic_search, "_centre", refuses)
    found = client.get("/producers", params={"q": "מכוורת"})
    assert [row["id"] for row in found.json()] == [str(hive.id)]
    nothing = client.get("/producers", params={"q": "קךגחכךלחגכ"})
    assert nothing.status_code == 200 and nothing.json() == []
    assert nothing.headers["x-total-count"] == "0"
    assert "x-search-related" not in nothing.headers


def test_a_query_close_to_no_business_finds_nothing(db, key, calls, monkeypatch):
    # Gibberish («קךגחכךלחגכ», staging 15/12): the query shares only the
    # common direction every text has, so after centring no business is
    # close to it. The relative cut still kept the least-negative third of
    # the catalog (6 unrelated businesses on staging, best centred 0.017).
    # A query that matches nothing must find nothing.
    for topic in range(5):
        for n in range(2):
            p = make_producer(db, name=f"נושא {topic}-{n}", city="חיפה")
            p.search_embedding = _unit(
                {topic: 1.0, 30 + 2 * topic + n: 0.2 + 0.1 * n, 200: 1.2 + 0.1 * topic}
            )
    db.commit()
    query = tuple(_unit({150: 1.0, 200: 2.0}))
    monkeypatch.setattr(semantic_search, "_query_vector", lambda text: query)
    monkeypatch.setattr(semantic_search, "_centre", lambda db: _bank_centre())
    assert semantic_search.rank(db, "קךגחכךלחגכ") == []
    rows, total = search(db, SearchFilters(search_q="קךגחכךלחגכ"))
    assert total == 0 and rows == []


def test_the_floor_sits_between_a_weak_real_match_and_noise(db, key, monkeypatch):
    # The boundary of MIN_CENTRED_SCORE, with the staging numbers of 15/12:
    # the weakest real query kept a business at 0.045, gibberish peaked at
    # 0.017. The relative cut here is about 0.011, so without the floor (or
    # with a floor of 0) the 0.029 business would be kept too.
    scores = [(1, 0.7, 0.045), (2, 0.7, 0.029)] + [(n, 0.7, -0.1) for n in range(3, 7)]
    monkeypatch.setattr(semantic_search, "_query_vector", lambda text: (1.0,))
    monkeypatch.setattr(semantic_search, "_centre", lambda db: (1.0,))
    monkeypatch.setattr(semantic_search, "_centred_scores", lambda q, v, c: scores)
    assert semantic_search._score_cutoff([c for _, _, c in scores]) < 0.029
    assert semantic_search.rank(db, "גבינה") == [(1, 0.045)]


def test_embed_calls_share_one_connection_pool(monkeypatch, key):
    # MEH-4717: one httpx.Client for every call, not a new TLS connection to
    # Google on each visitor query.
    semantic_search._reset_for_tests()
    monkeypatch.setattr(semantic_search, "_http", None)
    built, posts = [], []

    class _Client:
        def __init__(self, *a, **k):
            built.append(self)

        def post(self, url, **kw):
            posts.append(self)
            return _Resp({"embeddings": [{"values": [0.6, 0.8] + [0.0] * (DIM - 2)}]})

    monkeypatch.setattr(semantic_search.httpx, "Client", _Client)
    semantic_search.embed_texts(["דבש"], "RETRIEVAL_QUERY")
    semantic_search.embed_texts(["גבינה"], "RETRIEVAL_QUERY")
    assert len(built) == 1
    assert posts == [built[0], built[0]]


def test_embed_pool_does_not_replay_provider_cookies(monkeypatch, key):
    semantic_search._reset_for_tests()
    monkeypatch.setattr(semantic_search, "_http", None)
    requests = []
    clients = []
    client_cls = httpx.Client

    def respond(request):
        requests.append(request)
        headers = (
            {"Set-Cookie": "review_session=synthetic; Path=/; Secure"}
            if len(requests) == 1
            else {}
        )
        return httpx.Response(
            200,
            headers=headers,
            json={"embeddings": [{"values": [1.0] + [0.0] * (DIM - 1)}]},
        )

    def build(*args, **kwargs):
        client = client_cls(*args, transport=httpx.MockTransport(respond), **kwargs)
        clients.append(client)
        return client

    monkeypatch.setattr(semantic_search.httpx, "Client", build)
    try:
        assert semantic_search.embed_texts(["דבש"], "RETRIEVAL_QUERY")
        assert semantic_search.embed_texts(["גבינה"], "RETRIEVAL_QUERY")
        assert len(clients) == 1
        assert [request.headers.get("cookie") for request in requests] == [None, None]
    finally:
        for client in clients:
            client.close()
