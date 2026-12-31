# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4422 PR)
"""
Module:    models/catalog_sync
Purpose:   Where a business's catalog comes from (a connection: a sheet, a CSV,
           a store), and the log of each time it was read (a run). The schema
           of ADR-044 §7; the products a connection fills carry its id.
Touches:   catalog_connections, catalog_sync_runs.
Does NOT:  Read or write any source, or change a product (the ingest service
           of the next card does); hold proposals for changes to published
           products (phase 3) or outside integrators' OAuth clients (phase 6).
Related:   alembic/versions/*_meh4422_catalog_sync.py (the schema) ·
           models/catalog.py Product.connection_id / external_id ·
           docs/decisions/ADR-044-catalog-sync-open-api.md §4 (change policy), §7.
History:   MEH-4422 (creation, 08/12/2026; Sapir: «מאשרת מה שתחליט»).
"""

import uuid

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey
from sqlalchemy import Index, Integer, String, Text, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from app.models.utc_datetime import CreatedAt, UpdatedAt
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column

CONNECTION_KINDS = ("sheet", "csv", "mypips", "shopify", "woocommerce")
CONNECTION_STATUSES = ("active", "paused", "error", "revoked")
RUN_OUTCOMES = ("ok", "aborted", "error")


class CatalogConnection(Base):
    """One catalog source of one business.

    active → paused (the owner pauses, or a run stops at the shrink guard of
    ADR-044 §4) → active (the owner resumes); active → error (reads keep
    failing, `failure_count`) → active (a read succeeds); any → revoked (the
    owner disconnects; the row stays as history, its products keep their
    values; connecting the same source again reactivates this row, because
    uq_catalog_connections_source includes revoked rows). At most one live
    connection per business is the primary source. A merge of two pages
    (services/draft_merge_policy.py LEFT_TABLES) drops the other page's
    connections, so its moved products stop syncing until reconnected.
    """

    __tablename__ = "catalog_connections"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('sheet', 'csv', 'mypips', 'shopify', 'woocommerce')",
            name="ck_catalog_connections_kind",
        ),
        CheckConstraint(
            "status IN ('active', 'paused', 'error', 'revoked')",
            name="ck_catalog_connections_status",
        ),
        CheckConstraint("failure_count >= 0", name="ck_catalog_connections_failures"),
        UniqueConstraint(
            "producer_id", "kind", "source_key", name="uq_catalog_connections_source"
        ),
        # One primary source per business, so two sources never fight over a price.
        Index(
            "uq_catalog_connections_primary",
            "producer_id",
            unique=True,
            postgresql_where=text("is_primary AND status <> 'revoked'"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    # The link as the owner gave it; `source_key` is its normalized form
    # (business_identity.website_key, or the sheet id), used for uniqueness.
    source_url: Mapped[str] = mapped_column(Text, nullable=False)
    source_key: Mapped[str] = mapped_column(String(300), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'active'")
    )
    is_primary: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    # Who approved reading this source, and when (the owner, or an admin on the
    # owner's written consent).
    consent_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    consented_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,  # MEH-4443 step C: FK index
    )
    last_run_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_ok_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    failure_count: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0")
    )
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class CatalogSyncRun(CreatedAt, UpdatedAt, Base):
    """One read of one connection. `outcome` is NULL while the run is going.

    Finished runs older than 90 days are purged, except the connection's newest
    ok run (services/retention_messages.py).
    """

    __tablename__ = "catalog_sync_runs"
    __table_args__ = (
        CheckConstraint(
            "outcome IS NULL OR outcome IN ('ok', 'aborted', 'error')",
            name="ck_catalog_sync_runs_outcome",
        ),
        CheckConstraint(
            "items_seen >= 0 AND items_created >= 0 AND items_updated >= 0 AND items_skipped >= 0",
            name="ck_catalog_sync_runs_counts",
        ),
        Index("ix_catalog_sync_runs_connection_started", "connection_id", "started_at"),
        # One open run per connection: a second scheduler job cannot start a
        # parallel run of the same source.
        Index(
            "uq_catalog_sync_runs_one_open",
            "connection_id",
            unique=True,
            postgresql_where=text("finished_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    connection_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("catalog_connections.id", ondelete="CASCADE"),
        nullable=False,
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    finished_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    outcome: Mapped[str | None] = mapped_column(String(20), nullable=True)
    items_seen: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0")
    )
    items_created: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0")
    )
    items_updated: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0")
    )
    items_skipped: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0")
    )
    # More items than the business's product cap: the rest were not imported.
    truncated: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    # sha256 of the normalized snapshot: an unchanged source is not re-applied.
    snapshot_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
