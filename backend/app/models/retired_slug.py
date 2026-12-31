"""
Module:    models/retired_slug
Purpose:   The retired_slugs table: public business URLs that must never
           pass to another row (MEH-2528).

Moved out of models/models.py on 14/12/2026 (MEH-4443) to keep that file under
the 1,500-line ratchet; `from app.models.models import RetiredSlug` still works.
"""

from sqlalchemy import ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID

from app.models.utc_datetime import CreatedAt, UpdatedAt, UtcDateTime
from app.database import Base
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column
import uuid


class RetiredSlug(CreatedAt, UpdatedAt, Base):
    """MEH-2528 — a public business URL that must never pass to another row.

    `producers.slug` is UNIQUE, but deletion is a hard delete, so the moment a
    business is deleted (or an admin changes its slug) the old `/p/<slug>` is
    free again and the next business with that name inherits every link still
    circulating in WhatsApp, Instagram and search results. This table is the
    tombstone: `_ensure_unique_slug` (routers/admin.py) treats a retired slug
    exactly like a taken one and suffixes past it.

    `producer_id` is the business that owns the URL's history — set when the
    slug was retired by a rename (the business still exists, so a later 301
    can follow it), NULL when the business was deleted. ON DELETE SET NULL, so
    deleting a renamed business leaves its old URLs reserved, not freed.

    Only slugs that were ever public are retired (`retire_slug` in
    services/retired_slugs.py checks the status): a draft that was never
    approved had no live URL, and reserving its slug would only push a
    re-created business onto `-2`.
    """

    __tablename__ = "retired_slugs"

    slug: Mapped[str] = mapped_column(String(100), primary_key=True)
    producer_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    reason: Mapped[str] = mapped_column(String(20), nullable=False)  # deleted | renamed
    retired_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
