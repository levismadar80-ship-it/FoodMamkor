"""a guest may report a business: reports.reporter_id nullable, reports.category

Revision ID: c7e2a9f4d1b8
Revises: c7d1e5a9f3b8
Create Date: 2026-12-27 08:00:00.000000+00:00

MEH-1266 (Sapir 26/12/2026: food safety reports are open to everyone).
`reporter_id` NULL = the report came from a visitor with no account.
`category` = what she chose in the dialog; NULL on every report from before
it, and on item reports, which keep free text only.

Expand-only (ADR-007): a relaxed NOT NULL and one nullable column, no default,
no backfill. The CHECK is added NOT VALID and then validated; every existing row
is NULL, so it holds.

Rolling the code back is safe: the old code reads guest rows as they are. Rolling
the schema back is refused while guest reports exist, because the old column
cannot hold them and a food safety report must not vanish.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c7e2a9f4d1b8"
down_revision: Union[str, None] = "c7d1e5a9f3b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column("reports", "reporter_id", nullable=True)
    op.add_column("reports", sa.Column("category", sa.String(20), nullable=True))
    op.execute(
        "ALTER TABLE reports ADD CONSTRAINT ck_report_category CHECK "
        "(category IN ('food_safety', 'misleading', 'order', 'other')) NOT VALID"
    )
    op.execute("ALTER TABLE reports VALIDATE CONSTRAINT ck_report_category")


def downgrade() -> None:
    guests = (
        op.get_bind()
        .execute(sa.text("SELECT count(*) FROM reports WHERE reporter_id IS NULL"))
        .scalar()
    )
    if guests:
        raise RuntimeError(
            f"MEH-1266: {guests} report(s) came from visitors with no account; "
            "the old column cannot hold them."
        )
    op.drop_constraint("ck_report_category", "reports", type_="check")
    op.drop_column("reports", "category")
    op.alter_column("reports", "reporter_id", nullable=False)
