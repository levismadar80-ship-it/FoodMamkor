"""
Module:   check_seed_coverage
Purpose:  Enforce the demo-seed coverage contract (MEH-1706): every feature
          surface the demo business is supposed to exercise must resolve to at
          least one row after a local seed run, and every mapped table must be
          consciously classified as either seeded or exempt. A feature that
          ships without a seed row reaches staging invisible — MEH-1672 shipped
          the kashrut certificate view with zero `cert_url` anywhere, and
          MEH-1691 could not be verified on the flagship because it had no
          `order_window`.
Touches:  Reads the DB named by DATABASE_URL — SELECT and COUNT only. NO
          WRITES: never INSERT, UPDATE or DELETE. Reads SQLAlchemy metadata to
          enumerate mapped tables.
Does NOT: seed anything (backend/scripts/seed_demo_business.py owns that) and
          does NOT run against staging or production. It is CI-LOCAL BY
          DESIGN — see "Scope limit" below, which is the single most important
          paragraph in this file. Does NOT check row *content*, only presence
          (of a row per surface, and since MEH-4877 of a value per column of a
          seeded table: _seed_column_coverage.py).
          Does NOT drop or create tables (Alembic is the sole schema authority,
          MEH-267).
Related:  backend/scripts/seed_demo_business.py (the seed this verifies) ·
          docs/SEED_COVERAGE.md (the human-readable contract, chunk A) ·
          the workflow schema-drift gate whose shape this mirrors ·
          backend/scripts/check_no_demo_data.py (the "Does NOT:" convention
          this docstring follows).
History:  MEH-1706 chunk C (creation); MEH-4877 (the column half).

Scope limit — READ THIS BEFORE TRUSTING A GREEN RUN
---------------------------------------------------
This gate runs against a LOCAL database inside CI, seeded from scratch by the
job that invokes it. It therefore protects against ONE thing: **code drift** —
a feature surface added to the models without a corresponding seed row.

It does NOT and CANNOT protect staging. A staging database that has been wiped,
or whose demo business was deleted, stays perfectly green here, because this
never connects to it. Staging is protected operationally instead, from two
places: MEH-1707 (`--reset` no longer deletes the flagship) and
`seed_demo_business.py --refresh` when a restore is needed.

Do NOT add a `--staging` mode or any remote-database path. That was considered
and explicitly ruled out in MEH-1706 §2.4 under the over-engineering guard.

Run:
    python backend/scripts/check_seed_coverage.py        # after a local seed
    python backend/scripts/check_seed_coverage.py --json

Exit 0 = every surface covered and every table classified.
Exit 1 = at least one surface empty, or a table nobody has classified.
"""

import argparse
import json
import os
import sys

# Make `backend/` importable as package root when run directly (script shim).
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from sqlalchemy import text  # noqa: E402  # imports follow sys.path.insert
from app.database import SessionLocal  # noqa: E402
from app.models.models import Base  # noqa: E402
from scripts._seed_column_coverage import (  # noqa: E402  # MEH-4877
    compare,
    print_columns,
    read_baseline,
    unfilled_columns,
)

# ---------------------------------------------------------------------------
# The contract. Each entry is a surface from docs/SEED_COVERAGE.md that the
# demo seed is expected to populate, expressed as a COUNT that must be >= 1.
#
# `table` is what ties a surface to the classification pass below; `where`
# narrows it when several surfaces share one table (the experiences moderation
# states, the producer column-level surfaces).
#
# A surface is named after the INPUT it covers, not the class it belongs to —
# "experiences/pending" cannot pretend to cover "experiences/changes_requested".
# ---------------------------------------------------------------------------
SEEDED_SURFACES = [
    # --- core listing ---
    {"surface": "producers", "table": "producers", "where": None},
    {"surface": "products", "table": "products", "where": None},
    {"surface": "categories", "table": "categories", "where": None},
    {"surface": "producer_categories", "table": "producer_categories", "where": None},
    {"surface": "users", "table": "users", "where": None},
    {"surface": "delivery_areas", "table": "delivery_areas", "where": None},
    {"surface": "producer_locations", "table": "producer_locations", "where": None},
    {"surface": "reviews", "table": "producer_reviews", "where": None},
    {
        "surface": "reviews/with_reply",
        "table": "producer_reviews",
        "where": "reply IS NOT NULL",
    },
    {"surface": "recipes", "table": "producer_recipes", "where": None},
    {
        "surface": "recipes/product_link",
        "table": "producer_recipe_products",
        "where": None,
    },
    {"surface": "events", "table": "events", "where": None},
    # --- MEH-1706 §2 item 2: experiences + the moderation queue ---
    {
        "surface": "experiences/approved",
        "table": "experiences",
        "where": "status = 'approved'",
    },
    {
        "surface": "experiences/pending",
        "table": "experiences",
        "where": "status = 'pending'",
    },
    {
        "surface": "experiences/changes_requested",
        "table": "experiences",
        "where": "status = 'changes_requested'",
    },
    # --- MEH-1706 §2 item 1: group buys ---
    {"surface": "group_buys", "table": "group_buys", "where": None},
    {"surface": "group_buys/open", "table": "group_buys", "where": "status = 'open'"},
    {"surface": "group_buy_commits", "table": "group_buy_commits", "where": None},
    # --- MEH-1706 §2 item 4: kashrut certificate ---
    {
        "surface": "kashrut/badge_request_with_cert",
        "table": "kashrut_badge_requests",
        "where": "cert_url IS NOT NULL AND status = 'approved'",
    },
    {
        "surface": "kashrut/badges_on_producer",
        "table": "producers",
        "where": "cardinality(kashrut_badges) > 0",
    },
    # --- MEH-1706 §2 item 3: order window ---
    {
        "surface": "order_window",
        "table": "producers",
        "where": "order_window IS NOT NULL",
    },
    # --- MEH-1706 §2 item 5: contact channels (MEH-296) ---
    {
        "surface": "contact/website",
        "table": "producers",
        "where": "website IS NOT NULL",
    },
    {
        "surface": "contact/facebook",
        "table": "producers",
        "where": "facebook IS NOT NULL",
    },
    {
        "surface": "contact/instagram",
        "table": "producers",
        "where": "instagram IS NOT NULL",
    },
    {
        "surface": "contact/external_order_form",
        "table": "producers",
        "where": "external_order_form IS NOT NULL",
    },
    {
        "surface": "contact/whatsapp_group",
        "table": "producers",
        "where": "whatsapp_group IS NOT NULL",
    },
    {
        "surface": "contact/email",
        "table": "producers",
        "where": "contact_email IS NOT NULL",
    },
    # --- MEH-1706 §2 items 6-7: google rating row + OwnerCard ---
    {
        "surface": "google_place_id",
        "table": "producers",
        "where": "google_place_id IS NOT NULL",
    },
    {
        "surface": "owner_card/bio",
        "table": "producers",
        "where": "owner_bio IS NOT NULL",
    },
    {
        "surface": "owner_card/photo",
        "table": "producers",
        "where": "owner_photo_url IS NOT NULL",
    },
    # --- MEH-1706 §2 item 8: nationwide delivery with exclusions (MEH-1255) ---
    {
        "surface": "delivery/nationwide",
        "table": "producers",
        "where": "delivery_nationwide IS TRUE",
    },
    {
        "surface": "delivery/excluded_cities",
        "table": "producers",
        "where": "cardinality(delivery_excluded_cities) > 0",
    },
    # --- MEH-1706 §2 item 9: availability states ---
    {
        "surface": "availability/on_vacation",
        "table": "producers",
        "where": "availability_state = 'on_vacation'",
    },
    {
        "surface": "availability/vacation_until",
        "table": "producers",
        "where": "vacation_until IS NOT NULL",
    },
    # --- MEH-1528: dietary scope demos ---
    {
        "surface": "dietary/gluten_free_facility",
        "table": "producers",
        "where": "gluten_free_facility = 'dedicated'",
    },
    # --- MEH-1399: the admin pre-approval review checklist ---
    # Seeded by the MIGRATION, not by either seed script: revision
    # d4a9c31e6f82 ends in a `bulk_insert` of seven reference rows
    # (20260821_1700_..._meh1399_admin_review_checklist.py:146), because a
    # config table shipped empty renders an empty admin surface. Every
    # environment runs `alembic upgrade head`, so the count holds here for the
    # same reason it holds on staging — and this gate runs immediately after
    # that upgrade, which is what makes the assertion checkable rather than
    # decorative. It is a surface and not an exemption precisely because it can
    # be asserted: drop the bulk_insert and this goes red.
    #
    # Not the `cities` case (exempt below). `cities` is exempt because it is
    # EMPTY after a local seed, so no count assertion is available at all;
    # here one is.
    {
        "surface": "admin_review_checklist",
        "table": "admin_checklist_items",
        "where": None,
    },
]

# ---------------------------------------------------------------------------
# MEH-3761: one demo row in every status the site can show (Sapir, plan MEH-3630:
# «מידע איכותי מכל אפשרות שיכולה להיות באתר»), seeded by
# scripts/_seed_every_state.py. One surface per (column, value), named after
# the value, so a state that loses its demo row turns this gate red. The
# values are the ones docs/STATE_MACHINES.md lists for each column; a new
# value there needs a row in the seed and a line here.
# ---------------------------------------------------------------------------
_STATE_VALUES = {
    ("producers", "status"): ("draft", "pending", "approved", "rejected", "inactive"),
    ("experiences", "status"): ("pending", "approved", "rejected", "changes_requested"),
    ("registrations", "status"): (
        "registered",
        "waitlisted",
        "cancelled",
        "interested",
    ),
    ("rescue_offers", "status"): ("active", "cancelled"),
    ("rescue_orders", "status"): ("reserved", "handed", "no_show", "cancelled"),
    ("group_buys", "status"): ("open", "funded", "fulfilled", "cancelled"),
    ("producer_recipes", "moderation_status"): (
        "pending",
        "approved",
        "rejected",
        "needs_revision",
    ),
    ("producer_reviews", "ai_moderation_status"): ("FLAGGED",),
    ("producer_reviews", "reply_ai_moderation_status"): ("FLAGGED",),
    ("reports", "status"): ("open", "resolved", "dismissed"),
    ("category_requests", "status"): ("pending", "approved", "rejected"),
    ("producer_name_change_requests", "status"): ("pending", "approved", "rejected"),
    ("kashrut_badge_requests", "status"): (
        "pending",
        "approved",
        "rejected",
        "revoked",
    ),
    ("outreach_leads", "status"): (
        "new",
        "contacted",
        "replied",
        "registered",
        "declined",
    ),
    ("billable_events", "status"): ("counted", "voided"),
}
SEEDED_SURFACES += [
    {
        "surface": f"state/{table}.{column}={value}",
        "table": table,
        "where": f"{column} = '{value}'",
    }
    for (table, column), values in _STATE_VALUES.items()
    for value in values
]
SEEDED_SURFACES += [
    {"surface": "state/users.is_blocked", "table": "users", "where": "is_blocked"},
    {
        "surface": "state/users.unverified",
        "table": "users",
        "where": "NOT email_verified",
    },
    {
        "surface": "state/producer_reviews.is_hidden",
        "table": "producer_reviews",
        "where": "is_hidden",
    },
    {
        "surface": "state/experiences.cancelled_by_host",
        "table": "experiences",
        "where": "NOT is_active",
    },
    {
        "surface": "state/experiences.past",
        "table": "experiences",
        "where": "event_date < CURRENT_DATE",
    },
    {
        "surface": "state/group_buys.open_past_deadline",
        "table": "group_buys",
        "where": "status = 'open' AND deadline < now()",
    },
]

# ---------------------------------------------------------------------------
# Tables the gate does NOT require a row in. Every mapped table must appear
# either here or in SEEDED_SURFACES — that is what makes a NEW model turn the
# PR red rather than silently joining an unchecked majority. Reasons are
# load-bearing: a bare set would let anyone quiet the gate by adding a name.
# They name the constant that holds a count rather than repeating the number:
# a figure written here is one more thing to keep in step, and prose drifting
# out of step with the code is the whole subject of MEH-2800.
#
# "EXEMPT" MEANS "MAY BE EMPTY", NOT "MUST NOT BE SEEDED" (MEH-2800).
# `_empty_surfaces()` reads only SEEDED_SURFACES, so a row in an exempt table
# never reddens anything. Several entries below ARE seeded for the demo
# business as of MEH-2794, and they stay here rather than moving to
# SEEDED_SURFACES because a local or CI database that has none of them is
# legitimate and must not fail the gate. Sapir's ruling, 07/11: reword the
# reasons, move nothing.
#
# Worth one line rather than none: the old `producer_analytics_daily` wording
# read as a prohibition, was overridden on that reading, and the override
# shipped MEH-2801. A reason that says "may be empty" where it means "seeding
# this is dangerous" is how. The rest of that story is on the ticket.
# ---------------------------------------------------------------------------
# The shared tail for a table the demo seed DOES fill. One constant rather than
# the same sentence pasted per entry, so the next reword is one edit — the
# argument this change is making, applied to itself (reviewer on #4134).
_SEEDED_MAY_BE_EMPTY = (
    "SEEDED for the demo business since MEH-2794, per DEMO_INSIGHTS in "
    "seed_demo_business.py; may be empty in a local or CI database, so the "
    "gate must not require it"
)

EXEMPT_TABLES = {
    # MEH-1706 §2 items 10-13 — the amber rows, explicitly out of chunk B scope.
    "producer_page_views": f"analytics — runtime telemetry, item 10; {_SEEDED_MAY_BE_EMPTY}",
    "producer_contact_clicks": f"analytics — runtime telemetry, item 10; {_SEEDED_MAY_BE_EMPTY}",
    "producer_whatsapp_clicks": f"analytics — runtime telemetry, item 10; {_SEEDED_MAY_BE_EMPTY}",
    # MEH-2079 chunk A — the daily roll-up of the raw tables above.
    #
    # The comment that stood here said chunk A creates this table with NO
    # writer, so the only way a row could exist is if the demo seed fabricated
    # one. Both halves are now out of date: chunk B's scheduled roll-up writes
    # it, and the demo seed writes it too, on Sapir's instruction in MEH-2794.
    #
    # WHAT SEEDING IT COSTS, which the old reason did not say and which is the
    # part worth knowing (MEH-2801): `rollup_watermark()` is `max(day)` across
    # EVERY producer, the nightly job starts at `watermark + 1`, and the reader
    # partitions at it. A seeded row ABOVE the watermark therefore strands every
    # unrolled day beneath it, for every producer, permanently. The seed writes
    # only at or below the watermark for that reason.
    "producer_analytics_daily": "MEH-2079 analytics roll-up — seeded only for the demo producer, staging only, never above the watermark; enforced by _seed_insights in seed_demo_business.py and pinned by tests/test_meh2801_seed_watermark.py, not by this gate (MEH-2801); may be empty elsewhere, so the gate must not require it",
    "ai_visibility_runs": "AI-visibility test (13/12): a row is the real Gemini and Claude answers of an admin-started run; do not fabricate AI answers about a business in the demo seed. The owner card is hidden when there is no run, and AiVisibilityCard.test.jsx renders it from a fixture",
    "producer_item_clicks_daily": "MEH-4623 counts are written only when a visitor opens a product or photo; do not fabricate visitor activity in the demo seed",
    "producer_agent_daily": "MEH-4610 assistant usage is written only after real assistant requests; do not fabricate customer activity in the demo seed",
    "producer_search_terms_monthly": "MEH-4613 search terms are derived only from real visitor searches; do not fabricate customer queries in the demo seed",
    "producer_posts": "MEH-4569 owner-authored business updates; do not fabricate announcements or imply the demo business published them",
    "producer_unanswered_topics_monthly": "MEH-3506 counts of what real visitors asked the chat; do not fabricate them in the demo seed",
    "site_unanswered_topics_monthly": "MEH-4821 counts of what real visitors asked the chat; do not fabricate them in the demo seed",
    "producer_faqs": "MEH-3506 answers a business writes in its own words; do not fabricate them in the demo seed",
    "search_queries": "analytics — runtime telemetry, item 10 (out of scope)",
    "agent_usage_daily": "analytics — runtime telemetry, AI assistant call counts (MEH-2109)",
    "favorites": f"consumer action — item 11; {_SEEDED_MAY_BE_EMPTY}",
    # MEH-3592: a row exists only once a group buy is full and a signed-in
    # visitor asks to wait; the demo group is never full.
    "group_buy_waitlist": f"consumer action on a full group buy (MEH-3592); {_SEEDED_MAY_BE_EMPTY}",
    "favorite_alerts": "consumer action — item 11 (out of scope)",
    "favorite_share_links": "MEH-4783 link to a user's saved businesses, made only when they press «יצירת קישור לרשימה»; a seeded row would be a live token no one holds",
    # MEH-4650: a row is a real browser's Web Push subscription, made only when
    # an owner turns the switch on; a seeded endpoint would be a fake push URL.
    "business_push_subscriptions": "MEH-4650 a business browser's Web Push subscription, written only when the owner turns on new-order push; a seeded row would be a fake endpoint the outbox tries to push to",
    # MEH-1399 audit record — one row per checklist item an admin actually
    # ticked. Its own model says "an UNCHECKED item is the ABSENCE of a row,
    # not a row with a false flag" (models.py:2324), so a seed row here would
    # not demonstrate a surface — it would assert that an admin reviewed the
    # demo business when none did. Written at runtime by the approvals queue.
    "producer_review_checks": "MEH-1399 admin audit trail — written when an admin ticks an item; absence of a row IS the unchecked state, so seeding one would fabricate a review",
    "home_products": "neighbour-products surface — item 13 (out of scope)",
    "home_product_ratings": "neighbour-products surface — item 13 (out of scope)",
    "home_product_whatsapp_clicks": "neighbour-products surface — item 13 (out of scope)",
    "producer_offers": f"MEH-1823 offers (the follow-up this line used to anticipate has shipped) — {_SEEDED_MAY_BE_EMPTY}",
    # Infrastructure / runtime-only tables: nothing to seed by design.
    "admin_settings": "runtime config, written by the admin panel",
    "alert_log": "runtime log",
    "admin_audit_log": "MEH-3306 admin audit trail — one row per admin action, written at runtime; seeding one would fabricate an action that never happened",
    "admin_passkeys": "MEH-3305 an admin's registered passkeys — created by the admin's own device; a seeded key would be a credential nobody holds",
    "admin_recovery_codes": "MEH-3305 hashed one-time recovery codes — generated with the passkey and shown once; seeding one would plant a code",
    "contact_messages": "inbound form submissions — runtime only",
    "inbound_messages": "messaging runtime",
    "outbound_messages": "messaging runtime",
    "newsletter_past_consents": "MEH-4467 proof of a consent someone gave and ended; a seeded row would be a consent nobody gave",
    "newsletter_subscribers": "runtime opt-ins",
    "holiday_campaigns": "MEH-4210 holiday email campaigns — created and approved by an admin at runtime; a seeded row could be approved and mailed to real subscribers",
    "phone_otp_tokens": "short-lived auth tokens (MEH-51)",
    "user_phone_otp_tokens": "short-lived user phone-verification codes (MEH-3301)",
    "static_pages": "CMS content, seeded separately when it exists",
    "retired_slugs": "MEH-2528 tombstones — written only when a public business is deleted or renamed; the demo seed deletes nothing",
    "saved_items": "MEH-2556 a user's saved recipes/events/experiences — runtime user action, like favorites clicks",
    # MEH-3180: a business with no row is in the launch state (every tool
    # open), and nothing writes a row until billing starts.
    "business_billing": "MEH-3180 billing state per business — no row means the launch state; a row is written only once billing starts, so a full seed leaves it empty",
    "billing_notices": "MEH-3180 billing records — nothing writes them while billing is off, and a demo row would claim a notice or a charge that never was",
    "billing_tracks": "MEH-3180 billing records — nothing writes them while billing is off, and a demo row would claim a notice or a charge that never was",
    "billing_statements": "MEH-3180 billing records — nothing writes them while billing is off, and a demo row would claim a notice or a charge that never was",
    "billing_adjustments": "MEH-3180 billing records — nothing writes them while billing is off, and a demo row would claim a notice or a charge that never was",
    "billing_receipts": "MEH-3180 billing records — nothing writes them before a receipts provider is connected, and a demo row would show a receipt nobody issued",
    "billing_state_changes": "MEH-3180 billing records — nothing writes them while billing is off, and a demo row would claim a notice or a charge that never was",
    "billing_account_entries": "MEH-3180 billing records — nothing writes them while billing is off, and a demo row would claim a charge or a payment that never was",
    "billing_payment_requests": "MEH-3180 billing records — nothing writes them while billing is off, and a demo row would claim a bill nobody was sent",
    "billing_last_letters": "MEH-3180 billing records — nothing writes them while billing is off, and a demo row would claim a last summary owed to a page that was deleted",
    "billing_receipt_details": "MEH-3180 billing records — opens only when a business fills it in with its own consent, and a demo row would claim a consent that was never given",
    "review_photos": "MEH-3034 a customer's own photo on a review, uploaded at runtime; a seeded row would show a photo no customer sent",
    "rescue_reviews": "MEH-2644 rescue-bags pilot — written only after a handed order, runtime only",
    "rescue_typical_items": "MEH-2644 rescue-bags pilot — child rows of rescue_offers, runtime only",
    # MEH-3218 on-site ordering — dark behind product_orders_enabled; a seed
    # row would show an order no visitor sent and a setting no owner chose.
    "producer_order_settings": "MEH-3218 on-site ordering — dark behind a flag; saved by an owner at runtime",
    "producer_order_windows": "MEH-3262 on-site ordering — dark behind a flag; saved by an owner at runtime",
    "product_orders": "MEH-3218 on-site ordering — a visitor's order request, runtime only",
    "product_order_items": "MEH-3218 on-site ordering — lines of a visitor's order, runtime only",
    "product_order_events": "MEH-3218 on-site ordering — status log of an order, runtime only",
    "product_order_phone_codes": "MEH-3263 on-site ordering — one-time phone codes, ten minutes each, runtime only",
    "product_tags": "MEH-4237 who set each diet tag — written by the owner's product save and the migration backfill; nothing reads it yet (part A)",
    "product_option_groups": "MEH-4572 add-on and removal groups — a business's own list, set by an owner at runtime in the order settings; a demo dish with none orders as before",
    "product_option_links": "MEH-4572 which dish shows which add-on group — child rows of product_option_groups, set by an owner at runtime",
    "product_variants": "MEH-3617 sizes or flavours — optional per product, set by an owner at runtime; a demo product with none reads as before",
    "product_order_notifications": "MEH-3296 on-site ordering — messages an order owes, written at runtime only",
    "producer_order_destinations": "MEH-4424 extra order destinations — added by an owner at runtime, live only once the person on it confirms; a seeded row would be a real phone or inbox that receives demo orders",
    "product_order_destination_deliveries": "MEH-4424 copies of an order owed to a destination, written at runtime only (same as product_order_notifications)",
    "product_order_slot_alerts": "MEH-3216 follow-up «לעדכן אותי במייל אם יתפנה» — written only when a signed-in buyer taps the button on a full order time; a seeded row would email a real address when a demo time frees up",
    "product_restock_requests": "MEH-4000 follow-up «לעדכן אותי» — written only when a signed-in buyer taps the button on a sold-out product; a seeded row would email a real address when a demo product comes back",
    "product_order_repeats": "MEH-3933 weekly repeat orders — written only when a signed-in buyer asks for a repeat; a seeded row would make the hourly job place real orders",
    "product_order_payments": "MEH-3962 a business's payment log on an order — written only by an owner or staff at runtime; the demo seed has no orders to pay for",
    "producer_customer_notes": "MEH-4038 a business's private notes on its customers — written only by an owner at runtime, about a customer who ordered through the site; the demo seed has no orders",
    "producer_staff": "MEH-3526 order staff — written only when an owner invites by email; a seeded invite would be a live token, and a seeded member would give a demo account access to another business's orders",
    "marketing_whatsapp_days": "MEH-4467 which phone already got a marketing message today, hashed — written only when one goes out, runtime only",
    "waiting_alerts": "MEH-4467 updates that wait for the morning or for a phone's next day — written at runtime only; a seed row would be sent to a real phone by the dispatcher",
    "email_outbox": "MEH-3535 durable email queue — an email the site owes, written at runtime only; a seed row would be sent to a real address by the dispatcher",
    "oauth_grants": "owner MCP connections of an AI app — created only when an owner approves on the consent page; tokens are stored as hashes, so a seeded row could never be used",
    "share_links": "MEH-3896 short preview / claim links — minted only by an admin button at runtime, and a code is never stored, so a seeded row could not be opened",
    "email_events": "MEH-3839 delivery events — written only by the signed Resend webhook at runtime; nothing for a seed to show",
    "email_log": "MEH-3404 log of sent emails — written only when an email leaves at runtime; a seeded row would name an email nobody got",
    "producer_order_feeds": "MEH-3962 private calendar link for an owner's orders — made only when the owner presses «ליצירת קישור ליומן»; a seeded row would be a live token no owner holds",
    "order_handover_links": "MEH-4232 link to one pickup or delivery list, made only when the owner presses the button; a seeded row would be a live token no owner holds",
    "holiday_hours_reminders": "MEH-4568 pre-holiday hours reminder — one row per business per holiday season, written only by the reminder job when it sends and by the owner's answer on the signed link; a seeded row would mark a demo business as already reminded",
    "delivery_waitlist": "MEH-2618 «תודיעו לי כשתגיעו» entries — written only by a visitor's own form submit, like favorites clicks; the demo seed has no visitors",
    # `cities` is EMPTY after a full local seed — measured, not assumed. It is
    # owned by backend/scripts/seed_cities.py, not by seed_data.py, so it is
    # exempt HERE rather than covered. MEH-1349 was exactly this table being
    # empty in a real environment; that is an operational gap, not a code-drift
    # one, so it is out of this gate's reach (see the scope limit above).
    "cities": "owned by seed_cities.py, not the demo seed — see MEH-1349",
    "prep_done_marks": "MEH-4821 «הוכן» on a line of «מה להכין» — written only by a tap on the dashboard, deleted after its day, runtime only",
    "product_order_no_show_tombstones": "MEH-4467 hashed no-shows of orders that lost their buyer — written only when an account is deleted, runtime only",
    "rescue_no_show_tombstones": "MEH-3225 hashed no-shows of a deleted account — written only when an account is deleted, runtime only",
    "catalog_connections": "MEH-4422 catalog sync (ADR-044) — a link to a business's outside catalog, written only when an owner connects one; a seeded row would make the sync job fetch a real address",
    "catalog_sync_runs": "MEH-4422 catalog sync (ADR-044) — one row per sync run of a connection, written only by the sync job at runtime",
    "social_posts": "MEH-3325 brand-post queue — a row is written only when a consenting business is approved; no screen reads it until MEH-3327 adds the admin queue, which seeds its own row",
    "alembic_lineage": "MEH-2903 boot bookkeeping — written only by scripts/migrate_on_boot.py after an upgrade, never by the app or a seed; no user-facing surface",
    "ended_sessions": "MEH-4467 signed-out sessions — a random id and a date, written only by a logout or a new sign-in; no screen shows it",
    "saved_carts": "MEH-4069 a signed-in buyer's cart, kept only while she asked for the cart reminder; written only by her own order sheet, and deleted 14 days after her last change",
    "cart_reminder_consents": "MEH-4069 proof that a buyer asked for the cart reminder email (s. 30A); written only by her own tick or switch, so a seeded row would be a consent nobody gave",
    "cart_reminder_past_consents": "MEH-4467 an earlier consent behind a reminder already sent; written only when a buyer agrees again, so a seeded row would be a consent nobody gave",
}


def _classification_drift() -> list[str]:
    """Every mapped table must be classified. Returns unclassified table names.

    This is the half that makes a NEW model red the PR: adding a table without
    deciding whether the demo seeds it lands here, exactly as a new table
    without a revision reds the schema-tables gate (scripts/ci/schema_tables.py).
    """
    classified = {s["table"] for s in SEEDED_SURFACES} | set(EXEMPT_TABLES)
    return sorted(set(Base.metadata.tables) - classified)


def _empty_surfaces(db) -> list[dict]:
    """Return every surface whose count is 0."""
    missing = []
    for spec in SEEDED_SURFACES:
        sql = f"SELECT count(*) FROM {spec['table']}"
        if spec["where"]:
            sql += f" WHERE {spec['where']}"
        count = db.execute(text(sql)).scalar()
        if not count:
            missing.append({"surface": spec["surface"], "table": spec["table"]})
    return missing


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true", help="machine-readable output")
    args = parser.parse_args()

    unclassified = _classification_drift()

    db = SessionLocal()
    try:
        missing = _empty_surfaces(db)
        # MEH-4877: a new column on a seeded table that no demo row fills.
        seeded_tables = {s["table"] for s in SEEDED_SURFACES}
        new_columns, stale_columns = compare(
            unfilled_columns(db, Base.metadata, seeded_tables), read_baseline()
        )
    finally:
        db.close()

    # Counts are DERIVED, never stated — a literal goes stale the moment a
    # surface is added, and a summary line that misreports its own coverage is
    # worse than no summary at all.
    total = len(SEEDED_SURFACES)
    covered = total - len(missing)

    if args.json:
        print(
            json.dumps(
                {
                    "surfaces_total": total,
                    "surfaces_covered": covered,
                    "missing": missing,
                    "unclassified_tables": unclassified,
                    "unfilled_new_columns": new_columns,
                    "stale_baseline_columns": stale_columns,
                    "ok": not missing
                    and not unclassified
                    and not new_columns
                    and not stale_columns,
                },
                ensure_ascii=False,
                indent=2,
            )
        )
    else:
        print(f"## seed coverage (MEH-1706) — {covered}/{total} surfaces covered")
        if missing:
            print("\n### MISSING — seeded surface with zero rows\n")
            for m in missing:
                print(f"  - {m['surface']}  (table: {m['table']})")
        if unclassified:
            print("\n### UNCLASSIFIED — mapped table in neither list\n")
            for t in unclassified:
                print(f"  - {t}")
            print(
                "\nAdd each to SEEDED_SURFACES (with a seed row in "
                "seed_demo_business.py) or to EXEMPT_TABLES with a reason."
            )
        print_columns(new_columns, stale_columns)
        if not missing and not unclassified and not new_columns and not stale_columns:
            print(
                f"All {total} surfaces covered; all mapped tables classified; no new unfilled column. OK."
            )

    failed = missing or unclassified or new_columns or stale_columns
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
