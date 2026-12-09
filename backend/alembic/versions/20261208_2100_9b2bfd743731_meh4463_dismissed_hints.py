"""meh4463_dismissed_hints

Revision ID: 9b2bfd743731
Revises: fd1da04f4c60 (re-chained in train 2: was fc48a0f70c23)
Create Date: 2026-12-08 21:00:00.000000+00:00

MEH-4463 — «לא רלוונטי לעסק שלנו» on dashboard tips (the questions customers
ask, and the recommended «לשפר את העמוד» items such as opening hours). Sapir
chose 8/12 to keep the choice on the server, so it holds on every device and
the monthly email skips it too.

Expand-only per ADR-007: one text[] column on producers, NOT NULL with
server_default '{}' — a constant default is metadata-only on Postgres 11+, no
table rewrite, and every existing row reads "nothing dismissed", which is what
it was. The previous container never names the column, so its inserts take
the default.

One CHECK caps the array at 40 keys (services/dismissed_hints.py
MAX_DISMISSED; today 9 keys are allowed). Every existing row passes ('{}').
The API accepts only known keys, so a client never meets the CHECK.

No new table.

downgrade() drops the constraint and the column; every tip shows again.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "9b2bfd743731"
down_revision: Union[str, None] = "fd1da04f4c60"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "producers",
        sa.Column(
            "dismissed_hints",
            postgresql.ARRAY(sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::text[]"),
        ),
    )
    op.create_check_constraint(
        "producers_dismissed_hints_cap",
        "producers",
        "cardinality(dismissed_hints) <= 40",
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_constraint("producers_dismissed_hints_cap", "producers", type_="check")
    op.drop_column("producers", "dismissed_hints")
    op.execute("SET LOCAL lock_timeout TO DEFAULT")
