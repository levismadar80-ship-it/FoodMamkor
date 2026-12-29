"""
Module:   holiday_campaigns (schemas)
Purpose:  Request and response shapes for the admin holiday-email routes
          (MEH-4210).
Does NOT: validate the send time against Shabbat, the past or the holiday's
          season: services/holiday_campaign_admin.py does, on the Israel clock.
History:  MEH-4210 (creation, 04/12/2026)
"""

from datetime import date, datetime
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.utc_datetime import as_utc
from app.schemas.seen import SeenMixin


class HolidaySeasonIn(BaseModel):
    """The holiday date on the card the admin pressed: a card left open past
    the holiday must not change next year's email."""

    holiday_day: date


class HolidayEmailIn(HolidaySeasonIn, SeenMixin):
    # No control characters: the subject becomes a mail header.
    subject: str = Field(min_length=3, max_length=110, pattern=r"^[^\x00-\x1f\x7f]+$")
    body: str = Field(min_length=10, max_length=4000)
    send_at: datetime

    @field_validator("seen")
    @classmethod
    def _seen_instant(cls, v: dict[str, Any] | None) -> dict[str, Any] | None:
        """The opening time as an instant, so «…Z» equals «…+00:00»."""
        if v and isinstance(v.get("send_at"), str):
            return {**v, "send_at": as_utc(datetime.fromisoformat(v["send_at"]))}
        return v


class HolidayEmailOut(BaseModel):
    """The next email of one holiday, whether or not its row exists yet."""

    holiday_key: str
    holiday_name: str
    holiday_day: date
    subject: str
    body: str
    cta_path: str
    send_at: datetime
    # When the hourly job will really send it: after Shabbat or the festival
    # that `send_at` falls in. None when it would be too late by then.
    expected_at: Optional[datetime] = None
    # scheduled / few_businesses / missed / draft / cancelled / sending / sent
    state: str
    page_businesses: int
    page_min: int


class SentHolidayEmailOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    holiday_key: str
    subject: str
    sent_at: Optional[datetime] = None
    # None = the run died mid-send, so nobody knows how many got it.
    recipients_count: Optional[int] = None


class HolidayEmailsOut(BaseModel):
    recipients: int
    upcoming: list[HolidayEmailOut]
    sent: list[SentHolidayEmailOut]
