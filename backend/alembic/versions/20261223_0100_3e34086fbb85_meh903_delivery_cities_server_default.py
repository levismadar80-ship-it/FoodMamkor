"""producers.delivery_cities: a database default, so an INSERT can leave it out

Revision ID: 3e34086fbb85
Revises: e8d4b2a6f0c3
Create Date: 2026-12-23 01:00:00.000000+00:00

MEH-903. The old city list is NOT NULL and its empty value came from Python
only. The model no longer maps the column (delivery_areas is the store), so
an INSERT does not name it, and the database has to fill it. Metadata only:
no row is rewritten. The column itself is dropped in a later release.

Downgrade removes the default; the previous code writes the value itself.
"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "3e34086fbb85"
down_revision: Union[str, None] = "e8d4b2a6f0c3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column("producers", "delivery_cities", server_default="{}")


def downgrade() -> None:
    # Roll the code back first: code that no longer names the column needs this default,
    # so without it every new business row would fail on NOT NULL.
    op.alter_column("producers", "delivery_cities", server_default=None)

# no-way-back: trial only, the difference was already seen
