"""foreign-key indexes: every FK column leads an index (MEH-4443 step C)

Revision ID: d7528873d405
Revises: 3b7e5f1c9d24
Create Date: 2026-12-14 22:30:00.000000+00:00

MEH-4443 step C, part 1 (Sapir chose all of step C on 8/12/2026 and set it
for Monday 14/12). tests/test_table_rules.py found 33 foreign keys whose
column leads no index (a few have only a partial index). Postgres does
not index a referencing column by itself, so a DELETE on the parent and a
join from the parent side scan the child table. Postgres' own docs and the
«Don't Do This» wiki recommend the index.

Expand-only per ADR-007: new indexes, nothing existing changes. Each is
built CONCURRENTLY (docs/MIGRATIONS.md «נעילות»), so reads and writes go on
while it builds. lock_timeout is lifted inside the autocommit block, because
CONCURRENTLY waits for open writers and 5 s would leave an INVALID index;
a leftover INVALID one from a failed earlier run is dropped first.

Downgrade drops the indexes, also CONCURRENTLY.
"""

from typing import Sequence, Union

from alembic import op

# squawk-ok: require-lock-timeout — the CONCURRENTLY recipe of docs/MIGRATIONS.md
# «נעילות» lifts lock_timeout on purpose: the build takes SHARE UPDATE
# EXCLUSIVE, which blocks no reads or writes, and 5 s would leave it INVALID.

revision: str = "d7528873d405"
down_revision: Union[str, None] = "3b7e5f1c9d24"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# (index name, table, column). The names are the ones the models produce
# (index=True, or the Index in product_order_repeats' __table_args__), so
# `alembic check` sees no drift.
INDEXES = (
    ("ix_alert_log_producer_id", "alert_log", "producer_id"),
    ("ix_catalog_connections_consented_by", "catalog_connections", "consented_by"),
    ("ix_delivery_areas_producer_id", "delivery_areas", "producer_id"),
    ("ix_delivery_waitlist_user_id", "delivery_waitlist", "user_id"),
    ("ix_events_producer_id", "events", "producer_id"),
    ("ix_experiences_host_user_id", "experiences", "host_user_id"),
    ("ix_favorite_alerts_producer_id", "favorite_alerts", "producer_id"),
    ("ix_favorites_producer_id", "favorites", "producer_id"),
    ("ix_holiday_campaigns_approved_by", "holiday_campaigns", "approved_by"),
    ("ix_home_product_ratings_home_product_id", "home_product_ratings", "home_product_id"),
    ("ix_home_product_ratings_user_id", "home_product_ratings", "user_id"),
    ("ix_home_product_whatsapp_clicks_home_product_id", "home_product_whatsapp_clicks", "home_product_id"),
    ("ix_home_product_whatsapp_clicks_user_id", "home_product_whatsapp_clicks", "user_id"),
    ("ix_home_products_user_id", "home_products", "user_id"),
    ("ix_kashrut_badge_requests_reviewed_by", "kashrut_badge_requests", "reviewed_by"),
    ("ix_producer_categories_category_id", "producer_categories", "category_id"),
    ("ix_producer_offers_producer_id", "producer_offers", "producer_id"),
    ("ix_producer_reviews_user_id", "producer_reviews", "user_id"),
    ("ix_producer_staff_invited_by", "producer_staff", "invited_by"),
    ("ix_producer_staff_user_id", "producer_staff", "user_id"),
    ("ix_producers_owner_invite_created_by", "producers", "owner_invite_created_by"),
    ("ix_producers_top_product_id", "producers", "top_product_id"),
    ("ix_product_order_events_actor_user_id", "product_order_events", "actor_user_id"),
    ("ix_product_order_repeats_pickup_location_id", "product_order_repeats", "pickup_location_id"),
    ("ix_product_order_repeats_user_id", "product_order_repeats", "user_id"),
    ("ix_products_connection_id", "products", "connection_id"),
    ("ix_products_producer_id", "products", "producer_id"),
    ("ix_reports_producer_id", "reports", "producer_id"),
    ("ix_reports_reporter_id", "reports", "reporter_id"),
    ("ix_reports_resolved_by", "reports", "resolved_by"),
    ("ix_rescue_orders_handed_by", "rescue_orders", "handed_by"),
    ("ix_share_links_created_by", "share_links", "created_by"),
    ("ix_users_producer_id", "users", "producer_id"),
)


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("SET lock_timeout = 0")
        for name, table, column in INDEXES:
            op.execute(f"DROP INDEX CONCURRENTLY IF EXISTS {name}")
            op.create_index(name, table, [column], postgresql_concurrently=True)
        op.execute("RESET lock_timeout")


def downgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("SET lock_timeout = 0")
        for name, _table, _column in reversed(INDEXES):
            op.execute(f"DROP INDEX CONCURRENTLY IF EXISTS {name}")
        op.execute("RESET lock_timeout")
