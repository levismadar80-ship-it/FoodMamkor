"""the herbs category is called herbal teas, also in the database

Revision ID: c9e4a7d2f6b1
Revises: f2c7a5e9d3b1
Create Date: 2026-12-30 15:00:00.000000+00:00

MEH-4467. Data only, one row. The screens take the name from the messages file;
search, the structured data and the owner's share image read it from this row.

Matched by slug AND the old name: a row someone renamed keeps its name, and a
fresh database (the seed runs after the migrations) has no row to match. Links
from businesses are by category_id, so none is touched.

Running it twice changes nothing the second time. Downgrade puts the old name
back; seed_data.py goes back in the same revert.

Rolling back only the image: the older seed inserts by name, does not find its
own and adds an empty second row, `herbs-2`. Businesses stay on this row. So the
rename steps aside when the target name is already taken, in both directions,
instead of failing the boot on the unique name; removing the empty
row needs a revision of its own (the admin does not delete a seeded row).
"""

# squawk-ok: updates-rows — one row, only while it holds the old name; way back: alembic downgrade writes the old name to the same row
# sapir-ok: https://claude.ai/code/project/chan_012An1cYf6zVpChkmTfa5HWa?thread=cmsg_012An1cYf6zVpChkmTfa5HWa9xhwMVmSi2wzjE9qYiosxz#cmsg_012An1cYf6zVpChkmTfa5HWaS2VMMTmLwBohNfQa1GwyqY

from typing import Sequence, Union

from alembic import op

revision: str = "c9e4a7d2f6b1"
down_revision: Union[str, None] = "f2c7a5e9d3b1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

OLD = "צמחי מרפא ותוספים"
NEW = "חליטות ותה צמחים"


def _rename(old: str, new: str) -> None:
    # Two constants of this file, never outside input.
    op.execute(
        f"UPDATE categories SET name = '{new}' "
        f"WHERE slug = 'herbs' AND name = '{old}' "
        f"AND NOT EXISTS (SELECT 1 FROM categories WHERE name = '{new}')"
    )


def upgrade() -> None:
    _rename(OLD, NEW)


def downgrade() -> None:
    _rename(NEW, OLD)
