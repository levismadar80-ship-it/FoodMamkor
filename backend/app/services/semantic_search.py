# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4369 PR)
"""
Module:   semantic_search
Purpose:  Meaning-based fallback for a text search that matched nothing
          (MEH-4369). Every business gets one embedding of its search document
          (name, tagline, description, city, categories, products) from
          Gemini's free embedding model; a query that the keyword search could
          not match is embedded too and ranked by cosine similarity.
Touches:  Gemini API (generativelanguage.googleapis.com, GEMINI_API_KEY) and
          producers.search_embedding / search_embedding_hash.
Does NOT: filter. The ranked ids go back through search_service.search(), so
          city, delivery, diet and every other filter stay SQL (Airbnb found
          embeddings weak at exactly those: 2026 EBR write-up). Does NOT run
          on the hero dropdown (one call per keystroke) — the results page and
          the MCP tool only. A rescued search is still logged to
          search_queries as 0 (producer_listing._log_search runs before this),
          so the zero-result report keeps listing it.
Related:  app/services/search_service.py (the only caller of rank()),
          app/startup.py `_run_semantic_refresh_job` (refresh_embeddings).
History:  MEH-4369 (creation, Sapir 6/12/2026: «בלי מעבר, חינם»).

Why not pgvector
----------------
Railway's stock Postgres ships without the extension, so pgvector means a new
database service and a dump/restore move. At hundreds of businesses a cosine
over every row in Python is well under a millisecond per hundred rows, so the
vectors live in a JSON column and the compare is plain Python (no numpy: it is
not a dependency and the scale does not need it). Swap to pgvector or an
engine when the row count reaches the tens of thousands — the seam is rank().

Why Gemini
----------
gemini-embedding-001 is free on the Gemini API free tier (a key from an AI
Studio project with no billing cannot be charged) and is the encoder DoorDash
uses at 256 dimensions for the same job. 256 is a Matryoshka cut: Google
documents that cut vectors must be normalised before a dot product, which
_unit_vector() does.

Which businesses count as close
-------------------------------
Gemini publishes no score scale, and on staging (07/12) every business scored
above a fixed 0.55 for every query. So the cut is relative to each query: a
business is kept when it stands out from the catalog for that text (at least
one standard deviation above the mean score, and a raw score above
MIN_SCORE). A relative cut alone always keeps someone, so with a centre the
centred score must also clear a fixed floor, MIN_CENTRED_SCORE: a query that
means nothing finds nothing (15/12). The floor is a tuned constant (staging:
gibberish 0.017, weakest real query 0.045); the [SEMANTIC] log line carries
best_centred and whether the floor decided, to re-tune it. The spread
is measured over the whole catalog, before the SQL filters run, so a city or
diet filter can still leave 0 when the best matches are elsewhere; rank()
returns every business past the cut (up to RANK_CAP) so the filters see more
than the TOP_K that is shown.

Businesses that are close to everything
---------------------------------------
On staging (13/12) the same two businesses topped most queries, whatever the
query (a meat farm for «ארוחת בוקר»). That is hubness: in high-dimensional
embedding spaces a few vectors sit near the centre and come out near every
query. The fix is centring (Suzuki et al., EMNLP 2013, «Centering Similarity
Measures to Reduce Hubs»): a business is ranked by its score minus its
similarity to a centre, so a business close to everything gains nothing.
The centre is the mean of the category names embedded as queries (a bank of
queries, as in «Balance Act», arXiv 2310.11612), not the mean of the
businesses: in a catalog that is mostly cheese the businesses' mean IS cheese,
and centring on it would push a cheese query toward the odd one out. The
category list is the same whatever the catalog holds. The raw score still has
to clear MIN_SCORE and the centred one MIN_CENTRED_SCORE. With fewer than
_MIN_CENTRE_NAMES categories there is no centre and the raw score is used. When
the call for the centre fails, nothing is returned: raw scores always keep
someone, so gibberish showed 6 unrelated businesses for as long as Google's
free quota was used up (staging 29/12). The call is then left alone for
_CENTRE_RETRY_SECONDS, since asking again on every search kept the quota empty.

Fail-open: no key, a network error, a bad response or the daily cap → rank()
returns [] and the search answers exactly as it did before this module.
"""

from __future__ import annotations

import hashlib
import logging
import math
import threading
import time
from collections import OrderedDict
from http.cookiejar import CookieJar, DefaultCookiePolicy
from typing import Any, Iterable

import httpx
from sqlalchemy import select, update
from sqlalchemy.orm import Session, selectinload, undefer

from app.config import settings
from app.models import Category, Producer
from app.services.producer_listing import is_business
from app.utils.clock import israel_today

logger = logging.getLogger(__name__)

MODEL = "gemini-embedding-001"
DIMENSIONS = 256
_URL = (
    "https://generativelanguage.googleapis.com/v1beta/models/"
    f"{MODEL}:batchEmbedContents"
)
# A query call runs inside a visitor's request; a refresh call does not.
_QUERY_TIMEOUT_SECONDS = 3.0
_REFRESH_TIMEOUT_SECONDS = 20.0
# The API takes at most 100 texts per batch call.
BATCH_SIZE = 100
# Businesses re-embedded per scheduler run. A new site needs a few runs to
# fill; after that only edited businesses change hash.
REFRESH_PER_RUN = 300
# Free-tier guard: Gemini requests per Israel day, per process, refresh
# batches and query calls together. Above it nothing calls out until midnight
# (a zero-result search stays zero, a stale vector waits a day).
DAILY_CALL_CAP = 1000
# MEH-4900: kept for the refresh job. A day of many searches stops at the cap
# minus this, so a new or edited business still gets its vector.
REFRESH_RESERVE = 200
# How many ranked businesses go back to the SQL filters, and the weakest
# similarity that still counts as a match. Measured on staging 07/12: every
# business scored above 0.55 for every query, so a fixed floor alone kept the
# whole catalog. Gemini publishes no score scale, so the cut is relative to
# the query: a business is kept only when it stands out from the rest, at
# least OUTLIER_SIGMAS standard deviations above the mean score of all
# businesses for that text (MEH-4369).
TOP_K = 8
# How many past the cut go to the SQL filters, before TOP_K is shown.
RANK_CAP = 50
MIN_SCORE = 0.55
OUTLIER_SIGMAS = 1.0
# The weakest centred score that counts as a match at all, whatever the
# spread. The relative cut alone always keeps the top of the catalog, so a
# query that means nothing (keyboard mash, «קךגחכךלחגכ») still showed 6–7
# unrelated businesses on staging 15/12. Measured there: that query's best
# centred score was 0.017; the weakest real query kept 0.045 (cuts of real
# queries 0.032–0.077). Applies only with a centre: without one the score is
# the raw one and MIN_SCORE is the floor.
MIN_CENTRED_SCORE = 0.03
# Below this many scored businesses the spread says nothing; the floor alone.
_MIN_FOR_SPREAD = 5
# Fewer category names than this make a poor centre: rank on the raw score.
_MIN_CENTRE_NAMES = 5
# How long the call for the centre rests after it failed.
_CENTRE_RETRY_SECONDS = 300.0
_DOC_MAX_CHARS = 2000
_QUERY_CACHE_SIZE = 512

_lock = threading.Lock()
_query_cache: OrderedDict[str, tuple[float, ...]] = OrderedDict()
_calls_today: dict[str, int] = {}
_centre_cache: dict[tuple[str, ...], tuple[float, ...]] = {}
# One request asks Google for the centre; the others wait for its answer.
_centre_fetch = threading.Lock()
_centre_retry_at = 0.0  # time.monotonic() before which the centre is not asked for


class CentreUnavailable(Exception):
    """There should be a centre, and Google did not give one."""


def gemini_available() -> bool:
    """True when the server has a Gemini key. Without one nothing here calls out."""
    return bool(settings.gemini_api_key)


# ── document ────────────────────────────────────────────────────────────────


def document_text(producer: Any) -> str:
    """The text a business is embedded from: the fields of
    search_service.build_search_document (the one definition of what a
    business looks like to search) that carry meaning, one line each, capped
    so one long description cannot dominate the call."""
    # Imported here: search_service imports this module.
    from app.services.search_service import build_search_document

    doc = build_search_document(producer)
    parts: list[str | None] = [
        doc.get("name"),
        doc.get("tagline"),
        doc.get("description"),
        doc.get("city"),
    ]
    for label, key in (
        ("קטגוריות", "categories"),
        ("מוצרים", "products"),
        ("תזונה", "diet"),
    ):
        values = doc.get(key) or []
        if values:
            parts.append(f"{label}: " + ", ".join(values))
    return "\n".join(p.strip() for p in parts if p and p.strip())[:_DOC_MAX_CHARS]


def document_hash(text: str) -> str:
    """Changes when the text, the model or the size changes — any of the three
    makes a stored vector stale."""
    return hashlib.sha256(f"{MODEL}:{DIMENSIONS}:{text}".encode()).hexdigest()


# ── Gemini call ─────────────────────────────────────────────────────────────


def _unit_vector(values: Iterable[float]) -> tuple[float, ...]:
    vec = tuple(float(v) for v in values)
    norm = math.sqrt(sum(v * v for v in vec))
    if norm == 0 or not math.isfinite(norm):
        return vec
    return tuple(v / norm for v in vec)


_http: httpx.Client | None = None
_http_lock = threading.Lock()


def _http_client() -> httpx.Client:
    """One connection pool for every embed call (MEH-4717). A visitor's search
    used to open a new TLS connection to Google on each query; httpx.Client
    is thread-safe and keeps the connection alive between calls."""
    global _http
    if _http is None:
        with _http_lock:
            if _http is None:
                # Reuse connections, not provider cookies across searches.
                jar = CookieJar(policy=DefaultCookiePolicy(allowed_domains=[]))
                _http = httpx.Client(cookies=jar)
    return _http


def embed_texts(
    texts: list[str], task_type: str, timeout: float = _QUERY_TIMEOUT_SECONDS
) -> list[tuple[float, ...]] | None:
    """One batch call. None on any failure — the caller treats it as «no
    vectors this time», never as an error to show."""
    if (
        not gemini_available()
        or not texts
        or not _take_daily_call(task_type == "RETRIEVAL_QUERY")
    ):
        return None
    body = {
        "requests": [
            {
                "model": f"models/{MODEL}",
                "content": {"parts": [{"text": t}]},
                "taskType": task_type,
                "outputDimensionality": DIMENSIONS,
            }
            for t in texts
        ]
    }
    try:
        resp = _http_client().post(
            _URL,
            json=body,
            headers={"x-goog-api-key": settings.gemini_api_key},
            timeout=timeout,
        )
        resp.raise_for_status()
        rows = resp.json().get("embeddings") or []
        vectors = [_unit_vector(r.get("values") or []) for r in rows]
    except (httpx.HTTPError, ValueError, AttributeError, TypeError) as exc:
        # The status tells a used-up quota (429) from a bad key or an outage.
        status = getattr(getattr(exc, "response", None), "status_code", "-")
        logger.warning(
            "[SEMANTIC] embed call failed: %s status=%s", type(exc).__name__, status
        )
        return None
    if len(vectors) != len(texts) or any(
        len(v) != DIMENSIONS or not all(math.isfinite(x) for x in v) for v in vectors
    ):
        logger.warning("[SEMANTIC] embed call returned an unexpected shape")
        return None
    return vectors


# ── refresh (scheduler) ─────────────────────────────────────────────────────


def refresh_embeddings(db: Session, limit: int = REFRESH_PER_RUN) -> dict[str, int]:
    """Embed every live business whose document changed since its vector was
    made, up to `limit` per run. Written with a Core UPDATE that keeps
    updated_at as it was: an embedding is not an edit, and updated_at is the
    public «עודכן לאחרונה» signal (MEH-1291)."""
    if not gemini_available():
        return {"embedded": 0, "stale": 0}
    rows = (
        db.query(Producer)
        .filter(is_business())
        .options(
            undefer(Producer.search_embedding_hash),
            selectinload(Producer.categories),
            selectinload(Producer.products),
            selectinload(Producer.delivery_areas),
        )
        .order_by(Producer.id)
        .all()
    )
    stale: list[tuple[Any, str, str]] = []
    for p in rows:
        text = document_text(p)
        digest = document_hash(text)
        if text and p.search_embedding_hash != digest:
            stale.append((p.id, text, digest))
    embedded = 0
    # Stalest-first would need a timestamp; instead a failed chunk is skipped,
    # not retried, so one batch Gemini always rejects cannot stall the rest.
    for start in range(0, min(len(stale), limit), BATCH_SIZE):
        chunk = stale[start : min(start + BATCH_SIZE, limit)]
        vectors = embed_texts(
            [t for _, t, _ in chunk], "RETRIEVAL_DOCUMENT", _REFRESH_TIMEOUT_SECONDS
        )
        if vectors is None:
            continue
        for (pid, _, digest), vec in zip(chunk, vectors):
            db.execute(
                update(Producer)
                .where(Producer.id == pid)
                .values(
                    search_embedding=list(vec),
                    search_embedding_hash=digest,
                    updated_at=Producer.updated_at,
                )
            )
        db.commit()
        embedded += len(chunk)
    return {"embedded": embedded, "stale": len(stale)}


# ── query ───────────────────────────────────────────────────────────────────


def _take_daily_call(for_query: bool = False) -> bool:
    ceiling = DAILY_CALL_CAP - (REFRESH_RESERVE if for_query else 0)
    day = israel_today().isoformat()
    with _lock:
        used = _calls_today.get(day, 0)
        if used >= ceiling:
            return False
        _calls_today.clear()
        _calls_today[day] = used + 1
        return True


def _query_vector(text: str) -> tuple[float, ...] | None:
    key = " ".join(text.split()).lower()
    with _lock:
        if key in _query_cache:
            _query_cache.move_to_end(key)
            return _query_cache[key]
    vectors = embed_texts([key], "RETRIEVAL_QUERY")
    if not vectors:
        return None
    with _lock:
        _query_cache[key] = vectors[0]
        while len(_query_cache) > _QUERY_CACHE_SIZE:
            _query_cache.popitem(last=False)
    return vectors[0]


def _dot(a: tuple[float, ...], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def _live_vectors(db: Session) -> list[tuple[Any, list[float]]]:
    """(business id, its vector) for every live business that has a usable one."""
    stored = db.execute(
        select(Producer.id, Producer.search_embedding).where(
            is_business(), Producer.search_embedding.is_not(None)
        )
    ).all()
    return [
        (pid, vec)
        for pid, vec in stored
        if isinstance(vec, list) and len(vec) == DIMENSIONS
    ]


def rank(db: Session, text: str, top_k: int = RANK_CAP) -> list[tuple[Any, float]]:
    """Live businesses that stand out for `text` (_score_cutoff), best first,
    each with its centred score (small, can be negative; only for ordering).
    [] when the fallback is off, nothing stands out, nothing is close enough
    to count (MIN_CENTRED_SCORE: a query that means nothing finds nothing), or
    the centre could not be fetched."""
    if not gemini_available() or not (text or "").strip():
        return []
    if time.monotonic() < _centre_retry_at:
        return []  # no centre, so no answer: spare the query call too
    # The network call first, so no DB read is waiting on it.
    query = _query_vector(text)
    if query is None:
        return []
    vectors = _live_vectors(db)
    try:
        centre = _centre(db)
    except CentreUnavailable:
        logger.warning("[SEMANTIC] no centre, nothing returned")
        return []
    scored = _centred_scores(query, vectors, centre)
    relative_cut = _score_cutoff([centred for _, _, centred in scored])
    floored = centre is not None and relative_cut < MIN_CENTRED_SCORE
    cut = MIN_CENTRED_SCORE if floored else relative_cut
    kept = [
        (pid, centred)
        for pid, raw, centred in sorted(scored, key=lambda s: s[2], reverse=True)
        if centred >= cut and raw >= MIN_SCORE
    ]
    if scored:
        # Scores only, never the text: what tuning the cut needs (MEH-4369).
        best = max(raw for _, raw, _ in scored)
        best_centred = max(centred for _, _, centred in scored)
        logger.info(
            "[SEMANTIC] scored=%d best_raw=%.3f best_centred=%.3f cut_centred=%.3f floored=%d kept=%d",
            len(scored),
            best,
            best_centred,
            cut,
            floored,
            min(len(kept), top_k),
        )
    return kept[:top_k]


def _centre(db: Session) -> tuple[float, ...] | None:
    """The mean of the category names embedded as queries; one Gemini call per
    category list per process. None when there are too few names (then rank()
    uses the raw score); CentreUnavailable when the call fails."""
    global _centre_retry_at
    names = tuple(
        sorted(
            {
                n.strip()
                for (n,) in db.execute(select(Category.name)).all()
                if n and n.strip()
            }
        )
    )
    if len(names) < _MIN_CENTRE_NAMES:
        return None
    with _lock:
        if names in _centre_cache:
            return _centre_cache[names]
    with _centre_fetch:
        # The request that was here first may have answered it, either way.
        with _lock:
            if names in _centre_cache:
                return _centre_cache[names]
        if time.monotonic() < _centre_retry_at:
            raise CentreUnavailable
        vectors = embed_texts(list(names), "RETRIEVAL_QUERY")
        if not vectors:
            _centre_retry_at = time.monotonic() + _CENTRE_RETRY_SECONDS
            raise CentreUnavailable
        centre = tuple(sum(column) / len(vectors) for column in zip(*vectors))
        with _lock:
            _centre_cache.clear()  # one category list at a time
            _centre_cache[names] = centre
        return centre


def _centred_scores(
    query: tuple[float, ...],
    vectors: list[tuple[Any, list[float]]],
    centre: tuple[float, ...] | None,
) -> list[tuple[Any, float, float]]:
    """(id, raw score, centred score) per business. The centred score is the
    raw score minus the business's similarity to `centre`, which takes away
    the head start of a business that is close to every query; without a
    centre it is the raw score."""
    scores = []
    for pid, vec in vectors:
        raw = _dot(query, vec)
        scores.append((pid, raw, raw - _dot(centre, vec) if centre else raw))
    return scores


def _score_cutoff(scores: list[float]) -> float:
    """The weakest centred score kept for one query: mean + OUTLIER_SIGMAS ×
    standard deviation, once there are enough scores for the spread to mean
    something. Below that only the raw MIN_SCORE floor applies (in rank())."""
    if len(scores) < _MIN_FOR_SPREAD:
        return -math.inf
    mean = sum(scores) / len(scores)
    spread = math.sqrt(sum((s - mean) ** 2 for s in scores) / len(scores))
    if spread < 1e-9:
        # Every business equally close: nothing stands out, the 0 stays.
        return math.inf
    return mean + OUTLIER_SIGMAS * spread


def _reset_for_tests() -> None:
    global _centre_retry_at
    _centre_retry_at = 0.0
    with _lock:
        _query_cache.clear()
        _calls_today.clear()
        _centre_cache.clear()


__all__ = [
    "gemini_available",
    "document_text",
    "document_hash",
    "embed_texts",
    "rank",
    "refresh_embeddings",
]
