"""a database older than Alembic gets the shape the migrations build

Revision ID: e5a9c3d7f1b4
Revises: f4d8b1e6a3c9
Create Date: 2026-12-24 00:00:00.000000+00:00

MEH-4467. Staging was made before MEH-267, by `create_all` and
`_migrate_columns`, and only then stamped with the baseline revision, so what
the baseline says and what it held were never compared. On 23/12/2026 it was
compared with a database built from the migrations. It lacked four indexes, and
had ten defaults, three indexes and one column type the code does not know.
Production has the same history and was not compared column by column. CI tests
the shape built here, so the live databases are brought to it.

Every step checks first: on a database built from the migrations it does
nothing, and on one that differs in part it repairs that part.

- Defaults: the ORM writes eight of these nine itself, and an INSERT that leaves
  one out already fails in CI. The ninth, `availability_status`, is retired: no
  code reads or writes it, so it goes back to the baseline's plain nullable
  column. The tenth, `delivery_cities`, is not touched:
  the model no longer names it, and 3e34086fbb85 gave it its default on purpose.
- `ix_producers_slug` repeats the UNIQUE on `producers.slug`. The other two
  serve no query: `category_requests` has a handful of rows, and distances are
  read from `producer_locations` (MEH-1938).
- `text` to `varchar` with no length is the same bytes: no rewrite. The SQL
  rendered offline stops before this step, so squawk does not see it.
- The index steps wait without a limit, the CONCURRENTLY recipe of
  docs/MIGRATIONS.md: with 5 seconds, any long transaction would fail the
  deploy. The waiting blocks no reads or writes. The ALTERs keep the 5 seconds.

Downgrade does nothing: the shape after this revision is the one every earlier
revision already describes.
"""

# squawk-ok: require-lock-timeout — the CONCURRENTLY recipe of docs/MIGRATIONS.md «נעילות»
# squawk-ok: online-branch — online it also drops an index left INVALID, column defaults and one NOT NULL, and turns text into varchar; no row is changed or deleted

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e5a9c3d7f1b4"
down_revision: Union[str, None] = "f4d8b1e6a3c9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# (index, table, column): the baseline creates them, staging did not have them.
MISSING_INDEXES = (
    ("ix_producer_whatsapp_clicks_user_id", "producer_whatsapp_clicks", "user_id"),
    ("ix_users_email_verify_token", "users", "email_verify_token"),
    ("ix_users_last_active_at", "users", "last_active_at"),
    ("ix_users_reset_token", "users", "reset_token"),
)
EXTRA_INDEXES = (
    ("idx_category_requests_status", "category_requests"),
    ("idx_producers_lat_lng", "producers"),
    ("ix_producers_slug", "producers"),
)
EXTRA_DEFAULTS = {
    "producers": (
        "availability_status",
        "delivery_nationwide",
        "has_physical_location",
        "kashrut_badges",
        "offers_delivery",
        "primary_contact_method",
    ),
    "search_queries": ("id", "results_count", "searched_at"),
}


def _columns(bind: sa.engine.Connection, table: str) -> dict[str, tuple[str, bool, bool]]:
    """column -> (type, has a default, takes NULL)"""
    rows = bind.execute(
        sa.text(
            "SELECT column_name, data_type, column_default IS NOT NULL, "
            "is_nullable = 'YES' "
            "FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND table_name = :t"
        ),
        {"t": table},
    )
    return {str(n): (str(kind), bool(has), bool(null)) for n, kind, has, null in rows}


def _drop_broken(bind: sa.engine.Connection, name: str, table: str) -> None:
    # A CONCURRENTLY build cut short leaves an INVALID index under the name,
    # and IF NOT EXISTS would then skip it for good.
    broken = bind.execute(
        sa.text(
            "SELECT 1 FROM pg_index "
            "WHERE indexrelid = to_regclass(:n) AND NOT indisvalid"
        ),
        {"n": name},
    ).first()
    if broken:
        op.drop_index(name, table_name=table, postgresql_concurrently=True)


def upgrade() -> None:
    offline = op.get_context().as_sql
    with op.get_context().autocommit_block():
        op.execute("SET lock_timeout = 0")
        for name, table, column in MISSING_INDEXES:
            if not offline:
                _drop_broken(op.get_bind(), name, table)
            op.create_index(
                name,
                table,
                [column],
                if_not_exists=True,
                postgresql_concurrently=True,
            )
        for name, table in EXTRA_INDEXES:
            op.drop_index(
                name, table_name=table, if_exists=True, postgresql_concurrently=True
            )
        op.execute("RESET lock_timeout")  # back to env.py's 5 seconds
        if offline:
            return  # the rest depends on what the database holds
        # Each step commits by itself. Before the defaults, and by its own check:
        # NOT NULL left without a default would refuse every new business.
        status = _columns(op.get_bind(), "producers").get("availability_status")
        if status and not status[2]:
            op.alter_column("producers", "availability_status", nullable=True)
        for table, columns in EXTRA_DEFAULTS.items():
            held = _columns(op.get_bind(), table)
            for column in columns:
                if column in held and held[column][1]:
                    op.alter_column(table, column, server_default=None)
        if _columns(op.get_bind(), "producers")["opening_hours"][0] == "text":
            op.alter_column("producers", "opening_hours", type_=sa.String())


def downgrade() -> None:
    """Nothing to undo: see the module text."""
