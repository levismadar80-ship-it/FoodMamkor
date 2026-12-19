"""merge slot alerts with staging heads

Revision ID: e58cd7ac3d37
Revises: 1d4b0f1ea800, c5c6b6e6da62
Create Date: 2026-12-18 09:46:18.813227+00:00

"""
from typing import Sequence, Union



# revision identifiers, used by Alembic.
revision: str = 'e58cd7ac3d37'
down_revision: tuple[str, str] = ('1d4b0f1ea800', 'c5c6b6e6da62')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
