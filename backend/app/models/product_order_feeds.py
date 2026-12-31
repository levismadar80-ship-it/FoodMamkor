# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_feeds
Purpose:  MEH-3962 — a business's private calendar link: the hash of the one
          token that lets a calendar app (Google, iPhone) read the business's
          orders as a feed.
Touches:  DB table producer_order_feeds. No other side effects.
Does NOT: hold the token itself: only its sha256 (services/one_time_secret),
          so a dump of the table opens no calendar. Does NOT build the feed:
          services/product_order_feed.py does.
Related:  routers/product_order_feed.py, alembic revision 3b7e5f1c9d24
History:  MEH-3962 (creation, 09/12/2026; idea from Cake it and Google
          Calendar's «secret address in iCal format»)
"""

from sqlalchemy import CHAR, ForeignKey
from sqlalchemy.dialects.postgresql import UUID

from app.models.utc_datetime import UtcDateTime
from app.database import Base
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column
import uuid


class ProducerOrderFeed(Base):
    """One private calendar link per business. A new link replaces the row,
    so the old link stops working at once."""

    __tablename__ = "producer_order_feeds"

    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        primary_key=True,
    )
    # sha256 hex of the token in the link (one_time_secret.token_hash).
    token_hash: Mapped[str] = mapped_column(CHAR(64), nullable=False, unique=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
    # MEH-4460 base rule; moves when a new link replaces the old one.
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, onupdate=utc_now, nullable=False
    )
