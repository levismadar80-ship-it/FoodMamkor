"""
Module:   limits
Purpose:  The one place that says how much of each thing a business (or a
          request) may hold. Every per-business cap, every request-list cap,
          and the Hebrew sentence an owner sees when she reaches one.
Touches:  DB (count queries only, through `enforce_cap` callers).
Does NOT: rate limiting — that is per-route `@limiter.limit` (app/rate_limit.py).
          A rate limit bounds how FAST rows arrive; a cap here bounds how MANY
          can exist. Both are needed: 60 products/hour is 1,440 a day.
Related:  tests/test_meh3022_resource_caps.py — three guards that fail when a
          new write route has no rate limit, a new request list has no
          max_length, or a new business-owned table has no cap here.
History:  MEH-3022 (creation, after MEH-3021 found products had no cap at all).

Numbers are calibrated against what large platforms allow (research in
MEH-3022): Etsy 20 photos per listing, Google Business Profile ~10 edits a
minute per profile, Instagram 25 posts a day per account. Each cap sits far
above anything a real local food business needs and far below what a script
can produce, which is what OWASP API4:2023 ("Unrestricted Resource
Consumption") asks for.

DO NOT lower a cap without checking live data first — a business already above
a new cap can no longer save its own form.
"""

from decimal import Decimal
from typing import Any
from fastapi import HTTPException

# --- Sizes of one value in a request (MEH-4891) -------------------------------
# Every text a person sends has a max_length; tests/test_meh3022_resource_caps.py
# holds it. Generous on purpose: a page saved before the size existed must stay
# editable. The editor's longest week of hours is under 250 characters.
OPENING_HOURS_MAX = 2000
ID_TOKEN_MAX = 16_384  # Google's and Apple's sign-in tokens are 1–2 thousand
SEARCH_TERM_IN_MAX = 500  # services/search_terms.py keeps far less
TYPICAL_ITEM_MAX = 300
SIGNUP_NOTE_MAX = 300  # «הערה לבית העסק» on the three sign-ups (MEH-4467)

# --- A product's price, in shekels -------------------------------------------
# Every form that sets a price reads these: the products, the menu and the
# admin's schemas here, and the site through scripts/shared_constants.py.
PRODUCT_PRICE_MIN = Decimal(1)
PRODUCT_PRICE_MAX = Decimal(10000)
# MEH-4821: a new price this many times the old one, or this small a part of it,
# is asked about before it is saved. A missing or an added digit moves a price
# about ten times; a usual rise stays well under three.
PRICE_JUMP_TIMES = 3

# --- Per-business caps (rows a business may own) -----------------------------

MAX_PRODUCTS = 100
MAX_RECIPES = 50
MAX_LOCATIONS = 60
MAX_UPCOMING_EVENTS = 30
MAX_UPCOMING_EXPERIENCES = 30
MAX_OPEN_GROUP_BUYS = 30
# MEH-3526: people a business invited to handle its orders (pending + active).
MAX_STAFF = 5
# MEH-4424: extra places a business's new orders go (ADR-045 §2).
MAX_ORDER_DESTINATIONS = 5
# MEH-4650: browsers (phones, computers) that hear a business's new orders by
# Web Push — the owner's and her staff's, a few each.
MAX_PUSH_DEVICES = 20
# MEH-3617: sizes or flavours of ONE product (product_variants).
MAX_VARIANTS_PER_PRODUCT = 10
# MEH-4572: a business's add-on groups (product_option_groups), shared by its
# dishes; a big menu reuses «רטבים» and «שתייה», it does not need hundreds.
MAX_OPTION_GROUPS_PER_BUSINESS = 60
# MEH-3933: active weekly repeats of an order, per business.
MAX_ACTIVE_ORDER_REPEATS = 300
# MEH-4038: private notes on customers — one per customer, so the same bound
# as the customer list (services/product_order_customers.py MAX_CUSTOMERS).
MAX_CUSTOMER_NOTES = 2000
# MEH-3055: product groups live in producers.product_groups (JSONB), so this
# is a request-list cap, not a table cap.
MAX_PRODUCT_GROUPS = 20
# MEH-4082: «האירוע חוזר כל שבוע» — the last date is at most this many weeks
# after the first. Each week is its own row, so MAX_UPCOMING_EVENTS still caps
# the total.
MAX_EVENT_REPEAT_WEEKS = 26

# --- Request-list caps ---------------------------------------------------------

# MEH-4229: one gallery cap for the owner and the admin (the free-plan cap of 3
# is gone). The forms read it through frontend/lib/server-constants.json.
MAX_GALLERY_IMAGES = 20
# ADR-044 §7: catalog sources a business may connect (sheet, CSV, a shop),
# revoked ones not counted. One is primary; more than three is a mistake.
MAX_CATALOG_CONNECTIONS = 3
# MEH-3180: every change of the receipt details, earlier ones included.
MAX_RECEIPT_DETAILS = 50
# MEH-1872: name-change requests a business ever filed. A name the AI approves
# is live at once, so "one waiting at a time" no longer bounds them.
MAX_NAME_CHANGES = 50
# MEH-4271: customer-praise screenshots (producers.testimonial_images JSONB),
# a request-list cap like product groups.
MAX_TESTIMONIAL_IMAGES = 10
# MEH-4569: live updates a business shows on its page at once. Expired ones are
# not counted; the retention purge deletes them 90 days after they expire.
MAX_LIVE_POSTS = 10
# MEH-3034: photos on one review. The table does not cap positions: a photo the
# admin hid keeps its row (and its position) and must not take one of the
# author's three visible places. Here and not in services/review_photos.py: the
# schema reads it, and that module brings the AI and the products with it.
MAX_REVIEW_PHOTOS = 3
# MEH-3506: questions and answers a business writes for its page and the chat.
MAX_FAQS = 10
# MEH-4229: the caps the owner's dashboard, the admin form and registration
# show for the business description. Tighter than the sanitize ceilings in
# schemas/producer.py (2000 / 200) on purpose: the server never cuts a longer
# saved text, the forms only stop new typing (MEH-4014). 750 = Google Business
# Profile's description cap. length-cap-sync-guard.sh keeps them ≤ the ceilings.
BUSINESS_DESCRIPTION_MAX = 750
# The largest page GET /producers returns, and its default.
PRODUCERS_PAGE_MAX = 100
# 80 = what the business card shows before it cuts with «…» (ProducerCard reads
# the same number), so the owner never writes a line the card hides. Live
# taglines on 03/12: median 74, 6 of 26 over 80 (kept whole, never cut).
BUSINESS_TAGLINE_MAX = 80
# «מאחורי העסק» (owner_bio): the owner's dashboard and the admin form count
# against it; the schemas' owner_bio sanitize caps must equal it
# (length-cap-sync-guard.sh). MEH-1335, read by the forms since MEH-3531.
OWNER_BIO_MAX = 300
MAX_DELIVERY_CITIES = 300
# MEH-3484: named delivery zones (producers.delivery_zones JSONB) — a
# request-list cap like product groups, and cities per zone.
MAX_DELIVERY_ZONES = 20
MAX_CITIES_PER_ZONE = 100
# Safety ceiling for lists whose real, friendlier cap lives in a validator
# (category_ids ≤ MAX_PRODUCER_CATEGORIES = 5 since MEH-2925, custom_questions ≤ 5) or that only an admin sends. Set
# ABOVE the validator's cap on purpose: pydantic checks max_length before an
# after-validator runs, so a ceiling equal to the cap would replace the
# validator's Hebrew sentence with pydantic's English one.
MAX_SMALL_LIST = 20
MAX_TAG_LIST = 50
# Admin-only request lists (checklist rows, review-check ids).
MAX_ADMIN_LIST = 200

# Sentences approved by Sapir 13/11/2026 («אותו מבנה גם לשאר הסוגים»).
_CAP_DETAIL = {
    "products": f"אפשר להוסיף עד {MAX_PRODUCTS} מוצרים. כדי להוסיף מוצר חדש, צריך קודם למחוק אחד קיים.",
    "recipes": f"אפשר להוסיף עד {MAX_RECIPES} מתכונים. כדי להוסיף מתכון חדש, צריך קודם למחוק אחד קיים.",
    "locations": f"אפשר להוסיף עד {MAX_LOCATIONS} כתובות. כדי להוסיף כתובת חדשה, צריך קודם למחוק אחת קיימת.",
    "events": f"אפשר להוסיף עד {MAX_UPCOMING_EVENTS} אירועים עתידיים. כדי להוסיף אירוע חדש, צריך קודם למחוק אחד קיים.",
    "experiences": f"אפשר להוסיף עד {MAX_UPCOMING_EXPERIENCES} סדנאות וחוויות עתידיות. כדי להוסיף סדנה או חוויה חדשה, צריך קודם למחוק אחת קיימת.",
    "group_buys": f"אפשר להוסיף עד {MAX_OPEN_GROUP_BUYS} קבוצות רכישה פתוחות. כדי להוסיף קבוצה חדשה, צריך קודם לסגור אחת קיימת.",
    "staff": f"אפשר להזמין עד {MAX_STAFF} עובדים. כדי להזמין עובד חדש, צריך קודם להסיר אחד מהצוות.",
    # MEH-4424: the 13/11 structure («אותו מבנה גם לשאר הסוגים»); listed
    # for Sapir's word-for-word check with the schema PR (rule 22).
    "order_destinations": f"אפשר להוסיף עד {MAX_ORDER_DESTINATIONS} יעדים להזמנות. כדי להוסיף יעד חדש, צריך קודם להסיר אחד קיים.",
    "option_groups": f"אפשר להוסיף עד {MAX_OPTION_GROUPS_PER_BUSINESS} קבוצות תוספות. כדי להוסיף קבוצה חדשה, צריך קודם למחוק אחת קיימת.",
    "variants": f"אפשר להוסיף עד {MAX_VARIANTS_PER_PRODUCT} אפשרויות למוצר אחד. כדי להוסיף אפשרות חדשה, צריך קודם למחוק אחת קיימת.",
    # MEH-3933: the buyer reads this one, not the business.
    "order_repeats": "בית העסק הזה לא מקבל כרגע הזמנות קבועות חדשות. אפשר לשלוח את ההזמנה בלי לחזור עליה כל שבוע.",
    # MEH-4569: same shape as the siblings (Sapir 13/11, generic copy 26/11).
    "posts": f"אפשר להציג עד {MAX_LIVE_POSTS} עדכונים בחנות שלכם. כדי לפרסם עדכון חדש, צריך קודם למחוק אחד קיים.",
    # MEH-3506: the same 13/11 structure.
    "faqs": f"אפשר להוסיף עד {MAX_FAQS} שאלות ותשובות. כדי להוסיף שאלה חדשה, צריך קודם למחוק אחת קיימת.",
    "customer_notes": f"אפשר לשמור עד {MAX_CUSTOMER_NOTES} הערות על לקוחות. כדי להוסיף הערה חדשה, צריך קודם למחוק אחת קיימת.",
    # MEH-4650: the 13/11 structure («אותו מבנה גם לשאר הסוגים»).
    "push_devices": f"הגעתם ל-{MAX_PUSH_DEVICES} מכשירים עם התראות, וזה המקסימום. כדי להוסיף את המכשיר הזה, מכבים את ההתראות באחד המכשירים האחרים.",
    # MEH-3180: earlier consents are kept, so there is nothing to delete.
    "receipt_details": f"שיניתם את הפרטים לקבלות {MAX_RECEIPT_DETAILS} פעמים, וזה המקסימום. כדי לשנות שוב, כתבו לנו.",
    # MEH-1872: the shape of receipt_details; the rows are kept as the record.
    "name_changes": f"שיניתם את השם {MAX_NAME_CHANGES} פעמים, וזה המקסימום. כדי לשנות שוב, כתבו לנו.",
    "catalog_connections": f"אפשר לחבר עד {MAX_CATALOG_CONNECTIONS} גיליונות או קבצים של מוצרים. כדי לחבר עוד אחד, צריך קודם לנתק אחד מהם.",
}

GALLERY_IMAGES_DETAIL = f"אפשר להוסיף עד {MAX_GALLERY_IMAGES} תמונות. כדי להוסיף תמונה חדשה, צריך קודם למחוק אחת קיימת."
PRODUCT_GROUPS_DETAIL = f"אפשר ליצור עד {MAX_PRODUCT_GROUPS} קבוצות מוצרים. כדי להוסיף קבוצה חדשה, צריך קודם למחוק אחת קיימת."
DELIVERY_CITIES_DETAIL = f"אפשר להוסיף עד {MAX_DELIVERY_CITIES} ערי משלוח. כדי להוסיף עיר חדשה, צריך קודם להסיר אחת קיימת."
DELIVERY_ZONES_DETAIL = f"אפשר עד {MAX_DELIVERY_ZONES} אזורי משלוח."
ZONE_CITIES_DETAIL = f"אפשר עד {MAX_CITIES_PER_ZONE} ערים באזור אחד."
# MEH-4082: approved by Sapir 30/11. A repeat that would pass the upcoming cap.
EVENT_REPEAT_CAP_DETAIL = (
    f"אפשר עד {MAX_UPCOMING_EVENTS} אירועים עתידיים, וזה יעבור את המספר. "
    "בחרו תאריך אחרון מוקדם יותר."
)


def enforce_cap(current_count: int, kind: str) -> None:
    """Raise 409 when a business already holds the maximum of `kind`.

    `current_count` is the count BEFORE the insert, so `>=` is the boundary:
    at MAX_PRODUCTS rows the next create is refused.
    """
    cap = CAPS[kind]
    if current_count >= cap:
        raise HTTPException(status_code=409, detail=_CAP_DETAIL[kind])


CAPS = {
    "products": MAX_PRODUCTS,
    "recipes": MAX_RECIPES,
    "locations": MAX_LOCATIONS,
    "events": MAX_UPCOMING_EVENTS,
    "experiences": MAX_UPCOMING_EXPERIENCES,
    "group_buys": MAX_OPEN_GROUP_BUYS,
    "staff": MAX_STAFF,
    "order_destinations": MAX_ORDER_DESTINATIONS,
    "variants": MAX_VARIANTS_PER_PRODUCT,
    "option_groups": MAX_OPTION_GROUPS_PER_BUSINESS,
    "order_repeats": MAX_ACTIVE_ORDER_REPEATS,
    "customer_notes": MAX_CUSTOMER_NOTES,
    "catalog_connections": MAX_CATALOG_CONNECTIONS,
    "receipt_details": MAX_RECEIPT_DETAILS,
    "name_changes": MAX_NAME_CHANGES,
    "posts": MAX_LIVE_POSTS,
    "faqs": MAX_FAQS,
    "push_devices": MAX_PUSH_DEVICES,
}


def cap_list(value: Any, cap: int, detail: str) -> Any:
    """mode="before" validator body: refuse an over-long list in Hebrew before
    pydantic's own max_length check answers in English."""
    if value is not None and isinstance(value, list | tuple) and len(value) > cap:
        raise ValueError(detail)
    return value


# --- Registries the MEH-3022 guards read ---------------------------------------

# Every table with a FK to producers.id is either capped (row count bounded
# per business) or listed with the reason it cannot grow without bound.
OWNED_TABLE_CAPS = {
    "products": "products",
    "producer_recipes": "recipes",
    "producer_locations": "locations",
    "events": "events",
    "group_buys": "group_buys",
    "producer_staff": "staff",
    # MEH-4424: the ones not removed (removed_at IS NULL).
    "producer_order_destinations": "order_destinations",
    "product_option_groups": "option_groups",
    # MEH-3933: active ones; a stopped repeat is history, like a closed order.
    "product_order_repeats": "order_repeats",
    # MEH-4038: one row per customer; an empty note deletes it.
    "producer_customer_notes": "customer_notes",
    # ADR-044: live ones; a revoked connection is history (and is reused when
    # the same source is connected again).
    "catalog_connections": "catalog_connections",
    # MEH-4569: live ones; an expired post is deleted 90 days after expiry by
    # the daily retention purge (services/retention_purge.py).
    "producer_posts": "posts",
    "producer_faqs": "faqs",  # MEH-3506
    # MEH-4650: one row per browser; a dead one is deleted when the push
    # service answers 404/410.
    "business_push_subscriptions": "push_devices",
    # MEH-3180: all of them; a replaced consent is kept as proof.
    "billing_receipt_details": "receipt_details",
    # MEH-1872: all of them, decided ones included.
    "producer_name_change_requests": "name_changes",
}

OWNED_TABLE_EXEMPT = {
    "saved_carts": "one row per buyer per business (unique user_id, producer_id); a buyer holds at most MAX_SAVED_CARTS_PER_USER (services/cart_reminder.py, 409 past it), and the write is rate-limited (Refs MEH-4069)",
    "delivery_areas": "written as the delivery_areas list on ProducerUpdate and as zone cities (services/delivery_zones.py), both capped by MAX_DELIVERY_CITIES",
    "producer_categories": "written only from category_ids, capped at MAX_PRODUCER_CATEGORIES (5, MEH-2925) by _cap_categories_validator",
    "rescue_typical_items": "one row per business (PUT replaces it)",
    "producer_order_feeds": "one row per business (producer_id is the primary key; a new link replaces it)",
    "order_handover_links": "one row per list (unique business + day + kind + place; a new link replaces it), made only for a list that has orders, and each row is deleted once it expired by the daily retention purge (MEH-4232)",
    "holiday_hours_reminders": "one row per business: the business id is the primary key (MEH-4568)",
    "producer_offers": "history rows: each save deactivates the old offer and inserts one (producer_me.py ~190), so growth is bounded by the PUT /producers/me rate limit",
    "kashrut_badge_requests": "409 while one is pending per badge, and at MAX_PENDING_OTHER typed supervising bodies (producer_me_review.py)",
    "producer_review_checks": "admin-only checklist rows, bounded by the checklist item count",
    "retired_slugs": "one row per rename; renames go through a name-change request (capped by MAX_NAME_CHANGES)",
    "users": "the owner's own account row(s)",
    "producer_order_settings": "one row per business (producer_id is the primary key; PUT replaces it)",
    "producer_order_windows": "written only as the whole-week list on PUT /producers/me/order-windows, capped at PRODUCT_ORDER_MAX_WINDOWS by OrderWindowsIn",
    "product_orders": "open orders are capped at MAX_OPEN_ORDERS_PER_BUSINESS per business and three per phone, counting only orders whose hour has not passed (services/product_order_create.py; custom requests, MEH-4390, count toward the same caps through services/product_order_custom.py); closed orders are the business's ledger and are not capped",
    "producer_reviews": "one review per user per business (upsert in reviews.py ~495), rate-limited",
    "favorites": "one row per user per business (existing-row check in favorites.py ~85), rate-limited",
    "favorite_alerts": "one row per favorite",
    "category_requests": "rate-limited public form, admin-moderated",
    "reports": "rate-limited public form, admin-moderated",
    "contact_messages": "written by a form to the site's team, never by the business as its own content: producer_id only says which page a request is about (services/request_inbox.py), and every such form is rate-limited",
    "delivery_waitlist": "one row per email per business, rate-limited public form",
    "phone_otp_tokens": "rate-limited OTP send (MEH-4370: the claim code is also capped at 5 per draft a day, services/claim_phone_code.py); deleted one day after expiry by the daily retention purge (MEH-3171)",
    "alert_log": "system-written fan-out log, capped per send by MEH-1338",
    "producer_analytics_daily": "one row per business per day, system-written",
    "producer_agent_daily": "one system-written row per business, day, fixed event kind and allow-listed assistant family; no request text or person identifier is stored",
    "producer_search_terms_monthly": "one system-written row per business, month and normalized safe query; at most 300 different queries per business a month (services/search_terms.py MAX_TERMS_PER_MONTH, MEH-4900), each up to 60 characters and unsafe personal patterns are discarded",
    "producer_unanswered_topics_monthly": "system-written counts, one row per business, month and topic of a closed list of ten (services/unanswered_topics.py); one visitor address adds at most one a day per topic (the in-memory limiter, so again after a deploy), and no question text is stored (MEH-3506)",
    "producer_page_views": "system-written analytics, rate-limited beacon",
    "producer_item_clicks_daily": "system-written counts, one row per business, day and item; an item is only an existing non-draft product of that business or a photo in its gallery, both already capped, so rows per day are bounded (MEH-4623)",
    "producer_contact_clicks": "system-written analytics, rate-limited beacon",
    "producer_whatsapp_clicks": "system-written analytics, rate-limited beacon",
    "business_billing": "at most one row per business by construction: producer_id is the primary key (MEH-3180)",
    "billing_notices": "written by an admin's click or the daily run: one row per business, kind and subject (uq_billing_notices_once, MEH-3180)",
    "billing_tracks": "one running row per business (uq_billing_tracks_one_open); a choice made again before its first day rewrites that row, so an owner adds one row per notice; the route is 20/hour (MEH-3180)",
    "billing_statements": "written by the daily run: one row per business and finished month (uq_billing_statements_month, MEH-3180)",
    "billing_adjustments": "at most one dispute per counted booking (uq_billing_adjustments_event_kind); an admin's lowering takes at least one agora off a total that never goes under 0; the business's route is 60/hour (MEH-3180)",
    "billing_receipts": "written only from the receipts provider's answer: one row per issued document (uq_billing_receipts_document); no route writes it (MEH-3180)",
    "billing_account_entries": "one charge per closed month, one credit per correction and one reversal per payment (uq_billing_account_entries_source); payments only from the admin or the payment company; no route of the business writes it (MEH-3180)",
    "billing_payment_requests": "system-written: one open bill per business (uq_billing_payment_requests_one_open), another only when the sum it owes moves (MEH-3180)",
    "billing_state_changes": "system-written: one row per change of business_billing.state (MEH-3180)",
    "oauth_grants": "at most MAX_CONNECTIONS (10) rows per business: approve deletes the previous row of the same (owner, business, AI app) and then the least recently used past 10 (services/oauth_server.py _make_room), so the table cannot grow per business; a customer grant (producer_id NULL, MEH-2109) is capped the same way per user (_make_customer_room)",
    "share_links": "admin-only mint (POST /admin/producers/{id}/preview-link and /claim-link, 30/hour each); every row is deleted 90 days after it expires by the daily retention purge (MEH-3896)",
    "social_posts": "system-written (MEH-3325): a row is made only when a consenting business is approved, at most one queued row per business (uq_social_posts_one_queued) and one queued or published post per Israel day (uq_social_posts_one_per_day); no route writes it",
    "ai_visibility_runs": "system-written by the admin-only test (POST /admin/ai-visibility/runs): at most MAX_BUSINESSES (10) per batch, one batch at a time (409 while one runs), and the hard day/month call limits in services/ai_visibility_runner.py LIMITS",
    "product_order_slot_alerts": "a buyer's requests, not the business's: at most MAX_OPEN_SLOT_ALERTS (10) per account (services/product_order_slot_alerts.py), one per slot, and each row is deleted when its email is owed or its slot begins (the 2-minute order tick)",
    "prep_done_marks": "one row per line of the preparation list: a mark is saved only for a line the list shows that reader on that day (services/prep_done.py), the list holds PREP_DAYS days, and a save deletes the marks of past days (MEH-4821)",
    "waiting_alerts": "system-written: one row per customer per business (uq_waiting_alerts_user_producer), a newer alert of the business replaces it, and a row is deleted after four days (services/alert_waiting.py, MEH-4467)",
    "billable_events": "system-written ledger: one row per registration / group-buy order / rescue order / product order (unique on kind + source_id), each of which is itself capped or rate-limited (MEH-3179)",
}

# Write routes allowed to run without a per-route rate limit, with the reason.
RATE_LIMIT_EXEMPT_PREFIXES = {
    "/admin/": "role-gated to admins (require_admin); the only admins are the founder's accounts",
}
