"""oauth_grants.audience may be 'admin'

Revision ID: a8d4e2c6f1b3
Revises: 5c7e9a1b3d24
Create Date: 2026-12-10 10:00:00.000000+00:00

MEH-2109, admin MCP chunk 1 (Sapir «מאשרת», 10/12/2026): the admin account
connects Claude to /api/mcp/admin, so threads stop driving her Chrome for
admin work. An admin grant names no business, so the existing
oauth_grants_audience_producer_check already holds for it
((audience = 'owner') = (producer_id IS NOT NULL) is true for 'admin' + NULL).

Expand-only per ADR-007: the audience CHECK is widened by one value. Every
existing row ('owner' or 'customer') passes the new CHECK, and the code that
is deployed before this revision never writes 'admin'.

Downgrade deletes admin grants first (they would fail the narrower CHECK),
then restores it. A connected admin app would have to connect again.
"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a8d4e2c6f1b3"
down_revision: Union[str, None] = "5c7e9a1b3d24"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # oauth_grants is small and read on every MCP call: never queue behind a
    # long transaction for its lock.
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_constraint("oauth_grants_audience_check", "oauth_grants", type_="check")
    op.create_check_constraint(
        "oauth_grants_audience_check",
        "oauth_grants",
        "audience IN ('owner', 'customer', 'admin')",
    )


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("DELETE FROM oauth_grants WHERE audience = 'admin'")
    op.drop_constraint("oauth_grants_audience_check", "oauth_grants", type_="check")
    op.create_check_constraint(
        "oauth_grants_audience_check",
        "oauth_grants",
        "audience IN ('owner', 'customer')",
    )
