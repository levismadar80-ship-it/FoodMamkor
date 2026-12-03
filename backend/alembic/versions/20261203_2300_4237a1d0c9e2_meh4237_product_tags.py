"""product_tags: diet tags with who set them

Revision ID: 4237a1d0c9e2
Revises: c7e3a9d1f5b2
Create Date: 2026-12-03 23:00:00.000000+00:00

MEH-4237 §6 part A (Sapir 03/12/2026, «מאשרת הכל»): one row per diet tag on a
product, with who set it — the business (owner), the team (lifestyle tags
only), a suggestion waiting for her, or unknown. The closed list of codes is
app/diet_tags.py; `code` has no CHECK so a new tag needs no migration.

Expand-only per ADR-007: a new table, nothing existing changes. The
products.is_* columns stay the source every reader uses; the owner's save
writes both (services/product_tags.py). Old code never names the table.

Backfill: every existing tick becomes a row with source 'unknown' — nobody
recorded who ticked it, and calling it the owner's would invent a declaration.
is_low_carb is skipped (MEH-2047 withdrew it as a claim). ON CONFLICT DO
NOTHING keeps the backfill safe to run twice.

Downgrade drops the table; the ticks on products are untouched, only the
record of who set them is lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "4237a1d0c9e2"
down_revision: Union[str, None] = "c7e3a9d1f5b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Frozen copy of app/diet_tags.py at this revision — a migration never imports
# app code, which keeps changing after it.
_TAGS = (
    ("gluten_free", "is_gluten_free"),
    ("lactose_free", "is_lactose_free"),
    ("no_added_sugar", "is_no_added_sugar"),
    ("vegan", "is_vegan"),
    ("vegetarian", "is_vegetarian"),
)

BACKFILL_SQL = "\n".join(
    [
        "INSERT INTO product_tags (id, product_id, code, source, created_at)",
        " UNION ALL ".join(
            f"SELECT gen_random_uuid(), id, '{code}', 'unknown', now() "
            f"FROM products WHERE {column}"
            for code, column in _TAGS
        ),
        "ON CONFLICT (product_id, code) DO NOTHING",
    ]
)


def upgrade() -> None:
    op.create_table(
        "product_tags",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "product_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("products.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("code", sa.Text(), nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column(
            "confirmed_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint("product_id", "code", name="uq_product_tags_product_code"),
        sa.CheckConstraint(
            "source IN ('owner', 'team', 'suggested', 'unknown')",
            name="product_tags_source_check",
        ),
    )
    op.create_index("ix_product_tags_code", "product_tags", ["code"])
    op.create_index("ix_product_tags_confirmed_by", "product_tags", ["confirmed_by"])
    op.execute(BACKFILL_SQL)


def downgrade() -> None:
    op.drop_index("ix_product_tags_confirmed_by", table_name="product_tags")
    op.drop_index("ix_product_tags_code", table_name="product_tags")
    op.drop_table("product_tags")
