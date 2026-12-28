"""group_buys.outside_participants, outside_units: joins made off the site

Revision ID: d4f7b1c9e6a2
Revises: c8e2a5d1f7b3
Create Date: 2026-12-25 01:00:00.000000+00:00

MEH-4802. A business that takes joins on WhatsApp or by phone had nowhere to
write them, so a group buy went on taking joins and units that were already
taken. People count toward the cap and the minimum (Sapir, 24/12/2026), units
toward the unit cap; the price reads neither.

EXPAND only: two new columns, 0 on every stored group, which is what the site
assumes today. A constant default rewrites no row (Postgres 11+), and the
previous release's INSERT, which names neither column, gets 0. The CHECK is
added NOT VALID and then validated, the form squawk asks for; both run in one
transaction, so the lock lasts for the scan of this small table.

Downgrade removes both columns and the numbers typed since.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d4f7b1c9e6a2"
down_revision: Union[str, None] = "c8e2a5d1f7b3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_COLUMNS = ("outside_participants", "outside_units")


def upgrade() -> None:
    for name in _COLUMNS:
        op.add_column(
            "group_buys",
            sa.Column(
                name, sa.Integer(), nullable=False, server_default=sa.text("0")
            ),
        )
    op.create_check_constraint(
        "ck_group_buys_outside",
        "group_buys",
        "outside_participants >= 0 AND outside_units >= 0",
        postgresql_not_valid=True,
    )
    op.execute("ALTER TABLE group_buys VALIDATE CONSTRAINT ck_group_buys_outside")


def downgrade() -> None:
    op.drop_constraint("ck_group_buys_outside", "group_buys", type_="check")
    for name in reversed(_COLUMNS):
        op.drop_column("group_buys", name)
