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


@router.post("/runs")
def start_runs(
    body: RunRequest,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
) -> dict[str, Any]:
    models = runner.configured_models()
    if not models:
        raise HTTPException(
            503,
            detail=api_error_detail(
                "ai_visibility_no_keys",
                "אין בשרת מפתח לאף אחד מהצ׳אטים, אז אי אפשר להריץ בדיקה",
            ),
        )
    if runner.running_run(db) is not None:
        raise HTTPException(
            409,
            detail=api_error_detail(
                "ai_visibility_running", "בדיקה כבר רצה. אפשר להתחיל חדשה כשהיא תסתיים."
            ),
        )
    slugs = [s.strip().lower() for s in body.slugs if s.strip()]
    # Only a live public business: its page is what the questions are built
    # from, and a pending, rejected or draft page is never sent outside.
    producers = db.query(Producer).filter(Producer.slug.in_(slugs), is_business()).all()
    found = {p.slug for p in producers}
    missing = [s for s in slugs if s not in found]
    if missing:
        raise HTTPException(
            404,
            detail=api_error_detail(
                "ai_visibility_not_found",
                "לא מצאנו עסקים בכתובות האלה: {slugs}",
                slugs=", ".join(missing),
            ),
        )
    planned = {
        m: sum(len(build_questions(p)) for p in producers) * body.repeats
        for m in models
    }
    over = [m for m in models if planned[m] > runner.remaining(db, m)]
    if over:
        raise HTTPException(
            409,
            detail=api_error_detail(
                "ai_visibility_over_limit",
                "הבדיקה תעבור את המגבלה החודשית של {models}. אפשר להקטין חזרות או מספר עסקים.",
                models=", ".join(over),
            ),
        )
    runner.start_batch([cast(UUID, p.id) for p in producers], body.repeats)
    return {
        "started": [p.slug for p in producers],
        "models": models,
        "planned_calls": planned,
    }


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
