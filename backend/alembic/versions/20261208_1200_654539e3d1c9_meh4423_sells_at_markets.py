"""meh4423_sells_at_markets

Revision ID: 654539e3d1c9
Revises: e7c1a5d9b3f2
Re-chained in merge train 9 (11/12/2026): was fc48a0f70c23 (on its branch), so one head.
Create Date: 2026-12-08 12:00:00.000000+00:00

MEH-4423 (business types, T9; audit item 5 of
docs/audits/2026-12-business-types-features.md): a business that sells only at
a market stand (a cheese maker at the Friday market) has no place customers
come to, no delivery and no partner store, so CHECK producer_location_mode left
her no honest way to register. Sapir approved a «דוכן בשוק» answer and the
wider rule.

- producers.sells_at_markets: BOOLEAN NOT NULL DEFAULT false. Her stands are
  producer_locations rows with kind='market_stand' (MEH-1395); this flag is
  the declaration, the rows are where.
- CHECK producer_location_mode is widened: physical OR delivery OR at least
  one partner store (MEH-3977) OR sells_at_markets.

Expand-only (ADR-007): a constant default, so Postgres adds the column without
rewriting the table and every existing row reads false. Widening a CHECK
rejects nothing the old one accepted, so the previous container keeps working.

downgrade() refuses while any business relies on sells_at_markets alone: the
narrow CHECK cannot hold for it. Give such a business another way to reach
customers first (admin form), then roll back.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "654539e3d1c9"
down_revision: Union[str, None] = "e7c1a5d9b3f2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE producers "
        "ADD COLUMN sells_at_markets BOOLEAN NOT NULL DEFAULT false;"
    )
    op.execute("ALTER TABLE producers DROP CONSTRAINT IF EXISTS producer_location_mode;")
    op.execute(
        "ALTER TABLE producers ADD CONSTRAINT producer_location_mode "
        "CHECK (has_physical_location OR offers_delivery "
        "OR cardinality(partner_stores) > 0 OR sells_at_markets);"
    )


def downgrade() -> None:
    stand_only = op.get_bind().execute(
        sa.text(
            "SELECT count(*) FROM producers "
            "WHERE NOT has_physical_location AND NOT offers_delivery "
            "AND cardinality(partner_stores) = 0"
        )
    ).scalar()
    if stand_only:
        raise RuntimeError(
            f"{stand_only} producers rely on sells_at_markets alone; give each a "
            "pickup, delivery or partner-store setting before downgrading MEH-4423."
        )
    op.execute("ALTER TABLE producers DROP CONSTRAINT IF EXISTS producer_location_mode;")
    op.execute(
        "ALTER TABLE producers ADD CONSTRAINT producer_location_mode "
        "CHECK (has_physical_location OR offers_delivery "
        "OR cardinality(partner_stores) > 0);"
    )
    op.execute("ALTER TABLE producers DROP COLUMN IF EXISTS sells_at_markets;")
