"""instants become timestamptz (MEH-4443 C3)

Revision ID: 7c3e9a1d5b20
Revises: 344c57283756
Create Date: 2026-12-22 23:00:00.000000+00:00

MEH-4443 step C3. Sapir chose all of step C on 8/12/2026, and on 15/12
«אם צריך שהגרסה קודם תיכנס תחכה»: code first, schema a release later. The
code half (#6633) is on production: every instant column reads and writes
through `UtcDateTime`, Python sees aware UTC, and every connection's session
clock is UTC (`-c timezone=UTC` in app/database.py and alembic/env.py).

This revision changes the 184 `UtcDateTime` columns (70 tables) from
`timestamp without time zone` (holding UTC) to `timestamptz`. The list is
frozen here, read from the models on 22/12/2026; a column added after that
is born `timestamptz` (UtcDateTime's default is now timezone=True).

No table rewrite. Since PostgreSQL 12, timestamp -> timestamptz with no
USING clause is binary-coercible when the session TimeZone is UTC, so ALTER
only edits the catalog (Noah Misch's 2019 commit «Avoid some table
rewrites for ALTER TABLE .. SET DATA TYPE timestamp», pgsql-committers,
https://www.postgresql.org/message-id/E1h2TU0-00059a-Ds%40gemulon.postgresql.org).
`SET LOCAL timezone = 'UTC'` makes that true here whatever the server
default is. Each stored value means the same instant before and after.
Indexes on these columns are still rebuilt; the tables are small (the
largest are click and view logs), and env.py's lock_timeout (5 s) stops the
revision rather than queueing traffic behind a held lock. One ALTER per
table, so each table is locked once.

Downgrade is the same in reverse, also without a rewrite under UTC.
"""

from typing import Sequence, Union

from alembic import op

# squawk-ok: changing-column-type — timestamp to timestamptz under a UTC session is not a rewrite (relfilenode test: tests/test_meh4443_timestamptz_migration.py)
# sapir-ok: https://claude.ai/code/project/chan_012An1cYf6zVpChkmTfa5HWa?thread=cmsg_012An1cYf6zVpChkmTfa5HWaU5eDuffdyMpkZtvrksqgn3#cmsg_012An1cYf6zVpChkmTfa5HWaRNoWfayKoeN5H1LU9UWgRo

revision: str = "7c3e9a1d5b20"
down_revision: Union[str, None] = "344c57283756"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# table -> its UtcDateTime columns, as the models stood on 22/12/2026.
COLUMNS: dict[str, tuple[str, ...]] = {
    "admin_settings": ("updated_at",),
    "alert_log": ("sent_at",),
    "category_requests": (
        "created_at",
        "reviewed_at",
    ),
    "cities": ("created_at",),
    "contact_messages": ("created_at",),
    "delivery_waitlist": (
        "created_at",
        "notified_at",
        "host_confirm_sent_at",
        "host_confirmed_at",
    ),
    "email_events": ("created_at",),
    "email_outbox": (
        "send_after",
        "sent_at",
        "created_at",
    ),
    "events": ("created_at",),
    "experiences": (
        "created_at",
        "updated_at",
    ),
    "favorite_alerts": (
        "created_at",
        "updated_at",
    ),
    "favorites": ("created_at",),
    "group_buy_commits": (
        "created_at",
        "handed_at",
        "no_show_at",
    ),
    "group_buy_waitlist": (
        "offered_at",
        "created_at",
    ),
    "group_buys": (
        "joins_closed_at",
        "pickup_starts_at",
        "pickup_ends_at",
        "pickup_reminder_sent_at",
        "deadline",
        "funded_notified_at",
        "below_goal_notified_at",
        "refunded_notified_at",
        "created_at",
    ),
    "holiday_campaigns": (
        "send_at",
        "approved_at",
        "sent_at",
        "created_at",
    ),
    "holiday_hours_reminders": (
        "sent_at",
        "opted_out_at",
        "created_at",
        "updated_at",
    ),
    "home_product_ratings": ("created_at",),
    "home_product_whatsapp_clicks": ("clicked_at",),
    "home_products": (
        "available_until",
        "created_at",
    ),
    "inbound_messages": (
        "received_at",
        "bot_replied_at",
    ),
    "kashrut_badge_requests": ("created_at",),
    "newsletter_subscribers": (
        "created_at",
        "consented_at",
    ),
    "oauth_grants": (
        "created_at",
        "last_used_at",
        "code_expires_at",
        "code_used_at",
        "access_expires_at",
        "refresh_expires_at",
        "refreshed_at",
    ),
    "order_handover_links": (
        "expires_at",
        "created_at",
        "updated_at",
    ),
    "outbound_messages": (
        "created_at",
        "updated_at",
    ),
    "outreach_leads": (
        "prefill_token_expires_at",
        "suggester_thanked_at",
        "status_changed_at",
        "created_at",
        "updated_at",
    ),
    "phone_otp_tokens": (
        "expires_at",
        "created_at",
    ),
    "producer_agent_daily": (
        "created_at",
        "updated_at",
    ),
    "producer_contact_clicks": ("clicked_at",),
    "producer_customer_notes": ("updated_at",),
    "producer_item_clicks_daily": (
        "created_at",
        "updated_at",
    ),
    "producer_locations": (
        "created_at",
        "updated_at",
    ),
    "producer_name_change_requests": (
        "created_at",
        "reviewed_at",
    ),
    "producer_offers": (
        "created_at",
        "updated_at",
    ),
    "producer_order_destinations": (
        "verified_at",
        "verify_expires_at",
        "paused_at",
        "removed_at",
        "created_at",
        "updated_at",
    ),
    "producer_order_feeds": (
        "created_at",
        "updated_at",
    ),
    "producer_order_settings": (
        "created_at",
        "updated_at",
    ),
    "producer_order_windows": ("created_at",),
    "producer_page_views": ("created_at",),
    "producer_posts": (
        "expires_at",
        "created_at",
        "updated_at",
    ),
    "producer_recipes": (
        "created_at",
        "updated_at",
    ),
    "producer_reviews": (
        "created_at",
        "reply_at",
        "edited_after_hidden_at",
    ),
    "producer_search_terms_monthly": (
        "created_at",
        "updated_at",
    ),
    "producer_whatsapp_clicks": ("clicked_at",),
    "producers": (
        "created_at",
        "last_active_at",
        "kashrut_verified_at",
        "kashrut_expires_at",
        "kashrut_none_declared_at",
        "kashrut_reminder_sent_at",
    ),
    "product_order_destination_deliveries": (
        "updated_at",
        "send_after",
        "sent_at",
        "created_at",
    ),
    "product_order_events": ("created_at",),
    "product_order_notifications": (
        "send_after",
        "sent_at",
        "created_at",
    ),
    "product_order_payments": (
        "created_at",
        "updated_at",
    ),
    "product_order_phone_codes": (
        "expires_at",
        "used_at",
        "created_at",
    ),
    "product_order_repeats": (
        "last_slot_start",
        "stopped_at",
        "created_at",
    ),
    "product_order_slot_alerts": (
        "slot_start",
        "slot_end",
        "created_at",
        "updated_at",
    ),
    "product_orders": (
        "slot_start",
        "slot_end",
        "handover_start",
        "handover_end",
        "expires_at",
        "confirmed_at",
        "handed_at",
        "closed_at",
        "proposed_slot_start",
        "proposed_slot_end",
        "paid_at",
        "arrival_confirmed_at",
        "arrival_asked_at",
        "arrival_cant_at",
        "created_at",
        "updated_at",
    ),
    "product_restock_requests": ("created_at",),
    "registrations": (
        "created_at",
        "cancelled_at",
        "waitlist_offered_at",
        "reminder_sent_at",
        "interest_notified_at",
    ),
    "reports": (
        "created_at",
        "resolved_at",
    ),
    "rescue_no_show_tombstones": (
        "pickup_end",
        "created_at",
    ),
    "rescue_offers": (
        "pickup_start",
        "pickup_end",
        "cancel_until",
        "created_at",
    ),
    "rescue_orders": (
        "handed_at",
        "cancelled_at",
        "paid_at",
        "created_at",
    ),
    "rescue_reviews": ("created_at",),
    "rescue_typical_items": (
        "created_at",
        "updated_at",
    ),
    "retired_slugs": ("retired_at",),
    "review_photos": (
        "created_at",
        "updated_at",
    ),
    "saved_items": ("created_at",),
    "search_queries": ("searched_at",),
    "share_links": (
        "expires_at",
        "created_at",
    ),
    "static_pages": ("updated_at",),
    "user_phone_otp_tokens": (
        "expires_at",
        "created_at",
    ),
    "users": (
        "created_at",
        "last_active_at",
        "reset_token_expires_at",
        "email_verify_expires",
        "rescue_block_cleared_at",
        "group_buy_block_cleared_at",
    ),
}


def _alter(to_type: str) -> None:
    op.execute("SET LOCAL timezone = 'UTC'")
    for table, columns in COLUMNS.items():
        clauses = ", ".join(
            f"ALTER COLUMN {column} TYPE {to_type}" for column in columns
        )
        op.execute(f"ALTER TABLE {table} {clauses}")


def upgrade() -> None:
    _alter("timestamptz")


def downgrade() -> None:
    _alter("timestamp")
