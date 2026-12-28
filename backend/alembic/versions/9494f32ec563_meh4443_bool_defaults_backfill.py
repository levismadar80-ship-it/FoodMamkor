"""boolean flags: a server default, and NULLs set to what they mean today (MEH-4443 C2)

Revision ID: 9494f32ec563
Revises: d7528873d405
Create Date: 2026-12-14 23:30:00.000000+00:00

MEH-4443 step C, part 2a (Sapir chose all of step C on 8/12/2026, and on
8/12 16:48 "backfill default + NOT NULL (Expand-Contract)" for the 26
nullable booleans that tests/test_table_rules.py lists).

Expand half, per ADR-007. The NOT NULL comes in a later revision, a release
after this one, so an older app version still running during the deploy
never meets it. This revision:
1. gives each column a server default equal to its model default, so a row
   inserted outside the ORM gets a value;
2. sets the NULLs to the value a NULL behaves as in today's code, which is
   not always the model default (audit 14/12, file:line in the PR):
   - events.is_active: NULL is read as inactive (`is_(True)` filters), so
     False, although new events default to True;
   - favorite_alerts: notify_new_group_buy and notify_new_rescue treat NULL
     as on (`_NULL_IS_ON`), the other four notify_* and whatsapp_opt_in as
     off. Off is the consent-safe value;
   - producer_reviews.is_hidden: public lists filter `is_(False)`, so a NULL
     review is not shown publicly; True keeps it out;
   - everything else: False, which is how NULL reads.
The update touches only NULL rows and is idempotent.

The Contract revision (SET NOT NULL) must run the same UPDATEs again first:
an older app version can still write NULL between this deploy and the new
code going live (the update routes' setattr loops), and only the new code
answers null with 422. Its rows then leave the exempt list.
LEGACY(2027-01-31, MEH-4443) — the Contract revision is due by then.

Downgrade drops the server defaults (the three that had one before get it back). The backfilled values stay: the old
NULLs cannot be told apart from real values, and they mean the same.
"""

from typing import Sequence, Union

from alembic import op

revision: str = "9494f32ec563"
down_revision: Union[str, None] = "d7528873d405"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# (table, column, server default for new rows, value for today's NULLs)
FLAGS = (
    ("events", "is_active", "true", "false"),
    ("experiences", "is_recurring", "false", "false"),
    ("favorite_alerts", "notify_delivery_area", "true", "false"),
    ("favorite_alerts", "notify_new_event", "true", "false"),
    ("favorite_alerts", "notify_new_group_buy", "true", "true"),
    ("favorite_alerts", "notify_new_product", "true", "false"),
    ("favorite_alerts", "notify_new_recipe", "true", "false"),
    ("favorite_alerts", "notify_new_rescue", "true", "true"),
    ("favorite_alerts", "whatsapp_opt_in", "false", "false"),
    ("home_product_whatsapp_clicks", "rated", "false", "false"),
    ("home_product_whatsapp_clicks", "rating_sent", "false", "false"),
    ("home_products", "is_active", "true", "true"),
    ("home_products", "is_hidden", "false", "false"),
    ("home_products", "is_organic", "false", "false"),
    ("producer_reviews", "is_hidden", "false", "true"),
    ("producers", "ambassador", "false", "false"),
    ("producers", "grass_fed", "false", "false"),
    ("producers", "has_delivery", "false", "false"),
    ("producers", "is_available_today", "false", "false"),
    ("producers", "is_recommended", "false", "false"),
    ("producers", "organic_certified", "false", "false"),
    ("producers", "phone_verified", "false", "false"),
    ("producers", "pickup_points", "false", "false"),
    ("users", "email_verified", "false", "false"),
    ("users", "is_blocked", "false", "false"),
    ("users", "is_producer", "false", "false"),
)


def upgrade() -> None:
    # Updates first (row locks only), then the ALTERs: an ALTER holds ACCESS
    # EXCLUSIVE until commit, so doing it last keeps that window short.
    for table, column, _default, null_means in FLAGS:
        op.execute(f"UPDATE {table} SET {column} = {null_means} WHERE {column} IS NULL")
    for table, column, default, _null_means in FLAGS:
        op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} SET DEFAULT {default}")


# These three had `server_default true` before this revision (c8f3a6d1e9b2,
# e4c9a2f71b58, c3e7a1f5d829); downgrade gives it back instead of dropping it.
HAD_DEFAULT_TRUE = {
    ("favorite_alerts", "notify_new_recipe"),
    ("favorite_alerts", "notify_new_group_buy"),
    ("favorite_alerts", "notify_new_rescue"),
}


def downgrade() -> None:
    for table, column, _default, _null_means in FLAGS:
        if (table, column) in HAD_DEFAULT_TRUE:
            op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} SET DEFAULT true")
        else:
            op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} DROP DEFAULT")
