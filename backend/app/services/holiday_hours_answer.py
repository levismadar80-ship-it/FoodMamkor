# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   holiday_hours_answer
Purpose:  Save an owner's holiday answer, with the refusals a person can read.
Does NOT: hold a route; routers/holiday_hours.py does.
Related:  backend/app/routers/holiday_hours.py.
History:  Moved out of routers/holiday_hours.py, unchanged, because other files use it too (MEH-4467).
"""

from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models import Producer, User
from app.services import holiday_hours as hh

# Same words as the video route's «בית עסק לא נמצא», so its code is reused.
_NO_BUSINESS = api_error_detail("business_not_found", "בית עסק לא נמצא")


# DRAFT copy, pending Sapir's word-for-word approval (rule 22).
_CANNOT_SAVE = api_error_detail(
    "holiday_hours_cannot_save",
    "לא הצלחנו לשמור את שעות החג אוטומטית. אפשר לעדכן אותן ב«שעות אחרות».",
)


def holiday_business(db: Session, user: User) -> Any:
    """The owner's business; an organizer row has no hours to ask about."""
    row = (
        db.query(Producer)
        .filter(Producer.id == user.producer_id, Producer.kind == "producer")
        .first()
    )
    if row is None:
        raise HTTPException(status_code=404, detail=_NO_BUSINESS)
    return row


def save_holiday_choice(
    db: Session, producer: Any, choice: str, closed_detail: Any = _CANNOT_SAVE
) -> list[str]:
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
