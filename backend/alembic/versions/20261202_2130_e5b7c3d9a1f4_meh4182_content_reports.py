"""meh4182_content_reports

Revision ID: e5b7c3d9a1f4
Revises: d8a3f6c2b1e4
Create Date: 2026-12-02 21:30:00.000000+00:00

MEH-4182: a visitor can report one item, not only the whole business: a
recipe, an experience, a review (the review and the business's reply to it),
an event or a group buy. Those are the surfaces that reach the site without
an admin's approval (Sapir 02/12/2026). A content report is still a row of
`reports`: it keeps its `producer_id` (the business that owns the item), so
the admin list, the 3-report auto-flag and the owner's counters keep working
unchanged, and it names the item in one of five new nullable columns.

What changes:
- One nullable FK column per kind of item, ON DELETE CASCADE:
    recipe_id     -> producer_recipes.id
    experience_id -> experiences.id
    review_id     -> producer_reviews.id
    event_id      -> events.id
    group_buy_id  -> group_buys.id
- CHECK `ck_report_one_target`: num_nonnulls(...) <= 1, at most one item.
- `uq_report_reporter_producer` (reporter, producer) is replaced by partial
  unique indexes, one per kind of report:
    business (reporter_id, producer_id) WHERE every item column is NULL
    each item (<item>_id, reporter_id) WHERE <item>_id IS NOT NULL
  The item column leads so the same index serves the ON DELETE CASCADE
  lookup when an item is deleted.

Why exclusive FK columns and not (target_type, target_id): Postgres cannot
hold a foreign key on a polymorphic pair, so a report could point at a row
that does not exist. One FK column per kind plus a CHECK is the design the
references recommend (Hashrocket, "Modeling Polymorphic Associations in a
Relational Database"; Cybertec on exclusive arcs). A new kind of item is one
more column, one more index and a wider CHECK.

Expand-only in effect (ADR-007): nullable columns, no backfill. Every
existing row has all new columns NULL, so it falls under the business index,
which enforces exactly what the old constraint enforced for it. The old code
keeps inserting rows with every item column NULL during the deploy overlap,
and its IntegrityError backstop still fires on the business index.

Why CASCADE and not SET NULL: a report whose item was deleted would turn
into a business report and could collide with the business index. The
report is about content that no longer exists.

Downgrade: the old constraint cannot come back while a user has both a
business report and a content report on one business. Downgrade therefore
DELETES every content report (a row with any item column set) before it
restores the constraint. Business reports are untouched. Stated here so
nobody runs it on production without knowing.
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

# (column, referenced table, index name). Order is the order of the CHECK.
TARGETS = (
    ("recipe_id", "producer_recipes", "uq_report_recipe"),
    ("experience_id", "experiences", "uq_report_experience"),
    ("review_id", "producer_reviews", "uq_report_review"),
    ("event_id", "events", "uq_report_event"),
    ("group_buy_id", "group_buys", "uq_report_group_buy"),
)
COLUMNS = ", ".join(col for col, _, _ in TARGETS)
ALL_NULL = " AND ".join(f"{col} IS NULL" for col, _, _ in TARGETS)


def upgrade() -> None:
    for col, table, index in TARGETS:
        op.add_column(
            "reports",
            sa.Column(col, postgresql.UUID(as_uuid=True), nullable=True),
        )
        op.create_foreign_key(
            f"reports_{col}_fkey", "reports", table, [col], ["id"], ondelete="CASCADE"
        )
    op.create_check_constraint(
        "ck_report_one_target", "reports", f"num_nonnulls({COLUMNS}) <= 1"
    )

    op.drop_constraint("uq_report_reporter_producer", "reports", type_="unique")
    op.create_index(
        "uq_report_business",
        "reports",
        ["reporter_id", "producer_id"],
        unique=True,
        postgresql_where=sa.text(ALL_NULL),
    )
    for col, _, index in TARGETS:
        op.create_index(
            index,
            "reports",
            [col, "reporter_id"],
            unique=True,
            postgresql_where=sa.text(f"{col} IS NOT NULL"),
        )


def downgrade() -> None:
    for _, _, index in TARGETS:
        op.drop_index(index, table_name="reports")
    op.drop_index("uq_report_business", table_name="reports")
    # See the docstring: content reports cannot survive the old constraint.
    op.execute(f"DELETE FROM reports WHERE NOT ({ALL_NULL})")
    op.create_unique_constraint(
        "uq_report_reporter_producer", "reports", ["reporter_id", "producer_id"]
    )
    op.drop_constraint("ck_report_one_target", "reports", type_="check")
    for col, _, _ in reversed(TARGETS):
        op.drop_constraint(f"reports_{col}_fkey", "reports", type_="foreignkey")
        op.drop_column("reports", col)
