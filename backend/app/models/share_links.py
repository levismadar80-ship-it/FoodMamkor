"""
Module:   share_links (model)
Purpose:  A short link an admin sends a business (MEH-3896): a random 12-character
          code that opens one draft's preview or claim page, instead of a
          ~250-character JWT that reads like phishing in a WhatsApp message.
Touches:  DB table share_links.
Does NOT: hold the code itself — only its SHA-256 (code_hash), so a database
          read cannot be turned back into a working link (OWASP Forgot
          Password cheat sheet: store a reset token like a password). Does NOT
          decide who may see or claim a draft: the routers still read the
          producer row and refuse anything that is not an ownerless draft.
Related:  app/services/share_links.py (the only writer and reader) ·
          app/routers/producer_draft_preview.py · app/routers/producer_claim.py ·
          app/services/retention_purge.py (deletes rows 90 days past expiry) ·
          backend/alembic/versions/20261126_1500_d2f4b6a8c0e1_meh3896_share_links.py
History:  MEH-3896 (creation).
"""

import uuid

from sqlalchemy import CheckConstraint, ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import UUID

from app.models.utc_datetime import UpdatedAt, UtcDateTime
from app.database import Base
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column

# One scope per kind of link. A claim code never previews. MEH-4370: a short
# preview code also claims an ownerless draft (producer_claim._claim_target);
# a preview JWT still never claims.
SHARE_LINK_SCOPES = ("draft_preview", "producer_claim")


class ShareLink(UpdatedAt, Base):
    __tablename__ = "share_links"
    __table_args__ = (
        CheckConstraint(
            "scope IN ('draft_preview', 'producer_claim')",
            name="share_links_scope_check",
        ),
        Index("ix_share_links_producer_id", "producer_id"),
        Index("ix_share_links_expires_at", "expires_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    # hex SHA-256 of the code. Unique: the lookup is by this column alone.
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    scope: Mapped[str] = mapped_column(String(20), nullable=False)
    # The link dies with the draft (CASCADE), on top of the routers' own
    # "still an ownerless draft" check.
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    # Naive UTC, like every other expiry here (utc_now).
    expires_at: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,  # MEH-4443 step C: FK index
    )
