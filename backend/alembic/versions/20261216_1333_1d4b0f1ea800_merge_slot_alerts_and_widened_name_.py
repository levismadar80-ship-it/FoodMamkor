"""merge slot alerts and widened name columns

Revision ID: 1d4b0f1ea800
Revises: 153934643da5, e4b8c1d7a2f6
Create Date: 2026-12-16 13:33:37.828897+00:00

"""
from typing import Sequence, Union



# revision identifiers, used by Alembic.
revision: str = '1d4b0f1ea800'
down_revision: tuple[str, str] = ('153934643da5', 'e4b8c1d7a2f6')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
