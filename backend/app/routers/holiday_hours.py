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
from app.models import User
from app.rate_limit import limiter
from app.schemas.holiday_hours import (
    HolidayHoursChoiceIn,
    HolidayHoursConfirmIn,
    HolidayHoursQuestionOut,
    HolidayHoursResultOut,
)
from app.services import holiday_hours as hh
from app.services.holiday_hours_answer import holiday_business, save_holiday_choice

router = APIRouter(tags=["holiday-hours"])

# Copy approved word for word by Sapir on 11/12/2026 (rule 22); the words
# live in he.json error.api.<code>.
_DEAD_LINK = api_error_detail(
    "holiday_hours_dead_link",
    "הקישור הזה כבר לא פעיל. אפשר לעדכן את שעות החג מלוח הבקרה.",
)


@router.get(
    "/producers/me/holiday-hours", response_model=HolidayHoursQuestionOut | None
)
def holiday_hours_question(
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """The open season's days this business has not set, or null."""
    return hh.question_for(holiday_business(db, user))


@router.post("/producers/me/holiday-hours", response_model=HolidayHoursResultOut)
@limiter.limit("20/hour")
def answer_holiday_hours(
    request: Request,
    data: HolidayHoursChoiceIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> HolidayHoursResultOut:
    producer = holiday_business(db, user)
    days = save_holiday_choice(db, producer, data.choice)
    return HolidayHoursResultOut(
        business_name=producer.name or "",
        choice=data.choice,
        written=len(days),
        days=days,
    )


@router.post("/holiday-hours/confirm", response_model=HolidayHoursResultOut)
@limiter.limit("20/hour")
def confirm_holiday_hours(
    request: Request,
    data: HolidayHoursConfirmIn,
    db: Session = Depends(get_db),
) -> HolidayHoursResultOut:
    producer = hh.business_for_token(db, data.token)
    if producer is None:
        # One body for every dead link: never reveals whether the business exists.
        raise HTTPException(status_code=404, detail=_DEAD_LINK)
    if data.choice == "stop":
        hh.stop_holiday_reminders(db, producer.id)
        days: list[str] = []
    else:
        days = save_holiday_choice(db, producer, data.choice, _DEAD_LINK)
    orders = None
    if data.choice == "closed" and days:
        orders = hh.orders_on_closed_days(db, producer.id, days)
    return HolidayHoursResultOut(
        business_name=producer.name or "",
        choice=data.choice,
        written=len(days),
        days=days,
        orders=orders,
    )
