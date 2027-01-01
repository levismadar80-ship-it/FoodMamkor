"""review source «signup» — a sign-up to an event or a workshop opens a review

Revision ID: d6e1a4c8b3f7
Revises: d2f7a4c9e6b1
Create Date: 2026-12-29 21:00:00.000000+00:00

MEH-4467. Someone who signed up on the site for an event or a workshop that
took place may write a first review of the business.
`producer_reviews.source` records how the reviewer proved contact, so the
CHECK gains 'signup'.

Widening only: the old values stay valid, and code before this revision never
writes 'signup'. The constraint is dropped and created again in one
transaction; producer_reviews is small, so the validation scan is short.

Downgrade puts 'click' on every 'signup' row before the narrower CHECK comes
back, so how those reviewers proved contact is lost.
"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d6e1a4c8b3f7"
down_revision: Union[str, None] = "d2f7a4c9e6b1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_NAME = "ck_producer_reviews_source"
_TABLE = "producer_reviews"


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_constraint(_NAME, _TABLE, type_="check")
    op.create_check_constraint(
        _NAME, _TABLE, "source IN ('click', 'invite_link', 'order', 'signup')"
    )


def downgrade() -> None:
    op.execute("UPDATE producer_reviews SET source = 'click' WHERE source = 'signup'")
    op.drop_constraint(_NAME, _TABLE, type_="check")
    op.create_check_constraint(
        _NAME, _TABLE, "source IN ('click', 'invite_link', 'order')"
    )
