"""
Module:   admin_ai_visibility
Purpose:  The admin trigger of the AI-visibility test: start a run for up to
          10 businesses, and list the latest runs with the month's usage
          against the hard limits.
Touches:  Reads Producer and AiVisibilityRun; starts
          services/ai_visibility_runner.start_batch (a background thread).
Does NOT: show anything to customers. The owner sees the result on the
          insights page (producer_me_analytics «ai_visibility»).
History:  AI-visibility test for 10 businesses (Sapir, 13/12/2026: «לפתוח»).
"""

from typing import Any, cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.auth import require_admin
from app.database import get_db
from app.api_errors import api_error_detail
from app.models import AiVisibilityRun, Producer, User
from app.schemas.ai_visibility import RunRequest
from app.services import ai_visibility_runner as runner
from app.services.ai_visibility import build_questions
from app.services.producer_listing import is_business

router = APIRouter(prefix="/admin/ai-visibility", tags=["admin-ai-visibility"])

# The names a person reads, in Latin script on every screen.
MODEL_NAMES = {"gemini": "Gemini", "claude": "Claude"}


def _models_ready_to_run(db: Session) -> list[str]:
    """The connected models, or 503 with none and 409 while a run is on."""
    models = runner.configured_models()
    if not models:
        raise HTTPException(
            503,
            detail=api_error_detail(
                "ai_visibility_no_keys",
                "Gemini ו-Claude עוד לא מחוברים לאתר, ולכן אי אפשר להריץ בדיקה. כדי לחבר אותם, צריך להוסיף את פרטי החיבור שלהם בהגדרות האתר.",
            ),
        )
    if runner.running_run(db) is not None:
        raise HTTPException(
            409,
            detail=api_error_detail(
                "ai_visibility_running", "בדיקה כבר רצה. אפשר להתחיל חדשה כשהיא תסתיים."
            ),
        )
    return models


def _live_businesses(db: Session, slugs: list[str]) -> list[Producer]:
    """The live businesses behind the slugs, or 404 naming the missing ones."""
    wanted = [s.strip().lower() for s in slugs if s.strip()]
    # Only a live public business: its page is what the questions are built
    # from, and a pending, rejected or draft page is never sent outside.
    producers = (
        db.query(Producer).filter(Producer.slug.in_(wanted), is_business()).all()
    )
    found = {p.slug for p in producers}
    missing = [s for s in wanted if s not in found]
    if missing:
        raise HTTPException(
            404,
            detail=api_error_detail(
                "ai_visibility_not_found",
                "לא מצאנו עסקים שמפורסמים באתר בכתובות האלה: {slugs}. אפשר לבדוק רק עסק שהעמוד שלו פורסם, וכדאי להעתיק את הכתובת מעמוד העסק.",
                slugs=", ".join(missing),
            ),
        )
    return producers


@router.post("/runs")
def start_runs(
    body: RunRequest,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
) -> dict[str, Any]:
    models = _models_ready_to_run(db)
    producers = _live_businesses(db, body.slugs)
    planned = {
        m: sum(len(build_questions(p)) for p in producers) * body.repeats
        for m in models
    }
    # A model over its limit is left out of this run; the run goes ahead with
    # the other one. Refused only when no model is left.
    hit = {m: runner.limit_hit(db, m, planned[m]) for m in models}
    runnable = [m for m in models if hit[m] is None]
    skipped = [{"model": m, "limit": hit[m]} for m in models if hit[m] is not None]
    if not runnable:
        raise HTTPException(409, detail=_over_limit_detail(skipped))
    runner.start_batch([cast(UUID, p.id) for p in producers], body.repeats, runnable)
    return {
        "started": [p.slug for p in producers],
        "models": runnable,
        "skipped": skipped,
        "planned_calls": {m: planned[m] for m in runnable},
    }


def _over_limit_detail(skipped: list[dict[str, Any]]) -> dict[str, Any]:
    """The refusal when every model is over a limit, naming which one: the
    daily limit clears tomorrow, the monthly one does not."""
    day = [MODEL_NAMES[s["model"]] for s in skipped if s["limit"] == "day"]
    month = [MODEL_NAMES[s["model"]] for s in skipped if s["limit"] == "month"]
    if day and month:
        return api_error_detail(
            "ai_visibility_over_limit_mixed",
            "הבדיקה תעבור את המגבלה היומית של {day_models} ואת המגבלה החודשית של {month_models}, שמתאפסת בתחילת החודש. אפשר לבדוק פחות עסקים או לשאול פחות פעמים.",
            day_models=", ".join(day),
            month_models=", ".join(month),
        )
    if day:
        return api_error_detail(
            "ai_visibility_over_limit_day",
            "הבדיקה תעבור את המגבלה היומית של {models}. אפשר לנסות שוב בעוד כמה שעות, או לבדוק פחות עסקים או לשאול פחות פעמים.",
            models=", ".join(day),
        )
    return api_error_detail(
        "ai_visibility_over_limit_month",
        "הבדיקה תעבור את המגבלה החודשית של {models}, שמתאפסת בתחילת החודש. אפשר לבדוק פחות עסקים או לשאול פחות פעמים.",
        models=", ".join(month),
    )


@router.get("/runs")
def list_runs(
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
) -> dict[str, Any]:
    rows = (
        db.query(AiVisibilityRun, Producer.name, Producer.slug)
        .join(Producer, Producer.id == AiVisibilityRun.producer_id)
        .order_by(AiVisibilityRun.created_at.desc())
        .limit(30)
        .all()
    )
    return {
        "usage": runner.usage(db),
        "models": runner.configured_models(),
        "runs": [
            {
                "id": str(run.id),
                "business": name,
                "slug": slug,
                "status": run.status,
                "answers": len(run.results or []),
                "gemini_calls": run.gemini_calls,
                "claude_calls": run.claude_calls,
                "models": (run.summary or {}).get("models", {}),
                "error": run.error,
                "created_at": run.created_at.isoformat(),
            }
            for run, name, slug in rows
        ],
    }
