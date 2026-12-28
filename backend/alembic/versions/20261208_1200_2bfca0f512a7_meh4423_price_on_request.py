"""meh4423_price_on_request

Revision ID: 2bfca0f512a7
Revises: e8a4c2f6b1d9
Create Date: 2026-12-08 12:00:00.000000+00:00

MEH-4423 (business-types audit item 4) — «מחיר בפנייה» for workshops and
events. A made-to-order cake workshop or a private tasting has no fixed price,
and with only a price column it read «חינם» (and JSON-LD said price 0).

Expand-only per ADR-007: one boolean per table, NOT NULL with
server_default false — on Postgres 11+ a constant default is metadata-only,
no table rewrite, and every existing row reads false, which is what it was.
The previous container never names the column, so its inserts take the
default.

Two CHECKs: price_on_request implies no price (experiences.price_per_person
NULL or 0, events.price NULL or 0). Without them «בפנייה» and «120 ₪» could
be stored together and each screen would pick a different one. Every existing
row passes (the flag is false), so validation is one scan of two small tables.
The API clears the price when the flag is set (routers/events.py,
routers/experiences.py), so a client never meets the CHECK.

No new table → EXPECTED_TABLES unchanged.

downgrade() drops the constraints and the columns; a «בפנייה» row then reads
as free, as before this revision.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "2bfca0f512a7"
down_revision: Union[str, None] = "e8a4c2f6b1d9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    for table in ("experiences", "events"):
        op.add_column(
            table,
            sa.Column(
                "price_on_request",
                sa.Boolean(),
                nullable=False,
                server_default=sa.text("false"),
            ),
        )
    op.create_check_constraint(
        "experiences_price_on_request_check",
        "experiences",
        "NOT price_on_request OR COALESCE(price_per_person, 0) = 0",
    )
    op.create_check_constraint(
        "events_price_on_request_check",
        "events",
        "NOT price_on_request OR COALESCE(price, 0) = 0",
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.drop_constraint("events_price_on_request_check", "events", type_="check")
    op.drop_constraint(
        "experiences_price_on_request_check", "experiences", type_="check"
    )
    op.drop_column("events", "price_on_request")
    op.drop_column("experiences", "price_on_request")
