# squawk-ok: require-lock-timeout — the CONCURRENTLY recipe of docs/MIGRATIONS.md «נעילות»
"""index for contact_messages.producer_id

Revision ID: a9d3f6b2c871
Revises: e4a7c1d9b526
Create Date: 2026-12-29 23:01:00.000000+00:00

MEH-4467. Deleting a business sets producer_id to NULL on its messages;
without the index each delete reads the whole table. Downgrade drops it.
"""

from typing import Sequence, Union

from alembic import op

revision: str = "a9d3f6b2c871"
down_revision: Union[str, None] = "e4a7c1d9b526"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

NAME = "ix_contact_messages_producer_id"


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("SET lock_timeout = 0")
        op.execute(f"DROP INDEX CONCURRENTLY IF EXISTS {NAME}")
        op.create_index(
            NAME, "contact_messages", ["producer_id"], postgresql_concurrently=True
        )
        op.execute("RESET lock_timeout")


def downgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("SET lock_timeout = 0")
        op.drop_index(NAME, table_name="contact_messages", postgresql_concurrently=True)
        op.execute("RESET lock_timeout")
