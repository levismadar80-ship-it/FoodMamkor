"""
Module:   producer_me_answer
Purpose:  One optional question to an owner at the end of a step («מה היה קשה
          או לא ברור?»): the answer joins the admin's morning email.
Touches:  email_outbox, through services/one_question.py.
Does NOT: keep the answer in a table of its own, or ask at account deletion
          (that answer rides on POST /auth/me/delete).
Related:  frontend/components/OneQuestion.jsx.
History:  MEH-4467 (creation, Sapir 30/12/2026).
"""

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.auth import require_producer
from app.database import get_db
from app.models import User
from app.rate_limit import limiter
from app.schemas.one_question import AnswerIn
from app.services.one_question import keep_answer
from app.services.producer_queries import get_producer_or_404

router = APIRouter(prefix="/producers/me", tags=["producer-management"])


@router.post("/answer", status_code=204, response_model=None)
@limiter.limit("5/hour")
def send_answer(
    request: Request,
    body: AnswerIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> None:
    producer = get_producer_or_404(db, user.producer_id)
    keep_answer(db, body.place, body.text, shop=str(producer.name))
    db.commit()
