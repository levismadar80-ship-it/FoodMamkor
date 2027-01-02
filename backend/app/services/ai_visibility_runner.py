"""
Module:   ai_visibility_runner
Purpose:  Run the AI-visibility test for up to 10 businesses: ask each
          business's questions in Gemini (Google Search grounding, free tier)
          and in Claude (web search, paid from the console credits), read
          every answer, and save one AiVisibilityRun per business.
Touches:  Writes AiVisibilityRun. Reads Producer. Network: the Gemini API
          and the Anthropic API, nothing else.
Does NOT: set a billing cap or create a key anywhere: the keys are Sapir's
          (GEMINI_API_KEY, ANTHROPIC_API_KEY on the Railway backend). The
          money limit is HARD here in code: before every call the month's
          and the day's real call counts are summed from the table, and a
          model that reached its limit is not called again.
Related:  services/ai_visibility.py (questions, reading, summary) ·
          routers/admin_ai_visibility.py (the admin trigger).
History:  AI-visibility test for 10 businesses (Sapir, 13/12/2026: «לפתוח»).
"""

from __future__ import annotations

import logging
import threading
import time
from datetime import timedelta
from typing import Any, Callable, cast
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import ai_fast_request_kwargs, settings
from app.database import SessionLocal
from app.models import AiVisibilityRun, Producer
from app.services import ai_budget
from app.services.ai_client import build_client
from app.services.ai_visibility import (
    analyze_answer,
    build_questions,
    business_markers,
    summarize_answers,
)
from app.utils.clock import utc_now

logger = logging.getLogger(__name__)

MAX_BUSINESSES = 10
MAX_REPEATS = 3

# ── Hard limits (calls, not dollars, so they can never be mis-estimated) ──
# Gemini: the free tier of Grounding with Google Search allows up to 500
# grounded requests a day, shared by the 2.5 Flash models; a key with no
# billing account cannot be charged at all, it gets 429. We stay under it.
# Claude: ~2 cents a call (one web search + Haiku tokens), so 250 calls a
# month is about $5 of the $200 console credit.
LIMITS: dict[str, dict[str, int]] = {
    "gemini": {"day": 400, "month": 4000},
    "claude": {"day": 120, "month": 250},
}
# Free-tier Gemini allows ~10 requests a minute: one every 7 seconds.
_GEMINI_GAP_SECONDS = 7.0
_CLAUDE_GAP_SECONDS = 1.0
_TIMEOUT_SECONDS = 60.0
# A running row is saved after every answer (updated_at). One that has not
# moved for this long lost its thread (a deploy restarts the process): it is
# marked failed, so it neither blocks a new test nor reads «רצה עכשיו».
_STALE_RUN = timedelta(minutes=15)
# A model that fails this many calls in a row (a bad key, a changed tool) is
# stopped for the run, so a broken setting never spends the hard limit.
_MAX_FAILURES_IN_A_ROW = 3
# 4xx answers that will not get better on the next call.
_FATAL_STATUS = frozenset({400, 401, 403, 404})

# MEH-4467: the free Google Search decides the model. On Google's pricing page
# (read 1/1/2027) this is the one Flash model that still has it on the free
# tier; Gemini 3 and newer do not. gemini-2.5-flash is passed on to one of those
# since 1/12/2026. Google gives this model only to keys that used Gemini 2.5
# before; for any other key the run stops Gemini (_FATAL_STATUS) and goes on.
GEMINI_MODEL = "gemini-2.5-flash-lite"
_GEMINI_URL = (
    "https://generativelanguage.googleapis.com/v1beta/models/"
    f"{GEMINI_MODEL}:generateContent"
)
_SYSTEM = (
    "ענה בעברית, כמו שהיית עונה ללקוח שמחפש איפה לקנות. "
    "כשאתה ממליץ על עסקים, כתוב אותם כרשימה ממוספרת עם שם העסק בתחילת כל שורה."
)


class QuotaReached(Exception):
    """The provider said no more calls now (HTTP 429): stop that model."""


def _column(model: str) -> Any:
    return (
        AiVisibilityRun.gemini_calls
        if model == "gemini"
        else AiVisibilityRun.claude_calls
    )


def calls_since(db: Session, model: str, since: Any) -> int:
    total = (
        db.query(func.coalesce(func.sum(_column(model)), 0))
        .filter(AiVisibilityRun.created_at >= since)
        .scalar()
    )
    return int(total or 0)


def usage(db: Session) -> dict[str, dict[str, int]]:
    now = utc_now()
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return {
        m: {
            "day": calls_since(db, m, now - timedelta(days=1)),
            "month": calls_since(db, m, month_start),
            "day_limit": LIMITS[m]["day"],
            "month_limit": LIMITS[m]["month"],
        }
        for m in LIMITS
    }


def remaining(db: Session, model: str) -> int:
    u = usage(db)[model]
    return max(0, min(u["day_limit"] - u["day"], u["month_limit"] - u["month"]))


def limit_hit(db: Session, model: str, planned: int) -> str | None:
    """Which limit `planned` more calls of `model` would pass: "month" (a day's
    wait does not help, so it wins when both are passed), "day", or None."""
    u = usage(db)[model]
    if planned > u["month_limit"] - u["month"]:
        return "month"
    if planned > u["day_limit"] - u["day"]:
        return "day"
    return None


def configured_models() -> list[str]:
    out = []
    if settings.gemini_api_key:
        out.append("gemini")
    if settings.anthropic_api_key:
        out.append("claude")
    return out


# ── Providers ──────────────────────────────────────────────────────────────


def ask_gemini(question: str, city: str) -> tuple[str, list[dict[str, str]]]:
    import httpx

    body = {
        "systemInstruction": {"parts": [{"text": _SYSTEM}]},
        "contents": [{"role": "user", "parts": [{"text": question}]}],
        "tools": [{"google_search": {}}],
    }
    # Key in a header, never in the URL, so it stays out of access logs.
    resp = httpx.post(
        _GEMINI_URL,
        json=body,
        headers={"x-goog-api-key": settings.gemini_api_key},
        timeout=_TIMEOUT_SECONDS,
    )
    if resp.status_code == 429:
        raise QuotaReached("gemini 429")
    resp.raise_for_status()
    data = resp.json()
    cand = (data.get("candidates") or [{}])[0]
    text = "".join(
        p.get("text", "") for p in (cand.get("content") or {}).get("parts") or []
    )
    chunks = (cand.get("groundingMetadata") or {}).get("groundingChunks") or []
    sources = [
        {
            "url": (c.get("web") or {}).get("uri", ""),
            "title": (c.get("web") or {}).get("title", ""),
        }
        for c in chunks
    ]
    return text, sources


_claude_client: Any = None


def _claude() -> Any:
    global _claude_client
    if _claude_client is None:
        # No silent SDK retries: each retry is a billed call the hard limit
        # would not count.
        _claude_client = build_client(
            "[ai-visibility]", timeout_s=_TIMEOUT_SECONDS, max_retries=0
        )
        if _claude_client is None:
            raise RuntimeError("no Anthropic client")
    return _claude_client


def ask_claude(question: str, city: str) -> tuple[str, list[dict[str, str]]]:
    import anthropic

    location: dict[str, str] = {"type": "approximate", "country": "IL"}
    if city:
        location["city"] = city
    # MEH-3498: the site-wide daily ceiling holds here too. When it is spent
    # the test stops asking Claude (as at a 429), so it never takes the
    # chat's and the owner tools' share of the day.
    if not ai_budget.allow("fast"):
        raise QuotaReached("site-wide ceiling")
    try:
        msg = _claude().messages.create(
            **ai_fast_request_kwargs(),
            max_tokens=2000,
            system=_SYSTEM,
            tools=[
                {
                    "type": "web_search_20260318",
                    "name": "web_search",
                    # One search per question keeps each call ~2 cents.
                    "max_uses": 1,
                    "user_location": location,
                }
            ],
            messages=[{"role": "user", "content": question}],
        )
    except anthropic.RateLimitError as exc:
        raise QuotaReached("claude 429") from exc
    return _read_claude(msg.content)


def _read_claude(blocks: Any) -> tuple[str, list[dict[str, str]]]:
    """Text and cited sources of one Claude reply (text citations and the
    web_search_tool_result list), each address once."""
    text_parts: list[str] = []
    found: list[Any] = []
    for block in blocks:
        kind = getattr(block, "type", "")
        if kind == "text":
            text_parts.append(block.text or "")
            found.extend(getattr(block, "citations", None) or [])
        elif kind == "web_search_tool_result":
            content = getattr(block, "content", None)
            # A list on success; an error object (no raise) otherwise.
            if isinstance(content, list):
                found.extend(content)
    sources: dict[str, str] = {}
    for item in found:
        url = getattr(item, "url", None)
        if url and url not in sources:
            sources[url] = getattr(item, "title", "") or ""
    return "".join(text_parts), [{"url": u, "title": t} for u, t in sources.items()]


ASK: dict[str, Callable[[str, str], tuple[str, list[dict[str, str]]]]] = {
    "gemini": ask_gemini,
    "claude": ask_claude,
}
_GAP = {"gemini": _GEMINI_GAP_SECONDS, "claude": _CLAUDE_GAP_SECONDS}


# ── The run ────────────────────────────────────────────────────────────────


def running_run(db: Session) -> AiVisibilityRun | None:
    """The run in progress, if any. A running row whose thread died (no save
    for _STALE_RUN) is closed as failed first."""
    cutoff = utc_now() - _STALE_RUN
    stale = (
        db.query(AiVisibilityRun)
        .filter(
            AiVisibilityRun.status == "running", AiVisibilityRun.updated_at < cutoff
        )
        .all()
    )
    for row in stale:
        dead: Any = row
        dead.status = "failed"
        dead.error = "interrupted"
        dead.finished_at = utc_now()
    if stale:
        db.commit()
    return (
        db.query(AiVisibilityRun)
        .filter(
            AiVisibilityRun.status == "running", AiVisibilityRun.updated_at >= cutoff
        )
        .first()
    )


def _status_of(exc: Exception) -> int | None:
    """HTTP status of a provider error (httpx or the Anthropic SDK), if any."""
    code = getattr(exc, "status_code", None)
    if code is None:
        code = getattr(getattr(exc, "response", None), "status_code", None)
    return code if isinstance(code, int) else None


class _Stops:
    """Which models a run stopped asking, and each one's failures in a row."""

    def __init__(self) -> None:
        self.stopped: set[str] = set()
        self.failures: dict[str, int] = {}

    def fail(self, model: str, fatal: bool = False) -> None:
        n = _MAX_FAILURES_IN_A_ROW if fatal else self.failures.get(model, 0) + 1
        self.failures[model] = n
        if n >= _MAX_FAILURES_IN_A_ROW:
            self.stopped.add(model)
            logger.warning("[AI-VIS] %s keeps failing, stopping it", model)


def _ask_once(
    model: str, question: str, city: str, markers: dict[str, Any], stops: _Stops
) -> dict[str, Any]:
    """One call, read. Stops `model` at a quota, a rejected request
    (_FATAL_STATUS) or _MAX_FAILURES_IN_A_ROW failures."""
    try:
        text, sources = ASK[model](question, city)
    except QuotaReached:
        stops.stopped.add(model)
        return {"ok": False, "error": "quota"}
    except Exception as exc:  # noqa: BLE001 — one bad call never ends the run
        logger.warning("[AI-VIS] %s call failed: %s", model, exc)
        stops.fail(model, fatal=_status_of(exc) in _FATAL_STATUS)
        return {"ok": False, "error": type(exc).__name__}
    if not text.strip():
        # Blocked or no candidates: not an answer that left the business out.
        stops.fail(model)
        return {"ok": False, "error": "empty"}
    stops.failures[model] = 0
    return {"ok": True, **analyze_answer(text, sources, markers)}


def run_one(
    db: Session,
    producer: Producer,
    repeats: int,
    models: list[str],
    sleep: Callable[[float], None] = time.sleep,
) -> AiVisibilityRun:
    """Ask, read and save for one business. Commits after every answer so
    the call counts the limits read are always the real ones."""
    questions = build_questions(producer)
    markers = business_markers(producer)
    city = (producer.city or "").strip()
    # Any: the legacy Column-typed model (mypy-baseline) reads instance
    # assignments as Column assignments.
    run: Any = AiVisibilityRun(
        producer_id=producer.id,
        status="running",
        questions=questions,
        results=[],
        gemini_calls=0,
        claude_calls=0,
    )
    db.add(run)
    db.commit()
    stops = _Stops()
    stopped = stops.stopped
    results: list[dict[str, Any]] = []
    try:
        for q in questions:
            for model in models:
                for rep in range(repeats):
                    if model in stopped:
                        break
                    left = remaining(db, model)
                    # End the read transaction: no connection sits idle in a
                    # transaction through a call of up to a minute.
                    db.rollback()
                    if left <= 0:
                        stopped.add(model)
                        logger.info("[AI-VIS] %s limit reached, stopping it", model)
                        break
                    record: dict[str, Any] = {
                        "question_id": q["id"],
                        "model": model,
                        "repeat": rep,
                        **_ask_once(model, q["text"], city, markers, stops),
                    }
                    # A call that reached the provider counts, answered or not.
                    if model == "gemini":
                        run.gemini_calls += 1
                    else:
                        run.claude_calls += 1
                    results.append(record)
                    run.results = list(results)
                    db.commit()
                    sleep(_GAP[model])
        run.summary = summarize_answers(questions, results)
        if any(r.get("ok") for r in results):
            run.status = "done"
        else:
            # No answer at all: «done» would hide the last real result on the
            # card and become the next test's «previous».
            run.status = "failed"
            run.error = "no answers"
    except Exception as exc:
        logger.exception("[AI-VIS] run failed for %s", producer.id)
        db.rollback()
        run.status = "failed"
        run.error = str(exc)[:300]
    run.finished_at = utc_now()
    db.commit()
    return cast(AiVisibilityRun, run)


def run_batch(producer_ids: list[UUID], repeats: int, models: list[str]) -> None:
    """Background entry point: its own session, one business at a time.
    `models` are the ones the admin route found under their limits."""
    db = SessionLocal()
    try:
        for pid in producer_ids[:MAX_BUSINESSES]:
            producer = db.get(Producer, pid)
            if producer is None:
                continue
            run_one(db, producer, max(1, min(repeats, MAX_REPEATS)), models)
    finally:
        db.close()


def start_batch(producer_ids: list[UUID], repeats: int, models: list[str]) -> None:
    """A daemon thread, not a request background task: a run takes ~30
    minutes (free Gemini allows ~10 calls a minute)."""
    threading.Thread(
        target=run_batch,
        args=(list(producer_ids), repeats, list(models)),
        daemon=True,
        name="ai-visibility",
    ).start()


def latest_summary(db: Session, producer_id: UUID) -> dict[str, Any] | None:
    """The owner card's data: the newest finished run, or None (the card
    then stays hidden — only the test businesses ever see it)."""
    run = (
        db.query(AiVisibilityRun)
        .filter(
            AiVisibilityRun.producer_id == producer_id, AiVisibilityRun.status == "done"
        )
        .order_by(AiVisibilityRun.created_at.desc())
        .first()
    )
    if run is None or not run.summary:
        return None
    previous = (
        db.query(AiVisibilityRun)
        .filter(
            AiVisibilityRun.producer_id == producer_id,
            AiVisibilityRun.status == "done",
            AiVisibilityRun.created_at < run.created_at,
        )
        .order_by(AiVisibilityRun.created_at.desc())
        .first()
    )
    prev: dict[str, Any] = dict(cast(Any, previous).summary or {}) if previous else {}
    # «N more than last time» only compares like with like: the same number
    # of counted questions answered.
    same_size = prev.get("questions_counted") == run.summary.get("questions_counted")
    return {
        **run.summary,
        "checked_at": run.created_at.isoformat(),
        # The test before, for «N more than last time»; None on the first.
        "previous_questions_hit": prev.get("questions_hit") if same_size else None,
    }
