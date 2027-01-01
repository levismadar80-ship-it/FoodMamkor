# guard-ok: backend/pyproject.toml is edit-denied for threads; Sapir adds this file to [tool.mypy].files (MEH-4210).
"""
Module:   holiday_campaign_admin
Purpose:  What the admin screen shows and changes about the holiday emails:
          the next one of every holiday, also before the calendar has written
          its row (it does so a day before sending), and a change of its text
          or time, a cancel for this season, and taking the cancel back.
Touches:  holiday_campaigns (inserts the season's row on the first change,
          updates it after). Reads producers and newsletter_subscribers.
Does NOT: send anything (services/holiday_campaigns.send_due), or decide the
          automatic text and time (services/holiday_campaign_auto).
Related:  app/routers/admin_holiday_campaigns.py,
          frontend/app/[locale]/admin/emails/HolidayEmails.jsx
History:  MEH-4210 (creation, 29/12/2026)
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models.holiday_campaigns import HolidayCampaign
from app.models.utc_datetime import as_utc
from app.schemas.holiday_campaigns import HolidayEmailIn
from app.services.edit_conflict import merge_whole
from app.services.holiday_campaign_auto import (
    DAYS_AHEAD,
    HOLIDAYS,
    PAGE_MIN,
    Holiday,
    automatic_campaign,
    lock_season,
    next_day,
    page_business_count,
    season_row,
    season_window,
)
from app.services.holiday_campaigns import (
    expected_send,
    in_rest_window,
    recipients,
)
from app.utils.clock import ISRAEL_TZ, utc_now

# Statuses an admin may still change; the hourly job owns the rest.
OPEN = ("draft", "approved")
SENT_SHOWN = 12


def _campaign_day(now: datetime) -> date:
    return as_utc(now).astimezone(ISRAEL_TZ).date()


def _holiday(key: str) -> Holiday:
    for holiday in HOLIDAYS:
        if holiday.key == key:
            return holiday
    raise HTTPException(
        status_code=404, detail=api_error_detail("campaign_not_found", "המייל לא נמצא")
    )


def _email_state(
    row: HolidayCampaign | None,
    businesses: int,
    days_left: int,
    run: datetime | None,
) -> str:
    """What will happen to this email, in one word for the screen. `run` is
    the job's next run that may still send it, if one is left."""
    if row is not None and row.status in ("sending", "sent"):
        return str(row.status)
    # Also a cancelled one: too late to take the cancel back, and the job
    # itself cancels what it could not send in time.
    if run is None:
        return "missed"
    if row is None and days_left < DAYS_AHEAD - 1:
        return "missed"  # the calendar no longer writes it this season
    if row is not None and row.status != "approved":
        return str(row.status)
    return "scheduled" if businesses >= PAGE_MIN else "few_businesses"


def _email_view(db: Session, holiday: Holiday, now: datetime) -> dict[str, Any]:
    today = _campaign_day(now)
    day = next_day(holiday.key, today)
    row = season_row(db, holiday.key, day)
    email = automatic_campaign(holiday, day)
    if row is not None:
        email = {key: getattr(row, key) for key in email}
    businesses = page_business_count(db, holiday.category)
    run = expected_send(email["send_at"], now)
    return {
        **email,
        "holiday_name": holiday.name,
        "holiday_day": day,
        "expected_at": run,
        "state": _email_state(row, businesses, (day - today).days, run),
        "page_businesses": businesses,
        "page_min": PAGE_MIN,
    }


def holiday_emails_overview(db: Session, now: datetime | None = None) -> dict[str, Any]:
    """The next email of every holiday, nearest first, and the last sent."""
    at = now or utc_now()
    sent = (
        db.query(HolidayCampaign)
        .filter(HolidayCampaign.status == "sent")
        .order_by(HolidayCampaign.sent_at.desc())
        .limit(SENT_SHOWN)
        .all()
    )
    return {
        "recipients": len(recipients(db)),
        "upcoming": sorted(
            (_email_view(db, h, at) for h in HOLIDAYS), key=lambda e: e["holiday_day"]
        ),
        "sent": sent,
    }


def _campaign_refusal(detail: dict[str, Any], status: int = 422) -> HTTPException:
    return HTTPException(status_code=status, detail=detail)


def _check_send_at(send_at: datetime, day: date, now: datetime) -> None:
    if send_at <= now:
        raise _campaign_refusal(
            api_error_detail("campaign_send_at_past", "מועד השליחה כבר עבר")
        )
    # Inside the season's window, or the calendar would not see this row and
    # would write a second email for the same holiday.
    if send_at < season_window(day)[0] or _campaign_day(send_at) >= day:
        raise _campaign_refusal(
            api_error_detail(
                "campaign_send_at_season", "מועד השליחה צריך להיות בחודש שלפני החג"
            )
        )
    if in_rest_window(send_at):
        raise _campaign_refusal(
            api_error_detail(
                "campaign_send_at_rest",
                "מועד השליחה נופל בשבת או בחג. צריך לבחור מועד אחר",
            )
        )
    # The time itself is fine, but the job's next run is not before the
    # holiday: an evening, or a Friday afternoon.
    run = expected_send(send_at)
    if run is None or _campaign_day(run) >= day:
        raise _campaign_refusal(
            api_error_detail(
                "campaign_send_at_late",
                "במועד הזה המייל ייצא רק אחרי שהחג התחיל. צריך לבחור מועד מוקדם יותר",
            )
        )


def _open_season(
    db: Session, key: str, shown: date, now: datetime
) -> tuple[Holiday, date, HolidayCampaign | None]:
    """The holiday, its date and its row, locked for a write. `shown` is the
    date on the card that was pressed: once that holiday has passed, the next
    season is another email, one the admin has not seen."""
    holiday = _holiday(key)
    day = next_day(key, _campaign_day(now))
    if shown != day:
        raise _campaign_refusal(
            api_error_detail(
                "campaign_season_changed",
                "החג הזה כבר עבר, ושום דבר לא השתנה. עכשיו מוצג המייל של השנה הבאה",
            ),
            409,
        )
    lock_season(db, key)
    return holiday, day, season_row(db, key, day)


def _update_if_still(
    db: Session,
    row: HolidayCampaign,
    from_states: tuple[str, ...],
    values: dict[Any, Any],
) -> None:
    """A conditional UPDATE: the hourly job may claim the row between our read
    and our write, and an unconditional write would then change an email that
    is already going out (MEH-4210 review)."""
    moved = (
        db.query(HolidayCampaign)
        .filter(HolidayCampaign.id == row.id, HolidayCampaign.status.in_(from_states))
        .update(values, synchronize_session=False)
    )
    if not moved:
        db.rollback()
        raise _campaign_refusal(
            api_error_detail(
                "campaign_already_sent", "המייל כבר נשלח, ואי אפשר לשנות אותו"
            ),
            409,
        )


def change(
    db: Session,
    key: str,
    data: HolidayEmailIn,
    *,
    admin_id: UUID,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Save the text and time of this season's email. It stays approved: a
    return to draft that nobody approves again would silently stop it. A field
    another admin changed since the form was opened is kept; the same field
    changed by both is refused."""
    at = now or utc_now()
    holiday, day, row = _open_season(db, key, data.holiday_day, at)
    if row is not None and row.status == "cancelled":
        raise _campaign_refusal(
            api_error_detail(
                "campaign_cancelled",
                "השליחה בוטלה. כדי לערוך את המייל, צריך קודם לחדש אותה",
            ),
            409,
        )
    automatic = automatic_campaign(holiday, day)
    stored = {
        field: automatic[field] if row is None else getattr(row, field)
        for field in ("subject", "body", "send_at")
    }
    current = stored["send_at"] = as_utc(stored["send_at"])
    data = data.model_copy(update={"send_at": as_utc(data.send_at)})
    data = merge_whole(data, stored)
    send_at = data.send_at
    # Checked only when it moves: the automatic time may itself fall on
    # Shabbat (the job then waits for its end), and a new sentence in the text
    # must not be refused for that.
    if send_at != current:
        _check_send_at(send_at, day, at)
    values = {
        "subject": data.subject,
        "body": data.body,
        "send_at": send_at,
        "status": "approved",
        "approved_at": at,
        "approved_by": admin_id,
    }
    _refuse_if_too_late(send_at, at)
    if row is None:
        db.add(HolidayCampaign(**{**automatic, **values}))
    else:
        _update_if_still(db, row, OPEN, values)
    db.commit()
    return _email_view(db, holiday, at)


def _refuse_if_too_late(send_at: datetime, now: datetime) -> None:
    """No run is left that would still send it: the job would cancel it."""
    if expected_send(send_at, now) is None:
        raise _campaign_refusal(
            api_error_detail("campaign_send_at_past", "מועד השליחה כבר עבר")
        )


def cancel(
    db: Session, key: str, shown: date, *, now: datetime | None = None
) -> dict[str, Any]:
    """No email for this season. Asking twice changes nothing."""
    at = now or utc_now()
    holiday, day, row = _open_season(db, key, shown, at)
    if row is None:
        db.add(HolidayCampaign(**automatic_campaign(holiday, day), status="cancelled"))
    elif row.status != "cancelled":
        _update_if_still(db, row, OPEN, {"status": "cancelled"})
    db.commit()
    return _email_view(db, holiday, at)


def restore(
    db: Session,
    key: str,
    shown: date,
    *,
    admin_id: UUID,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Take this season's cancel back. Asking twice changes nothing."""
    at = now or utc_now()
    holiday, _day, row = _open_season(db, key, shown, at)
    if row is not None and row.status == "cancelled":
        _refuse_if_too_late(as_utc(row.send_at), at)  # type: ignore[arg-type]  # holiday_campaigns.send_at is NOT NULL; mypy sees Column[datetime]
        approval = {"status": "approved", "approved_at": at, "approved_by": admin_id}
        _update_if_still(db, row, ("cancelled",), approval)
    db.commit()
    return _email_view(db, holiday, at)
