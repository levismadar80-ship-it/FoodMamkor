"""merge slot alerts with staging heads

Revision ID: e58cd7ac3d37
Revises: b3e7d1a9c5f2, 1d4b0f1ea800
Create Date: 2026-12-18 09:46:18.813227+00:00

"""
from typing import Sequence, Union



# revision identifiers, used by Alembic.
revision: str = 'e58cd7ac3d37'
down_revision: tuple[str, str] = ('b3e7d1a9c5f2', '1d4b0f1ea800')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
