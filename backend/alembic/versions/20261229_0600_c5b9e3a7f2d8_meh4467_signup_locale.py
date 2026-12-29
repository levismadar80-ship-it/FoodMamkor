"""a sign-up remembers the language of the site it was sent from

Revision ID: c5b9e3a7f2d8
Revises: a8d4f2c6e913
Create Date: 2026-12-29 06:00:00.000000+00:00

MEH-4467. A sign-up for an event or a workshop, and a request to be told when a
business delivers to a town, need no account, so users.locale can't say which
language to write in, and their emails were always Hebrew.
registrations.buyer_locale and delivery_waitlist.buyer_locale: a language code
('en'); the CHECK holds its shape and not the list, so a new language needs no
migration. NULL reads as Hebrew, so every stored row keeps its emails as they are.

Expand-only (ADR-007): nullable columns with no default, and CHECKs that every
stored row passes (all NULL). No row is changed.
Downgrade drops them; those emails are Hebrew again.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c5b9e3a7f2d8"
down_revision: Union[str, None] = "a8d4f2c6e913"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("registrations", "delivery_waitlist")


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    for table in TABLES:
        check = f"{table}_buyer_locale_check"
        op.add_column(
            table, sa.Column("buyer_locale", sa.String(length=2), nullable=True)
        )
        op.create_check_constraint(
            check, table, "buyer_locale ~ '^[a-z]{2}$'", postgresql_not_valid=True
        )
        op.execute(f"ALTER TABLE {table} VALIDATE CONSTRAINT {check}")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_constraint(f"{table}_buyer_locale_check", table, type_="check")
        op.drop_column(table, "buyer_locale")
