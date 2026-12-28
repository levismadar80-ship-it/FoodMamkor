"""merge cart reminder with shipping heads

Revision ID: e842bbe84449
Revises: e2c9a7f4b1d6, e5c1a7f3b9d4
Create Date: 2026-12-21 13:29:38.812001+00:00

"""
from typing import Sequence, Union



# revision identifiers, used by Alembic.
revision: str = 'e842bbe84449'
down_revision: tuple[str, str] = ('e2c9a7f4b1d6', 'e5c1a7f3b9d4')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
