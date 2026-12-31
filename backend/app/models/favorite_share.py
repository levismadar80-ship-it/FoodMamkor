# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   favorite_share
Purpose:  MEH-4783 — the one link through which a user shows the businesses
          they saved to anyone who holds it.
Touches:  DB table favorite_share_links. No other side effects.
Does NOT: copy the list. The link opens the user's `favorites` as they are now.
          Does NOT hash the token: the same link is copied again next week, and
          all it opens is a list of public business cards with no name.
Related:  routers/favorites_share.py, alembic revision b3f7d2a9c6e1
History:  MEH-4783 (creation, 23/12/2026)
"""

from sqlalchemy import ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from app.models.utc_datetime import UtcDateTime
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column
import uuid


class FavoriteShareLink(Base):
    """One link per user. Stopping the share deletes the row, so the link
    stops working at once; sharing again makes a new token."""

    __tablename__ = "favorite_share_links"

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    token: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, onupdate=utc_now, nullable=False
    )
