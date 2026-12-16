"""merge visibility runs and name limits

Revision ID: 46c6e3d269b8
Revises: 153934643da5, d5b9f3c7e2a1
Create Date: 2026-12-16 19:21:52.157924+00:00

"""
from typing import Sequence, Union



# revision identifiers, used by Alembic.
revision: str = '46c6e3d269b8'
down_revision: tuple[str, str] = ('153934643da5', 'd5b9f3c7e2a1')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
