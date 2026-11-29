"""meh4012_lead_days_month

Revision ID: c7e1a3f5b9d2
Revises: b2d4f6a8c0e3
Create Date: 2026-11-30 01:00:00.000000+00:00

MEH-4012 (part A): a product may ask to be ordered up to 30 days ahead (a
wedding cake, a holiday order), not only 7. CHECK products_lead_days_check
widens from 1..7 to 1..30. The slot horizon grows with it in code
(services/product_order_slots.horizon_days), so the longest lead still leaves
a week of slots.

Expand-only (ADR-007): widening a CHECK rejects nothing the old one accepted,
so the previous container (which caps at 7 in Pydantic) keeps working against
the new schema. env.py runs a revision in one transaction, so the DROP holds
the table's ACCESS EXCLUSIVE lock until commit, validation included; products
is small (one scan of a few thousand rows), so the lock is brief.

downgrade() refuses while any product asks for more than 7 days: the narrow
CHECK cannot hold for it. Lower those products first (dashboard «הזמנות»
tab), then roll back.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c7e1a3f5b9d2"
down_revision: Union[str, None] = "b2d4f6a8c0e3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_NAME = "products_lead_days_check"


def _replace(upper: int) -> None:
    op.drop_constraint(_NAME, "products", type_="check")
    op.execute(
        f"ALTER TABLE products ADD CONSTRAINT {_NAME} "
        f"CHECK (lead_days >= 1 AND lead_days <= {upper}) NOT VALID"
    )
    op.execute(f"ALTER TABLE products VALIDATE CONSTRAINT {_NAME}")


def upgrade() -> None:
    _replace(30)


def downgrade() -> None:
    over = (
        op.get_bind()
        .execute(sa.text("SELECT count(*) FROM products WHERE lead_days > 7"))
        .scalar()
    )
    if over:
        raise RuntimeError(
            f"{over} product(s) ask for more than 7 days ahead; lower them "
            "to 7 or less before rolling back MEH-4012."
        )
    _replace(7)
