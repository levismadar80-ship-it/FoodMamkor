"""an account remembers the language of the site it uses

Revision ID: a8d4f2c6e913
Revises: c8e1a4d6f2b9
Create Date: 2026-12-29 05:00:00.000000+00:00

MEH-4467. An email that comes later (a product is back, a time freed up) has no
page of hers to read the language from, so it was always Hebrew.
users.locale: a language code ('en'); the CHECK holds its shape and not the
list, so a new language needs no migration. NULL reads as Hebrew, so every
account keeps its emails as they are.

Expand-only (ADR-007): a nullable column with no default, and a CHECK that
every stored row passes (all NULL). No row is changed.
Downgrade drops both; those emails are Hebrew again.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "a8d4f2c6e913"
down_revision: Union[str, None] = "c8e1a4d6f2b9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

CHECK = "users_locale_check"


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column("users", sa.Column("locale", sa.String(length=2), nullable=True))
    op.create_check_constraint(
        CHECK, "users", "locale ~ '^[a-z]{2}$'", postgresql_not_valid=True
    )
    op.execute(f"ALTER TABLE users VALIDATE CONSTRAINT {CHECK}")


def downgrade() -> None:
    op.drop_constraint(CHECK, "users", type_="check")
    op.drop_column("users", "locale")
