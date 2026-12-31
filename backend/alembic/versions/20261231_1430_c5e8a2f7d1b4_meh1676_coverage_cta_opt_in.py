"""the «לשאול בוואטסאפ» button outside the delivery area is off until the owner turns it on

Revision ID: c5e8a2f7d1b4
Revises: b8d2f6a4c1e7
Create Date: 2026-12-31 14:30:00.000000+00:00

MEH-1676. `producers.coverage_cta_enabled` was on for everyone unless the owner
turned it off (MEH-1677). Sapir, 31/12/2026: not every business wants WhatsApp
messages that ask whether it delivers to a town, so the button is the owner's
choice, for the businesses already on the site too.

While the default was on, the column could not tell an owner who chose the
button from one who never saw the switch, so every row goes to false.

Downgrade puts the old default back for new rows only. It does not turn the
button back on: the rows no longer say who had turned it off before.

Going back after a release: put the old code back and leave this revision in
place (docs/release/ROLLBACK.md 2d). The old code reads the column as it is, so
no owner's choice is lost. Downgrading and then upgrading again would turn off
owners who turned the button on in between.

The old code writes true for a business it creates, both in the moments while
the new version starts and for as long as a rollback lasts. Afterwards list the
businesses created in that window with the button on, and turn off only those;
never repeat the UPDATE below on the whole table.
"""

# squawk-ok: updates-rows — one yes/no switch that owners can turn on themselves in the edit page; way back: the daily backup, kept 28 days, holds the previous value of each row; on 31/12 every one of the 35 live businesses was on
# sapir-ok: https://claude.ai/code/project/chan_0168LQqCDdu8SQkNVtsD2SoF?thread=cmsg_0168LQqCDdu8SQkNVtsD2SoFGB8wx2rZbJfwfaRAimR3Qz#cmsg_0168LQqCDdu8SQkNVtsD2SoFKAXFGLvAvShEXnFa6D9dD9

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c5e8a2f7d1b4"
down_revision: Union[str, None] = "b8d2f6a4c1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column(
        "producers",
        "coverage_cta_enabled",
        existing_type=sa.Boolean(),
        existing_nullable=False,
        server_default=sa.false(),
    )
    op.execute(
        "UPDATE producers SET coverage_cta_enabled = false WHERE coverage_cta_enabled"
    )


def downgrade() -> None:
    op.alter_column(
        "producers",
        "coverage_cta_enabled",
        existing_type=sa.Boolean(),
        existing_nullable=False,
        server_default=sa.true(),
    )
