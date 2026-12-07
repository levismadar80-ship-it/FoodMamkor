"""catalog sync: catalog_connections, catalog_sync_runs, products source columns

Revision ID: fc48a0f70c23
Revises: d2f6a8c4e1b7
Create Date: 2026-12-08 01:00:00.000000+00:00

MEH-4422 (ADR-044 §7, phase 2; Sapir 08/12/2026 00:19 «תתחיל לממש את כל
התוכנית», 00:35 «מאשרת מה שתחליט»; the revision itself waits for her OK after
a Fable review, her rule of 08/12). Where a business's catalog comes from, the
log of each read, and on each product the source it came from, its id there,
a hash of what was applied, the fields the owner edited (a sync never
overwrites them) and when the source last listed it.

Expand-only per ADR-007: two new tables, five nullable product columns, one
partial unique index. No existing row changes; nothing reads the new columns
yet.

Downgrade drops exactly what upgrade adds. A product that came from a source
keeps its values and becomes an ordinary product.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "fc48a0f70c23"
down_revision: Union[str, None] = "d2f6a8c4e1b7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261207_1000_d2f6a8c4e1b7_meh4390_custom_requests.py (lock_timeout)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.create_table(
        "catalog_connections",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "producer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("producers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("source_url", sa.Text(), nullable=False),
        sa.Column("source_key", sa.String(length=300), nullable=False),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'active'"),
        ),
        sa.Column(
            "is_primary", sa.Boolean(), nullable=False, server_default=sa.text("false")
        ),
        sa.Column("consent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "consented_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("last_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_ok_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "failure_count", sa.Integer(), nullable=False, server_default=sa.text("0")
        ),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "kind IN ('sheet', 'csv', 'mypips', 'shopify', 'woocommerce')",
            name="ck_catalog_connections_kind",
        ),
        sa.CheckConstraint(
            "status IN ('active', 'paused', 'error', 'revoked')",
            name="ck_catalog_connections_status",
        ),
        sa.CheckConstraint(
            "failure_count >= 0", name="ck_catalog_connections_failures"
        ),
        sa.UniqueConstraint(
            "producer_id", "kind", "source_key", name="uq_catalog_connections_source"
        ),
    )
    op.create_index(
        "uq_catalog_connections_primary",
        "catalog_connections",
        ["producer_id"],
        unique=True,
        postgresql_where=sa.text("is_primary AND status <> 'revoked'"),
    )
    op.create_table(
        "catalog_sync_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "connection_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("catalog_connections.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("outcome", sa.String(length=20), nullable=True),
        sa.Column(
            "items_seen", sa.Integer(), nullable=False, server_default=sa.text("0")
        ),
        sa.Column(
            "items_created", sa.Integer(), nullable=False, server_default=sa.text("0")
        ),
        sa.Column(
            "items_updated", sa.Integer(), nullable=False, server_default=sa.text("0")
        ),
        sa.Column(
            "items_skipped", sa.Integer(), nullable=False, server_default=sa.text("0")
        ),
        sa.Column(
            "truncated", sa.Boolean(), nullable=False, server_default=sa.text("false")
        ),
        sa.Column("snapshot_hash", sa.String(length=64), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.CheckConstraint(
            "outcome IS NULL OR outcome IN ('ok', 'aborted', 'error')",
            name="ck_catalog_sync_runs_outcome",
        ),
        sa.CheckConstraint(
            "items_seen >= 0 AND items_created >= 0 AND items_updated >= 0 AND items_skipped >= 0",
            name="ck_catalog_sync_runs_counts",
        ),
    )
    op.create_index(
        "ix_catalog_sync_runs_connection_started",
        "catalog_sync_runs",
        ["connection_id", "started_at"],
    )
    op.create_index(
        "uq_catalog_sync_runs_one_open",
        "catalog_sync_runs",
        ["connection_id"],
        unique=True,
        postgresql_where=sa.text("finished_at IS NULL"),
    )
    op.add_column(
        "products",
        sa.Column(
            "connection_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey(
                "catalog_connections.id",
                ondelete="SET NULL",
                name="products_connection_id_fkey",
            ),
            nullable=True,
        ),
    )
    op.add_column(
        "products", sa.Column("external_id", sa.String(length=200), nullable=True)
    )
    op.add_column(
        "products", sa.Column("source_hash", sa.String(length=64), nullable=True)
    )
    op.add_column(
        "products",
        sa.Column("owner_edited_fields", postgresql.ARRAY(sa.Text()), nullable=True),
    )
    op.add_column(
        "products",
        sa.Column("source_seen_at", sa.DateTime(timezone=True), nullable=True),
    )
    # The products table is empty of these values, so a plain (non-concurrent)
    # build is instant: the partial predicate matches no existing row.
    op.create_index(
        "uq_products_connection_external",
        "products",
        ["connection_id", "external_id"],
        unique=True,
        postgresql_where=sa.text(
            "connection_id IS NOT NULL AND external_id IS NOT NULL"
        ),
    )
    op.add_column(
        "product_variants",
        sa.Column("external_id", sa.String(length=200), nullable=True),
    )
    op.create_index(
        "uq_product_variants_external",
        "product_variants",
        ["product_id", "external_id"],
        unique=True,
        postgresql_where=sa.text("external_id IS NOT NULL"),
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_index("uq_product_variants_external", table_name="product_variants")
    op.drop_column("product_variants", "external_id")
    op.drop_index("uq_products_connection_external", table_name="products")
    op.drop_column("products", "source_seen_at")
    op.drop_column("products", "owner_edited_fields")
    op.drop_column("products", "source_hash")
    op.drop_column("products", "external_id")
    op.drop_column("products", "connection_id")
    op.drop_index("uq_catalog_sync_runs_one_open", table_name="catalog_sync_runs")
    op.drop_index(
        "ix_catalog_sync_runs_connection_started", table_name="catalog_sync_runs"
    )
    op.drop_table("catalog_sync_runs")
    op.drop_index("uq_catalog_connections_primary", table_name="catalog_connections")
    op.drop_table("catalog_connections")
    op.execute("SET LOCAL lock_timeout TO DEFAULT")
