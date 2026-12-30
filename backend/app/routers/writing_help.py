# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   writing_help
Purpose:  «הצעת ניסוח» (MEH-4467): Claude rewords the few words an owner typed
          in one of three dashboard fields (an update, an answer, the few words
          about herself); she edits it in the form.
Touches:  The Anthropic API (services/writing_helper.py). No DB writes.
Does NOT: save or moderate the text: routers/producer_posts.py,
          routers/producer_faqs.py and routers/producer_me.py do both when she
          saves the form.
Related:  routers/product_describe.py (same limits shape).
History:  MEH-4467 (creation)
"""

from fastapi import APIRouter, Depends, HTTPException, Request

from app.api_errors import api_error_detail
from app.auth import require_producer
from app.models import User
from app.rate_limit import limiter
from app.routers.product_describe import (  # REUSES: per-business daily key
    DAILY_CAP,
    _business_key,
)
from app.schemas.writing_help import WritingHelpIn, WritingHelpOut
from app.services import writing_helper

router = APIRouter(tags=["producer-management"])


def _mark_business(request: Request, user: User = Depends(require_producer)) -> User:
    # Read by _business_key: the daily cap counts per business, not per IP.
    request.state.ai_key = f"writing:{user.producer_id or user.id}"
    return user


@router.post("/producers/me/writing-help", response_model=WritingHelpOut)
@limiter.limit("20/hour")
@limiter.limit(DAILY_CAP, key_func=_business_key)
def suggest_wording(
    request: Request,
    body: WritingHelpIn,
    user: User = Depends(_mark_business),
) -> WritingHelpOut:
    text = writing_helper.suggest(body.kind, body.text, body.question)
    if text is None:
        raise HTTPException(
            status_code=503,
            detail=api_error_detail(
                "writing_help_unavailable",
                "לא הצלחנו להציע ניסוח הפעם. אפשר לכתוב אותו ידנית.",
            ),
        )
    return WritingHelpOut(text=text)
