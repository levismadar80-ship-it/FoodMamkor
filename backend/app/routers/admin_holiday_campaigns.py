"""
Module:   admin_holiday_campaigns
Purpose:  Admin routes to see the coming holiday emails (MEH-4210), change the
          text or time of one, cancel it for this season and take the cancel
          back. The calendar writes and approves them by itself (MEH-4406), so
          an email nobody touches here is still sent.
Touches:  holiday_campaigns, through services/holiday_campaign_admin.py.
Does NOT: send: services/holiday_campaigns.send_due does, from the hourly job.
Related:  app/services/holiday_campaign_auto.py, app/schemas/holiday_campaigns.py
History:  MEH-4210 (creation, 04/12/2026; by holiday, with a screen, 29/12/2026)
"""

from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.auth import require_admin
from app.database import get_db
from app.models import User
from app.rate_limit import limiter
from app.schemas.holiday_campaigns import (
    HolidayEmailIn,
    HolidayEmailOut,
    HolidayEmailsOut,
    HolidaySeasonIn,
)
from app.services import holiday_campaign_admin as emails

router = APIRouter(prefix="/admin/holiday-campaigns", tags=["admin-holiday-campaigns"])


@router.get("", response_model=HolidayEmailsOut)
@limiter.limit("60/minute")
def list_holiday_emails(
    request: Request,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return emails.holiday_emails_overview(db)


@router.put("/{holiday_key}", response_model=HolidayEmailOut)
@limiter.limit("30/minute")
def change_holiday_email(
    request: Request,
    holiday_key: str,
    body: HolidayEmailIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return emails.change(db, holiday_key, body, admin_id=admin.id)  # type: ignore[arg-type]


@router.post("/{holiday_key}/cancel", response_model=HolidayEmailOut)
@limiter.limit("30/minute")
def cancel_holiday_email(
    request: Request,
    holiday_key: str,
    body: HolidaySeasonIn,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return emails.cancel(db, holiday_key, body.holiday_day)


@router.post("/{holiday_key}/restore", response_model=HolidayEmailOut)
@limiter.limit("30/minute")
def restore_holiday_email(
    request: Request,
    holiday_key: str,
    body: HolidaySeasonIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return emails.restore(db, holiday_key, body.holiday_day, admin_id=admin.id)  # type: ignore[arg-type]
