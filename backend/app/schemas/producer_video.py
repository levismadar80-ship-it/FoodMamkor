"""
Module:   schemas/producer_video
Purpose:  Request and response shapes for the business video (MEH-339).
Does NOT: parse links (services/producer_video.py) or decide what is public
          (Producer.video in models.py).
History:  MEH-339 (creation).
"""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field

from app.services.producer_video import MAX_URL_LENGTH

REJECT_REASON_MAX = 300


class VideoOut(BaseModel):
    provider: str
    id: str
    url: str
    # True only for YouTube in phase 1; the page opens the others in their app.
    plays_in_page: bool


class VideoLinkIn(BaseModel):
    url: str = Field(min_length=1, max_length=MAX_URL_LENGTH)


class OwnerVideoOut(BaseModel):
    """What the owner's «עריכה» card needs: live, waiting, rejected, broken."""

    live: VideoOut | None = None
    pending: VideoOut | None = None
    pending_at: datetime | None = None
    rejection_reason: str | None = None
    # unchecked | ok | broken — about the live video only.
    status: str = "unchecked"


class VideoReviewIn(BaseModel):
    """The video the admin looked at. MEH-4251 review: approve/reject act only
    if it is still the one waiting, so a link swapped in meanwhile is never
    published unseen."""

    provider: str = Field(min_length=1, max_length=20)
    id: str = Field(min_length=1, max_length=100)


class VideoRejectIn(VideoReviewIn):
    reason: str = Field(min_length=3, max_length=REJECT_REASON_MAX)


class AdminVideoRow(BaseModel):
    producer_id: str
    producer_name: str
    slug: str | None = None
    pending: VideoOut
    pending_at: datetime | None = None
    live: VideoOut | None = None
