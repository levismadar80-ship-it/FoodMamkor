"""
Module:   holiday_campaigns (schemas)
Purpose:  Request and response shapes for the admin holiday-campaign routes
          (MEH-4210).
Does NOT: validate the send time against Shabbat or the past: the router does,
          with the Israel clock (services/holiday_campaigns.is_rest_time).
History:  MEH-4210 (creation, 04/12/2026)
"""

from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

# A link inside the site only: a path, never another host ("//host" is one,
# so the second character may not be a slash).
_PATH_PATTERN = r"^/([A-Za-z0-9\-_?=&%.][A-Za-z0-9\-_/?=&%.]*)?$"


class HolidayCampaignIn(BaseModel):
    holiday_key: str = Field(min_length=2, max_length=30, pattern=r"^[a-z_]+$")
    # No control characters: the subject becomes a mail header.
    subject: str = Field(min_length=3, max_length=110, pattern=r"^[^\x00-\x1f\x7f]+$")
    body: str = Field(min_length=10, max_length=4000)
    cta_path: str = Field(min_length=1, max_length=200, pattern=_PATH_PATTERN)
    send_at: datetime


class HolidayCampaignOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    holiday_key: str
    subject: str
    body: str
    cta_path: str
    send_at: datetime
    status: str
    approved_at: Optional[datetime] = None
    sent_at: Optional[datetime] = None
    recipients_count: Optional[int] = None
    created_at: datetime


class HolidayCampaignAudienceOut(BaseModel):
    proven: int
    unproven: int
