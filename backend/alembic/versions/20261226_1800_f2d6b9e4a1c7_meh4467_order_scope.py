"""which orders a staff member or an extra address gets

Revision ID: f2d6b9e4a1c7
Revises: b581d5ac8774 (re-chained after MEH-4858 joined the train; was e4c8a1f7b3d9)
Create Date: 2026-12-26 18:00:00.000000+00:00

MEH-4467 (Sapir, 26/12/2026). Expand-only (ADR-007): three new columns and
nothing existing changes. Every row starts on «all», which is what it gets
today. A staff member's point is SET NULL, not CASCADE: deleting a point must
not remove the person, and services/order_scope.py gives «point» without an id
no orders until the owner chooses again.
Downgrade drops the columns, so every helper gets every order again.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "f2d6b9e4a1c7"
down_revision: Union[str, None] = "b581d5ac8774"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# squawk-ok: require-lock-timeout — the CONCURRENTLY recipe of docs/MIGRATIONS.md «נעילות»

TABLES = ("producer_staff", "producer_order_destinations")
POINT_INDEX = "ix_producer_staff_pickup_location_id"


def upgrade() -> None:
    for table in TABLES:
        op.add_column(
            table,
            sa.Column(
                "orders_scope",
                sa.String(length=10),
                server_default=sa.text("'all'"),
                nullable=False,
            ),
        )
        op.create_check_constraint(
            f"{table}_orders_scope_check",
            table,
            "orders_scope IN ('all', 'point', 'deliveries')",
        )
    op.add_column(
        "producer_staff",
        sa.Column("pickup_location_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_producer_staff_pickup_location_id_producer_locations",
        "producer_staff",
        "producer_locations",
        ["pickup_location_id"],
        ["id"],
        ondelete="SET NULL",
    )
    # The CONCURRENTLY recipe of docs/MIGRATIONS.md «נעילות»: writes to
    # producer_staff go on while the index builds.
    with op.get_context().autocommit_block():
        op.execute("SET lock_timeout = 0")
        # A build cut short leaves an INVALID index under the name.
        op.drop_index(
            POINT_INDEX,
            table_name="producer_staff",
            if_exists=True,
            postgresql_concurrently=True,
        )
        op.create_index(
            POINT_INDEX,
            "producer_staff",
            ["pickup_location_id"],
            postgresql_concurrently=True,
        )
        op.execute("RESET lock_timeout")


def downgrade() -> None:
    op.drop_index(POINT_INDEX, table_name="producer_staff")
    op.drop_constraint(
        "fk_producer_staff_pickup_location_id_producer_locations",
        "producer_staff",
        type_="foreignkey",
    )
    op.drop_column("producer_staff", "pickup_location_id")
    for table in TABLES:
        op.drop_constraint(f"{table}_orders_scope_check", table, type_="check")
        op.drop_column(table, "orders_scope")
