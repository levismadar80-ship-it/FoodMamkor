"""meh4182_content_reports

Revision ID: e5b7c3d9a1f4
Revises: d8a3f6c2b1e4
Create Date: 2026-12-02 21:30:00.000000+00:00

MEH-4182: a visitor can report one recipe or one experience, not only the
whole business. A content report is still a row of `reports`: it keeps its
`producer_id` (the business that owns the item), so the admin list, the
3-report auto-flag and the owner's counters keep working unchanged, and it
names the item in one of two new nullable columns.

What changes:
- `reports.recipe_id`     -> producer_recipes.id, ON DELETE CASCADE, nullable
- `reports.experience_id` -> experiences.id,      ON DELETE CASCADE, nullable
- CHECK `ck_report_one_target`: at most one of the two is set.
- `uq_report_reporter_producer` (reporter, producer) is replaced by three
  partial unique indexes, one per kind of report:
    business   (reporter_id, producer_id)   WHERE both item columns are NULL
    recipe     (recipe_id, reporter_id)     WHERE recipe_id IS NOT NULL
    experience (experience_id, reporter_id) WHERE experience_id IS NOT NULL
  The item column leads in the last two so the same index serves the
  ON DELETE CASCADE lookup when a recipe or an experience is deleted.

Expand-only in effect (ADR-007): two nullable columns, no backfill. Every
existing row has both new columns NULL, so it falls under the business
index, which enforces exactly what the old constraint enforced for it. The
old code keeps inserting rows with both columns NULL during the deploy
overlap, and its IntegrityError backstop still fires on the business index.

Why CASCADE and not SET NULL: a report on a deleted recipe that turned into
a NULL item would silently become a business report and could collide with
the business index. The report is about content that no longer exists.

Downgrade: the old constraint cannot come back while a user has both a
business report and a content report on one business. Downgrade therefore
DELETES every content report (rows with an item column set) before it
restores the constraint. Business reports are untouched. This is stated
here so nobody runs it on production without knowing.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "e5b7c3d9a1f4"
down_revision: Union[str, None] = "d8a3f6c2b1e4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "reports",
        sa.Column("recipe_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.add_column(
        "reports",
        sa.Column("experience_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "reports_recipe_id_fkey",
        "reports",
        "producer_recipes",
        ["recipe_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_foreign_key(
        "reports_experience_id_fkey",
        "reports",
        "experiences",
        ["experience_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_check_constraint(
        "ck_report_one_target",
        "reports",
        "recipe_id IS NULL OR experience_id IS NULL",
    )

    op.drop_constraint("uq_report_reporter_producer", "reports", type_="unique")
    op.create_index(
        "uq_report_business",
        "reports",
        ["reporter_id", "producer_id"],
        unique=True,
        postgresql_where=sa.text("recipe_id IS NULL AND experience_id IS NULL"),
    )
    op.create_index(
        "uq_report_recipe",
        "reports",
        ["recipe_id", "reporter_id"],
        unique=True,
        postgresql_where=sa.text("recipe_id IS NOT NULL"),
    )
    op.create_index(
        "uq_report_experience",
        "reports",
        ["experience_id", "reporter_id"],
        unique=True,
        postgresql_where=sa.text("experience_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_report_experience", table_name="reports")
    op.drop_index("uq_report_recipe", table_name="reports")
    op.drop_index("uq_report_business", table_name="reports")
    # See the docstring: content reports cannot survive the old constraint.
    op.execute(
        "DELETE FROM reports WHERE recipe_id IS NOT NULL OR experience_id IS NOT NULL"
    )
    op.create_unique_constraint(
        "uq_report_reporter_producer", "reports", ["reporter_id", "producer_id"]
    )
    op.drop_constraint("ck_report_one_target", "reports", type_="check")
    op.drop_constraint("reports_experience_id_fkey", "reports", type_="foreignkey")
    op.drop_constraint("reports_recipe_id_fkey", "reports", type_="foreignkey")
    op.drop_column("reports", "experience_id")
    op.drop_column("reports", "recipe_id")
