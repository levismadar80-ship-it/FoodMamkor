"""review source «order» — a rescue bag or a product order rates the business

Revision ID: e4b7d2a9c1f3
Revises: c7e3a9d1f5b2
Create Date: 2026-12-04 01:00:00.000000+00:00

MEH-4242: a collected rescue bag now writes the buyer's review of the
business through the one review writer (routers/reviews.py), and a handed
order opens the review form. `producer_reviews.source` records how the
reviewer proved contact; the new proof is an order, so the CHECK gains
'order'.

Widening only: the old values stay valid, and code before this revision never
writes 'order'. The constraint is dropped and created again in one
transaction; producer_reviews is small, so the validation scan is short.

Downgrade puts 'click' on every 'order' row before the narrower CHECK comes
back, so the information of how those reviewers proved contact is lost.
"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e4b7d2a9c1f3"
down_revision: Union[str, None] = "c7e3a9d1f5b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_NAME = "ck_producer_reviews_source"
_TABLE = "producer_reviews"


def upgrade() -> None:
    op.drop_constraint(_NAME, _TABLE, type_="check")
    op.create_check_constraint(
        _NAME, _TABLE, "source IN ('click', 'invite_link', 'order')"
    )


def downgrade() -> None:
    op.execute("UPDATE producer_reviews SET source = 'click' WHERE source = 'order'")
    op.drop_constraint(_NAME, _TABLE, type_="check")
    op.create_check_constraint(_NAME, _TABLE, "source IN ('click', 'invite_link')")
