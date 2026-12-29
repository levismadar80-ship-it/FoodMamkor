"""
Module:   schemas/social_posts
Purpose:  Shapes for the admin list of queued posts on Mehamakor's Instagram
          and Facebook, and for recording how a post went (MEH-3327).
Does NOT: publish anything (services/social_publisher.py does, once approved).
History:  MEH-3327 (creation, 10/12/2026).
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.social_posts import SOCIAL_POST_CHANNELS

_POST_HOSTS = (
    "www.instagram.com",
    "instagram.com",
    "www.facebook.com",
    "facebook.com",
    "m.facebook.com",
)


# The drawn 1080×1920 JPEG is 0.9–1.2 MB; base64 adds a third.
STORY_IMAGE_MAX_CHARS = 4_000_000


class SocialPostOut(BaseModel):
    id: UUID
    status: str
    scheduled_for: datetime
    image_url: str
    caption: str
    consent_at: datetime
    collaborator: str | None = None
    published_via: str | None = None
    external_post_id: str | None = None
    post_url: str | None = None
    published_at: datetime | None = None
    error: str | None = None
    approved_at: datetime | None = None
    # MEH-4467: the story that goes up after the post, and when it did.
    story_image_url: str | None = None
    story_published_at: datetime | None = None
    # Whether the site can publish at all (production + META_PUBLISH_TOKEN);
    # an approved post with this False never goes out (fresh reviewer 16/12).
    publisher_on: bool = False
    producer_id: UUID | None = None
    # The business as it is now (None after a delete).
    producer_name: str | None = None
    producer_slug: str | None = None
    producer_status: str | None = None
    # For the story card the admin screen draws (MEH-4467).
    producer_city: str | None = None
    producer_categories: list[str] = []
    producer_vegan: bool = False


class SocialPostApproveIn(BaseModel):
    """story_image: the story as the admin saw it beside the button, a base64
    JPEG (data: prefix allowed). None = the post goes up with no story."""

    story_image: str | None = Field(default=None, max_length=STORY_IMAGE_MAX_CHARS)


class SocialPostOutcomeIn(BaseModel):
    """published: how it went out (via) and, when known, its link.
    failed: what went wrong. skipped: no fields (Sapir said no)."""

    status: Literal["published", "failed", "skipped"]
    via: str | None = Field(default=None, max_length=20)
    post_url: str | None = Field(default=None, max_length=500)
    error: str | None = Field(default=None, max_length=2000)

    @field_validator("via", "error")
    @classmethod
    def _blank_is_none(cls, v: str | None) -> str | None:
        return v.strip() or None if v is not None else None

    @field_validator("post_url")
    @classmethod
    def _post_url_on_meta(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        v = v.strip()
        if not v.startswith("https://"):
            raise ValueError("post_url must be an https link")
        host = v[len("https://") :].split("/", 1)[0].lower()
        if host not in _POST_HOSTS:
            raise ValueError("post_url must be on instagram.com or facebook.com")
        return v

    @model_validator(mode="after")
    def _fields_match_status(self) -> SocialPostOutcomeIn:
        if self.status == "published" and self.via not in SOCIAL_POST_CHANNELS:
            raise ValueError(f"via must be one of {SOCIAL_POST_CHANNELS}")
        if self.status == "failed" and not (self.error or "").strip():
            raise ValueError("a failed post needs its error")
        return self
