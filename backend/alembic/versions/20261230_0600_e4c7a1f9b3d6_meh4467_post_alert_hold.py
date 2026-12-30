"""an update posted at night tells its followers in the morning

Revision ID: e4c7a1f9b3d6
Revises: b8d2f6a4c1e7
Create Date: 2026-12-30 06:00:00.000000+00:00

MEH-4467. An update posted at 23:00, on Shabbat or a holiday sent its alert at
that moment. producer_posts.alert_due_at says when a held alert goes out (NULL:
it went at once, or there is none), alert_taken_at when the morning job took it,
alert_told_nobody is TRUE when it is certain that nobody got its alert.

Expand-only (ADR-007): two nullable columns and one flag that defaults to
false. No row is rewritten.
Downgrade drops them; an alert still waiting then is not sent.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e4c7a1f9b3d6"
down_revision: Union[str, None] = "b8d2f6a4c1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

COLUMNS = {
    "alert_due_at": sa.DateTime(timezone=True),
    "alert_taken_at": sa.DateTime(timezone=True),
}


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    for column, kind in COLUMNS.items():
        op.add_column("producer_posts", sa.Column(column, kind, nullable=True))
    op.add_column(
        "producer_posts",
        sa.Column(
            "alert_told_nobody",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )


def downgrade() -> None:
    op.drop_column("producer_posts", "alert_told_nobody")
    for column in reversed(COLUMNS):
        op.drop_column("producer_posts", column)
