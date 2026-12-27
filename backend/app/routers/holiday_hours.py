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
from app.services.business_owner import link_still_hers  # MEH-3256

router = APIRouter(tags=["holiday-hours"])

# Copy approved word for word by Sapir on 11/12/2026 (rule 22); the words
# live in he.json error.api.<code>.
_DEAD_LINK = api_error_detail(
    "holiday_hours_dead_link",
    "הקישור הזה כבר לא פעיל. אפשר לעדכן את שעות החג מלוח הבקרה.",
)
# Same words as the video route's «בית עסק לא נמצא», so its code is reused.
_NO_BUSINESS = api_error_detail("business_not_found", "בית עסק לא נמצא")
# DRAFT copy, pending Sapir's word-for-word approval (rule 22).
_CANNOT_SAVE = api_error_detail(
    "holiday_hours_cannot_save",
    "לא הצלחנו לשמור את שעות החג אוטומטית. אפשר לעדכן אותן ב«שעות אחרות».",
)


def _owned_producer(db: Session, user: User) -> Any:
    """The owner's business; an organizer row has no hours to ask about."""
    row = (
        db.query(Producer)
        .filter(Producer.id == user.producer_id, Producer.kind == "producer")
        .first()
    )
    if row is None:
        raise HTTPException(status_code=404, detail=_NO_BUSINESS)
    return row


def _apply_holiday_choice(
    db: Session, producer: Any, choice: str, closed_detail: Any
) -> int:
    """apply_choice, with its two refusals as answers: no open season (the
    caller's detail) and a result the validator refuses (409)."""
    try:
        return hh.apply_choice(db, producer, choice)
    except hh.SeasonClosed:
        db.rollback()
        raise HTTPException(status_code=404, detail=closed_detail)
    except ValueError:
        db.rollback()
        raise HTTPException(status_code=409, detail=_CANNOT_SAVE)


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
    written = _apply_holiday_choice(db, producer, data.choice, _CANNOT_SAVE)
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
    link = hh.decode_holiday_token(data.token)
    # MEH-3256: a link mailed to an owner the business was detached from is dead.
    producer = (
        hh.live_business(db, link[0])
        if link is not None and link_still_hers(db, link[0], link[1])
        else None
    )
    if producer is None:
        # One body for every dead link: never reveals whether the business exists.
        raise HTTPException(status_code=404, detail=_DEAD_LINK)
    if data.choice == "stop":
        hh.stop_holiday_reminders(db, producer.id)
        written = 0
    else:
        written = _apply_holiday_choice(db, producer, data.choice, _DEAD_LINK)
    return HolidayHoursResultOut(
        business_name=producer.name or "", choice=data.choice, written=written
    )
