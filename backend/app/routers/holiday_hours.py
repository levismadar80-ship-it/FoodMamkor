"""
Module:   holiday_hours (router)
Purpose:  The pre-holiday hours reminder (MEH-4568): the dashboard row
          (GET / POST /producers/me/holiday-hours) and the answer behind the
          email's links (POST /holiday-hours/confirm), where the signed token
          is the authorization, so it works without logging in.
Touches:  producers.special_hours and holiday_hours_reminders, through
          services/holiday_hours.py.
Does NOT: send the email (services/holiday_hours.send_holiday_hours_emails) or decide which
          days are asked (services/holiday_hours.question_for).
Related:  backend/app/routers/page_freshness.py (same token-in-body,
          POST-not-GET shape: a mail scanner that prefetches links must not
          answer for the owner).
History:  MEH-4568 (creation, 11/12/2026)
"""

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_producer
from app.database import get_db
from app.models import Producer, User
from app.rate_limit import limiter
from app.schemas.holiday_hours import (
    HolidayHoursChoiceIn,
    HolidayHoursConfirmIn,
    HolidayHoursQuestionOut,
    HolidayHoursResultOut,
)
from app.services import holiday_hours as hh

router = APIRouter(tags=["holiday-hours"])

# Copy approved word for word by Sapir on 11/12/2026 (rule 22); the words
# live in he.json error.api.<code>.
_DEAD_LINK = api_error_detail(
    "holiday_hours_dead_link",
    "הקישור הזה כבר לא פעיל. אפשר לעדכן את שעות החג מלוח הבקרה.",
)
_NO_BUSINESS = api_error_detail("video_business_not_found", "בית עסק לא נמצא")


def _owned_producer(db: Session, user: User) -> Any:
    row = db.query(Producer).filter(Producer.id == user.producer_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail=_NO_BUSINESS)
    return row


@router.get(
    "/producers/me/holiday-hours", response_model=HolidayHoursQuestionOut | None
)
def holiday_hours_question(
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """The open season's days this business has not set, or null."""
    return hh.question_for(_owned_producer(db, user))


@router.post("/producers/me/holiday-hours", response_model=HolidayHoursResultOut)
@limiter.limit("20/hour")
def answer_holiday_hours(
    request: Request,
    data: HolidayHoursChoiceIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> HolidayHoursResultOut:
    producer = _owned_producer(db, user)
    written = hh.apply_choice(db, producer, data.choice)
    return HolidayHoursResultOut(
        business_name=producer.name or "", choice=data.choice, written=written
    )


@router.post("/holiday-hours/confirm", response_model=HolidayHoursResultOut)
@limiter.limit("20/hour")
def confirm_holiday_hours(
    request: Request,
    data: HolidayHoursConfirmIn,
    db: Session = Depends(get_db),
) -> HolidayHoursResultOut:
    producer_id = hh.decode_token(data.token)
    producer = hh.live_business(db, producer_id) if producer_id is not None else None
    if producer is None:
        # One body for every dead link: never reveals whether the business exists.
        raise HTTPException(status_code=404, detail=_DEAD_LINK)
    if data.choice == "stop":
        hh.opt_out(db, producer.id)
        written = 0
    else:
        written = hh.apply_choice(db, producer, data.choice)
    return HolidayHoursResultOut(
        business_name=producer.name or "", choice=data.choice, written=written
    )
