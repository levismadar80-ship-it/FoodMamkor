# מהמקור — DB schema

> **Columns, types and constraints: read [docs/DB_SCHEMA.md](../../docs/DB_SCHEMA.md)** —
> generated from the models and held by `tests/test_db_schema_doc.py` (MEH-3929).
> This diagram is kept by hand, is known to lag (e.g. `rescue_orders.paid_at`),
> and is for the relationship picture only. Where the two differ, DB_SCHEMA.md is right.

> Mermaid ER diagram for the main tables + relationships. **Source of
> truth is `backend/app/models/` (`models.py` for users, businesses and
> categories; one sibling file per area since MEH-3269)** — if this drifts, update
> the diagram in the same PR (workflow rule 11).
>
> Grouped into four logical clusters to keep the diagram legible:
>   1. Core directory (producers, categories, delivery, users)
>   2. Community content (home products, experiences, events)
>   3. Trust & safety (reviews, reports, moderation, favorites, followers)
>   4. Analytics (views, WhatsApp clicks, DAU) + marketing (newsletter, contact)

## 1. Core directory

```mermaid
erDiagram
    users ||--o{ favorites : "saves"
    users ||--o| favorite_share_links : "shares favorites (MEH-4783)"
    users ||--o{ saved_items : "saves (MEH-2556)"
    producers ||--o{ delivery_waitlist : "waited_for_by (MEH-2618)"
    users |o--o{ delivery_waitlist : "left_while_signed_in (SET NULL)"
    users ||--o| producers : "owns (1:1 via users.producer_id)"
    producers ||--o{ producer_categories : "tagged_with"
    producers ||--o{ products : "sells"
    producers ||--o{ products : "makes (source_producer_id, MEH-3977)"
    producers ||--o{ share_links : "short preview / claim links (MEH-3896)"
    producers ||--o{ oauth_grants : "AI apps the owner connected (owner MCP)"
    users ||--o{ oauth_grants : "the owner who approved"
    users ||--o{ holiday_campaigns : "approved (MEH-4210)"
    producers ||--o| holiday_hours_reminders : "holiday hours reminder (MEH-4568)"
    producers ||--o| products : "features (top_product_id, ON DELETE SET NULL — MEH-2137)"
    producers ||--o{ delivery_areas : "delivers_to"
    producers ||--o{ producer_offers : "declares (max 1 ACTIVE)"
    producers ||--o{ producer_name_change_requests : "requests rename (max 1 PENDING)"
    producers ||--o{ producer_review_checks : "was attested for (CASCADE — MEH-1399)"
    admin_checklist_items ||--o{ producer_review_checks : "attested via (RESTRICT — an item that was ever ticked cannot be deleted)"
    users ||--o{ producer_review_checks : "ticked by (SET NULL — deleting the admin must not delete the record)"
    categories ||--o{ producer_categories : ""

    users {
        uuid id PK
        string email UK
        string name
        string password_hash "nullable for OAuth"
        string city
        string phone
        string role "consumer|producer|admin"
        uuid producer_id FK "nullable, links to owned producer; ON DELETE SET NULL (MEH-773)"
        string google_id UK
        string apple_id UK
        string locale "MEH-4467: a language code (en), the site she last used signed in; NULL reads as Hebrew"
        boolean is_blocked
        boolean is_test "MEH-2952 — NOT NULL default false; seeded test identity; never in a response"
        timestamp created_at
        timestamp last_active_at "indexed, feeds DAU chart"
        timestamp terms_accepted_at "nullable, tz-aware — MEH-1995 ToS consent; NULL = no record held, never 'refused'"
        string terms_version "nullable VARCHAR(10) — which wording was accepted; audit-only, in no *Out schema"
    }

    producers {
        uuid id PK
        string name
        boolean coverage_cta_enabled "NOT NULL, server_default false — MEH-1676; the owner's switch for the coverage-request CTA, off until turned on"
        string slug UK "nullable"
        string google_place_id "nullable — MEH-1490 admin map; only Google datum stored"
        json search_embedding "nullable, deferred — MEH-4369 256 floats (gemini-embedding-001) for the meaning-based search fallback"
        string search_embedding_hash "nullable VARCHAR(64), deferred — MEH-4369 sha256 of text+model+size"
        timestamptz social_consent_at "nullable — MEH-3325 opt-in to a post on Mehamakor IG/FB"
        string social_consent_source "nullable — MEH-3325 register|claim|dashboard|whatsapp_admin; set with social_consent_at"
        string video_provider "nullable — MEH-339 youtube|instagram|facebook; with video_id = the approved video"
        string video_status "NOT NULL default unchecked — MEH-339 liveness, phase 2 not built (ok|broken hides it)"
        uuid top_product_id FK "nullable — MEH-2137, FK products.id ON DELETE SET NULL; featured-product vote by IDENTITY. NULL when the legacy top_product_name matched two products or none — deliberately not guessed"
        string description
        string city
        string address "nullable — MEH-829, VARCHAR(255); collected at register"
        float lat "LEGACY (MEH-4083): mirror of the primary producer_locations row, no reader since 5a, drop in 5b"
        float lng
        string status "pending|approved|rejected"
        string kind "MEH-2459 — producer|organizer; NOT NULL default producer; CHECK producer_kind_values (ADR-036)"
        boolean is_test "MEH-2952 — NOT NULL default false; hidden by is_business(); never in a response"
        float avg_rating "cached aggregate"
        int reviews_count "cached aggregate"
        boolean is_available_today "legacy — outside the ORM mapping (MEH-903); MEH-2273 drops it"
        string availability_status "legacy — outside the ORM mapping (MEH-903); MEH-2273 drops it"
        string availability_state "accepting_orders|on_vacation (MEH-2758 pause-only writes; MEH-2782 removed available_today|full_this_week)"
        date vacation_until "nullable — null with on_vacation = «סגור זמנית» (MEH-4571)"
        date opening_date "nullable — future date = «נפתח בקרוב», no orders until then (MEH-4571)"
        timestamptz availability_confirmed_at "nullable — MEH-2697: when the OWNER last said her availability is still true; NULL = never"
        timestamp recommended_at "nullable — MEH-1494 chunk A, revision e2a7c9d4b6f1; when the current editorial pick was made. No backfill: NULL = picked before the clock existed, due for review"
        text recommended_note "nullable — MEH-1494 chunk A; the editor's reason. ADMIN-ONLY, never on a public serializer (guard test asserts absence by name)"
        date in_season_until "nullable — MEH-1287 chunk A, revision f5b8d2c7a3e9; date-bounded editorial curation for the seasonal homepage module (in season UNTIL, Israel day). NULL = not curated. Admin-only, not on ProducerUpdate"
        json special_hours "nullable JSONB — MEH-1889 chunk A, migration c4e81b7a2f96; per-DATE overrides keyed YYYY-MM-DD, ranges:[] = closed. ORDER-AXIS ONLY: overrides order_window (itself absent from this diagram — pre-existing drift since MEH-1543), never the free-text opening_hours; note is display-only"
        json extra_hours "nullable JSONB — MEH-4563, migration b3e7d1a9c524; [{kind, always_open, hours}] services with their own hours (a 24/7 fridge, kitchen, takeout); hours = order_window day shape; not read by the open-now filters"
        json payment_info "nullable JSONB — MEH-3035, migration e3a5c1d7f904; {methods ⊆ bit/paybox/bank_transfer/cash/credit_card, timing ∈ advance/on_pickup/deposit, note ≤80, link = optional https prepay link (MEH-3895, shown only on advance/deposit)}; all-empty stored as NULL; owner-writable via PUT /producers/me"
        json product_groups "nullable JSONB — MEH-3055, migration b7d4e2a9c615; ordered [{id, name, hours?{start,end}}] ≤20; hours = serving hours, MEH-4572"
        json testimonial_images "nullable JSONB — MEH-4271, migration f1a3c5e7b9d2; [{id, url, status pending/approved/rejected, created_at}] ≤10; only approved is public, never in the rating"
        json delivery_zones "nullable JSONB — MEH-3484, migration f2c6a8e4b0d7; [{name, delivery_days, min_order, delivery_fee, free_delivery_above, + MEH-3511 delivery_days_min/max, order_cutoff_day/time}] ≤20; nationwide may hold zones since MEH-3511"
        string plan "free|premium"
        boolean grass_fed
        boolean reservist_owned "NOT NULL default false — owner-declared «עסק של מילואימניקים», badge only (migration f1c7a2b9d4e6)"
        boolean organic_certified
        string kosher
        string kashrut_dairy "MEH-4367: dairy|meat|parve, owner-declared, beside verified kashrut only"
        string_array cuisine_styles "MEH-4368: up to 3 codes from app/cuisine_styles.py; ?cuisine="
        string facebook "nullable — MEH-296, VARCHAR(200) — producer FB page/Messenger link"
        string external_order_form "nullable — MEH-296, VARCHAR(500) — external order-form URL"
        string tiktok "nullable — MEH-4564, VARCHAR(200) — TikTok page address"
        string reservation_url "nullable — MEH-4564, VARCHAR(500) — table-booking link"
        int risk_score "nullable — MEH-509 PR3, Anthropic Haiku 0-100, fail-open NULL"
        text risk_reasoning "nullable — one-sentence Hebrew explanation, truncated to 500 chars"
        timestamp declared_at "nullable — MEH-759, tz-aware; binding tier-2 declaration timestamp"
        string declaration_version "nullable — MEH-759, VARCHAR(10); declaration text version (e.g. 2026-06-v1)"
        timestamp farmer_declared_at "nullable — MEH-2923, TIMESTAMPTZ; grower declaration, separate from declared_at"
        string farmer_declaration_version "nullable — MEH-2923, VARCHAR(10); grower wording version (constants.FARMER_DECLARATION_VERSION)"
        timestamp import_consented_at "nullable — MEH-3457, TIMESTAMPTZ; signup import ownership box ticked"
        string import_source_url "nullable — MEH-3457, VARCHAR(500); the site the owner imported from"
        timestamp verified_at "nullable — MEH-762, tz-aware; admin tier-1 document-check timestamp (public at date granularity)"
        string verification_doc_type "nullable — MEH-762, VARCHAR(20); license|exemption|cosmetics (S12 badge source)"
        date license_expires_at "nullable — MEH-2072, DATE not TIMESTAMP (a licence is valid through a calendar day; compared against israel_today()); admin-only (ProducerAdminOut), never owner-writable; NULL = not captured yet, NEVER no-expiry; feeds GET /admin/license-expiry-reminders (30d window), no enforcement"
        text requested_changes "nullable — MEH-1011, admin completion-request feedback (non-terminal, status stays pending; cleared on approve)"
        timestamp changes_requested_at "nullable — MEH-1011, tz-aware; when the completion request was sent"
        timestamp changes_done_at "nullable — MEH-4467; the owner said the asked changes are done"
        timestamp changes_reminder_sent_at "nullable — MEH-4467; last reminder of them"
        string rejection_reason_code "nullable — MEH-2210, VARCHAR(40); the admin preset_key (PRODUCER_REJECTION_PRESETS) beside the composed rejection_reason; cleared on approve"
        int resubmission_count "NOT NULL DEFAULT 0 — MEH-2210, rejected→pending resubmissions used; history, never reset; cap constants.MAX_PRODUCER_RESUBMISSIONS=3"
        timestamp resubmitted_at "nullable — MEH-2210, tz-aware; latest resubmission"
        timestamp claim_link_sent_at "nullable — MEH-2496, tz-aware; latest owner-claim link minted (no backfill)"
        string owner_invite_email "nullable — MEH-2974, VARCHAR(200); where the owner invite was sent (cleared on cancel)"
        string owner_invite_name "nullable — MEH-2974, VARCHAR(200); the addressee (cleared on cancel)"
        string owner_invite_token_hash "nullable — MEH-2974, VARCHAR(64) INDEXED; sha256 HEX of the link token. NEVER the token; on no response schema"
        timestamp owner_invite_expires_at "nullable — MEH-2974, tz-aware; mint + 7 days"
        timestamp owner_invite_sent_at "nullable — MEH-2974, tz-aware; latest invite sent"
        timestamp owner_invite_accepted_at "nullable — MEH-2974, tz-aware; set once. Also the onboarding-sequence clock: COALESCE(this, created_at)"
        text owner_invite_consent_note "nullable — MEH-2974; the admin's record of the written consent. Kept on cancel — it is the audit trail"
        string consent_screenshot_url "nullable — MEH-3377, VARCHAR(500); optional Cloudinary image of that written consent. ProducerAdminOut only"
        string owner_invite_created_by "nullable — MEH-2974, UUID FK users.id ON DELETE SET NULL, named + use_alter (users<->producers cycle)"
        string owner_invite_code_hash "nullable — MEH-2974 v3, VARCHAR(64); sha256 HEX of the 6-digit email code. NEVER the code; on no response schema"
        timestamp owner_invite_code_expires_at "nullable — MEH-2974 v3, tz-aware; send + 10 minutes"
        int owner_invite_code_attempts "nullable — MEH-2974 v3; wrong guesses against the CURRENT code, capped at 5. The only write a failed accept makes"
        timestamp created_at
        timestamp updated_at "nullable — MEH-1291, tz-aware; onupdate=func.now() stamp, no backfill; public freshness signal (ProducerListOut + ProducerDetailOut, MEH-4455)"
        text owner_bio "nullable — MEH-1335, app-capped 300; public OwnerCard story (NULL = compact variant)"
        string owner_photo_url "nullable — MEH-1335, VARCHAR(500); Cloudinary mehamakor/owner, written by POST /upload/owner-photo"
        string logo_url "nullable — MEH-3611, VARCHAR(500); the business logo, saved by PUT /producers/me"
        string secondary_phone "nullable — MEH-3339, VARCHAR(20); optional second number, same format as phone; one text line, no CTA reads it"
        string secondary_phone_label "nullable — MEH-3339, VARCHAR(30); its label (e.g. להזמנות); requires secondary_phone"
        integer established_year "nullable — MEH-1541, self-reported founding year; app-validated 1800..current year; public 'מאז {שנה}' masthead line (NULL = absent from DOM)"
        integer delivery_fee "nullable — MEH-1577, whole shekels; 0 is a VALUE (משלוח חינם), NULL = not stated; INTEGER to match delivery_areas.min_order, app-validated >= 0, no DB CHECK"
        integer free_delivery_above "nullable — MEH-1577, whole shekels; app-validated > 0 (0 rejected — unlike delivery_fee); independent of delivery_fee, renders alone"
        int delivery_days_min "nullable smallint — MEH-3511, business days 1..30, the business default"
        int delivery_days_max "nullable smallint — MEH-3511, business days 1..30, >= min"
        integer delivery_min_order "nullable — MEH-3511, business-wide minimum for delivery; a city's min_order wins"
        int order_lead_days "nullable smallint — MEH-4145, days ahead to order on any channel, CHECK 1..30; kept equal to the site-order notice"
        string referral_source "nullable — MEH-1471, VARCHAR(40); self-reported attribution English key (admin-only, ProducerAdminOut)"
        string referral_source_other "nullable — MEH-1471, VARCHAR(120); free-text 'other' answer, bleach-sanitised"
        timestamp email_pending_nudge_sent_at "nullable — MEH-1818, tz-aware; day-1 pending-nudge stamp. NULL = not yet nudged. Stamped even when nothing was missing (no email sent), which is what holds the send to exactly once"
        boolean weekly_summary_opt_out "NOT NULL default false — MEH-3079; set by the signed unsubscribe link of the weekly summary email"
        timestamp weekly_summary_sent_at "nullable — MEH-3079, tz-aware; weekly summary idempotency stamp (skip if < 6 days old)"
        text_array email_opt_outs "NOT NULL default {} — owner email categories stopped from a «להפסקת…» link (owner_email_prefs.KINDS)"
        timestamp kashrut_reminder_sent_at "nullable — kashrut-expiry WhatsApp stamp, at most once per 7 days"
        timestamp last_confirmed_at "nullable — page freshness, tz-aware; owner pressed «כן, הכול נכון»"
        timestamp freshness_email_sent_at "nullable — page freshness, tz-aware; monthly email idempotency stamp"
        timestamp submitted_for_review_at "nullable — MEH-2100, tz-aware; stamped when the owner submits for review (draft→pending). NULL = never submitted, and stays NULL for a draft. No backfill: readers use submitted_for_review_at or created_at; the admin SLA (MEH-2869) uses resubmitted_at or submitted_for_review_at or created_at"
    }

    categories {
        int id PK
        string name UK
        string slug UK "MEH-2139, VARCHAR(50) NOT NULL UNIQUE. The STABLE identity: matching keys on this, `name` is display text and `id` is autoincrement with environment-specific holes. Nullable in a7c3e91d5f28, NOT NULL in c9f2a41e8b03 once a column default (services/category_slug) made every writer produce one. A rename never re-derives it"
        string emoji
        boolean is_system "NOT NULL, server_default false — MEH-1456 chunk A, revision b7d3e5a9c1f4; TRUE for the 18 seed_data.CATEGORIES rows (backfilled by name + written by the seed), FALSE for admin-created rows. Chunk 2b refuses rename/delete on TRUE"
        boolean requires_license "NOT NULL, server_default false — MEH-3255, revision f1a7c3e9b5d2; TRUE for licence-required categories (backfilled from the constants name list; required on admin create). Since the contract step every licence reader asks this column, not the name list"
    }

    products {
        uuid id PK
        uuid producer_id FK
        string name
        string description
        string price_range "legacy: drop tracked in MEH-295 follow-up"
        string image_url
        decimal price_min "MEH-295: NUMERIC(10,2) NULL"
        decimal price_max "MEH-295: NUMERIC(10,2) NULL"
        boolean is_draft "MEH-2312: admin-imported, waiting for approval; hidden from every public read"
        text source_image_url "MEH-2312: source store image URL, stored only (MEH-1184)"
        uuid source_producer_id FK "MEH-3977: «מבית», SET NULL on delete"
        boolean is_gluten_free "MEH-293/MEH-479: single source of truth"
        boolean is_vegan "MEH-293/MEH-479: single source of truth"
        boolean is_vegetarian "MEH-1438: 4th dietary axis; ?vegetarian matches is_vegetarian OR is_vegan"
        boolean is_lactose_free "MEH-293/MEH-479: single source of truth"
        boolean is_no_added_sugar "MEH-1934: 5th dietary axis; no backfill — nothing implies it"
        boolean is_low_carb "MEH-1934: 6th dietary axis; independent of every other flag"
        text ingredients "MEH-2662: owner-declared, nullable"
        text_array allergens "MEH-2662: codes from app/allergens.py, nullable"
        text_array may_contain "MEH-3439: «עלול להכיל», same codes; overlap with allergens dropped, nullable"
        text storage_info "MEH-3444: «אחסון ותוקף», owner free text, nullable"
        text gluten_detail "MEH-3442: «איזה דגן?», kept only while gluten is declared"
        text nuts_detail "MEH-3442: «איזה אגוז?», kept only while tree_nuts is declared"
        boolean no_allergens "MEH-3445: «אין במוצר אלרגנים מהרשימה», false while any code is declared"
        text packaging_supervisor "MEH-4254: supervising body as printed on the package, nullable"
        text packaging_stamp_url "MEH-4254: owner photo of the package stamp, nullable"
        string packaging_stamp_status "MEH-4254: pending/approved/rejected, NULL = none; public only on approved"
        int position "MEH-3055: owner order, NULL = never ordered"
        varchar group_id "MEH-3055: id in producers.product_groups, no FK, nullable"
        varchar price_unit "MEH-3218: unit|kg|100g; MEH-2936: +bottle|box; MEH-3474: +pack; default unit"
        boolean is_orderable "MEH-3218: default true; the opt-in is per business, the owner can take a product out"
        boolean in_stock "MEH-3218: default true"
        boolean contains_alcohol "MEH-3218: a drink; by its name when nobody answered"
        boolean alcohol_strong "MEH-3218: above 15.5%, another warning text; false for a non-drink"
        smallint available_weekdays "MEH-3618: Sun=1..Sat=64, NULL = every day, CHECK 1..127"
        smallint daily_limit "daily stock 27/11: units per pickup day across variants, NULL = no limit, CHECK 1..999"
        smallint lead_days "MEH-3932: pickup Israel day >= today + N, NULL = no product rule, CHECK 1..30 (MEH-4012)"
        date available_from "26/12/2026: first pickup day it is sold (Israel), NULL = no bound"
        date available_until "26/12/2026: last pickup day it is sold; past = off every public read; CHECK >= available_from"
        smallint min_order_qty "27/12/2026: fewest units one order takes; NULL = no rule; CHECK 2..99, a whole number of steps"
        smallint order_qty_step "27/12/2026: ordered in multiples of this; NULL = any number; CHECK 2..99"
        uuid_array pairs_with "27/12/2026: up to 3 of the business own products offered beside it; NULL = none; no FK"
        boolean ships "MEH-4293: can go in a nationwide parcel, default false"
        int cost_materials_agorot "MEH-3962: unit cost, materials + packaging, owner-only, CHECK 0..1M (agorot)"
        int cost_labour_agorot "MEH-3962: unit cost, her own work, owner-only, CHECK 0..1M (agorot)"
        int sale_price_agorot "sale price while sale_started_at..sale_ends_at, CHECK 0..1M (agorot); prior price = price_min (services/product_sale.py)"
        timestamptz sale_started_at "nullable; when the running or last sale began"
        timestamptz sale_ends_at "nullable; kept after the end: next sale waits 30 days"
        timestamptz price_changed_at "nullable = unknown (read as updated_at); last change of the regular price"
        smallint multi_buy_qty "«3 ב-100»: how many make a set, 2..20; NULL = no deal (services/product_multi_buy.py)"
        int multi_buy_price_agorot "the set price, CHECK with multi_buy_qty, < qty × price_min"
        jsonb qty_discounts "percent off from a quantity, up to 3 steps [min_qty, percent]; NULL = none, never with multi_buy_qty"
        uuid connection_id FK "MEH-4422: catalog_connections, SET NULL; nullable"
        string external_id "MEH-4422: id in the source; unique with connection_id"
        string publish_hold "MEH-4425: why a synced draft waits for the admin"
        string source_hash "MEH-4422: hash of the last synced values"
        text_array owner_edited_fields "MEH-4422: fields the owner edited; a sync never overwrites them"
        timestamptz source_seen_at "MEH-4422: last run that saw the item"
    }

    producer_order_settings {
        uuid producer_id PK "FK producers, CASCADE; one row per business"
        boolean enabled "default false"
        boolean auto_confirm
        int auto_confirm_slot_cap "required when auto_confirm"
        boolean auto_confirm_repeats "MEH-4467: weekly orders approved once, default false"
        int cancel_cutoff_hours "0..168, default 24"
        boolean shabbat_observant
        int min_order_agorot "nullable"
        int slot_minutes "MEH-3262: 30|60|120, default 60"
        int lead_time_hours "MEH-3262: 0..168, default 24"
        string time_mode "MEH-4012: slots|day, default slots"
        int horizon_days "MEH-4012: 14..60, default 14"
        boolean custom_requests "MEH-4390: takes custom requests, default false"
        int custom_lead_days "MEH-4390: 1..30, default 3"
        boolean shipping_enabled "MEH-4293: sends nationwide by post/courier, default false"
        int shipping_fee_agorot "MEH-4293: nullable, >= 0 (0 = free); required while shipping_enabled"
        int shipping_free_above_agorot "MEH-4293: nullable, > 0"
        smallint shipping_transit_days "MEH-4293: nullable, 1..14, shown to the buyer"
        boolean alcohol_licensed "admin only"
        string business_id_number "MEH-3216: 9 digits, required to take orders"
        string seller_address "MEH-4467: nullable, <= 160, typed for the seller details only"
        smallint punch_card_needed "27/12/2026: 2..20 orders fill a card; NULL = never set"
        string punch_card_reward "27/12/2026: the gift, <= 80 chars"
        timestamp punch_card_started_at "27/12/2026: orders handed before it do not count"
        jsonb punch_card_off_spans "27/12/2026: orders handed while it was off do not count"
        jsonb punch_card_past_rewards "27/12/2026: a full card keeps the gift it was promised"
        timestamp punch_card_stopped_at "27/12/2026: NULL while the card is on"
        timestamp created_at
        timestamp updated_at
    }

    producer_order_windows {
        uuid id PK
        uuid producer_id FK "CASCADE; whole-list replace, max 28 per business (MEH-3262)"
        smallint weekday "0 = Sunday .. 6 = Saturday, as producers.order_window"
        time start_time "Israel clock"
        time end_time
        string fulfilment "pickup|delivery"
        uuid location_id FK "nullable, CASCADE; pickup point (MEH-4157)"
        string zone_name "nullable; delivery zone (MEH-4157)"
        timestamp created_at
    }

    producer_staff {
        uuid id PK
        uuid producer_id FK "CASCADE; the business (MEH-3526)"
        uuid user_id FK "nullable, CASCADE; set on accept. UNIQUE WHERE status='active'"
        string invited_email "UNIQUE (producer_id, lower) among live rows"
        string role "orders (CHECK)"
        string token_hash "nullable; sha256 of the invite token, NULL after accept/revoke"
        timestamp expires_at "invite + 7 days"
        uuid invited_by FK "nullable, SET NULL"
        string status "pending | active | revoked (CHECK); a withdrawn invite is deleted"
        timestamp created_at
        timestamp accepted_at "nullable"
        timestamp revoked_at "nullable"
    }

    product_orders {
        uuid id PK
        uuid producer_id FK
        uuid user_id FK "nullable, SET NULL; guest orders have none"
        string source "MEH-4200: site | owner (added by the business, born confirmed, no messages)"
        string via_app "MEH-2109: the AI app a buyer ordered through, NULL from the site"
        string buyer_locale "MEH-4467: a language code (en), the site she ordered on; NULL reads as Hebrew"
        int cancel_cutoff_hours "MEH-4900: the cancelling hours the order was sent with, NULL on older orders"
        string customer_name
        string customer_phone
        string fulfilment "pickup|delivery"
        uuid pickup_location_id FK "nullable, SET NULL; pickup point (MEH-4157)"
        string delivery_zone_name "nullable; delivery zone (MEH-4157)"
        string place_label "nullable; point or zone text kept on the order (MEH-4180)"
        string delivery_address "nullable"
        timestamp slot_start
        timestamp slot_end
        boolean time_coordinated "MEH-4012: a day order, hour agreed on confirm"
        boolean is_custom "MEH-4390: a custom request, no lines, priced by a proposal"
        int guests "MEH-4390: 1..500 on a custom request, NULL otherwise (CHECK)"
        string inspiration_image_url "MEH-4390: nullable, the buyer's own upload"
        timestamp handover_start "MEH-4012: nullable, the agreed hour"
        timestamp handover_end "MEH-4012: nullable"
        timestamp late_from_start "MEH-4035: nullable, the first agreed hour once the business runs late"
        string tracking_number "MEH-4467: nullable, a parcel's number, given by the business"
        timestamp change_asked_at "MEH-4467: nullable, a buyer's request to move a confirmed order waits; asked_slot_start, asked_slot_end, asked_address say to what, change_accepted the last answer, change_asks how many"
        text note
        string gift_recipient_name "MEH-4876: whom a gift is for, NULL = not a gift"
        string gift_recipient_phone "MEH-4876: the phone to arrange the delivery on, never sent to"
        string gift_message "MEH-4876: the greeting"
        string runs_out "MEH-4875: replace|ask when a product runs out, NULL = take it off"
        int estimated_total_agorot
        int final_total_agorot "nullable until the business confirms"
        int delivery_fee_agorot
        string status "pending|confirmed|change_proposed|ready|handed|declined|cancelled|expired|no_show"
        string payment_status "direct_to_business only"
        string pickup_code
        string note "MEH-4467: what she wrote to the business (300); cleared 30 days after the end"
        boolean age_declared
        timestamp expires_at
        timestamp confirmed_at
        timestamptz seen_at "nullable — MEH-4858: the owner/staff board first showed it while pending"
        timestamp handed_at
        timestamp closed_at
        timestamp arrival_confirmed_at "15/12: buyer tapped «אני מגיע/ה לאסוף»"
        timestamp arrival_asked_at "16/12: a reminder with the buttons went out"
        timestamp arrival_cant_at "16/12: buyer tapped «לא מסתדר לי»"
        string buyer_answer "MEH-3180: came received not_received paid_more"
        timestamp buyer_answer_at "MEH-3180: when she wrote it"
        timestamp thanked_at "MEH-4867: when the buyer sent a private thank-you"
        timestamp punch_gift_at "27/12/2026: on the order that filled a punch card, when the gift was given"
        string status_token_hash "MEH-3263: sha256 of the buyer's token; partial UNIQUE"
        string idempotency_key "MEH-3263: client UUID per attempt; partial UNIQUE"
        string delivery_city "MEH-3263: canonical city, delivery only"
        timestamp proposed_slot_start "MEH-3263: while change_proposed"
        timestamp proposed_slot_end
        int proposed_total_agorot
        text proposal_note
        uuid repeat_id FK "MEH-3933: nullable, SET NULL; the weekly repeat it came from"
        string owner_note "MEH-4038: nullable, the business's private note; never in a buyer view"
        timestamp created_at
        timestamp updated_at
    }

    product_order_slot_alerts {
        uuid id PK
        uuid user_id FK "CASCADE"
        uuid producer_id FK "CASCADE"
        timestamp slot_start "naive UTC; UNIQUE (user, producer, start, fulfilment, place)"
        timestamp slot_end
        string fulfilment "pickup | delivery"
        string location_key "pickup point id or empty"
        string zone_name "delivery zone or empty"
        timestamp created_at "deleted when its email is owed or the time begins"
    }

    product_restock_requests {
        uuid id PK
        uuid user_id FK "CASCADE"
        uuid product_id FK "CASCADE; UNIQUE (user_id, product_id)"
        timestamp created_at "deleted when its one email goes out"
    }

    product_order_repeats {
        uuid id PK
        uuid producer_id FK "CASCADE"
        uuid user_id FK "nullable, SET NULL"
        string customer_name
        string customer_phone
        string fulfilment "pickup|delivery"
        string delivery_city "nullable"
        text delivery_address "nullable"
        text note "nullable"
        string runs_out "MEH-4875: replace|ask, nullable"
        jsonb items "[{product_id, variant_id, qty}]"
        timestamp last_slot_start "the latest week made or skipped"
        smallint skipped_in_row "3 → stopped"
        string state "active|stopped"
        string stopped_by "customer|business|system, nullable"
        timestamp stopped_at
        timestamp created_at
    }

    product_order_payments {
        uuid id PK
        uuid order_id FK "CASCADE, indexed"
        int amount_agorot "1..10,000,000"
        string method "bit | paybox | bank_transfer | cash | credit_card"
        date paid_on "Israel day"
        datetime created_at
        uuid created_by FK "users, SET NULL"
    }

    producer_order_feeds {
        uuid producer_id PK "FK producers, CASCADE"
        char token_hash "sha256, unique"
        datetime created_at
    }

    order_handover_links {
        uuid id PK
        uuid producer_id FK "producers, CASCADE"
        date day
        varchar fulfilment "pickup | delivery"
        varchar place "the list's place name, empty = no name"
        char token_hash "sha256, unique"
        datetime expires_at
        datetime created_at
    }

    ended_sessions {
        uuid id PK "the sid claim of a signed-out session; no link to a person"
        datetime expires_at "14d after the sign-out, then purged"
        datetime created_at
        datetime updated_at
    }

    business_push_subscriptions {
        uuid id PK
        uuid producer_id FK "producers, CASCADE"
        uuid user_id FK "users, CASCADE"
        text endpoint "unique, one row per browser"
        jsonb subscription
        datetime created_at
        datetime updated_at
    }

    producer_customer_notes {
        uuid id PK
        uuid producer_id FK "CASCADE"
        string phone "= product_orders.customer_phone; UNIQUE with producer_id"
        string note "MEH-4038: the business's private note on a customer"
        timestamp updated_at
    }

    product_order_phone_codes {
        uuid id PK
        string phone "canonical 9725XXXXXXXX (MEH-3263)"
        string code_hash "HMAC-SHA256(secret, phone:code); the code is never stored"
        timestamp expires_at "10 minutes"
        int attempts "5 wrong tries burn the code"
        timestamp used_at "nullable; single use"
        timestamp created_at
    }

    producer_order_destinations {
        uuid id PK
        uuid producer_id FK "CASCADE (MEH-4424, ADR-045)"
        string channel "whatsapp email"
        string address "unique per business+channel while not removed"
        int step "1 now, 2 backup at the 4h reminder"
        uuid pickup_location_id FK "CASCADE; only that point's orders"
        uuid staff_id FK "CASCADE; a staff member's own"
        timestamp verified_at
        int failures
        timestamp paused_at
        timestamp removed_at "soft delete"
    }

    product_order_destination_deliveries {
        uuid id PK
        uuid order_id FK "CASCADE"
        uuid destination_id FK "CASCADE"
        string kind "new_order buyer_cancelled change_accepted expired change_unanswered change_asked"
        string outcome "pending sent failed skipped"
        timestamp send_after
    }

    saved_carts {
        uuid id PK
        uuid user_id FK "CASCADE (Refs MEH-4069)"
        uuid producer_id FK "CASCADE; unique per user+producer"
        jsonb picks "line key to qty, as the browser keeps it"
        timestamp updated_at "the reminder goes 3-48h after this"
        timestamp reminded_at "the one reminder went"
    }

    cart_reminder_consents {
        uuid user_id PK "FK users CASCADE"
        string consent_version "s. 30A prior consent, per source"
        timestamp last_reminded_at "one reminder a week per account"
        timestamp withdrawn_at "kept as proof after withdrawal"
    }

    cart_reminder_past_consents {
        uuid id PK
        uuid user_id FK "CASCADE (MEH-4467)"
        string consent_version "an earlier consent, kept if a reminder went out under it"
    }

    product_order_notifications {
        uuid id PK
        uuid order_id FK "CASCADE (MEH-3296)"
        string kind "new_order business_reminder confirmed change_proposed closed buyer_cancelled day_before review_request received closed_email ready_email ready buyer_cant_come day_of change_accepted expired change_unanswered change_email no_show_email buyer_thanks change_waiting"
        string channel "whatsapp email"
        string outcome "pending sent failed skipped"
        timestamp send_after "due time; moved to the end of Shabbat/chag for an observant business"
        int attempts "max 5, backoff 5 min doubling"
        string last_error "short code, never message text"
        timestamp sent_at
        timestamp created_at
    }

    email_outbox {
        uuid id PK
        string kind "producer_approved, visitor_confirmation, ... (MEH-3535)"
        string to_email "nullable; cleared when finished"
        string subject "nullable; cleared when finished"
        text body "nullable; cleared when finished"
        text html "nullable; cleared when finished"
        string reply_to "nullable; cleared when finished"
        string about "nullable; the row it speaks of, registration:<id> (MEH-4467); cleared when finished"
        string outcome "pending sent failed skipped"
        timestamp send_after "due time; moved by a retry"
        int attempts "max 5, backoff 2 min doubling"
        string last_error "short code, never message text"
        timestamp sent_at
        timestamp created_at "deleted after 30 days"
    }

    email_events {
        uuid id PK
        string svix_id UK "Resend retries with the same id"
        string event_type "email.delivered, bounced, clicked, ... (MEH-3839)"
        string kind "the tag send_email put on it, or other"
        uuid user_id FK "nullable, SET NULL"
        string recipient_domain "never the full address"
        string resend_email_id
        string detail "bounce type/subType; never server text"
        timestamp created_at "deleted after 30 days"
    }

    email_log {
        uuid id PK
        string kind "services/email_log.py EMAIL_KINDS (MEH-3404)"
        string outcome "sent | redirected | failed (CHECK)"
        uuid user_id FK "nullable, SET NULL"
        uuid producer_id "business at send time, no FK"
        string recipient_hash "keyed fingerprint, never the address"
        string recipient_domain
        string resend_email_id "joins email_events for the delivery status"
        string error "exception class of a failed send"
        timestamp resent_at "last «send again»"
        timestamp created_at "deleted after 30 days"
        timestamp updated_at
    }

    oauth_grants {
        uuid id PK
        uuid user_id FK "CASCADE"
        string audience "MEH-2109: owner | customer (CHECK)"
        uuid producer_id FK "CASCADE; NULL for a customer grant (CHECK)"
        string client_id "signed DCR id or CIMD URL"
        string scope "business:read business:write"
        string code_hash UK "sha256, single use, 5 min"
        string access_token_hash UK "sha256, 1 h"
        string refresh_token_hash UK "sha256, 30 days, rotated"
    }

    share_links {
        uuid id PK
        string code_hash UK "sha256 of the 12-char code, never the code (MEH-3896)"
        string scope "draft_preview or producer_claim (CHECK)"
        uuid producer_id FK "CASCADE"
        timestamp expires_at "14 days; deleted 90 days after"
        timestamp created_at
        uuid created_by FK "nullable, SET NULL"
    }

    product_order_items {
        uuid id PK
        uuid order_id FK "CASCADE"
        uuid product_id FK "nullable, SET NULL; the line outlives the product"
        string name "copied at order time"
        int unit_price_agorot "copied at order time"
        boolean price_is_estimate
        string price_unit "unit|kg|100g|bottle|box|pack"
        int qty "1..99"
        boolean contains_alcohol
        uuid variant_id FK "nullable, SET NULL (MEH-3617)"
        string variant_name "copied at order time (MEH-3617)"
        string note "nullable, 140; the buyer's note on this dish (MEH-4073)"
        int unit_materials_agorot "nullable, cost copied at order time (MEH-3962)"
        int unit_labour_agorot "nullable, cost copied at order time (MEH-3962)"
        int discount_agorot "NOT NULL default 0: the «3 ב-100» saving on this line; line total = unit_price_agorot * qty - discount_agorot"
        jsonb options "nullable; picked add-ons copied at order time [{group, name, price_agorot, qty}] (MEH-4572)"
    }

    catalog_connections {
        uuid id PK "MEH-4422, ADR-044"
        uuid producer_id FK "CASCADE"
        string kind "sheet, csv, mypips, shopify, woocommerce"
        string source_key "unique with (producer_id, kind)"
        string status "active, paused, error, revoked"
        boolean is_primary "one live primary per business (partial unique)"
        timestamptz consent_at "the owner's consent"
        uuid consented_by FK "users, SET NULL"
    }

    producer_faqs {
        uuid id PK
        uuid producer_id FK
        string question "1-120 chars"
        text answer "1-500 chars"
        datetime created_at
        datetime updated_at
    }
    producer_unanswered_topics_monthly {
        uuid producer_id PK
        date month PK "first day of the Israel month"
        string topic PK "closed list, never the question"
        int asked
        datetime created_at
        datetime updated_at
    }
    site_unanswered_topics_monthly {
        date month PK "first day of the Israel month"
        string topic PK "closed list, about the site itself (MEH-4821)"
        int asked
        datetime created_at
        datetime updated_at
    }
    social_posts {
        uuid id PK "MEH-3325, MEH-3324"
        uuid producer_id FK "SET NULL (a published post stays findable); one queued row per business"
        string status "queued, published, cancelled, failed, skipped"
        timestamptz scheduled_for "12:00 Israel; one queued or published post per Israel day"
        timestamptz consent_at "copy of the consent the post was made under"
        string published_via "metricool, meta; set with published_at"
        timestamptz approved_at "MEH-3327: Sapir's tap; only an approved post is published by the site"
        string story_image_url "MEH-4467: the story approved with it; NULL = no story"
        timestamptz story_published_at "MEH-4467: when Instagram confirmed the story"
    }

    catalog_sync_runs {
        uuid id PK "MEH-4422"
        uuid connection_id FK "CASCADE"
        string outcome "NULL while running, ok, aborted, error"
        int items_seen "plus created, updated, skipped"
        timestamptz finished_at "NULL while running; one open run per connection"
    }

    product_tags {
        uuid id PK "MEH-4237"
        uuid product_id FK "CASCADE"
        string code "app/diet_tags.py, unique per product"
        string source "owner, team, suggested, unknown"
        uuid confirmed_by FK "users, SET NULL"
        timestamptz confirmed_at "nullable"
    }

    product_variants {
        uuid id PK "MEH-3617"
        uuid product_id FK "CASCADE"
        string name "40, unique per product (case-insensitive, checked in the schema)"
        int price_agorot "nullable = the product's price"
        int cost_agorot "nullable = not filled; what one costs the business, owner-only, CHECK 0..1M (agorot)"
        boolean in_stock "default true"
        int position "order on the page"
        smallint daily_limit "daily stock 27/11: units per pickup day, NULL = no limit, CHECK 1..999"
        string external_id "MEH-4422: id in the source; unique per product"
    }
    product_option_groups {
        uuid id PK "MEH-4572"
        uuid producer_id FK "CASCADE; max 60 per business"
        string name "40"
        smallint min_select "0..20"
        smallint max_select "1..20, repeats counted"
        smallint max_per_option "how many of one option"
        jsonb options "[{id, name, price_agorot, in_stock, is_default, size_prices}]"
        int position
    }
    product_option_links {
        uuid product_id PK "FK CASCADE"
        uuid group_id PK "FK CASCADE"
        int position "order on the dish; max 8 groups per dish"
    }

    product_order_events {
        uuid id PK
        uuid order_id FK "CASCADE"
        string from_status "NULL on the first row"
        string to_status
        string actor "customer|business|admin|system"
        uuid actor_user_id FK "nullable, SET NULL"
        text note
        timestamp created_at
    }

    delivery_areas {
        uuid id PK
        uuid producer_id FK
        string city
        int min_order
        string delivery_day
        string zone_name "nullable — MEH-3484, a name in producers.delivery_zones"
        string delivery_days "nullable varchar[] — MEH-3484; NULL = read delivery_day"
        int free_delivery_above "nullable — MEH-3484, the zone threshold; NULL = the business one"
        int delivery_days_min "nullable — MEH-3511, copied from the zone"
        int delivery_days_max "nullable — MEH-3511, copied from the zone"
        string order_cutoff_day "nullable — MEH-3511, the zone's own cutoff day; NULL = order_window"
        string order_cutoff_time "nullable — MEH-3511, HH:MM, with order_cutoff_day"
    }

    producer_offers {
        uuid id PK
        uuid producer_id FK "CASCADE"
        text offer_type "MEH-1823/1898: CHECK free_delivery_above|gift_above|first_order|pickup_discount|custom"
        int threshold_value "nullable; CHECK > 0 when stated — 'over 0' is unconditional, which NULL already spells"
        text threshold_unit "nullable; CHECK ils|units|liters|kg. Both-or-neither with threshold_value — this is why a litres threshold is expressible at all, producers.free_delivery_above being INTEGER shekels"
        text headline "nullable; app-capped at 60 in chunk 2"
        date starts_at "nullable = active now; CHECK expires_at > starts_at when given"
        date expires_at "NOT NULL — expiry is mandatory; an offer that cannot expire is a permanent discount nobody decided to give"
        boolean is_active "default true; UNIQUE partial index on (producer_id) WHERE is_active = at most one active offer per business. Inactive rows persist as history"
        timestamp created_at
        timestamp updated_at
    }

    producer_name_change_requests {
        uuid id PK
        uuid producer_id FK "CASCADE, indexed"
        string current_name "the name as it stood when filed — stored, not read back at review time, because producers.name can move under the admin between filing and review"
        string requested_name "MEH-1872: the public producers.name does NOT move until the AI (no checked document) or an admin approves. This table is the whole reason a rename is re-moderated rather than a setattr (the hole MEH-1851 closed)"
        text reason "nullable, owner's explanation"
        string status "pending|approved|rejected, indexed; app enforces at most one PENDING per producer"
        text admin_notes "nullable, sanitized"
        timestamp created_at
        timestamp reviewed_at "nullable until decided"
    }

    admin_audit_log {
        uuid id PK
        uuid actor_id "NOT NULL, indexed — deliberately not a FK (MEH-3306)"
        string action "method + route template"
        string target_type "nullable"
        string target_id "nullable"
        jsonb details "nullable — reduced before/after, no PII"
        string ip "nullable — not returned by the list route"
        timestamptz created_at "NOT NULL DEFAULT now(), indexed — append-only"
    }
    admin_passkeys {
        uuid id PK
        uuid user_id FK "users.id ON DELETE CASCADE, indexed (MEH-3305)"
        bytea credential_id "UNIQUE — the authenticator's id"
        bytea public_key "COSE key"
        bigint sign_count "authenticator counter; going backwards = cloned key"
        string aaguid "nullable, authenticator model"
        boolean backup_eligible "synced passkey"
        boolean backup_state
        string transports "nullable"
        string name "nullable, the admin's own label"
        timestamptz created_at
        timestamptz last_used_at "nullable"
    }
    admin_recovery_codes {
        uuid id PK
        uuid user_id FK "users.id ON DELETE CASCADE, indexed (MEH-3305)"
        string code_hash "hash only — the code is shown once and never stored"
        timestamptz used_at "nullable — set = spent"
        timestamptz created_at
    }
    admin_checklist_items {
        uuid id PK
        int position "indexed; written as index*10 by the router, never accepted from the client — a client-supplied position lets two items claim one slot"
        text label "MEH-1399: editable without a deploy. Seeded with the 7 items frontend/lib/admin-review-checklist.js used to hardcode"
        text hint "nullable"
        boolean active "DEFAULT true. Retirement is active=false — there is no delete, see the RESTRICT below"
        timestamp updated_at "DEFAULT now() + model-level onupdate. No created_at: the question anyone asks of a config row is when it last changed"
    }

    producer_review_checks {
        uuid id PK
        uuid producer_id FK "CASCADE, indexed — with the business gone there is nothing left to attest about"
        uuid item_id FK "RESTRICT, indexed IN ITS OWN RIGHT (the composite unique leads with producer_id, so it cannot serve the item_id-only lookup Postgres runs to enforce the RESTRICT)"
        text label_snapshot "what the item SAID when it was ticked. The FK says WHICH item; this says what it said — without it, rewording an item rewrites every historical attestation"
        uuid checked_by FK "nullable, SET NULL. A null actor is a weaker record than a named one and a far better one than none"
        timestamp checked_at "DEFAULT now(). Re-ticking does NOT restamp — the first attestation stands"
    }

    favorites {
        uuid user_id FK "composite PK"
        uuid producer_id FK "composite PK"
        timestamp created_at
    }

    producer_categories {
        uuid producer_id FK "composite PK"
        int category_id FK "composite PK"
        int position "MEH-1297: 0 = primary (first selected)"
    }
```

## 2. Community content — home products, events, experiences

```mermaid
erDiagram
    users ||--o{ home_products : "lists"
    users ||--o{ events : "hosts (producer)"
    users ||--o{ experiences : "hosts (producer)"
    events ||--o{ registrations : "on-site sign-ups (MEH-2763)"
    experiences ||--o{ registrations : "on-site sign-ups (MEH-2763)"
    producers ||--o{ billable_events : "bookings counted (MEH-3179)"
    producers ||--o| business_billing : "billing state (MEH-3180)"
    producers ||--o{ billing_notices : "written notices (MEH-3180)"
    producers ||--o{ billing_tracks : "track chosen (MEH-3180)"
    producers ||--o{ billing_statements : "one a month (MEH-3180)"
    producers ||--o{ billing_state_changes : "state history (MEH-3180)"
    producers ||--o{ billing_receipt_details : "name, email, consent (MEH-3180)"
    producers ||--o{ billing_receipts : "documents issued to it (MEH-3180)"
    producers ||--o{ billing_account_entries : "charges, payments, credits (MEH-3180)"
    producers ||--o{ billing_payment_requests : "bills, one open (MEH-3180)"
    billing_statements ||--o{ billing_payment_requests : "billed by (MEH-3180)"
    billing_payment_requests ||--o{ billing_account_entries : "paid for by (MEH-3180)"
    billing_statements ||--o{ billing_receipts : "paid by (MEH-3180)"
    billing_statements ||--o{ billing_adjustments : "disputes, refunds (MEH-3180)"
    home_products ||--o{ home_product_whatsapp_clicks : "gets clicks"
    home_product_whatsapp_clicks ||--o| home_product_ratings : "optional 1:1"

    home_products {
        uuid id PK
        uuid user_id FK
        string title
        text description
        string phone
        string city
        string neighborhood
        int quantity
        numeric price
        string category
        string moderation_status "APPROVED|FLAGGED|REJECTED"
        text moderation_reason "Claude Opus output"
        text moderation_suggestion
        boolean is_active
        boolean is_hidden
        timestamp created_at
        timestamp updated_at
        date available_until
        timestamp created_at
    }

    home_product_whatsapp_clicks {
        uuid id PK
        uuid user_id FK "viewer"
        uuid home_product_id FK
        timestamp clicked_at
        boolean rating_sent "Twilio follow-up 24h"
        boolean rated
        string rating_token UK
    }

    home_product_ratings {
        uuid id PK
        uuid click_id FK UK "one rating per click"
        uuid user_id FK
        int stars "1-5"
        string comment "max 100 chars"
    }

    events {
        uuid id PK
        uuid producer_id FK
        string title
        text description
        date event_date
        time event_time
        time end_time "MEH-2469, nullable"
        numeric price
        boolean price_on_request "MEH-4423 «מחיר בפנייה»: then price 0 (CHECK)"
        int capacity
        string city
        string status "pending|approved|rejected"
        int participants_count "MEH-4800 signed up off the site, typed by the owner"
        string registration_method "MEH-2763 site_form|whatsapp|phone|external_url, MEH-4080 +none (events only)"
    }

    registrations {
        uuid id PK
        uuid event_id FK "exactly one of event_id / experience_id"
        uuid experience_id FK
        string name
        string phone
        string email
        string cancel_token UK "cancel link credential"
        string status "registered|cancelled|waitlisted|interested (MEH-4019)"
        timestamp interest_notified_at "MEH-4019 the one date-opened email"
        timestamp created_at
        timestamp cancelled_at
        timestamp reminder_sent_at "MEH-3312 day-before reminder, one-way"
        timestamp waitlist_offered_at "MEH-3314 the one offer email"
        int party_size "MEH-3315 1-10, places taken"
        string attendance "MEH-3315 NULL|attended|no_show"
        date session_date "MEH-3440 workshop date, NULL = none"
        time session_time "MEH-3440"
        string buyer_locale "MEH-4467: a language code (en), the site she signed up on; NULL reads as Hebrew"
        string note "MEH-4467: what she wrote to the business (300); only the business reads it"
    }

    business_billing {
        uuid producer_id PK "FK producers, CASCADE"
        string state "launch|notice|active|page_only|unpaid"
        timestamp state_since
        int price_list_version
        boolean subscribed
        timestamp created_at
        timestamp updated_at
    }

    billable_events {
        uuid id PK
        uuid producer_id FK "SET NULL when the business is deleted"
        uuid producer_ref "the same id, kept; not a FK (MEH-3208)"
        string kind "event_registration|experience_registration|group_buy_order|rescue_bag|product_order"
        uuid source_id "not a FK: outlives the booking row"
        timestamp occurred_at
        int quantity
        int base_amount_agorot
        int fee_agorot "computed, not charged"
        int price_list_version
        string status "counted|voided"
        timestamp voided_at
        date item_date "MEH-3180, no writer yet"
        timestamp created_at
    }

    experiences {
        uuid id PK
        uuid user_id FK "host"
        string title
        text description
        string city
        timestamp starts_at
        int duration_minutes
        numeric price
        int capacity
        boolean price_on_request "MEH-4423 «מחיר בפנייה»: then no price (CHECK)"
        int participants_count "host-reported sign-ups (MEH-2663)"
        string registration_method "MEH-2763; legacy rows backfilled whatsapp"
        string registration_url "MEH-2763 external_url only"
        int min_participants "nullable; minimum to run (MEH-2665)"
        date min_notice_for "MEH-4467 the day the business was told is below the minimum"
        text included "MEH-4467: what the price covers; NULL = not said"
        text_array allergens "MEH-4467: codes from app/allergens.py; NULL = not declared"
        jsonb sessions "MEH-3440 recurring dates [{date,time,participants_count}]; NULL = one pool"
        jsonb course_meetings "MEH-3898 course meetings [{date,time}], one sign-up; NULL = not a course"
        boolean by_arrangement "MEH-4019 «בתיאום מראש»: no fixed date, event_date a placeholder"
        string status "pending|changes_requested|approved|rejected"
        boolean is_active "MEH-1419: reversible host cancel; public list filters true"
        text moderation_notes "Claude Haiku pre-check output"
        timestamp created_at
    }
```

## 3. Trust & safety — reviews, reports

```mermaid
erDiagram
    users ||--o{ reports : "files"
    users ||--o{ producer_reviews : "writes"
    producers ||--o{ reports : "reported"
    producers ||--o{ producer_reviews : "reviewed_by"
    producer_reviews ||--o{ review_photos : "has (MEH-3034, max 3)"

    reports {
        uuid id PK
        uuid producer_id FK
        uuid reporter_id FK "nullable — NULL = a visitor with no account (MEH-1266)"
        string reason
        string category "nullable — food_safety | misleading | order | other (MEH-1266)"
        string status "open|resolved|dismissed (MEH-1266)"
        timestamp resolved_at "MEH-1266"
        uuid resolved_by FK "users, ON DELETE SET NULL (MEH-1266)"
        string target_kind "MEH-4182: business | recipe | experience | event | group_buy"
        string target_title "MEH-4182: item title at report time"
        uuid recipe_id FK "MEH-4182: one of four item FKs, ON DELETE SET NULL"
        timestamp created_at
    }

    producer_reviews {
        uuid id PK
        uuid producer_id FK
        uuid user_id FK
        int stars "1-5"
        text comment
        timestamp created_at
        string source "MEH-1428: click | invite_link | order (MEH-4242) — NOT NULL default 'click' (rev 3f9a7c2e5d18, e4b7d2a9c1f3)"
        string ai_moderation_status "MEH-2349: APPROVED | FLAGGED | NULL (no verdict: predates column or fail-open, MEH-2390) — AI verdict on the body at the last write; CHECK ck_producer_reviews_ai_moderation_status (rev c4e81a2f9b6d)"
        string reply_ai_moderation_status "MEH-3259: APPROVED | FLAGGED | NULL — AI verdict on the owner reply; CHECK ck_producer_reviews_reply_ai_moderation_status (rev f2c7a9d4b1e6)"
        timestamp edited_after_hidden_at "MEH-2381: author changed body/stars while hidden; NULL after hide/unhide (rev d7a3f5c1e2b8)"
    }
    review_photos {
        uuid id PK
        uuid review_id FK
        string url
        int position
        boolean is_hidden
        timestamp created_at
        timestamp updated_at
    }
```

> **MEH-773 integrity constraints (migration `382128b23383` + Chunk B ORM):**
> `reports` had `UNIQUE(reporter_id, producer_id)` (`uq_report_reporter_producer`)
> — one report per (reporter, producer). MEH-4182 (migration `e5b7c3d9a1f4`)
> replaced it with one partial unique index per `target_kind`
> (`uq_report_business` and `uq_report_<kind>`), so a reporter can report the
> business and each of its items once. (`referral_clicks` and its
> `uq_referral_one_per_referee` were dropped in MEH-2393, and `producer_followers`
> in MEH-2392 — migration `e5b2d8f4a913`.)
> `users.producer_id` is `ON DELETE SET NULL`. `phone_otp_tokens` and
> **MEH-4159 `kashrut_badge_requests.expires_on` (migration `d8a3f6c2b1e4`):** DATE
> NULL — the printed expiry of an approved certificate badge (organic, olive
> oil). Kashrut rows leave it NULL and keep `producers.kashrut_expires_at`.

> **MEH-4467 `kashrut_badge_requests.supervisor_name` (migration `b7e2c9f4a1d6`):**
> VARCHAR(80) NULL, the name typed for a supervising body off the list (`sup-other`).

> `kashrut_badge_requests` carry `ON DELETE CASCADE` producer FKs with ORM
> `passive_deletes=True`, so deleting a producer cascades children at the DB
> layer instead of the ORM nullifying a NOT-NULL column.

> **MEH-2447 `producers.by_arrangement` (migration `b8ee10dc69a9`):** bool, NOT
> NULL, default false — the owner's «בתיאום מראש» answer. No CHECK: readers AND it
> with `has_physical_location`.

> **MEH-272 producer CHECK constraints (migration `f9a2c7d41b83` + ORM
> `__table_args__`):** `producers` carries two CHECK constraints — a producer
> must be reachable (`producer_location_mode`: `has_physical_location OR
> offers_delivery`) and nationwide-delivery excludes an explicit city list
> (`delivery_nationwide_xor_cities`: `NOT (delivery_nationwide AND
> array_length(delivery_cities, 1) > 0)`). Both already lived on prod/staging
> from the removed `_migrate_columns` (MEH-267) but were absent from the ORM +
> baseline, so fresh DBs lacked them; MEH-272 declares them in the model and
> re-adds them idempotently (`IF NOT EXISTS`). Pydantic `model_validator`
> guards the API layer; these protect direct-SQL paths (seeds, imports, psql).

> **MEH-1255 delivery-exclusion (migration `e7c4b1f95a2d` + ORM
> `__table_args__`):** `producers.delivery_excluded_cities` (`TEXT[] NOT NULL
> DEFAULT '{}'`) lists the cities a nationwide producer does NOT deliver to.
> Third CHECK on `producers` — `delivery_excluded_requires_nationwide`
> (`delivery_nationwide OR delivery_excluded_cities = '{}'::text[]`) — keeps it
> empty unless nationwide (sibling of `delivery_nationwide_xor_cities`; the
> NOT-NULL column lets it use the NULL-free equality form). New column, no new
> table (`EXPECTED_TABLES` unchanged). Public on `ProducerListOut`; the
> `?delivery_city=` consumer filter now returns nationwide producers minus
> their exclusions.

> **MEH-3977 partner stores (migration `b2d4f6a8c0e3`):** `producers.partner_stores`
> (`TEXT[] NOT NULL DEFAULT '{}'`, CHECK `producer_partner_stores_cap` ≤ 10) names
> other stores that sell the business's products. `producer_location_mode` is
> widened to `has_physical_location OR offers_delivery OR cardinality(partner_stores) > 0`,
> so a business sold only through other stores is storable. New column, no new table.

> **MEH-4423 market stand (migration `654539e3d1c9`):** `producers.sells_at_markets`
> (`BOOLEAN NOT NULL DEFAULT false`) — the business sells at a market stand; the
> stands are `producer_locations` rows of kind `market_stand`. `producer_location_mode`
> is widened again to `… OR cardinality(partner_stores) > 0 OR sells_at_markets`, so a
> stand-only business is storable. New column, no new table.

## 4. Analytics + marketing

```mermaid
erDiagram
    producers ||--o{ producer_page_views : "view_logged"
    producers ||--o{ producer_whatsapp_clicks : "click_logged"
    producers ||--o{ producer_analytics_daily : "rolled_up_daily"

    producer_analytics_daily {
        uuid id PK "DEFAULT gen_random_uuid() — MEH-2282"
        uuid producer_id FK "indexed"
        date day "Israel calendar day; UNIQUE (producer_id, day)"
        int views_unique "unique_views_count per day — MEH-2079"
        int views_search_unique "same, referrer=search"
        int whatsapp_clicks "plain count"
    }

    producer_page_views {
        uuid id PK
        uuid producer_id FK "indexed"
        string viewer_ip_hash "SHA-256 + rotating salt, never raw IP"
        string city "nullable, from authed viewer.city"
        string referrer "search|map|category|home|favorites|follow|NULL"
        timestamp created_at "indexed"
    }

    producer_whatsapp_clicks {
        uuid id PK
        uuid producer_id FK "indexed"
        timestamp clicked_at "indexed"
        string city "nullable — MEH-1677; the city a coverage-request click asked about. NULL on an ordinary WhatsApp click, so NULL means 'not a coverage click', never 'lost'"
    }

    newsletter_subscribers {
        uuid id PK
        string email UK
        timestamp created_at
        timestamp consented_at "nullable — MEH-4210; when she clicked confirm. NULL = consent not proven, gets no campaign"
        string consent_version "nullable — MEH-4210; key of the wording she saw (marketing.NEWSLETTER_CONSENT_VERSION)"
        string earlier_consent_version "nullable — MEH-4467; what she agreed to before advertising, with its time; proof only"
    }

    newsletter_past_consents {
        uuid id PK
        string email "indexed; MEH-4467 — someone who left the list. Never read to pick recipients"
        string consent_version
        timestamp given_at
        timestamp ended_at "indexed; deleted 7 years later"
        timestamp created_at
        timestamp updated_at
    }

    holiday_hours_reminders {
        uuid producer_id PK "FK producers, CASCADE — MEH-4568, migration d6b2f8a4c1e7"
        string season "nullable; last season emailed (the claim)"
        timestamp sent_at "nullable"
        timestamp opted_out_at "nullable; «לא לשלוח לי תזכורות לפני חג»"
        timestamp created_at
        timestamp updated_at
    }

    holiday_campaigns {
        uuid id PK
        string holiday_key "MEH-4210"
        string subject "stored without the «פרסומת:» prefix"
        text body
        string cta_path
        timestamp send_at
        string status "draft|approved|sending|sent|cancelled (CHECK)"
        timestamp approved_at "nullable"
        uuid approved_by FK "nullable, SET NULL"
        timestamp sent_at "nullable"
        int recipients_count "nullable"
        timestamp created_at
    }

    agent_usage_daily {
        date day PK "Israel day — refs MEH-2109, 07/12/2026"
        string server PK "MCP server name"
        string kind PK "client|tool"
        string name PK "assistant family (fixed list) or tool name"
        int calls
    }

    contact_messages {
        uuid id PK
        string name
        string email
        text message
        timestamp created_at
        string source "contact, wrong_info, review_report, new_link; NULL before MEH-4467"
        uuid producer_id FK
        timestamp answered_at
    }

    admin_settings {
        string key PK
        text value
        timestamp updated_at
    }

    static_pages {
        string slug PK "about|terms"
        string title
        text body
        timestamp updated_at
    }

    rescue_no_show_tombstones {
        uuid id PK "MEH-3225 — no FK, survives the account"
        string email_hash "HMAC-SHA256 of the email, app secret"
        timestamp pickup_end "purged 30 days after"
        timestamp created_at
    }

    product_order_no_show_tombstones {
        uuid id PK "MEH-4467 — no FK, no order"
        string phone_hash "HMAC-SHA256 of the phone, app secret"
        timestamp closed_at "purged 90 days after"
        timestamp created_at
        timestamp updated_at
    }

    prep_done_marks {
        uuid id PK "MEH-4821"
        uuid producer_id FK "CASCADE"
        date day "UNIQUE (producer_id, day, line_key)"
        string line_key "SHA-256 of the prep line and the reader's scope"
        int qty "how many were ready"
        timestamp created_at
        timestamp updated_at
    }

    retired_slugs {
        string slug PK "MEH-2528 tombstone"
        uuid producer_id FK "SET NULL — owner of a renamed slug"
        string reason "deleted|renamed"
        timestamp retired_at
    }

    saved_items {
        uuid id PK "MEH-2556"
        uuid user_id FK "CASCADE (UNIQUE leads with it)"
        string item_type "recipe|event|experience (CHECK)"
        uuid item_id "no FK — per-type table"
        timestamp created_at
    }

    delivery_waitlist {
        uuid id PK "MEH-2618"
        uuid producer_id FK "CASCADE"
        string city "visitor's own spelling — used in her email"
        string city_key "app.data.cities.city_key — the trigger matches on it"
        string email "trimmed + lower-cased; UNIQUE(producer_id,city_key,email)"
        uuid user_id FK "SET NULL — set when signed in"
        timestamp created_at
        timestamp notified_at "once-only guard; NULL = still waiting"
        bool wants_to_host "MEH-2673 — confirmed by email: share the address with this business as a pickup host"
        timestamp host_confirm_sent_at "MEH-2673 — 24h resend cooldown for the confirmation mail"
        string buyer_locale "MEH-4467: a language code (en), the site she asked on; NULL reads as Hebrew"
    }

    inbound_messages {
        uuid id PK
        string from_phone "indexed (MEH-509 PR2b)"
        text body
        timestamp received_at "indexed"
        string meta_message_id UK "Meta at-least-once idempotency"
        boolean bot_replied "indexed — watchdog gate"
        timestamp bot_replied_at
        string bot_template_sent "audit-trail: NULL = tried + failed"
        boolean human_replied
    }

    alert_log {
        uuid id PK
        uuid user_id FK "CASCADE"
        uuid producer_id FK "CASCADE"
        string channel "push|whatsapp (16)"
        string alert_type "new_event|new_product|delivery_area (32)"
        timestamp sent_at "indexed (user,producer,channel,sent_at)"
        uuid post_id "nullable, no FK: the update it told about (MEH-4467)"
        jsonb push_fallback "nullable: what the browser shows if Meta refuses later (MEH-4467)"
    }

    marketing_whatsapp_days {
        string phone_hash PK "keyed hash"
        date day PK "Israel day: one marketing WhatsApp a day to a phone (MEH-4467)"
        string kind "alert type, or another sender"
    }

    waiting_alerts {
        uuid id PK
        uuid user_id FK "CASCADE; unique with producer_id"
        uuid producer_id FK "CASCADE"
        uuid post_id FK "nullable, CASCADE"
        string alert_type
        jsonb content "AlertContent, waits for a free morning (MEH-4467)"
    }

    producer_locations ||--o{ rescue_offers : "today's and tomorrow's bags (MEH-2644, MEH-3702); rescue_schedule JSONB = the weekly routine the hourly job publishes from (MEH-3703)"
    rescue_offers ||--o{ rescue_orders : "reservations"
    products |o--o{ rescue_offers : "a single item from the product list (MEH-4421), SET NULL"
    rescue_orders ||--o| rescue_reviews : "one review each"
    users ||--o{ rescue_orders : "reserves"
    producers ||--o| rescue_typical_items : "usual contents"
    producers ||--o| producer_order_settings : "ordering on/off + rules (MEH-3218)"
    producers ||--o{ producer_order_windows : "weekly ordering windows (MEH-3262)"
    producers ||--o{ product_orders : "order requests (MEH-3218)"
    producers ||--o{ producer_staff : "order staff, max 5 live (MEH-3526)"
    users |o--o{ producer_staff : "the staff member, once accepted"
    users |o--o{ product_orders : "buyer, when logged in"
    product_orders ||--o{ product_order_items : "lines, name+price copied"
    product_orders ||--o{ product_order_events : "status log"
    product_order_repeats |o--o{ product_orders : "weekly orders made from it (MEH-3933)"
    producers ||--o{ product_order_repeats : "CASCADE"
    producers ||--o{ product_order_slot_alerts : "«לעדכן אותי אם יתפנה», CASCADE (MEH-3216 follow-up)"
    users ||--o{ product_order_slot_alerts : "CASCADE"
    products ||--o{ product_restock_requests : "«לעדכן אותי», CASCADE (MEH-4000 follow-up)"
    users ||--o{ product_restock_requests : "CASCADE"
    producers ||--o{ producer_customer_notes : "CASCADE (MEH-4038)"
    product_orders ||--o{ product_order_payments : "the business's payment log, CASCADE (MEH-3962)"
    producers ||--o| producer_order_feeds : "private calendar link, CASCADE (MEH-3962)"
    producers ||--o{ order_handover_links : "links to one day's list, one live per list, CASCADE (MEH-4232)"
    producers ||--o{ business_push_subscriptions : "new-order Web Push devices, max 20, CASCADE (MEH-4650)"
    product_orders ||--o{ product_order_notifications : "messages owed, once per kind+channel (MEH-3296)"
    producers ||--o{ producer_order_destinations : "extra order destinations (MEH-4424)"
    product_orders ||--o{ product_order_destination_deliveries : "messages owed to a destination, once per kind (MEH-4424)"
    producer_order_destinations ||--o{ product_order_destination_deliveries : "delivers"
    users ||--o{ saved_carts : "signed-in cart, max 30 (Refs MEH-4069)"
    producers ||--o{ saved_carts : "CASCADE"
    users ||--o| cart_reminder_consents : "asked for the cart reminder"
    users ||--o{ cart_reminder_past_consents : "earlier consents behind sent reminders"
    products |o--o{ product_order_items : "SET NULL on delete"
    products ||--o{ product_variants : "sizes or flavours, max 10 (MEH-3617)"
    producers ||--o{ product_option_groups : "add-on groups, shared by dishes (MEH-4572)"
    products ||--o{ product_option_links : "groups a dish uses"
    product_option_groups ||--o{ product_option_links : "dishes that use it"
    products ||--o{ product_tags : "diet tags + who set them (MEH-4237)"
    producers ||--o{ catalog_connections : "catalog sources (MEH-4422)"
    producers ||--o{ producer_faqs : "questions it answers itself, up to 10 (MEH-3506)"
    producers ||--o{ producer_unanswered_topics_monthly : "topics the chat could not answer, counts only (MEH-3506)"
    producers ||--o{ social_posts : "brand posts about the business (MEH-3325)"
    catalog_connections ||--o{ catalog_sync_runs : "run log"
    catalog_connections |o--o{ products : "synced items, SET NULL"
    product_variants |o--o{ product_order_items : "SET NULL on delete; name copied"

    rescue_offers {
        uuid id PK "MEH-2644"
        uuid producer_location_id FK "CASCADE — a place, not a business"
        date date "indexed (location, date)"
        int qty_total "CHECK 1..20"
        int qty_left "CHECK 0..qty_total — the oversell guard"
        int price_agorot "integer agorot, never float"
        int value_min_agorot "nullable"
        int value_max_agorot "nullable"
        timestamp pickup_start
        timestamp pickup_end "CHECK > pickup_start"
        timestamp cancel_until
        string status "active|cancelled (CHECK) — sold out is qty_left=0"
        timestamp created_at
        int qty_donated "MEH-2703 · default 0 · CHECK 0..qty_total · owner-reported «נמסרו בחינם»"
        timestamp codes_sent_at "MEH-2756 · timestamptz NULL · digest sent to the business; NULL = not sent"
        uuid product_id FK "MEH-4421 · NULL · SET NULL · a single item from the product list"
        string item_name "MEH-4421 · NULL = a bag; set = one item"
        string item_description "MEH-4421 · NULL · ≤200"
        string item_image_url "MEH-4421 · NULL"
        string reason "MEH-4421 · NULL|cancelled_order|leftover|made_extra (CHECK)"
    }

    rescue_orders {
        uuid id PK "MEH-2644"
        uuid offer_id FK "CASCADE"
        uuid user_id FK "CASCADE (indexed)"
        int qty "CHECK 1..2 — the pilot's max 2 bags"
        string pickup_code "char(4), CHECK 4 digits, UNIQUE per OFFER"
        string status "reserved|handed|no_show|cancelled (CHECK) — no 'paid'"
        timestamp handed_at
        uuid handed_by FK "SET NULL — keep the record, lose the account"
        timestamp cancelled_at
        timestamp paid_at "MEH-3897 nullable — the business marked the prepay received"
        string prepay_timing "MEH-3897 nullable advance|deposit|counter (CHECK) — the payment terms when reserved"
        timestamp created_at
    }

    rescue_reviews {
        uuid id PK "MEH-2644"
        uuid order_id FK "CASCADE, UNIQUE — one per reservation"
        int rating "CHECK 1..5"
        json contents_tags "JSONB, nullable"
        json highlight_tags "JSONB, nullable"
        string photo_url "nullable (500)"
        text comment "nullable; MEH-4242: only when no business review was written from it"
        string contents_text "nullable (120); MEH-4467: what was in the bag in her words, for the business only"
        boolean owner_sees "MEH-4467: she was told that the business sees the rating; NULL = never shown to it"
        timestamp created_at
    }

    rescue_typical_items {
        uuid id PK "MEH-2644"
        uuid producer_id FK "CASCADE, UNIQUE — one row per business"
        json items "JSONB NOT NULL, default []"
        text allergens "text[] NULL — MEH-2752: NULL = not declared, never []"
        timestamp created_at
        timestamp updated_at
    }

    alembic_lineage {
        string revision PK "MEH-2903 — every revision a booted image applied"
        timestamp recorded_at "NOT NULL, default now()"
    }
```

> **MEH-1338 — `alert_log` frequency cap:** append-only ledger backing the
> `fire_alerts` cap (≤1 message per `(user, producer)` per rolling 24h over every
> type, and ≤1 a week of `new_rescue` and of `new_post`, MEH-4467). Composite index
> `ix_alert_log_cap_lookup(user_id, producer_id, channel, sent_at)` serves the
> EXISTS check. Adds one table → **`EXPECTED_TABLES` 36 → 37** (`pr-checks.yml`).
> Rows older than 30 days are purged daily (MEH-2303).

> **MEH-2644 — rescue bags, chunk 1 (03/11/2026):** four dormant tables plus
> `users.rescue_no_show_count` (int NOT NULL DEFAULT 0). Nothing reads them
> until chunk 2 and nothing renders them until chunk 4; the whole feature is
> behind `RESCUE_BAGS_ENABLED`. **The pilot has no payment** — no
> `amount_agorot`, no `paid_at`, and `paid` is not a status (03/11 ruling);
> buyers pay at the counter. `pickup_code` is unique per OFFER, not globally.
> Adds four tables → **`EXPECTED_TABLES` 43 → 47** (`pr-checks.yml`).
> Migration `a1c9f3e8d204`.

> **MEH-2646 — `users.rescue_block_cleared_at` (04/11/2026):** one nullable
> timestamp, chunk 2. It exists because «two no-shows in 30 days blocks» and
> «an admin endpoint to reset» cannot both be true without a time anchor: the
> lifetime `rescue_no_show_count` carries no window, and a window derived from
> `rescue_orders` alone makes a reset a no-op that looks like it worked. The
> derived window stays the authority and the 422 gate counts only no-shows whose
> `pickup_end` is AFTER this stamp — so one write releases a buyer and the
> no-show rows stay in the history for the chunk-5 metrics. Adds no table →
> `EXPECTED_TABLES` unchanged. Migration `b2e6d4a17c93`.

> **MEH-4802 — joined off the site (24/12/2026):** `group_buys` gains
> `outside_participants` and `outside_units` (int, default 0, CHECK
> `ck_group_buys_outside` ≥ 0): typed by the owner, count toward the caps and
> the minimum, not toward price tiers.
>
> **slk item 2 — group-buy price tiers (08/12/2026):** `group_buys` gains
> `price_tiers` (JSONB array, NULL) and `final_price_per_unit` (NUMERIC(10,2),
> NULL). `EXPECTED_TABLES` unchanged. Migration `46f93af4b4ae`. Stage B
> (MEH-4416): tiers are written on `POST /group-buys` only; the daily
> group-buy job (or marking fulfilled) stamps `final_price_per_unit` once.

> **slk item 2b — big-buyer price (MEH-4439, 08/12/2026):** `group_buys` gains
> `bulk_min_units` (INTEGER, NULL) and `bulk_price_per_unit` (NUMERIC(10,2),
> NULL), CHECK `group_buys_bulk_price_check` (both NULL, or both set, min ≥ 2,
> price > 0 and below `price_per_unit_group`). `EXPECTED_TABLES` unchanged.
> Migration `b3d5f7a9c1e4`.

> **MEH-3735 — group-buy no-show (24/11/2026):** `group_buy_commits` gains
> `pickup_code` (4 digits, UNIQUE per group, backfilled for existing commits),
> `handed_at` and `no_show_at` (CHECK: at most one is set); `users` gains
> `group_buy_block_cleared_at`, the admin release. Two no-shows inside 30 days
> after that stamp block joining new group buys. A count separate from rescue
> bags on purpose. Adds no table → `EXPECTED_TABLES` unchanged. Migration
> `f3a7c91e2b64`.

> **MEH-3897 — payment terms kept on the reservation (27/11/2026):**
> `rescue_orders.prepay_timing` and `group_buy_commits.prepay_timing`
> (varchar(10) NULLable, CHECK advance|deposit|counter). Written when the
> reservation or join is made, from the business's `payment_info`; the refund
> notes read it together with today's link, so a link removed later still
> leaves a note. NULL = a row from before the column (today's settings only).
> Adds no table → `EXPECTED_TABLES` unchanged. Migration `c5e7a9b1d3f4`.
> 24/12/2026: `product_orders.prepay_timing`, the same column, written when the
> business confirms the order. Migration `f3b6d9a2c8e5`.

> **MEH-3179 — `billable_events` (14/11/2026):** the ledger ADR-042's monthly
> billing will count from: one row per booking a business got through the site,
> no personal data, written by `services/billing_ledger.py`. Nothing is charged.
> Adds one table → **`EXPECTED_TABLES` 50 → 51** (`pr-checks.yml`). Migration
> `d5b8f2a6c341`.

> **MEH-3208 — the ledger outlives the business (14/11/2026):** `producer_id`
> ON DELETE CASCADE → SET NULL (nullable) + new `producer_ref` (the same id,
> no FK). Deleting a business no longer deletes its rows. Adds no table →
> `EXPECTED_TABLES` unchanged. Migration `e6c9a3b7d452`.

> **MEH-3180 — `business_billing` (14/11/2026):** billing state per business
> (no row = launch), read only through `services/capabilities.py`. Nothing
> closes while `app.pricing.BILLING_PHASE` is `launch`. Also adds
> `product_order` to the `billable_events.kind` CHECK (MEH-3216). Adds one
> table → **`EXPECTED_TABLES` 51 → 52**, edited once on the merge train together
> with the product-orders tables. Migration `f7d1b4c8e563`.

> **MEH-3180 stage 2 — billing records (23/12/2026):** `billing_notices`,
> `billing_tracks`, `billing_statements`, `billing_adjustments`,
> `billing_state_changes`, and `billable_events.item_date`. They outlive the
> business (SET NULL + `producer_ref`). Nothing writes them yet. Columns:
> docs/DATA.md. Migration `b7e3d9c1a5f2`.
> `billing_receipt_details` (24/12/2026, migration `c4e7a1d9b3f6`): on whose name
> receipts are issued, where they are emailed, and the dated consent.
> `billing_notices.resend_email_id` and `undelivered_at` (29/12/2026, migration
> `b8d4f2a6c1e9`): whether the notice's email arrived.
> `billing_account_entries` and `billing_payment_requests` (29/12/2026, migration
> `c3a9e5d7b2f4`): the running account, and the bills. Then `d6b1f8c4a7e2`:
> `billable_events.refunded_agorot`, `billing_adjustments.refunded_agorot`,
> `producers.owner_joined_on` (the day its first owner took a prepared page).
> `billing_receipts` (25/12/2026, migration `d9f2b6a4c8e1`): each receipt or
> refund document the provider issued. Nothing writes it yet.

> **MEH-2763 — `registrations` + `registration_method` (06/11/2026):** the
> owner picks «איך נרשמים?» per event / experience; `site_form` stores one row
> per visitor (no account; name, phone, email), purged 30 days after the item's
> date by `retention_purge`. Adds one table → **`EXPECTED_TABLES` 48 → 49**
> (`pr-checks.yml`). Migration `e8c4a1f2b7d9`.

## Locked invariants (do not drift)

- **No PostGIS.** Coordinates are plain `FLOAT`. Distance queries use Haversine in raw SQL over `producer_locations.lat/lng` — `backend/app/services/producer_queries.py::haversine_min_km`, the nearest row per business, with NO fallback to the legacy `producers.lat/lng` mirror since MEH-1938 chunk 5a. Reverting this breaks Railway deploy.
- **IPs are always hashed.** `producer_page_views.viewer_ip_hash` is SHA-256 of `ip + settings.secret_key[:32]` — never raw IP, per Privacy Law amendment 13 (2025) and `docs/SECURITY.md` §8a.
- **Cached rating aggregates.** `producers.avg_rating` + `producers.reviews_count` are cached from `producer_reviews` to avoid a JOIN on every producer detail request. Update them transactionally when writing/deleting a review. MEH-3258: they also exclude conflict-of-interest reviews, so they are recomputed when an author starts or stops owning a business (claim, registration upgrade, admin delete) and when a business's categories change or it is approved — `services/review_conflicts.py`.
- **Experience vs Event moderation are different flows.** Events: direct admin approval. Experiences: Claude Haiku pre-check → admin queue → approval. Don't conflate them (see `docs/MODERATION.md`).

> **One-time secrets stored as hashes (03/12/2026, migration `f2a8c4e6b9d1`):**
> `users.reset_token` and `users.email_verify_token` hold sha256 of the token
> (same columns, hashed in place), and so does `users.pending_email_token`
> (30/12/2026: the link that moves an account to `users.pending_email`). `phone_otp_tokens` and `user_phone_otp_tokens`
> gain `code_hash` (HMAC of phone:code); their `code` is NULL and waits for its
> drop; `phone_otp_tokens` gains `attempts`. One module:
> `backend/app/services/one_time_secret.py`.
