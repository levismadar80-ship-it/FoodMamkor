"""created_at and updated_at on the 66 tables that lacked one or both

Revision ID: a6d2f8b4c1e7
Revises: e5a9c3d7f1b4
Create Date: 2026-12-24 01:00:00.000000+00:00

MEH-4467. A table built since MEH-4460 carries both dates; these are the older
ones. The columns are nullable and a stored row keeps NULL: nobody knows when
it was made or changed, and the day of this deploy is not the answer.

That is why the default comes in its own clause. `ADD COLUMN ... DEFAULT now()`
would write the time of the deploy into every stored row; `ADD COLUMN` and then
`SET DEFAULT now()` fills new rows only. The database default also covers the
previous release while both run: its INSERT does not name the new columns.

No row is rewritten and no index is built. Each table is altered on its own, so
one table is locked at a time, and a run cut short by the lock timeout goes on
from where it stopped (IF NOT EXISTS).

Downgrade removes the columns and the dates written since.
"""

from typing import Sequence, Union

from alembic import op

revision: str = "a6d2f8b4c1e7"
down_revision: Union[str, None] = "e5a9c3d7f1b4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

BOTH: tuple[str, ...] = (
    "agent_usage_daily",
    "alembic_lineage",
    "alert_log",
    "catalog_sync_runs",
    "categories",
    "delivery_areas",
    "home_product_whatsapp_clicks",
    "inbound_messages",
    "producer_analytics_daily",
    "producer_categories",
    "producer_contact_clicks",
    "producer_recipe_products",
    "producer_review_checks",
    "producer_whatsapp_clicks",
    "product_order_items",
    "product_variants",
    "products",
    "retired_slugs",
    "search_queries",
)

CREATED_ONLY: tuple[str, ...] = (
    "admin_checklist_items",
    "admin_settings",
    "producer_customer_notes",
    "static_pages",
)

UPDATED_ONLY: tuple[str, ...] = (
    "admin_audit_log",
    "admin_passkeys",
    "admin_recovery_codes",
    "billable_events",
    "category_requests",
    "cities",
    "contact_messages",
    "delivery_waitlist",
    "email_events",
    "email_outbox",
    "events",
    "favorites",
    "group_buy_commits",
    "group_buy_waitlist",
    "group_buys",
    "holiday_campaigns",
    "home_product_ratings",
    "home_products",
    "kashrut_badge_requests",
    "newsletter_subscribers",
    "oauth_grants",
    "phone_otp_tokens",
    "producer_name_change_requests",
    "producer_order_windows",
    "producer_page_views",
    "producer_reviews",
    "producer_staff",
    "product_order_events",
    "product_order_notifications",
    "product_order_phone_codes",
    "product_order_repeats",
    "product_restock_requests",
    "product_tags",
    "registrations",
    "reports",
    "rescue_no_show_tombstones",
    "rescue_offers",
    "rescue_orders",
    "rescue_reviews",
    "saved_items",
    "share_links",
    "user_phone_otp_tokens",
    "users",
)

COLUMNS: dict[str, tuple[str, ...]] = {
    **{table: ("created_at", "updated_at") for table in BOTH},
    **{table: ("created_at",) for table in CREATED_ONLY},
    **{table: ("updated_at",) for table in UPDATED_ONLY},
}


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("SET lock_timeout = '5s'")
        for table, columns in COLUMNS.items():
            add = ", ".join(
                f"ADD COLUMN IF NOT EXISTS {column} timestamptz" for column in columns
            )
            default = ", ".join(
                f"ALTER COLUMN {column} SET DEFAULT now()" for column in columns
            )
            op.execute(f"ALTER TABLE {table} {add}, {default}")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    for table, columns in reversed(COLUMNS.items()):
        for column in columns:
            op.drop_column(table, column)
