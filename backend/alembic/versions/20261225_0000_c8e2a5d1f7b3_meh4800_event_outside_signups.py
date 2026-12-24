"""events.participants_count: people who signed up off the site

Revision ID: c8e2a5d1f7b3
Revises: a6d2f8b4c1e7
Create Date: 2026-12-25 00:00:00.000000+00:00

MEH-4800. A business that takes sign-ups on WhatsApp or by phone had nowhere to
write them for an event, so the site went on selling places that were taken.
A workshop has had this column since it was built (experiences.participants_count).

EXPAND only: one new column, 0 on every stored event, which is what the site
assumes today. A constant default rewrites no row (Postgres 11+), and the
previous release's INSERT, which does not name the column, gets 0. The CHECK is
added NOT VALID and then validated, the form squawk asks for; both run in one
transaction, so the lock lasts for the scan of this small table.

Downgrade removes the column and the numbers typed since.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c8e2a5d1f7b3"
down_revision: Union[str, None] = "a6d2f8b4c1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "events",
        sa.Column(
            "participants_count",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
    )
    op.create_check_constraint(
        "ck_events_participants_count",
        "events",
        "participants_count >= 0",
        postgresql_not_valid=True,
    )
    op.execute("ALTER TABLE events VALIDATE CONSTRAINT ck_events_participants_count")


def downgrade() -> None:
    op.drop_constraint("ck_events_participants_count", "events", type_="check")
    op.drop_column("events", "participants_count")
