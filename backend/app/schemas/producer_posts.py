"""
Module:   producer_posts (schemas)
Purpose:  Request and response shapes for a business's page updates (MEH-4569).
Does NOT: moderate the text (routers/producer_posts.py runs the AI check) or
          decide which posts are public (services/producer_posts.py).
Related:  app/models/producer_posts.py (POST_MAX_CHARS, the DB CHECK).
History:  MEH-4569 (creation).
"""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.producer_posts import POST_MAX_CHARS
from app.services.sanitization import sanitize_text

# How long a post stays on the page. A closed list, so the form is three
# buttons and not a date picker (Sapir 10/12: «קל לכל בית עסק»).
POST_DURATION_DAYS = (7, 30, 90)
PostDays = Literal[7, 30, 90]

# Hebrew in a 422 is required (routers/CLAUDE.md). Generic copy, thread-approved
# under Sapir's 26/11 standing approval.
_EMPTY_DETAIL = "צריך לכתוב את העדכון"


class ProducerPostCreate(BaseModel):
    # The max_length here is a ceiling for the raw input (markup is stripped
    # below); the 300 is enforced on the clean text by the validator.
    body: str = Field(..., min_length=1, max_length=POST_MAX_CHARS * 4)
    image_url: str | None = Field(None, max_length=1000)
    days: PostDays = 30

    @field_validator("body")
    @classmethod
    def _clean_body(cls, value: str) -> str:
        # REUSES: app/schemas/community.py — bleach first, then the length on
        # what is left, so "<b></b>" is empty and not 7 characters.
        clean = (sanitize_text(value, max_length=POST_MAX_CHARS * 4) or "").strip()
        if not clean:
            raise ValueError(_EMPTY_DETAIL)
        if len(clean) > POST_MAX_CHARS:
            raise ValueError(f"אפשר לכתוב עד {POST_MAX_CHARS} תווים")
        return clean

    @field_validator("image_url")
    @classmethod
    def _clean_image(cls, value: str | None) -> str | None:
        stripped = (value or "").strip()
        if not stripped:
            return None
        if not stripped.startswith("https://"):
            raise ValueError("התמונה לא נשמרה. נסו להעלות אותה שוב.")
        return stripped


class ProducerPostOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    body: str
    image_url: str | None = None
    created_at: datetime
    expires_at: datetime


class OwnerPostOut(ProducerPostOut):
    """MEH-4467: the owner's own list also says what the alert did. Never on
    the public page: `ProducerPostOut` stays without these two."""

    # People the alert went to; 0 only when it is certain that nobody got it.
    # Null when that is not known: still waiting or being sent, cut short, a
    # send that failed, an update from before this was kept, or ledger rows
    # past their 30 days.
    alerted: int | None = None
    # How many of them ordered in the week after; null until that week is
    # over, and null under RARE_BELOW.
    ordered_after: int | None = None
    # When a held alert goes out (night, Shabbat, a holiday); null once it went,
    # or when nobody would get it then (services/producer_posts.py held_alert).
    alert_at: datetime | None = None
