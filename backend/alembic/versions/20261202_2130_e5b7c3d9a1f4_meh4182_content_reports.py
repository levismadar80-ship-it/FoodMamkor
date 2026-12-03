"""meh4182_content_reports

Revision ID: e5b7c3d9a1f4
Revises: 5b7e9a1c3d2f
Create Date: 2026-12-02 21:30:00.000000+00:00

MEH-4182: a visitor can report one item, not only the whole business: a
recipe, an experience, an event or a group buy. Those are the surfaces that
reach the site without an admin's approval (Sapir 02/12/2026). A review is
not here: it already has its own report, emailed to the admin with no row
(MEH-3260, routers/report_info.py), and a second mechanism for the same job
is the smell workflow.md names. A content report is still a row of
`reports`: it keeps its `producer_id` (the business that owns the item), so
the admin list, the auto-flag and the owner's counters keep working, and it
says what was reported.

What changes:
- `target_kind` (NOT NULL, default 'business'): business / recipe /
  experience / event / group_buy. Existing rows become 'business'.
- One nullable FK column per kind of item, ON DELETE SET NULL:
    recipe_id     -> producer_recipes.id
    experience_id -> experiences.id
    event_id      -> events.id
    group_buy_id  -> group_buys.id
- `target_title`: the item's title when it was reported, so the admin still
  sees what was reported after the item is gone.
- CHECK `ck_report_target_kind`: the kind is one of the five.
- CHECK `ck_report_target_column`: an item column is set only on a report of
  that kind, and a business report has none (num_nonnulls(...) <= 1 follows).
- `uq_report_reporter_producer` (reporter, producer) is replaced by partial
  unique indexes, one per kind of report:
    business (reporter_id, producer_id) WHERE target_kind = 'business'
    each item (<item>_id, reporter_id) WHERE <item>_id IS NOT NULL
  The item column leads so the same index serves the ON DELETE lookup.

Why SET NULL and a kind column, not CASCADE (Fable review, 02/12): the
person reported can delete the item (an owner deletes a recipe, event or
experience). CASCADE would delete the
open reports with it and the admin would never see them. With SET NULL the
row stays as "recipe report, item deleted", with its title, and it keeps
counting until the admin closes it. Keying the business index on the kind
(not on "every item column NULL") is what lets an orphaned item report stay
out of the business index.

Why exclusive FK columns and not (target_type, target_id): Postgres cannot
hold a foreign key on a polymorphic pair. One FK column per kind plus a
CHECK is the design the references recommend (Hashrocket, "Modeling
Polymorphic Associations in a Relational Database"; Cybertec on exclusive
arcs). A new kind is one more column, one more index and a wider CHECK.

Expand-only in effect (ADR-007): nullable columns, a defaulted NOT NULL
column (no table rewrite on PG 11+), no backfill. Every existing row becomes
'business' and falls under the business index, which enforces exactly what
the old constraint enforced. The old code keeps inserting rows without the
new columns during the deploy overlap: they get 'business' from the server
default, and its IntegrityError backstop still fires on the business index.

Locks: ACCESS EXCLUSIVE on `reports`, SHARE ROW EXCLUSIVE on the four item
tables, for milliseconds (`reports` is small). `lock_timeout` 5s makes the
boot fail (the old version keeps serving) instead of queueing writes behind
a long transaction.

Downgrade: the old constraint cannot come back while a user has both a
business report and an item report on one business. Downgrade therefore
DELETES every item report (target_kind <> 'business') before it restores
the constraint. Business reports are untouched. See docs/release/ROLLBACK.md.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "e5b7c3d9a1f4"
down_revision: Union[str, None] = "5b7e9a1c3d2f"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# (kind, column, referenced table). Mirrors REPORT_TARGETS in
# app/models/engagement.py.
TARGETS = (
    ("recipe", "recipe_id", "producer_recipes"),
    ("experience", "experience_id", "experiences"),
    ("event", "event_id", "events"),
    ("group_buy", "group_buy_id", "group_buys"),
)
REPORT_KINDS = ("business",) + tuple(kind for kind, _, _ in TARGETS)


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "reports",
        sa.Column(
            "target_kind",
            sa.String(length=16),
            nullable=False,
            server_default=sa.text("'business'"),
        ),
    )
    op.add_column("reports", sa.Column("target_title", sa.Text(), nullable=True))
    for _, col, table in TARGETS:
        op.add_column(
            "reports",
            sa.Column(col, postgresql.UUID(as_uuid=True), nullable=True),
        )
        op.create_foreign_key(
            f"reports_{col}_fkey", "reports", table, [col], ["id"], ondelete="SET NULL"
        )
    op.create_check_constraint(
        "ck_report_target_kind",
        "reports",
        "target_kind IN (" + ", ".join(f"'{k}'" for k in REPORT_KINDS) + ")",
    )
    op.create_check_constraint(
        "ck_report_target_column",
        "reports",
        " AND ".join(
            f"({col} IS NULL OR target_kind = '{kind}')" for kind, col, _ in TARGETS
        ),
    )

    op.drop_constraint("uq_report_reporter_producer", "reports", type_="unique")
    op.create_index(
        "uq_report_business",
        "reports",
        ["reporter_id", "producer_id"],
        unique=True,
        postgresql_where=sa.text("target_kind = 'business'"),
    )
    for kind, col, _ in TARGETS:
        op.create_index(
            f"uq_report_{kind}",
            "reports",
            [col, "reporter_id"],
            unique=True,
            postgresql_where=sa.text(f"{col} IS NOT NULL"),
        )
    # Do not let the 5s carry over to a later revision in the same run.
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    for kind, _, _ in TARGETS:
        op.drop_index(f"uq_report_{kind}", table_name="reports")
    op.drop_index("uq_report_business", table_name="reports")
    # See the docstring: item reports cannot survive the old constraint.
    op.execute("DELETE FROM reports WHERE target_kind <> 'business'")
    op.create_unique_constraint(
        "uq_report_reporter_producer", "reports", ["reporter_id", "producer_id"]
    )
    op.drop_constraint("ck_report_target_column", "reports", type_="check")
    op.drop_constraint("ck_report_target_kind", "reports", type_="check")
    for _, col, _ in reversed(TARGETS):
        op.drop_constraint(f"reports_{col}_fkey", "reports", type_="foreignkey")
        op.drop_column("reports", col)
    op.drop_column("reports", "target_title")
    op.drop_column("reports", "target_kind")
