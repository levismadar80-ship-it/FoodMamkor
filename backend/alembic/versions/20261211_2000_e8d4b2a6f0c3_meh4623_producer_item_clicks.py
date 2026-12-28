"""producer_item_clicks_daily: how often each product and photo was opened

Revision ID: e8d4b2a6f0c3
Revises: f3a8c1d5e7b9
Create Date: 2026-12-11 20:00:00.000000+00:00

MEH-4623 (stage H of MEH-4608, chosen 11/12/2026): the owner's insights page
shows which products and which photos visitors opened most on the business
page. One row per business × Israel day × kind (product | photo) × item.

Expand-only per ADR-007: a new table, nothing existing changes. Counts only:
`item` is a product id or a 16-hex hash of a photo URL, no URL, request or
person data; `created_at` / `updated_at` say when a row's count began and last
grew (every new table carries them, MEH-4460). Rows go with their business (ON DELETE CASCADE).

Downgrade drops the table; the counts are lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "e8d4b2a6f0c3"
down_revision: Union[str, None] = "f3a8c1d5e7b9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "producer_item_clicks_daily",
        sa.Column("producer_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("kind", sa.String(length=8), nullable=False),
        sa.Column("item", sa.String(length=36), nullable=False),
        sa.Column("clicks", sa.Integer(), server_default="0", nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name=op.f("fk_producer_item_clicks_daily_producer_id_producers"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "producer_id", "day", "kind", "item", name=op.f("pk_producer_item_clicks_daily")
        ),
    )


def downgrade() -> None:
    op.drop_table("producer_item_clicks_daily")
