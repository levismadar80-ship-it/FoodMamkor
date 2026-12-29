"""
Module:   holiday_campaigns (schemas)
Purpose:  Request and response shapes for the admin holiday-email routes
          (MEH-4210).
Does NOT: validate the send time against Shabbat, the past or the holiday's
          season: services/holiday_campaign_admin.py does, on the Israel clock.
History:  MEH-4210 (creation, 04/12/2026)
"""

from datetime import date, datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


class HolidayEmailIn(BaseModel):
    # No control characters: the subject becomes a mail header.
    subject: str = Field(min_length=3, max_length=110, pattern=r"^[^\x00-\x1f\x7f]+$")
    body: str = Field(min_length=10, max_length=4000)
    send_at: datetime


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
