"""
Module:    models/social_posts
Purpose:   The queue of «בית עסק חדש במהמקור» posts on Mehamakor's own
           Instagram and Facebook: one row per business that consented, made
           when the business is approved, for 12:00 Israel on the first free
           day from the next day on (MEH-3324, Sapir 09/12: «שהעסק יעלה יום אחרי»).
Touches:   social_posts.
Does NOT:  Publish anything. An approved post (approved_at, Sapir's tap on
           /admin/social-posts) is published at its slot through the Meta
           Graph API by app/services/social_publisher.py (MEH-3327, 16/12). Rows are made and
           cancelled by app/services/social_post_queue.py, and their outcome
           recorded by app/routers/admin_social_posts.py (MEH-3327).
           The consent itself lives on producers (social_consent_at/_source).
Related:   alembic/versions/*_meh3325_social_posts.py (the schema) ·
           docs/STATE_MACHINES.md §6 «Social post» · app/limits.py
           OWNED_TABLE_EXEMPT.
History:   MEH-3325 (creation, 09/12/2026; Sapir «מאשרת»).
"""

import uuid

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index
from sqlalchemy import String, Text, func, text
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column

SOCIAL_POST_STATUSES = ("queued", "published", "cancelled", "failed", "skipped")
SOCIAL_POST_CHANNELS = ("metricool", "meta")
SOCIAL_CONSENT_SOURCES = ("register", "claim", "dashboard", "whatsapp_admin")
# Where on the story image the business is tagged, as shares of its width and
# height from the top left (Meta's user_tags). The card prints the @handle on
# this spot (frontend/components/admin/tagged-story-draw.js reads it).
STORY_TAG = {"x": 0.5, "y": 0.8}


class SocialPost(Base):
    """One brand post about one business.

    queued → published (Sapir approved it, `approved_at`, and the publisher
    sent it through Meta at its slot, or it was sent by hand through
    Metricool and recorded; `published_via` says which) · queued → cancelled (the owner
    turned consent off, or the business left «approved», before it went out)
    · queued → failed (the channel refused it, or a publisher claim,
    `publish_started_at`, never finished; `error`) · queued → skipped
    (on the day the page was not live or had no image any more). A row
    leaves «queued» once and never comes back; a new post is a new row.
    At most one queued row per business, and at most one queued or
    published post per Israel calendar day (the slot is 12:00).
    """

    __tablename__ = "social_posts"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued', 'published', 'cancelled', 'failed', 'skipped')",
            name="ck_social_posts_status",
        ),
        CheckConstraint(
            "published_via IS NULL OR published_via IN ('metricool', 'meta')",
            name="ck_social_posts_channel",
        ),
        # A published row says when and through what; nothing else claims it.
        CheckConstraint(
            "(status = 'published') = (published_at IS NOT NULL)"
            " AND (published_at IS NULL) = (published_via IS NULL)",
            name="ck_social_posts_published",
        ),
        CheckConstraint(
            "status <> 'failed' OR error IS NOT NULL",
            name="ck_social_posts_failed_error",
        ),
        Index(
            "uq_social_posts_one_queued",
            "producer_id",
            unique=True,
            postgresql_where=text("status = 'queued'"),
        ),
        # One a day: the Israel calendar day of the slot, not the exact time.
        Index(
            "uq_social_posts_one_per_day",
            text(
                "((scheduled_for AT TIME ZONE 'Asia/Jerusalem')::date)"  # guard-ok: fixed by the migration
            ),
            unique=True,
            postgresql_where=text("status IN ('queued', 'published')"),
        ),
        Index("ix_social_posts_producer_id", "producer_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    # SET NULL, not CASCADE: a published post stays findable (post_url) for a
    # takedown after the business is deleted. A row with no business is never
    # published (MEH-3327 skips it).
    producer_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="SET NULL"),
        nullable=True,
    )
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'queued'")
    )
    scheduled_for: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    # A Cloudinary URL of the first page image, cropped 4:5; no row is made
    # for a business with no image.
    image_url: Mapped[str] = mapped_column(String(500), nullable=False)
    caption: Mapped[str] = mapped_column(Text, nullable=False)
    # A copy of producers.social_consent_at when the row was made, so the
    # consent behind a post survives the owner turning it off later.
    consent_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    # The business's Instagram handle when the row was made, for the Collab
    # invite. NULL = post without a Collab.
    collaborator: Mapped[str | None] = mapped_column(String(100), nullable=True)
    published_via: Mapped[str | None] = mapped_column(String(20), nullable=True)
    external_post_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    post_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    # MEH-3327 (Sapir 16/12): her tap on /admin/social-posts. Only an approved
    # queued post is published by the site, at its slot (social_publisher).
    approved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Set, and committed, before the publisher calls Meta: the claim that
    # stops a second send after a crash (social_publisher._claim).
    publish_started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # MEH-4467 (Sapir 29/12): the 9:16 story that goes up right after the post
    # and tags `collaborator`, saved with her approval. NULL = no story (no
    # handle to tag, or approved before stories existed).
    story_image_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # When Instagram confirmed the story; it is gone from there a day later.
    story_published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
