# מהמקור — DB schema (generated)

> **Generated from the SQLAlchemy models — do not edit by hand.** Source:
> `backend/app/models/` via `Base.metadata`; privacy column from
> `docs/privacy/columns.tsv`. Regenerate:
> `UPDATE_DB_SCHEMA_DOC=1 pytest tests/test_db_schema_doc.py` (MEH-3929).
> `tests/test_db_schema_doc.py` fails when this file and the models differ.
> Limit: a Python-side default or on-update is shown by its function name
> (`<lambda>()` for an inline lambda) — read the model for what it computes.
>
> This is the one home for "what columns, types and constraints exist". The
> relationship picture is `.ai/diagrams/db-schema.md` and the prose (why a
> column exists, which PR) is `docs/DATA.md` «DB Schema»; where either
> disagrees with this file, this file is right.

<!-- BEGIN GENERATED: tests/test_db_schema_doc.py -->

| table | FKs out |
|---|---|
| `admin_audit_log` | — |
| `admin_checklist_items` | — |
| `admin_passkeys` | users |
| `admin_recovery_codes` | users |
| `admin_settings` | — |
| `agent_usage_daily` | — |
| `ai_visibility_runs` | producers |
| `alembic_lineage` | — |
| `alert_log` | producers, users |
| `billable_events` | producers |
| `billing_account_entries` | billing_payment_requests, producers |
| `billing_adjustments` | billable_events, billing_statements, producers |
| `billing_last_letters` | billing_statements |
| `billing_notices` | producers |
| `billing_payment_requests` | billing_statements, producers |
| `billing_receipt_details` | producers, users |
| `billing_receipts` | billing_statements, producers |
| `billing_state_changes` | producers |
| `billing_statements` | producers |
| `billing_tracks` | producers, users |
| `business_billing` | producers |
| `business_push_subscriptions` | producers, users |
| `cart_reminder_consents` | users |
| `cart_reminder_past_consents` | users |
| `catalog_connections` | producers, users |
| `catalog_sync_runs` | catalog_connections |
| `categories` | — |
| `category_requests` | producers |
| `cities` | — |
| `contact_messages` | producers |
| `delivery_areas` | producers |
| `delivery_waitlist` | producers, users |
| `email_events` | users |
| `email_log` | users |
| `email_outbox` | — |
| `ended_sessions` | — |
| `events` | producers |
| `experiences` | users |
| `favorite_alerts` | producers, users |
| `favorite_share_links` | users |
| `favorites` | producers, users |
| `group_buy_commits` | group_buys, users |
| `group_buy_waitlist` | group_buys, users |
| `group_buys` | producer_locations, producers |
| `holiday_campaigns` | users |
| `holiday_hours_reminders` | producers |
| `home_product_ratings` | home_product_whatsapp_clicks, home_products, users |
| `home_product_whatsapp_clicks` | home_products, users |
| `home_products` | users |
| `inbound_messages` | — |
| `kashrut_badge_requests` | producers, users |
| `marketing_whatsapp_days` | — |
| `newsletter_past_consents` | — |
| `newsletter_subscribers` | — |
| `oauth_grants` | producers, users |
| `order_handover_links` | producers |
| `outbound_messages` | — |
| `outreach_leads` | — |
| `phone_otp_tokens` | producers |
| `prep_done_marks` | producers |
| `producer_agent_daily` | producers |
| `producer_analytics_daily` | producers |
| `producer_categories` | categories, producers |
| `producer_contact_clicks` | producers, users |
| `producer_customer_notes` | producers |
| `producer_faqs` | producers |
| `producer_item_clicks_daily` | producers |
| `producer_locations` | producers |
| `producer_name_change_requests` | producers |
| `producer_offers` | producers |
| `producer_order_destinations` | producer_locations, producer_staff, producers |
| `producer_order_feeds` | producers |
| `producer_order_settings` | producers |
| `producer_order_windows` | producer_locations, producers |
| `producer_page_views` | producers |
| `producer_posts` | producers |
| `producer_recipe_products` | producer_recipes, products |
| `producer_recipes` | producers |
| `producer_review_checks` | admin_checklist_items, producers, users |
| `producer_reviews` | producers, users |
| `producer_search_terms_monthly` | producers |
| `producer_staff` | producer_locations, producers, users |
| `producer_unanswered_topics_monthly` | producers |
| `producer_whatsapp_clicks` | producers, users |
| `producers` | products, users |
| `product_option_groups` | producers |
| `product_option_links` | product_option_groups, products |
| `product_order_destination_deliveries` | producer_order_destinations, product_orders |
| `product_order_events` | product_orders, users |
| `product_order_items` | product_orders, product_variants, products |
| `product_order_no_show_tombstones` | — |
| `product_order_notifications` | product_orders |
| `product_order_payments` | product_orders, users |
| `product_order_phone_codes` | — |
| `product_order_repeats` | producer_locations, producers, users |
| `product_order_slot_alerts` | producers, users |
| `product_orders` | producer_locations, producers, product_order_repeats, users |
| `product_restock_requests` | products, users |
| `product_tags` | products, users |
| `product_variants` | products |
| `products` | catalog_connections, producers |
| `registrations` | events, experiences |
| `reports` | events, experiences, group_buys, producer_recipes, producers, users |
| `rescue_no_show_tombstones` | — |
| `rescue_offers` | producer_locations, products |
| `rescue_orders` | rescue_offers, users |
| `rescue_reviews` | rescue_orders |
| `rescue_typical_items` | producers |
| `retired_slugs` | producers |
| `review_photos` | producer_reviews |
| `saved_carts` | producers, users |
| `saved_items` | users |
| `search_queries` | — |
| `share_links` | producers, users |
| `site_unanswered_topics_monthly` | — |
| `social_posts` | producers |
| `static_pages` | — |
| `user_phone_otp_tokens` | users |
| `users` | producers |
| `waiting_alerts` | producer_posts, producers, users |

### `admin_audit_log`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | identity |
| `actor_id` | `UUID` | NOT NULL |  |  | identity |
| `action` | `VARCHAR(160)` | NOT NULL |  |  | identity |
| `target_type` | `VARCHAR(40)` | yes |  |  | identity |
| `target_id` | `VARCHAR(64)` | yes |  |  | identity |
| `details` | `JSONB` | yes |  |  | identity |
| `ip` | `VARCHAR(64)` | yes |  |  | technical |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()` |  | identity |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | identity |

**Indexes**

- `ix_admin_audit_log_actor_id` (actor_id)
- `ix_admin_audit_log_created_at` (created_at)

### `admin_checklist_items`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | not-personal |
| `position` | `INTEGER` | NOT NULL |  |  | not-personal |
| `label` | `TEXT` | NOT NULL |  |  | not-personal |
| `hint` | `TEXT` | yes |  |  | not-personal |
| `active` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>on update: `now()` |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | not-personal |

**Indexes**

- `ix_admin_checklist_items_position` (position)

### `admin_passkeys`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | technical |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | technical |
| `credential_id` | `BYTEA` | NOT NULL |  | UNIQUE | technical |
| `public_key` | `BYTEA` | NOT NULL |  |  | technical |
| `sign_count` | `BIGINT` | NOT NULL | server: `0`<br>app: `0` |  | technical |
| `aaguid` | `VARCHAR(36)` | yes |  |  | technical |
| `backup_eligible` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | technical |
| `backup_state` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | technical |
| `transports` | `VARCHAR(120)` | yes |  |  | technical |
| `name` | `VARCHAR(60)` | yes |  |  | technical |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()` |  | technical |
| `last_used_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | technical |

**UNIQUE**

- `uq_admin_passkeys_credential_id`: (credential_id)

**Indexes**

- `ix_admin_passkeys_user_id` (user_id)

### `admin_recovery_codes`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | technical |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | technical |
| `code_hash` | `VARCHAR(128)` | NOT NULL |  |  | technical |
| `used_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()` |  | technical |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | technical |

**Indexes**

- `ix_admin_recovery_codes_user_id` (user_id)

### `admin_settings`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `key` | `VARCHAR(100)` | NOT NULL |  | PK | not-personal |
| `value` | `TEXT` | yes |  |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | not-personal |

### `agent_usage_daily`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `day` | `DATE` | NOT NULL |  | PK | not-personal |
| `server` | `VARCHAR(40)` | NOT NULL |  | PK | not-personal |
| `kind` | `VARCHAR(10)` | NOT NULL |  | PK | not-personal |
| `name` | `VARCHAR(60)` | NOT NULL |  | PK | not-personal |
| `calls` | `INTEGER` | NOT NULL | server: `0` |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |

### `ai_visibility_runs`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `status` | `VARCHAR(20)` | NOT NULL | app: `'running'` |  | business |
| `questions` | `JSONB` | NOT NULL | app: `list()` |  | business |
| `results` | `JSONB` | NOT NULL | app: `list()` |  | business |
| `summary` | `JSONB` | yes |  |  | business |
| `gemini_calls` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `claude_calls` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `error` | `VARCHAR(300)` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITHOUT TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITHOUT TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | business |
| `finished_at` | `TIMESTAMP WITHOUT TIME ZONE` | yes |  |  | business |

**Indexes**

- `ix_ai_visibility_runs_created_at` (created_at)
- `ix_ai_visibility_runs_producer_id` (producer_id)

### `alembic_lineage`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `revision` | `VARCHAR(64)` | NOT NULL |  | PK | not-personal |
| `recorded_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()` |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |

### `alert_log`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | technical |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | technical |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | technical |
| `channel` | `VARCHAR(16)` | NOT NULL |  |  | technical |
| `alert_type` | `VARCHAR(32)` | NOT NULL |  |  | technical |
| `sent_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | technical |
| `post_id` | `UUID` | yes |  |  | technical |
| `push_fallback` | `JSONB` | yes |  |  | technical |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | technical |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | technical |

**Indexes**

- `ix_alert_log_cap_lookup` (user_id, producer_id, channel, sent_at)
- `ix_alert_log_producer_id` (producer_id)

### `billable_events`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | business |
| `producer_ref` | `UUID` | NOT NULL | app: `<lambda>()` |  | business |
| `kind` | `VARCHAR(30)` | NOT NULL |  |  | business |
| `source_id` | `UUID` | NOT NULL |  |  | business |
| `occurred_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `<lambda>()` |  | business |
| `quantity` | `INTEGER` | NOT NULL | app: `1` |  | business |
| `base_amount_agorot` | `BIGINT` | NOT NULL | app: `0` |  | business |
| `fee_agorot` | `BIGINT` | NOT NULL | app: `0` |  | business |
| `price_list_version` | `INTEGER` | NOT NULL |  |  | business |
| `status` | `VARCHAR(10)` | NOT NULL | app: `'counted'` |  | business |
| `voided_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `refunded_agorot` | `BIGINT` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `item_date` | `DATE` | yes |  |  | business |
| `held_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `<lambda>()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_billable_events_amounts`: `base_amount_agorot >= 0 AND fee_agorot >= 0`
- `ck_billable_events_kind`: `kind IN ('event_registration','experience_registration','group_buy_order','rescue_bag','product_order')`
- `ck_billable_events_quantity`: `quantity >= 1`
- `ck_billable_events_refunded`: `refunded_agorot BETWEEN 0 AND base_amount_agorot`
- `ck_billable_events_status`: `status IN ('counted','voided')`

**UNIQUE**

- `uq_billable_events_kind_source`: (kind, source_id)

**Indexes**

- `ix_billable_events_producer_occurred` (producer_id, occurred_at)

### `billing_account_entries`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | business |
| `producer_ref` | `UUID` | NOT NULL | app: `<lambda>()` |  | business |
| `kind` | `VARCHAR(10)` | NOT NULL |  |  | business |
| `source` | `VARCHAR(120)` | NOT NULL |  |  | business |
| `amount_agorot` | `BIGINT` | NOT NULL |  |  | business |
| `happened_on` | `DATE` | NOT NULL |  |  | business |
| `request_id` | `UUID` | yes |  | FK → `billing_payment_requests.id` ON DELETE RESTRICT | business |
| `way` | `VARCHAR(20)` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_billing_account_entries_amount`: `CASE WHEN kind IN ('charge','reversal') THEN amount_agorot > 0 ELSE amount_agorot < 0 END`
- `ck_billing_account_entries_kind`: `kind IN ('charge','payment','credit','reversal')`
- `ck_billing_account_entries_way`: `(kind = 'payment') = (way IS NOT NULL)`

**UNIQUE**

- `uq_billing_account_entries_source`: (kind, source)

**Indexes**

- `ix_billing_account_entries_producer_id` (producer_id)
- `ix_billing_account_entries_ref` (producer_ref)
- `ix_billing_account_entries_request_id` (request_id)

### `billing_adjustments`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | business |
| `producer_ref` | `UUID` | NOT NULL | app: `<lambda>()` |  | business |
| `statement_id` | `UUID` | NOT NULL |  | FK → `billing_statements.id` ON DELETE RESTRICT | business |
| `kind` | `VARCHAR(10)` | NOT NULL |  |  | business |
| `status` | `VARCHAR(10)` | NOT NULL | server: `open`<br>app: `'open'` |  | business |
| `billable_event_id` | `UUID` | yes |  | FK → `billable_events.id` ON DELETE RESTRICT | business |
| `refunded_agorot` | `BIGINT` | yes |  |  | business |
| `amount_agorot` | `BIGINT` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `reason` | `TEXT` | NOT NULL |  |  | messages |
| `answer` | `TEXT` | yes |  |  | messages |
| `answered_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_billing_adjustments_answered`: `(status = 'open') = (answered_at IS NULL)`
- `ck_billing_adjustments_dispute`: `(kind = 'manual' OR amount_agorot <= 0) AND (kind <> 'dispute' OR billable_event_id IS NOT NULL)`
- `ck_billing_adjustments_kind`: `kind IN ('dispute','objection','refund','manual')`
- `ck_billing_adjustments_refunded`: `refunded_agorot IS NULL OR (refunded_agorot > 0 AND kind = 'dispute')`
- `ck_billing_adjustments_status`: `status IN ('open','accepted','rejected')`
- `ck_billing_adjustments_text`: `char_length(reason) BETWEEN 1 AND 1000 AND (answer IS NULL OR char_length(answer) BETWEEN 1 AND 1000)`

**Indexes**

- `ix_billing_adjustments_event` (billable_event_id)
- `ix_billing_adjustments_producer_id` (producer_id)
- `ix_billing_adjustments_statement_id` (statement_id)
- `uq_billing_adjustments_event_kind_live` UNIQUE (billable_event_id, kind) WHERE `status <> 'rejected'`

### `billing_last_letters`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `statement_id` | `UUID` | NOT NULL |  | PK<br>FK → `billing_statements.id` ON DELETE CASCADE | business |
| `email` | `VARCHAR(255)` | NOT NULL |  |  | identity |
| `business` | `VARCHAR(255)` | NOT NULL |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

### `billing_notices`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | business |
| `producer_ref` | `UUID` | NOT NULL | app: `<lambda>()` |  | business |
| `kind` | `VARCHAR(20)` | NOT NULL |  |  | business |
| `about` | `VARCHAR(20)` | NOT NULL | server: ``<br>app: `''` |  | business |
| `sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `ends_on` | `DATE` | yes |  |  | business |
| `price_list_version` | `INTEGER` | NOT NULL |  |  | business |
| `resend_email_id` | `VARCHAR(64)` | yes |  |  | business |
| `undelivered_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `bounces` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_billing_notices_kind`: `kind IN ('start','joiner_end','price_change','unpaid')`
- `ck_billing_notices_sent`: `(sent_at IS NULL) = (ends_on IS NULL)`

**UNIQUE**

- `uq_billing_notices_once`: (producer_id, kind, about)

**Indexes**

- `ix_billing_notices_producer_id` (producer_id)

### `billing_payment_requests`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | business |
| `producer_ref` | `UUID` | NOT NULL | app: `<lambda>()` |  | business |
| `statement_id` | `UUID` | NOT NULL |  | FK → `billing_statements.id` ON DELETE RESTRICT | business |
| `status` | `VARCHAR(10)` | NOT NULL | server: `open`<br>app: `'open'` |  | business |
| `amount_agorot` | `BIGINT` | NOT NULL |  |  | business |
| `charged_through_agorot` | `BIGINT` | NOT NULL |  |  | business |
| `sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `due_on` | `DATE` | yes |  |  | business |
| `reminded_on` | `DATE` | yes |  |  | business |
| `resend_email_id` | `VARCHAR(64)` | yes |  |  | business |
| `reminder_email_id` | `VARCHAR(64)` | yes |  |  | business |
| `undelivered_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `bounces` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `provider` | `VARCHAR(20)` | yes |  |  | business |
| `provider_ref` | `VARCHAR(120)` | yes |  |  | business |
| `pay_url` | `VARCHAR(500)` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_billing_payment_requests_amounts`: `amount_agorot > 0 AND charged_through_agorot >= amount_agorot`
- `ck_billing_payment_requests_days`: `(sent_at IS NULL) = (due_on IS NULL) AND (reminded_on IS NULL OR reminded_on > due_on)`
- `ck_billing_payment_requests_status`: `status IN ('open','paid','cancelled')`

**Indexes**

- `ix_billing_payment_requests_producer_id` (producer_id)
- `ix_billing_payment_requests_statement_id` (statement_id)
- `uq_billing_payment_requests_one_open` UNIQUE (producer_ref) WHERE `status = 'open'`

### `billing_receipt_details`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | business |
| `producer_ref` | `UUID` | NOT NULL | app: `<lambda>()` |  | business |
| `payer_name` | `VARCHAR(200)` | NOT NULL |  |  | identity |
| `email` | `VARCHAR(255)` | NOT NULL |  |  | identity |
| `consent_version` | `VARCHAR(20)` | NOT NULL |  |  | business |
| `consented_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | business |
| `consented_by_user_id` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | identity |
| `replaced_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_billing_receipt_details_dates`: `replaced_at IS NULL OR replaced_at >= consented_at`

**Indexes**

- `ix_billing_receipt_details_consented_by_user_id` (consented_by_user_id)
- `ix_billing_receipt_details_producer_id` (producer_id)
- `ix_billing_receipt_details_producer_ref` (producer_ref)
- `uq_billing_receipt_details_one_open` UNIQUE (producer_id) WHERE `replaced_at IS NULL`

### `billing_receipts`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | business |
| `producer_ref` | `UUID` | NOT NULL | app: `<lambda>()` |  | business |
| `statement_id` | `UUID` | yes |  | FK → `billing_statements.id` ON DELETE RESTRICT | business |
| `kind` | `VARCHAR(10)` | NOT NULL |  |  | business |
| `number` | `VARCHAR(40)` | NOT NULL |  |  | business |
| `issued_on` | `DATE` | NOT NULL |  |  | business |
| `amount_agorot` | `BIGINT` | NOT NULL |  |  | business |
| `provider` | `VARCHAR(30)` | NOT NULL |  |  | business |
| `provider_document_id` | `VARCHAR(100)` | NOT NULL |  |  | business |
| `document_url` | `VARCHAR(1000)` | NOT NULL |  |  | identity |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_billing_receipts_amount`: `amount_agorot > 0`
- `ck_billing_receipts_kind`: `kind IN ('receipt','refund')`
- `ck_billing_receipts_url`: `document_url LIKE 'https://%'`

**UNIQUE**

- `uq_billing_receipts_document`: (provider, provider_document_id)

**Indexes**

- `ix_billing_receipts_producer_id` (producer_id)
- `ix_billing_receipts_ref_issued` (producer_ref, issued_on)
- `ix_billing_receipts_statement_id` (statement_id)

### `billing_state_changes`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | business |
| `producer_ref` | `UUID` | NOT NULL | app: `<lambda>()` |  | business |
| `from_state` | `VARCHAR(12)` | NOT NULL |  |  | business |
| `to_state` | `VARCHAR(12)` | NOT NULL |  |  | business |
| `reason` | `VARCHAR(40)` | NOT NULL |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_billing_state_changes_states`: `from_state IN ('launch','notice','active','page_only','unpaid') AND to_state IN ('launch','notice','active','page_only','unpaid') AND from_state <> to_state`

**Indexes**

- `ix_billing_state_changes_producer_id` (producer_id)
- `ix_billing_state_changes_ref_created` (producer_ref, created_at)

### `billing_statements`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | business |
| `producer_ref` | `UUID` | NOT NULL | app: `<lambda>()` |  | business |
| `month` | `DATE` | NOT NULL |  |  | business |
| `status` | `VARCHAR(12)` | NOT NULL | server: `draft`<br>app: `'draft'` |  | business |
| `price_list_version` | `INTEGER` | NOT NULL |  |  | business |
| `bookings` | `INTEGER` | NOT NULL |  |  | business |
| `value_agorot` | `BIGINT` | NOT NULL |  |  | business |
| `threshold_agorot` | `BIGINT` | NOT NULL |  |  | business |
| `commission_agorot` | `BIGINT` | NOT NULL |  |  | business |
| `subscription_fee_agorot` | `BIGINT` | NOT NULL |  |  | business |
| `adjustment_agorot` | `BIGINT` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `total_agorot` | `BIGINT` | NOT NULL |  |  | business |
| `uses_joiner_month` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `dispute_until` | `DATE` | yes |  |  | business |
| `resend_email_id` | `VARCHAR(64)` | yes |  |  | business |
| `undelivered_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `bounces` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_billing_statements_amounts`: `bookings >= 0 AND value_agorot >= 0 AND threshold_agorot >= 0 AND commission_agorot >= 0 AND subscription_fee_agorot >= 0 AND total_agorot >= 0 AND (status <> 'nothing_due' OR total_agorot = 0)`
- `ck_billing_statements_first_day`: `EXTRACT(DAY FROM month) = 1`
- `ck_billing_statements_sent`: `(sent_at IS NULL) = (dispute_until IS NULL) AND (sent_at IS NOT NULL OR status IN ('draft','nothing_due'))`
- `ck_billing_statements_status`: `status IN ('draft','sent','due','paid','unpaid','nothing_due')`
- `ck_billing_statements_total`: `total_agorot = commission_agorot + subscription_fee_agorot + adjustment_agorot`

**UNIQUE**

- `uq_billing_statements_month`: (producer_id, month)

**Indexes**

- `ix_billing_statements_producer_id` (producer_id)

### `billing_tracks`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | business |
| `producer_ref` | `UUID` | NOT NULL | app: `<lambda>()` |  | business |
| `track` | `VARCHAR(12)` | NOT NULL |  |  | business |
| `starts_on` | `DATE` | NOT NULL |  |  | business |
| `ends_before` | `DATE` | yes |  |  | business |
| `price_list_version` | `INTEGER` | NOT NULL |  |  | business |
| `chosen_by` | `VARCHAR(12)` | NOT NULL |  |  | business |
| `chosen_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `chosen_by_user_id` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | identity |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_billing_tracks_chosen_by`: `chosen_by IN ('owner','admin','notice_ended')`
- `ck_billing_tracks_dates`: `ends_before IS NULL OR ends_before >= starts_on`
- `ck_billing_tracks_track`: `track IN ('monthly','yearly','commission','page_only')`

**Indexes**

- `ix_billing_tracks_chosen_by_user_id` (chosen_by_user_id)
- `ix_billing_tracks_producer_id` (producer_id)
- `ix_billing_tracks_ref_starts` (producer_ref, starts_on)
- `uq_billing_tracks_one_open` UNIQUE (producer_id) WHERE `ends_before IS NULL`

### `business_billing`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `producer_id` | `UUID` | NOT NULL |  | PK<br>FK → `producers.id` ON DELETE CASCADE | business |
| `state` | `VARCHAR(12)` | NOT NULL |  |  | business |
| `state_since` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `<lambda>()` |  | business |
| `price_list_version` | `INTEGER` | yes |  |  | business |
| `subscribed` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `<lambda>()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `<lambda>()`<br>on update: `<lambda>()` |  | business |

**CHECK**

- `ck_business_billing_state`: `state IN ('launch','notice','active','page_only','unpaid')`

### `business_push_subscriptions`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | technical |
| `endpoint` | `TEXT` | NOT NULL |  | UNIQUE | technical |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | technical |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | technical |
| `subscription` | `JSONB` | NOT NULL |  |  | technical |
| `created_at` | `TIMESTAMP WITHOUT TIME ZONE` | NOT NULL | app: `utc_now()` |  | technical |
| `updated_at` | `TIMESTAMP WITHOUT TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | technical |

**UNIQUE**

- `uq_business_push_subscriptions_endpoint`: (endpoint)

**Indexes**

- `ix_business_push_subscriptions_producer_id` (producer_id)
- `ix_business_push_subscriptions_user_id` (user_id)

### `cart_reminder_consents`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `user_id` | `UUID` | NOT NULL |  | PK<br>FK → `users.id` ON DELETE CASCADE | identity |
| `consent_version` | `VARCHAR(40)` | NOT NULL |  |  | identity |
| `created_at` | `TIMESTAMP WITHOUT TIME ZONE` | NOT NULL | app: `utc_now()` |  | identity |
| `updated_at` | `TIMESTAMP WITHOUT TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | identity |
| `last_reminded_at` | `TIMESTAMP WITHOUT TIME ZONE` | yes |  |  | identity |
| `withdrawn_at` | `TIMESTAMP WITHOUT TIME ZONE` | yes |  |  | identity |

### `cart_reminder_past_consents`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | identity |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | identity |
| `consent_version` | `VARCHAR(40)` | NOT NULL |  |  | identity |
| `given_at` | `TIMESTAMP WITHOUT TIME ZONE` | NOT NULL |  |  | identity |
| `ended_at` | `TIMESTAMP WITHOUT TIME ZONE` | NOT NULL |  |  | identity |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | identity |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | identity |

**Indexes**

- `ix_cart_reminder_past_consents_user_id` (user_id)

### `catalog_connections`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `kind` | `VARCHAR(20)` | NOT NULL |  |  | business |
| `source_url` | `TEXT` | NOT NULL |  |  | business |
| `source_key` | `VARCHAR(300)` | NOT NULL |  |  | business |
| `status` | `VARCHAR(20)` | NOT NULL | server: `'active'` |  | business |
| `is_primary` | `BOOLEAN` | NOT NULL | server: `false` |  | business |
| `consent_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | business |
| `consented_by` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | identity |
| `last_run_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `last_ok_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `failure_count` | `INTEGER` | NOT NULL | server: `0` |  | business |
| `last_error` | `TEXT` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>on update: `now()` |  | business |

**CHECK**

- `ck_catalog_connections_failures`: `failure_count >= 0`
- `ck_catalog_connections_kind`: `kind IN ('sheet', 'csv', 'mypips', 'shopify', 'woocommerce')`
- `ck_catalog_connections_status`: `status IN ('active', 'paused', 'error', 'revoked')`

**UNIQUE**

- `uq_catalog_connections_source`: (producer_id, kind, source_key)

**Indexes**

- `ix_catalog_connections_consented_by` (consented_by)
- `uq_catalog_connections_primary` UNIQUE (producer_id) WHERE `is_primary AND status <> 'revoked'`

### `catalog_sync_runs`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | not-personal |
| `connection_id` | `UUID` | NOT NULL |  | FK → `catalog_connections.id` ON DELETE CASCADE | not-personal |
| `started_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()` |  | not-personal |
| `finished_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | not-personal |
| `outcome` | `VARCHAR(20)` | yes |  |  | not-personal |
| `items_seen` | `INTEGER` | NOT NULL | server: `0` |  | not-personal |
| `items_created` | `INTEGER` | NOT NULL | server: `0` |  | not-personal |
| `items_updated` | `INTEGER` | NOT NULL | server: `0` |  | not-personal |
| `items_skipped` | `INTEGER` | NOT NULL | server: `0` |  | not-personal |
| `truncated` | `BOOLEAN` | NOT NULL | server: `false` |  | not-personal |
| `snapshot_hash` | `VARCHAR(64)` | yes |  |  | not-personal |
| `error` | `TEXT` | yes |  |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |

**CHECK**

- `ck_catalog_sync_runs_counts`: `items_seen >= 0 AND items_created >= 0 AND items_updated >= 0 AND items_skipped >= 0`
- `ck_catalog_sync_runs_outcome`: `outcome IS NULL OR outcome IN ('ok', 'aborted', 'error')`

**Indexes**

- `ix_catalog_sync_runs_connection_started` (connection_id, started_at)
- `uq_catalog_sync_runs_one_open` UNIQUE (connection_id) WHERE `finished_at IS NULL`

### `categories`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `INTEGER` | NOT NULL |  | PK | not-personal |
| `name` | `VARCHAR(100)` | NOT NULL |  | UNIQUE | not-personal |
| `slug` | `VARCHAR(50)` | NOT NULL | app: `_column_default()` | UNIQUE | not-personal |
| `emoji` | `VARCHAR(10)` | yes |  |  | not-personal |
| `is_system` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | not-personal |
| `requires_license` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |

**UNIQUE**

- `uq_categories_name`: (name)
- `uq_categories_slug`: (slug)

**Indexes**

- `ix_categories_name_trgm` USING `gin` OPS `{'name': 'gin_trgm_ops'}` (name)

### `category_requests`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `requested_name` | `VARCHAR(100)` | NOT NULL |  |  | business |
| `examples` | `TEXT` | yes |  |  | business |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | business |
| `status` | `VARCHAR(20)` | NOT NULL | app: `'pending'` |  | business |
| `admin_notes` | `TEXT` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `reviewed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**Indexes**

- `ix_category_requests_producer_id` (producer_id)
- `ix_category_requests_status` (status)

### `cities`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `INTEGER` | NOT NULL |  | PK | not-personal |
| `name_he` | `VARCHAR(100)` | NOT NULL |  | UNIQUE | not-personal |
| `lat` | `FLOAT` | yes |  |  | not-personal |
| `lng` | `FLOAT` | yes |  |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |

**UNIQUE**

- `uq_cities_name_he`: (name_he)

### `contact_messages`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | ugc |
| `name` | `VARCHAR(200)` | NOT NULL |  |  | ugc |
| `email` | `VARCHAR(200)` | NOT NULL |  |  | ugc |
| `message` | `TEXT` | NOT NULL |  |  | ugc |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | ugc |
| `source` | `VARCHAR(20)` | yes |  |  | not-personal |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | ugc |
| `answered_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | ugc |

**CHECK**

- `ck_contact_messages_message_len`: `char_length(message) <= 5100`
- `ck_contact_messages_source`: `source IN ('contact', 'wrong_info', 'review_report', 'new_link')`

**Indexes**

- `ix_contact_messages_producer_id` (producer_id)

### `delivery_areas`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `city` | `VARCHAR(100)` | NOT NULL |  |  | business |
| `min_order` | `INTEGER` | yes |  |  | business |
| `delivery_day` | `VARCHAR(50)` | yes |  |  | business |
| `delivery_fee` | `INTEGER` | yes |  |  | business |
| `zone_name` | `VARCHAR(40)` | yes |  |  | business |
| `delivery_days` | `VARCHAR(10)[]` | yes |  |  | business |
| `free_delivery_above` | `INTEGER` | yes |  |  | business |
| `delivery_days_min` | `SMALLINT` | yes |  |  | business |
| `delivery_days_max` | `SMALLINT` | yes |  |  | business |
| `order_cutoff_day` | `VARCHAR(10)` | yes |  |  | business |
| `order_cutoff_time` | `VARCHAR(5)` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_delivery_areas_amounts`: `min_order >= 0 AND delivery_fee >= 0 AND free_delivery_above >= 0 AND delivery_days_min >= 0 AND delivery_days_max >= 0`

**Indexes**

- `ix_delivery_areas_producer_id` (producer_id)

### `delivery_waitlist`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | identity |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | identity |
| `city` | `VARCHAR(60)` | NOT NULL |  |  | identity |
| `city_key` | `VARCHAR(60)` | NOT NULL |  |  | identity |
| `email` | `VARCHAR(200)` | NOT NULL |  |  | identity |
| `user_id` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | identity |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | identity |
| `notified_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | identity |
| `wants_to_host` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | identity |
| `host_confirm_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | identity |
| `host_confirmed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | identity |
| `buyer_locale` | `VARCHAR(2)` | yes |  |  | identity |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | identity |

**CHECK**

- `delivery_waitlist_buyer_locale_check`: `buyer_locale ~ '^[a-z]{2}$'`

**UNIQUE**

- `uq_delivery_waitlist_city_email`: (producer_id, city_key, email)

**Indexes**

- `ix_delivery_waitlist_email_host_sent` (email, host_confirm_sent_at)
- `ix_delivery_waitlist_producer_city` (producer_id, city_key)
- `ix_delivery_waitlist_user_id` (user_id)

### `email_events`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | messages |
| `svix_id` | `VARCHAR(64)` | NOT NULL |  | UNIQUE | messages |
| `event_type` | `VARCHAR(40)` | NOT NULL |  |  | messages |
| `kind` | `VARCHAR(40)` | NOT NULL | app: `'other'` |  | messages |
| `user_id` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | messages |
| `recipient_domain` | `VARCHAR(255)` | yes |  |  | messages |
| `resend_email_id` | `VARCHAR(64)` | yes |  |  | messages |
| `detail` | `VARCHAR(80)` | yes |  |  | messages |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | messages |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | messages |

**UNIQUE**

- `uq_email_events_svix_id`: (svix_id)

**Indexes**

- `ix_email_events_created_at` (created_at)
- `ix_email_events_kind_created_at` (kind, created_at)
- `ix_email_events_user_id` (user_id)

### `email_log`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | messages |
| `kind` | `VARCHAR(40)` | NOT NULL |  |  | messages |
| `outcome` | `VARCHAR(12)` | NOT NULL |  |  | messages |
| `user_id` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | messages |
| `producer_id` | `UUID` | yes |  |  | messages |
| `recipient_hash` | `VARCHAR(64)` | NOT NULL |  |  | messages |
| `recipient_domain` | `VARCHAR(255)` | yes |  |  | messages |
| `resend_email_id` | `VARCHAR(64)` | yes |  |  | messages |
| `error` | `VARCHAR(80)` | yes |  |  | messages |
| `resent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | messages |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | messages |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | messages |

**CHECK**

- `ck_email_log_outcome`: `outcome IN ('sent', 'redirected', 'failed')`

**Indexes**

- `ix_email_log_created_at_id` (created_at, id)
- `ix_email_log_recipient_hash` (recipient_hash)
- `ix_email_log_user_id` (user_id)

### `email_outbox`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | messages |
| `kind` | `VARCHAR(40)` | NOT NULL |  |  | messages |
| `to_email` | `VARCHAR(320)` | yes |  |  | messages |
| `subject` | `TEXT` | yes |  |  | messages |
| `body` | `TEXT` | yes |  |  | messages |
| `html` | `TEXT` | yes |  |  | messages |
| `reply_to` | `VARCHAR(320)` | yes |  |  | messages |
| `about` | `VARCHAR(60)` | yes |  |  | messages |
| `outcome` | `VARCHAR(10)` | NOT NULL | server: `'pending'`<br>app: `'pending'` |  | messages |
| `send_after` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | messages |
| `attempts` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | messages |
| `last_error` | `VARCHAR(20)` | yes |  |  | messages |
| `sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | messages |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | messages |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | messages |

**CHECK**

- `email_outbox_outcome_check`: `outcome IN ('pending', 'sent', 'failed', 'skipped')`

**Indexes**

- `ix_email_outbox_created_at` (created_at)
- `ix_email_outbox_due` (send_after) WHERE `outcome = 'pending'`

### `ended_sessions`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL |  | PK | technical |
| `expires_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | technical |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | technical |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | technical |

**Indexes**

- `ix_ended_sessions_expires_at` (expires_at)

### `events`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `title` | `VARCHAR(300)` | NOT NULL |  |  | business |
| `description` | `TEXT` | yes |  |  | business |
| `event_date` | `DATE` | NOT NULL |  |  | business |
| `event_time` | `TIME WITHOUT TIME ZONE` | yes |  |  | business |
| `end_time` | `TIME WITHOUT TIME ZONE` | yes |  |  | business |
| `location` | `VARCHAR(300)` | yes |  |  | business |
| `city` | `VARCHAR(100)` | yes |  |  | business |
| `lat` | `FLOAT` | yes |  |  | business |
| `lng` | `FLOAT` | yes |  |  | business |
| `image_url` | `TEXT` | yes |  |  | business |
| `category` | `VARCHAR(30)` | NOT NULL |  |  | business |
| `price` | `INTEGER` | yes | app: `0` |  | business |
| `price_on_request` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `max_participants` | `INTEGER` | yes |  |  | business |
| `participants_count` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `registration_url` | `VARCHAR(500)` | yes |  |  | business |
| `registration_method` | `VARCHAR(20)` | NOT NULL | server: `'site_form'`<br>app: `'site_form'` |  | business |
| `is_active` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_events_amounts`: `price >= 0 AND max_participants >= 0`
- `ck_events_participants_count`: `participants_count >= 0`
- `events_price_on_request_check`: `NOT price_on_request OR COALESCE(price, 0) = 0`

**Indexes**

- `ix_events_producer_id` (producer_id)

### `experiences`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `title` | `VARCHAR(300)` | NOT NULL |  |  | business |
| `description` | `TEXT` | NOT NULL |  |  | business |
| `image_url` | `TEXT` | yes |  |  | business |
| `category` | `VARCHAR(50)` | yes |  |  | business |
| `host_user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | business |
| `event_date` | `DATE` | NOT NULL |  |  | business |
| `event_time` | `TIME WITHOUT TIME ZONE` | yes |  |  | business |
| `duration_minutes` | `INTEGER` | yes |  |  | business |
| `is_recurring` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `recurring_schedule` | `TEXT` | yes |  |  | business |
| `by_arrangement` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `sessions` | `JSONB` | yes |  |  | business |
| `course_meetings` | `JSONB` | yes |  |  | business |
| `location_type` | `VARCHAR(20)` | yes | app: `'home'` |  | business |
| `city` | `VARCHAR(100)` | yes |  |  | business |
| `address` | `TEXT` | yes |  |  | business |
| `lat` | `FLOAT` | yes |  |  | business |
| `lng` | `FLOAT` | yes |  |  | business |
| `max_participants` | `INTEGER` | yes |  |  | business |
| `min_participants` | `INTEGER` | yes |  |  | business |
| `min_notice_for` | `DATE` | yes |  |  | business |
| `participants_count` | `INTEGER` | yes | app: `0` |  | business |
| `price_per_person` | `NUMERIC(10, 2)` | yes |  |  | business |
| `price_on_request` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `requirements` | `TEXT` | yes |  |  | business |
| `included` | `TEXT` | yes |  |  | business |
| `allergens` | `TEXT[]` | yes |  |  | business |
| `registration_method` | `VARCHAR(20)` | NOT NULL | server: `'site_form'`<br>app: `'site_form'` |  | business |
| `registration_url` | `VARCHAR(500)` | yes |  |  | business |
| `status` | `VARCHAR(30)` | yes | app: `'pending'` |  | business |
| `moderation_status` | `VARCHAR(20)` | yes |  |  | business |
| `moderation_reason` | `TEXT` | yes |  |  | business |
| `moderation_suggestion` | `TEXT` | yes |  |  | business |
| `admin_feedback` | `TEXT` | yes |  |  | business |
| `rejection_reason` | `TEXT` | yes |  |  | business |
| `is_active` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_experiences_amounts`: `price_per_person >= 0 AND duration_minutes >= 0 AND min_participants >= 0 AND max_participants >= 0 AND participants_count >= 0`
- `experiences_price_on_request_check`: `NOT price_on_request OR COALESCE(price_per_person, 0) = 0`

**Indexes**

- `ix_experiences_host_user_id` (host_user_id)

### `favorite_alerts`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | cookies |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | cookies |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | cookies |
| `notify_new_product` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | cookies |
| `notify_new_event` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | cookies |
| `notify_delivery_area` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | cookies |
| `notify_new_recipe` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | cookies |
| `notify_new_group_buy` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | cookies |
| `notify_new_rescue` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | cookies |
| `notify_new_post` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | cookies |
| `push_subscription` | `JSON` | yes |  |  | technical |
| `whatsapp_opt_in` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | cookies |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | cookies |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()`<br>on update: `utc_now()` |  | cookies |

**UNIQUE**

- `uq_favorite_alert_per_producer`: (user_id, producer_id)

**Indexes**

- `ix_favorite_alerts_producer_id` (producer_id)

### `favorite_share_links`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `user_id` | `UUID` | NOT NULL |  | PK<br>FK → `users.id` ON DELETE CASCADE | favorites_share |
| `token` | `VARCHAR(32)` | NOT NULL |  | UNIQUE | favorites_share |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | favorites_share |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | favorites_share |

**UNIQUE**

- `uq_favorite_share_links_token`: (token)

### `favorites`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `user_id` | `UUID` | NOT NULL |  | PK<br>FK → `users.id` ON DELETE CASCADE | cookies |
| `producer_id` | `UUID` | NOT NULL |  | PK<br>FK → `producers.id` ON DELETE CASCADE | cookies |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | cookies |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | cookies |

**Indexes**

- `ix_favorites_producer_id` (producer_id)

### `group_buy_commits`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `group_buy_id` | `UUID` | NOT NULL |  | FK → `group_buys.id` ON DELETE CASCADE | orders |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | orders |
| `quantity` | `INTEGER` | NOT NULL | app: `1` |  | orders |
| `phone` | `VARCHAR(30)` | yes |  |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | orders |
| `pickup_code` | `VARCHAR(4)` | yes |  |  | orders |
| `handed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `no_show_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `prepay_timing` | `VARCHAR(10)` | yes |  |  | orders |
| `note` | `VARCHAR(300)` | yes |  |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | orders |

**CHECK**

- `ck_group_buy_commits_amounts`: `quantity >= 1`
- `group_buy_commits_one_outcome_check`: `handed_at IS NULL OR no_show_at IS NULL`
- `group_buy_commits_pickup_code_check`: `pickup_code IS NULL OR pickup_code ~ '^[0-9]{4}$'`
- `group_buy_commits_prepay_timing_check`: `prepay_timing IS NULL OR prepay_timing IN ('advance', 'deposit', 'counter')`

**UNIQUE**

- `uq_group_buy_commits_code`: (group_buy_id, pickup_code)
- `uq_group_buy_user`: (group_buy_id, user_id)

**Indexes**

- `ix_group_buy_commits_group_buy_id` (group_buy_id)
- `ix_group_buy_commits_user_id` (user_id)

### `group_buy_waitlist`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `group_buy_id` | `UUID` | NOT NULL |  | FK → `group_buys.id` ON DELETE CASCADE | orders |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | orders |
| `quantity` | `INTEGER` | NOT NULL | app: `1` |  | orders |
| `offered_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | orders |

**CHECK**

- `ck_group_buy_waitlist_amounts`: `quantity >= 1`

**UNIQUE**

- `uq_group_buy_waitlist_user`: (group_buy_id, user_id)

**Indexes**

- `ix_group_buy_waitlist_group_buy_id` (group_buy_id)
- `ix_group_buy_waitlist_user_id` (user_id)

### `group_buys`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `title` | `VARCHAR(200)` | NOT NULL |  |  | business |
| `description` | `TEXT` | yes |  |  | business |
| `product_name` | `VARCHAR(200)` | NOT NULL |  |  | business |
| `unit` | `VARCHAR(50)` | yes |  |  | business |
| `price_per_unit_regular` | `NUMERIC(10, 2)` | NOT NULL |  |  | business |
| `price_per_unit_group` | `NUMERIC(10, 2)` | NOT NULL |  |  | business |
| `min_participants` | `INTEGER` | NOT NULL |  |  | business |
| `max_participants` | `INTEGER` | yes |  |  | business |
| `max_units` | `INTEGER` | yes |  |  | business |
| `outside_participants` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `outside_units` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `joins_closed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `pickup_starts_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `pickup_ends_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `allergens` | `TEXT[]` | yes |  |  | business |
| `pickup_location_id` | `UUID` | yes |  | FK → `producer_locations.id` ON DELETE SET NULL | business |
| `pickup_reminder_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `deadline` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | business |
| `city` | `VARCHAR(100)` | yes |  |  | business |
| `fulfillment_note` | `TEXT` | yes |  |  | business |
| `pickup_note` | `TEXT` | yes |  |  | business |
| `delivery_note` | `TEXT` | yes |  |  | business |
| `status` | `VARCHAR(20)` | NOT NULL | app: `'open'` |  | business |
| `funded_notified_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `below_goal_notified_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `refunded_notified_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `price_tiers` | `JSONB` | yes |  |  | business |
| `final_price_per_unit` | `NUMERIC(10, 2)` | yes |  |  | business |
| `bulk_min_units` | `INTEGER` | yes |  |  | business |
| `bulk_price_per_unit` | `NUMERIC(10, 2)` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_group_buys_amounts`: `price_per_unit_regular >= 0 AND price_per_unit_group >= 0 AND min_participants >= 0 AND max_participants >= 0 AND max_units >= 0`
- `ck_group_buys_outside`: `outside_participants >= 0 AND outside_units >= 0`
- `group_buys_bulk_price_check`: `(bulk_min_units IS NULL AND bulk_price_per_unit IS NULL) OR (bulk_min_units IS NOT NULL AND bulk_price_per_unit IS NOT NULL AND bulk_min_units >= 2 AND bulk_price_per_unit > 0 AND bulk_price_per_unit < price_per_unit_group)`
- `group_buys_final_price_check`: `final_price_per_unit IS NULL OR final_price_per_unit > 0`
- `group_buys_price_tiers_check`: `price_tiers IS NULL OR jsonb_typeof(price_tiers) = 'array'`

**Indexes**

- `ix_group_buys_pickup_location_id` (pickup_location_id)
- `ix_group_buys_producer_id` (producer_id)

### `holiday_campaigns`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | not-personal |
| `holiday_key` | `VARCHAR(30)` | NOT NULL |  |  | not-personal |
| `subject` | `VARCHAR(120)` | NOT NULL |  |  | not-personal |
| `body` | `TEXT` | NOT NULL |  |  | not-personal |
| `cta_path` | `VARCHAR(200)` | NOT NULL |  |  | not-personal |
| `send_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | not-personal |
| `status` | `VARCHAR(12)` | NOT NULL | server: `draft`<br>app: `'draft'` |  | not-personal |
| `approved_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | not-personal |
| `approved_by` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | not-personal |
| `sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | not-personal |
| `recipients_count` | `INTEGER` | yes |  |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |

**CHECK**

- `ck_holiday_campaigns_status`: `status IN ('draft', 'approved', 'sending', 'sent', 'cancelled')`

**Indexes**

- `ix_holiday_campaigns_approved_by` (approved_by)

### `holiday_hours_reminders`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `producer_id` | `UUID` | NOT NULL |  | PK<br>FK → `producers.id` ON DELETE CASCADE | business |
| `season` | `VARCHAR(20)` | yes |  |  | business |
| `sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `opted_out_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | business |

### `home_product_ratings`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | ugc |
| `click_id` | `UUID` | NOT NULL |  | FK → `home_product_whatsapp_clicks.id` ON DELETE CASCADE<br>UNIQUE | ugc |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | ugc |
| `home_product_id` | `UUID` | NOT NULL |  | FK → `home_products.id` ON DELETE CASCADE | ugc |
| `stars` | `INTEGER` | NOT NULL |  |  | ugc |
| `comment` | `VARCHAR(100)` | yes |  |  | ugc |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | ugc |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | ugc |

**CHECK**

- `ck_home_product_ratings_amounts`: `stars BETWEEN 1 AND 5`

**UNIQUE**

- `uq_one_rating_per_click`: (click_id)

**Indexes**

- `ix_home_product_ratings_home_product_id` (home_product_id)
- `ix_home_product_ratings_user_id` (user_id)

### `home_product_whatsapp_clicks`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | cookies |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | cookies |
| `home_product_id` | `UUID` | NOT NULL |  | FK → `home_products.id` ON DELETE CASCADE | cookies |
| `clicked_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | cookies |
| `rating_sent` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | cookies |
| `rated` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | cookies |
| `rating_token` | `VARCHAR(100)` | yes |  | UNIQUE | cookies |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | cookies |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | cookies |

**UNIQUE**

- `uq_home_product_whatsapp_clicks_rating_token`: (rating_token)

**Indexes**

- `ix_home_product_whatsapp_clicks_home_product_id` (home_product_id)
- `ix_home_product_whatsapp_clicks_user_id` (user_id)

### `home_products`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | ugc |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | identity |
| `title` | `VARCHAR(200)` | NOT NULL |  |  | ugc |
| `description` | `TEXT` | yes |  |  | ugc |
| `photo` | `TEXT` | yes |  |  | ugc |
| `quantity` | `VARCHAR(100)` | yes |  |  | ugc |
| `price` | `NUMERIC(10, 2)` | yes |  |  | ugc |
| `neighborhood` | `VARCHAR(100)` | yes |  |  | identity |
| `city` | `VARCHAR(100)` | yes |  |  | identity |
| `street` | `VARCHAR(200)` | yes |  |  | identity |
| `zip_code` | `VARCHAR(20)` | yes |  |  | identity |
| `phone` | `VARCHAR(20)` | yes |  |  | identity |
| `available_until` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | ugc |
| `is_active` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | ugc |
| `is_hidden` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | ugc |
| `category` | `VARCHAR(50)` | yes |  |  | ugc |
| `prep_date` | `DATE` | yes |  |  | ugc |
| `expiry_date` | `DATE` | yes |  |  | ugc |
| `storage_type` | `VARCHAR(30)` | yes |  |  | ugc |
| `allergens` | `TEXT` | yes |  |  | ugc |
| `kosher` | `VARCHAR(30)` | yes |  |  | ugc |
| `is_organic` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | ugc |
| `unit` | `VARCHAR(30)` | yes |  |  | ugc |
| `delivery_method` | `VARCHAR(30)` | yes |  |  | ugc |
| `location_notes` | `TEXT` | yes |  |  | identity |
| `images` | `TEXT[]` | yes | app: `[]` |  | ugc |
| `moderation_status` | `VARCHAR(20)` | yes | app: `'APPROVED'` |  | ugc |
| `moderation_reason` | `TEXT` | yes |  |  | ugc |
| `moderation_suggestion` | `TEXT` | yes |  |  | ugc |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | ugc |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | ugc |

**CHECK**

- `ck_home_products_amounts`: `price >= 0`

**Indexes**

- `ix_home_products_user_id` (user_id)

### `inbound_messages`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | messages |
| `from_phone` | `VARCHAR(20)` | NOT NULL |  |  | messages |
| `body` | `TEXT` | NOT NULL |  |  | messages |
| `received_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | messages |
| `meta_message_id` | `VARCHAR(100)` | yes |  | UNIQUE | messages |
| `bot_replied` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | messages |
| `bot_replied_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | messages |
| `bot_template_sent` | `VARCHAR(50)` | yes |  |  | messages |
| `human_replied` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | messages |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | messages |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | messages |

**UNIQUE**

- `uq_inbound_messages_meta_message_id`: (meta_message_id)

**Indexes**

- `ix_inbound_messages_bot_replied` (bot_replied)
- `ix_inbound_messages_from_phone` (from_phone)
- `ix_inbound_messages_received_at` (received_at)

### `kashrut_badge_requests`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `badge_code` | `VARCHAR(50)` | NOT NULL |  |  | business |
| `cert_url` | `TEXT` | yes |  |  | business |
| `status` | `VARCHAR(20)` | NOT NULL | app: `'pending'` |  | business |
| `reviewed_by` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | business |
| `notes` | `TEXT` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `expires_on` | `DATE` | yes |  |  | business |
| `supervisor_name` | `VARCHAR(80)` | yes |  |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**Indexes**

- `ix_kashrut_badge_requests_producer_id` (producer_id)
- `ix_kashrut_badge_requests_reviewed_by` (reviewed_by)

### `marketing_whatsapp_days`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `phone_hash` | `CHAR(64)` | NOT NULL |  | PK | messages |
| `day` | `DATE` | NOT NULL |  | PK | messages |
| `kind` | `VARCHAR(40)` | NOT NULL |  |  | messages |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | messages |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | messages |

### `newsletter_past_consents`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | identity |
| `email` | `VARCHAR(200)` | NOT NULL |  |  | identity |
| `consent_version` | `VARCHAR(40)` | NOT NULL |  |  | identity |
| `given_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | identity |
| `ended_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | identity |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | identity |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | identity |

**Indexes**

- `ix_newsletter_past_consents_email` (email)
- `ix_newsletter_past_consents_ended_at` (ended_at)

### `newsletter_subscribers`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | identity |
| `email` | `VARCHAR(200)` | NOT NULL |  | UNIQUE | identity |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | identity |
| `consented_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | identity |
| `consent_version` | `VARCHAR(40)` | yes |  |  | identity |
| `earlier_consented_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | identity |
| `earlier_consent_version` | `VARCHAR(40)` | yes |  |  | identity |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | identity |

**UNIQUE**

- `uq_newsletter_subscribers_email`: (email)

### `oauth_grants`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | technical |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | technical |
| `audience` | `VARCHAR(10)` | NOT NULL | server: `'owner'`<br>app: `'owner'` |  | not-personal |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE CASCADE | technical |
| `client_id` | `VARCHAR(1024)` | NOT NULL |  |  | technical |
| `client_name` | `VARCHAR(200)` | NOT NULL |  |  | technical |
| `scope` | `VARCHAR(200)` | NOT NULL |  |  | technical |
| `customer_details_since` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `token_version` | `INTEGER` | NOT NULL | app: `0` |  | technical |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | technical |
| `last_used_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `code_hash` | `VARCHAR(64)` | yes |  | UNIQUE | technical |
| `code_expires_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `code_used_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `code_challenge` | `VARCHAR(128)` | yes |  |  | technical |
| `redirect_uri` | `VARCHAR(512)` | NOT NULL |  |  | technical |
| `access_token_hash` | `VARCHAR(64)` | yes |  | UNIQUE | technical |
| `access_expires_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `refresh_token_hash` | `VARCHAR(64)` | yes |  | UNIQUE | technical |
| `refresh_expires_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `previous_refresh_hash` | `VARCHAR(64)` | yes |  |  | technical |
| `refreshed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | technical |

**CHECK**

- `oauth_grants_audience_check`: `audience IN ('owner', 'customer', 'admin')`
- `oauth_grants_audience_producer_check`: `(audience = 'owner') = (producer_id IS NOT NULL)`
- `oauth_grants_customer_details_owner_check`: `customer_details_since IS NULL OR audience = 'owner'`

**UNIQUE**

- `uq_oauth_grants_access_token_hash`: (access_token_hash)
- `uq_oauth_grants_code_hash`: (code_hash)
- `uq_oauth_grants_refresh_token_hash`: (refresh_token_hash)

**Indexes**

- `ix_oauth_grants_previous_refresh_hash` (previous_refresh_hash)
- `ix_oauth_grants_producer_id` (producer_id)
- `ix_oauth_grants_user_id` (user_id)
- `ix_oauth_grants_user_id_audience` (user_id, audience)

### `order_handover_links`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | not-personal |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `day` | `DATE` | NOT NULL |  |  | business |
| `fulfilment` | `VARCHAR(10)` | NOT NULL |  |  | business |
| `place_label` | `VARCHAR(255)` | NOT NULL |  |  | business |
| `token_hash` | `CHAR(64)` | NOT NULL |  | UNIQUE | not-personal |
| `expires_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `order_handover_links_fulfilment_check`: `fulfilment IN ('pickup', 'delivery')`

**UNIQUE**

- `uq_order_handover_links_list`: (producer_id, day, fulfilment, place_label)
- `uq_order_handover_links_token_hash`: (token_hash)

**Indexes**

- `ix_order_handover_links_expires_at` (expires_at)

### `outbound_messages`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | messages |
| `to_phone` | `VARCHAR(20)` | NOT NULL |  |  | messages |
| `kind` | `VARCHAR(64)` | NOT NULL |  |  | messages |
| `meta_message_id` | `VARCHAR(100)` | yes |  | UNIQUE | messages |
| `status` | `VARCHAR(20)` | NOT NULL | server: `'accepted'`<br>app: `'accepted'` |  | messages |
| `error_code` | `INTEGER` | yes |  |  | messages |
| `error_message` | `TEXT` | yes |  |  | messages |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | messages |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | messages |
| `alert_log_id` | `UUID` | yes |  |  | messages |

**UNIQUE**

- `uq_outbound_messages_meta_message_id`: (meta_message_id)

**Indexes**

- `ix_outbound_messages_status` (status)
- `ix_outbound_messages_to_phone` (to_phone)

### `outreach_leads`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | outreach |
| `name` | `VARCHAR(200)` | NOT NULL |  |  | outreach |
| `phone` | `VARCHAR(20)` | yes |  |  | outreach |
| `instagram` | `VARCHAR(100)` | yes |  |  | outreach |
| `website` | `VARCHAR(200)` | yes |  |  | outreach |
| `city` | `VARCHAR(100)` | yes |  |  | outreach |
| `category` | `VARCHAR(100)` | yes |  |  | outreach |
| `notes` | `TEXT` | yes |  |  | outreach |
| `source` | `VARCHAR(50)` | yes | app: `'manual'` |  | outreach |
| `status` | `VARCHAR(20)` | yes | app: `'new'` |  | outreach |
| `prefill_token` | `VARCHAR(64)` | yes |  | UNIQUE | outreach |
| `prefill_token_expires_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | outreach |
| `suggested_by_name` | `VARCHAR(100)` | yes |  |  | identity |
| `suggested_by_email` | `VARCHAR(254)` | yes |  |  | identity |
| `suggester_wants_update` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | outreach |
| `suggestion_reason` | `TEXT` | yes |  |  | identity |
| `suggester_thanked_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | outreach |
| `status_changed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | outreach |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | outreach |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()`<br>on update: `utc_now()` |  | outreach |

**Indexes**

- `ix_outreach_leads_prefill_token` UNIQUE (prefill_token)

### `phone_otp_tokens`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | technical |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | technical |
| `phone` | `VARCHAR(30)` | NOT NULL |  |  | technical |
| `code` | `VARCHAR(6)` | yes |  |  | technical |
| `code_hash` | `VARCHAR(64)` | yes |  |  | technical |
| `attempts` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | technical |
| `expires_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | technical |
| `used` | `BOOLEAN` | NOT NULL | app: `False` |  | technical |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | technical |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | technical |

**Indexes**

- `ix_phone_otp_tokens_producer_id` (producer_id)

### `prep_done_marks`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | not-personal |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | not-personal |
| `day` | `DATE` | NOT NULL |  |  | not-personal |
| `line_key` | `CHAR(64)` | NOT NULL |  |  | not-personal |
| `qty` | `INTEGER` | NOT NULL |  |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |

**CHECK**

- `ck_prep_done_marks_qty`: `qty >= 1`

**UNIQUE**

- `uq_prep_done_marks_line`: (producer_id, day, line_key)

### `producer_agent_daily`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `producer_id` | `UUID` | NOT NULL |  | PK<br>FK → `producers.id` ON DELETE CASCADE | not-personal |
| `day` | `DATE` | NOT NULL |  | PK | not-personal |
| `kind` | `VARCHAR(10)` | NOT NULL |  | PK | not-personal |
| `family` | `VARCHAR(20)` | NOT NULL |  | PK | not-personal |
| `calls` | `INTEGER` | NOT NULL | server: `0` |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |

### `producer_analytics_daily`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | server: `gen_random_uuid()`<br>app: `uuid4()` | PK | not-personal |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | not-personal |
| `day` | `DATE` | NOT NULL |  |  | not-personal |
| `views_unique` | `INTEGER` | NOT NULL | server: `0` |  | not-personal |
| `views_search_unique` | `INTEGER` | NOT NULL | server: `0` |  | not-personal |
| `whatsapp_clicks` | `INTEGER` | NOT NULL | server: `0` |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |

**UNIQUE**

- `uq_producer_analytics_daily_producer_day`: (producer_id, day)

**Indexes**

- `ix_producer_analytics_daily_day` (day)
- `ix_producer_analytics_daily_producer_id` (producer_id)

### `producer_categories`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `producer_id` | `UUID` | NOT NULL |  | PK<br>FK → `producers.id` ON DELETE CASCADE | business |
| `category_id` | `INTEGER` | NOT NULL |  | PK<br>FK → `categories.id` ON DELETE CASCADE | business |
| `position` | `INTEGER` | NOT NULL | server: `'0'` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**Indexes**

- `ix_producer_categories_category_id` (category_id)

### `producer_contact_clicks`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | cookies |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | cookies |
| `user_id` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | cookies |
| `method` | `VARCHAR(20)` | NOT NULL |  |  | cookies |
| `ip_hash` | `VARCHAR(64)` | yes |  |  | technical |
| `clicked_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | cookies |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | cookies |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | cookies |

**Indexes**

- `ix_contact_clicks_producer_at` (producer_id, clicked_at)
- `ix_producer_contact_clicks_clicked_at` (clicked_at)
- `ix_producer_contact_clicks_producer_id` (producer_id)
- `ix_producer_contact_clicks_user_id` (user_id)

### `producer_customer_notes`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | orders |
| `phone` | `VARCHAR(20)` | NOT NULL |  |  | orders |
| `note` | `VARCHAR(500)` | NOT NULL |  |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | orders |

**UNIQUE**

- `uq_producer_customer_notes_producer_phone`: (producer_id, phone)

### `producer_faqs`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `question` | `TEXT` | NOT NULL |  |  | business |
| `answer` | `TEXT` | NOT NULL |  |  | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |

**CHECK**

- `producer_faqs_answer_length_check`: `char_length(answer) BETWEEN 1 AND 500`
- `producer_faqs_question_length_check`: `char_length(question) BETWEEN 1 AND 120`

**Indexes**

- `ix_producer_faqs_producer_id` (producer_id)

### `producer_item_clicks_daily`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `producer_id` | `UUID` | NOT NULL |  | PK<br>FK → `producers.id` ON DELETE CASCADE | cookies |
| `day` | `DATE` | NOT NULL |  | PK | cookies |
| `kind` | `VARCHAR(8)` | NOT NULL |  | PK | cookies |
| `item` | `VARCHAR(36)` | NOT NULL |  | PK | cookies |
| `clicks` | `INTEGER` | NOT NULL | server: `0` |  | cookies |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | cookies |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | cookies |

### `producer_locations`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `kind` | `VARCHAR(20)` | NOT NULL |  |  | business |
| `label` | `VARCHAR(200)` | yes |  |  | business |
| `city` | `VARCHAR(100)` | yes |  |  | business |
| `address` | `VARCHAR(255)` | yes |  |  | business |
| `lat` | `FLOAT` | yes |  |  | business |
| `lng` | `FLOAT` | yes |  |  | business |
| `opening_hours` | `VARCHAR` | yes |  |  | business |
| `pickup_days` | `VARCHAR(10)[]` | yes |  |  | business |
| `order_cutoff_day` | `VARCHAR(10)` | yes |  |  | business |
| `order_cutoff_time` | `VARCHAR(5)` | yes |  |  | business |
| `phone` | `VARCHAR(20)` | yes |  |  | business |
| `pickup_note` | `TEXT` | yes |  |  | business |
| `private_pickup_address` | `TEXT` | yes |  |  | business |
| `place_features` | `VARCHAR(30)[]` | yes |  |  | business |
| `rescue_schedule` | `JSONB` | yes |  |  | business |
| `is_primary` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `location_precision` | `VARCHAR(20)` | NOT NULL | server: `'exact'`<br>app: `'exact'` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `producer_location_kind`: `kind IN ('branch', 'pickup', 'market_stand')`
- `producer_location_precision`: `location_precision IN ('exact', 'approximate')`
- `producer_locations_rescue_schedule_check`: `rescue_schedule IS NULL OR jsonb_typeof(rescue_schedule) = 'object'`

**Indexes**

- `ix_producer_locations_city` (city)
- `ix_producer_locations_producer_id` (producer_id)

### `producer_name_change_requests`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `current_name` | `VARCHAR(200)` | NOT NULL |  |  | business |
| `requested_name` | `VARCHAR(200)` | NOT NULL |  |  | business |
| `reason` | `TEXT` | yes |  |  | business |
| `status` | `VARCHAR(20)` | NOT NULL | app: `'pending'` |  | business |
| `admin_notes` | `TEXT` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `reviewed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**Indexes**

- `ix_producer_name_change_requests_producer_id` (producer_id)
- `ix_producer_name_change_requests_status` (status)

### `producer_offers`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `offer_type` | `TEXT` | NOT NULL |  |  | business |
| `threshold_value` | `INTEGER` | yes |  |  | business |
| `threshold_unit` | `TEXT` | yes |  |  | business |
| `headline` | `TEXT` | yes |  |  | business |
| `starts_at` | `DATE` | yes |  |  | business |
| `expires_at` | `DATE` | NOT NULL |  |  | business |
| `is_active` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `producer_offer_date_order`: `starts_at IS NULL OR expires_at > starts_at`
- `producer_offer_threshold_pair`: `(threshold_value IS NULL) = (threshold_unit IS NULL)`
- `producer_offer_threshold_positive`: `threshold_value IS NULL OR threshold_value > 0`
- `producer_offer_threshold_unit`: `threshold_unit IN ('ils', 'units', 'liters', 'kg')`
- `producer_offer_type`: `offer_type IN ('free_delivery_above', 'gift_above', 'first_order', 'pickup_discount', 'custom')`

**Indexes**

- `ix_producer_offers_producer_id` (producer_id)
- `uq_producer_offers_active_per_producer` UNIQUE (producer_id) WHERE `is_active`

### `producer_order_destinations`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | orders |
| `channel` | `VARCHAR(10)` | NOT NULL |  |  | orders |
| `address` | `VARCHAR(254)` | NOT NULL |  |  | orders |
| `label` | `VARCHAR(60)` | yes |  |  | orders |
| `step` | `SMALLINT` | NOT NULL | server: `1`<br>app: `1` |  | orders |
| `orders_scope` | `VARCHAR(10)` | NOT NULL | server: `'all'`<br>app: `'all'` |  | orders |
| `pickup_location_id` | `UUID` | yes |  | FK → `producer_locations.id` ON DELETE CASCADE | orders |
| `staff_id` | `UUID` | yes |  | FK → `producer_staff.id` ON DELETE CASCADE | orders |
| `verified_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `verify_hash` | `VARCHAR(64)` | yes |  |  | orders |
| `verify_expires_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `failures` | `SMALLINT` | NOT NULL | server: `0`<br>app: `0` |  | orders |
| `paused_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `pause_reason` | `VARCHAR(20)` | yes |  |  | orders |
| `removed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | orders |

**CHECK**

- `producer_order_destinations_channel_check`: `channel IN ('whatsapp', 'email')`
- `producer_order_destinations_failures_check`: `failures >= 0`
- `producer_order_destinations_orders_scope_check`: `orders_scope IN ('all', 'point', 'deliveries')`
- `producer_order_destinations_pause_reason_check`: `pause_reason IN ('failures', 'opted_out') OR pause_reason IS NULL`
- `producer_order_destinations_step_check`: `step IN (1, 2)`

**Indexes**

- `ix_producer_order_destinations_pickup_location_id` (pickup_location_id)
- `ix_producer_order_destinations_producer_id` (producer_id)
- `ix_producer_order_destinations_staff_id` (staff_id)
- `uq_producer_order_destinations_address` UNIQUE (producer_id, channel, address) WHERE `removed_at IS NULL`

### `producer_order_feeds`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `producer_id` | `UUID` | NOT NULL |  | PK<br>FK → `producers.id` ON DELETE CASCADE | business |
| `token_hash` | `CHAR(64)` | NOT NULL |  | UNIQUE | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | business |

**UNIQUE**

- `uq_producer_order_feeds_token_hash`: (token_hash)

### `producer_order_settings`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `producer_id` | `UUID` | NOT NULL |  | PK<br>FK → `producers.id` ON DELETE CASCADE | business |
| `enabled` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `auto_confirm` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `auto_confirm_slot_cap` | `INTEGER` | yes |  |  | business |
| `auto_confirm_repeats` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `cancel_cutoff_hours` | `INTEGER` | NOT NULL | server: `24`<br>app: `24` |  | business |
| `shabbat_observant` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `min_order_agorot` | `INTEGER` | yes |  |  | business |
| `slot_minutes` | `INTEGER` | NOT NULL | server: `60`<br>app: `60` |  | business |
| `lead_time_hours` | `INTEGER` | NOT NULL | server: `24`<br>app: `24` |  | business |
| `alcohol_licensed` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `time_mode` | `VARCHAR(10)` | NOT NULL | server: `'slots'`<br>app: `'slots'` |  | business |
| `horizon_days` | `SMALLINT` | NOT NULL | server: `14`<br>app: `14` |  | business |
| `business_id_number` | `VARCHAR(9)` | yes |  |  | business |
| `seller_address` | `VARCHAR(160)` | yes |  |  | business |
| `custom_requests` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `custom_lead_days` | `SMALLINT` | NOT NULL | server: `3`<br>app: `3` |  | business |
| `shipping_enabled` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `shipping_fee_agorot` | `INTEGER` | yes |  |  | business |
| `shipping_free_above_agorot` | `INTEGER` | yes |  |  | business |
| `shipping_transit_days` | `SMALLINT` | yes |  |  | business |
| `punch_card_needed` | `SMALLINT` | yes |  |  | business |
| `punch_card_reward` | `VARCHAR(80)` | yes |  |  | business |
| `punch_card_started_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `punch_card_stopped_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `punch_card_off_spans` | `JSONB` | yes |  |  | business |
| `punch_card_past_rewards` | `JSONB` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `producer_order_settings_business_id_check`: `business_id_number IS NULL OR business_id_number ~ '^[0-9]{9}$'`
- `producer_order_settings_custom_lead_days_check`: `custom_lead_days >= 1 AND custom_lead_days <= 30`
- `producer_order_settings_cutoff_check`: `cancel_cutoff_hours >= 0 AND cancel_cutoff_hours <= 168`
- `producer_order_settings_horizon_check`: `horizon_days >= 14 AND horizon_days <= 60`
- `producer_order_settings_lead_time_check`: `lead_time_hours >= 0 AND lead_time_hours <= 168`
- `producer_order_settings_min_order_check`: `min_order_agorot IS NULL OR min_order_agorot >= 0`
- `producer_order_settings_punch_needed_check`: `punch_card_needed BETWEEN 2 AND 20`
- `producer_order_settings_punch_whole_check`: `punch_card_started_at IS NULL OR (punch_card_needed IS NOT NULL AND punch_card_reward IS NOT NULL)`
- `producer_order_settings_shipping_days_check`: `shipping_transit_days IS NULL OR (shipping_transit_days >= 1 AND shipping_transit_days <= 14)`
- `producer_order_settings_shipping_money_check`: `(shipping_fee_agorot IS NULL OR shipping_fee_agorot >= 0) AND (shipping_free_above_agorot IS NULL OR shipping_free_above_agorot > 0)`
- `producer_order_settings_slot_cap_check`: `auto_confirm_slot_cap IS NULL OR auto_confirm_slot_cap >= 1`
- `producer_order_settings_slot_minutes_check`: `slot_minutes IN (30, 60, 120)`
- `producer_order_settings_time_mode_check`: `time_mode IN ('slots', 'day')`

### `producer_order_windows`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `weekday` | `SMALLINT` | NOT NULL |  |  | business |
| `start_time` | `TIME WITHOUT TIME ZONE` | NOT NULL |  |  | business |
| `end_time` | `TIME WITHOUT TIME ZONE` | NOT NULL |  |  | business |
| `fulfilment` | `VARCHAR(10)` | NOT NULL |  |  | business |
| `location_id` | `UUID` | yes |  | FK → `producer_locations.id` ON DELETE CASCADE | business |
| `zone_name` | `VARCHAR(40)` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `producer_order_windows_fulfilment_check`: `fulfilment IN ('pickup', 'delivery')`
- `producer_order_windows_place_check`: `(location_id IS NULL OR fulfilment = 'pickup') AND (zone_name IS NULL OR fulfilment = 'delivery')`
- `producer_order_windows_time_check`: `end_time > start_time`
- `producer_order_windows_weekday_check`: `weekday >= 0 AND weekday <= 6`

**Indexes**

- `ix_producer_order_windows_location_id` (location_id)
- `ix_producer_order_windows_producer_id` (producer_id)

### `producer_page_views`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | cookies |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | cookies |
| `viewer_ip_hash` | `VARCHAR(64)` | yes |  |  | technical |
| `city` | `VARCHAR(100)` | yes |  |  | cookies |
| `referrer` | `VARCHAR(30)` | yes |  |  | cookies |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | cookies |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | cookies |

**Indexes**

- `ix_producer_page_views_created_at` (created_at)
- `ix_producer_page_views_producer_id` (producer_id)

### `producer_posts`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `body` | `TEXT` | NOT NULL |  |  | business |
| `image_url` | `TEXT` | yes |  |  | business |
| `expires_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | business |
| `alert_due_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `alert_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `alert_told_nobody` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `producer_posts_body_length_check`: `char_length(body) BETWEEN 1 AND 300`

**Indexes**

- `ix_producer_posts_expires_at` (expires_at)
- `ix_producer_posts_producer_id_expires_at` (producer_id, expires_at)

### `producer_recipe_products`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `recipe_id` | `UUID` | NOT NULL |  | PK<br>FK → `producer_recipes.id` ON DELETE CASCADE | business |
| `product_id` | `UUID` | NOT NULL |  | PK<br>FK → `products.id` ON DELETE CASCADE | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**Indexes**

- `ix_producer_recipe_products_product_id` (product_id)

### `producer_recipes`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `title` | `TEXT` | NOT NULL |  |  | business |
| `description` | `TEXT` | yes |  |  | business |
| `ingredients` | `TEXT` | NOT NULL |  |  | business |
| `instructions` | `TEXT` | NOT NULL |  |  | business |
| `prep_time_min` | `INTEGER` | yes |  |  | business |
| `cook_time_min` | `INTEGER` | yes |  |  | business |
| `servings` | `INTEGER` | yes |  |  | business |
| `image_url` | `TEXT` | yes |  |  | business |
| `moderation_status` | `TEXT` | NOT NULL | server: `'pending'`<br>app: `'pending'` |  | business |
| `moderation_notes` | `TEXT` | yes |  |  | business |
| `published` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `producer_recipes_moderation_status_check`: `moderation_status IN ('pending', 'approved', 'rejected', 'needs_revision')`

**Indexes**

- `ix_producer_recipes_producer_id` (producer_id)
- `ix_producer_recipes_published_moderation` (published, moderation_status) WHERE `published = true`

### `producer_review_checks`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `item_id` | `UUID` | NOT NULL |  | FK → `admin_checklist_items.id` ON DELETE RESTRICT | business |
| `label_snapshot` | `TEXT` | NOT NULL |  |  | business |
| `checked_by` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | business |
| `checked_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**UNIQUE**

- `uq_producer_review_checks_producer_item`: (producer_id, item_id)

**Indexes**

- `ix_producer_review_checks_checked_by` (checked_by)
- `ix_producer_review_checks_item_id` (item_id)
- `ix_producer_review_checks_producer_id` (producer_id)

### `producer_reviews`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | ugc |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | ugc |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | ugc |
| `stars` | `INTEGER` | NOT NULL |  |  | ugc |
| `body` | `TEXT` | yes |  |  | ugc |
| `is_hidden` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | ugc |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | ugc |
| `reply` | `TEXT` | yes |  |  | ugc |
| `reply_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | ugc |
| `source` | `VARCHAR(20)` | NOT NULL | server: `click` |  | ugc |
| `ai_moderation_status` | `VARCHAR(16)` | yes |  |  | ugc |
| `reply_ai_moderation_status` | `VARCHAR(16)` | yes |  |  | ugc |
| `edited_after_hidden_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | ugc |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | ugc |

**CHECK**

- `ck_producer_reviews_ai_moderation_status`: `ai_moderation_status IN ('APPROVED', 'FLAGGED')`
- `ck_producer_reviews_amounts`: `stars BETWEEN 1 AND 5`
- `ck_producer_reviews_body_len`: `char_length(body) <= 500`
- `ck_producer_reviews_reply_ai_moderation_status`: `reply_ai_moderation_status IN ('APPROVED', 'FLAGGED')`
- `ck_producer_reviews_reply_len`: `char_length(reply) <= 1000`
- `ck_producer_reviews_source`: `source IN ('click', 'invite_link', 'order', 'signup')`

**UNIQUE**

- `uq_one_review_per_producer_per_user`: (producer_id, user_id)

**Indexes**

- `ix_producer_reviews_user_id` (user_id)

### `producer_search_terms_monthly`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `producer_id` | `UUID` | NOT NULL |  | PK<br>FK → `producers.id` ON DELETE CASCADE | cookies |
| `month` | `DATE` | NOT NULL |  | PK | cookies |
| `term` | `VARCHAR(60)` | NOT NULL |  | PK | cookies |
| `shown` | `INTEGER` | NOT NULL | server: `0` |  | cookies |
| `clicked` | `INTEGER` | NOT NULL | server: `0` |  | cookies |
| `contacted` | `INTEGER` | NOT NULL | server: `0` |  | cookies |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |

### `producer_staff`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | orders |
| `user_id` | `UUID` | yes |  | FK → `users.id` ON DELETE CASCADE | orders |
| `invited_email` | `VARCHAR(255)` | NOT NULL |  |  | orders |
| `role` | `VARCHAR(20)` | NOT NULL | server: `orders`<br>app: `'orders'` |  | orders |
| `orders_scope` | `VARCHAR(10)` | NOT NULL | server: `'all'`<br>app: `'all'` |  | orders |
| `pickup_location_id` | `UUID` | yes |  | FK → `producer_locations.id` ON DELETE SET NULL | orders |
| `token_hash` | `VARCHAR(64)` | yes |  |  | orders |
| `expires_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | orders |
| `invited_by` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | orders |
| `status` | `VARCHAR(20)` | NOT NULL | server: `pending`<br>app: `'pending'` |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()` |  | orders |
| `accepted_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `revoked_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | orders |

**CHECK**

- `ck_producer_staff_role`: `role IN ('orders')`
- `ck_producer_staff_status`: `status IN ('pending', 'active', 'revoked')`
- `producer_staff_orders_scope_check`: `orders_scope IN ('all', 'point', 'deliveries')`

**Indexes**

- `ix_producer_staff_invited_by` (invited_by)
- `ix_producer_staff_pickup_location_id` (pickup_location_id)
- `ix_producer_staff_producer_id` (producer_id)
- `ix_producer_staff_user_id` (user_id)
- `uq_producer_staff_active_user` UNIQUE (user_id) WHERE `status = 'active'`
- `uq_producer_staff_live_email` UNIQUE (producer_id, lower(invited_email)) WHERE `status IN ('pending', 'active')`
- `uq_producer_staff_token_hash` UNIQUE (token_hash) WHERE `token_hash IS NOT NULL`

### `producer_unanswered_topics_monthly`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `producer_id` | `UUID` | NOT NULL |  | PK<br>FK → `producers.id` ON DELETE CASCADE | not-personal |
| `month` | `DATE` | NOT NULL |  | PK | not-personal |
| `topic` | `VARCHAR(30)` | NOT NULL |  | PK | not-personal |
| `asked` | `INTEGER` | NOT NULL | server: `0` |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |

### `producer_whatsapp_clicks`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | cookies |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | cookies |
| `user_id` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | cookies |
| `clicked_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | cookies |
| `city` | `VARCHAR(60)` | yes |  |  | cookies |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | cookies |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | cookies |

**Indexes**

- `ix_producer_whatsapp_clicks_clicked_at` (clicked_at)
- `ix_producer_whatsapp_clicks_producer_id` (producer_id)
- `ix_producer_whatsapp_clicks_user_id` (user_id)

### `producers`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `name` | `VARCHAR(200)` | NOT NULL |  |  | business |
| `contact_name` | `VARCHAR(200)` | yes |  |  | identity |
| `description` | `TEXT` | yes |  |  | business |
| `short_description` | `TEXT` | yes |  |  | business |
| `city` | `VARCHAR(100)` | yes |  |  | business |
| `address` | `VARCHAR(255)` | yes |  |  | business |
| `lat` | `FLOAT` | yes |  |  | business |
| `lng` | `FLOAT` | yes |  |  | business |
| `phone` | `VARCHAR(20)` | yes |  |  | business |
| `secondary_phone` | `VARCHAR(20)` | yes |  |  | business |
| `secondary_phone_label` | `VARCHAR(30)` | yes |  |  | business |
| `instagram` | `VARCHAR(100)` | yes |  |  | business |
| `social_consent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `social_consent_source` | `VARCHAR(20)` | yes |  |  | business |
| `website` | `VARCHAR(200)` | yes |  |  | business |
| `whatsapp_group` | `VARCHAR(300)` | yes |  |  | business |
| `primary_contact_method` | `VARCHAR(20)` | yes | app: `'whatsapp'` |  | business |
| `coverage_cta_enabled` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `contact_email` | `VARCHAR(200)` | yes |  |  | identity |
| `facebook` | `VARCHAR(200)` | yes |  |  | business |
| `tiktok` | `VARCHAR(200)` | yes |  |  | business |
| `external_order_form` | `VARCHAR(500)` | yes |  |  | business |
| `reservation_url` | `VARCHAR(500)` | yes |  |  | business |
| `status` | `VARCHAR(20)` | yes | app: `'draft'` |  | business |
| `kind` | `VARCHAR(20)` | NOT NULL | server: `producer`<br>app: `'producer'` |  | business |
| `is_test` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `submitted_for_review_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `owner_joined_on` | `DATE` | yes |  |  | business |
| `images` | `TEXT[]` | yes | app: `[]` |  | business |
| `is_recommended` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `recommended_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `recommended_note` | `TEXT` | yes |  |  | business |
| `in_season_until` | `DATE` | yes |  |  | business |
| `story_card_url` | `VARCHAR(500)` | yes |  |  | business |
| `owner_bio` | `TEXT` | yes |  |  | business |
| `owner_photo_url` | `VARCHAR(500)` | yes |  |  | business |
| `logo_url` | `VARCHAR(500)` | yes |  |  | business |
| `established_year` | `INTEGER` | yes |  |  | business |
| `video_provider` | `VARCHAR(20)` | yes |  |  | business |
| `video_id` | `VARCHAR(100)` | yes |  |  | business |
| `video_verified_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `video_pending_provider` | `VARCHAR(20)` | yes |  |  | business |
| `video_pending_id` | `VARCHAR(100)` | yes |  |  | business |
| `video_pending_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `video_rejection_reason` | `TEXT` | yes |  |  | business |
| `video_status` | `VARCHAR(20)` | NOT NULL | server: `'unchecked'`<br>app: `'unchecked'` |  | business |
| `video_checked_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `plan` | `VARCHAR(20)` | yes | app: `'free'` |  | business |
| `slug` | `VARCHAR(100)` | yes |  | UNIQUE | business |
| `google_place_id` | `VARCHAR(300)` | yes |  |  | business |
| `top_product_name` | `VARCHAR(200)` | yes |  |  | business |
| `top_product_id` | `UUID` | yes |  | FK → `products.id` ON DELETE SET NULL | business |
| `price_range` | `VARCHAR(100)` | yes |  |  | business |
| `grass_fed` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `reservist_owned` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `organic_certified` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `vegan_scope` | `VARCHAR(20)` | NOT NULL | server: `'unknown'`<br>app: `'unknown'` |  | business |
| `vegetarian_scope` | `VARCHAR(20)` | NOT NULL | server: `'unknown'`<br>app: `'unknown'` |  | business |
| `gluten_free_facility` | `VARCHAR(20)` | NOT NULL | server: `'unknown'`<br>app: `'unknown'` |  | business |
| `lactose_free_facility` | `VARCHAR(20)` | NOT NULL | server: `'unknown'`<br>app: `'unknown'` |  | business |
| `has_delivery` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `pickup_points` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `kosher` | `VARCHAR(50)` | yes |  |  | business |
| `producer_license_number` | `VARCHAR(20)` | yes |  |  | business |
| `license_expires_at` | `DATE` | yes |  |  | business |
| `referral_source` | `VARCHAR(40)` | yes |  |  | business |
| `referral_source_other` | `VARCHAR(120)` | yes |  |  | business |
| `declared_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `declaration_version` | `VARCHAR(10)` | yes |  |  | business |
| `farmer_declared_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `farmer_declaration_version` | `VARCHAR(10)` | yes |  |  | business |
| `import_consented_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `import_source_url` | `VARCHAR(500)` | yes |  |  | business |
| `verified_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `verification_doc_type` | `VARCHAR(20)` | yes |  |  | business |
| `admin_notes` | `TEXT` | yes |  |  | business |
| `risk_score` | `INTEGER` | yes |  |  | business |
| `risk_reasoning` | `TEXT` | yes |  |  | business |
| `availability_state` | `VARCHAR(32)` | NOT NULL | server: `'accepting_orders'` |  | business |
| `vacation_until` | `DATE` | yes |  |  | business |
| `opening_date` | `DATE` | yes |  |  | business |
| `availability_confirmed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `opening_hours` | `VARCHAR` | yes |  |  | business |
| `order_window` | `JSONB` | yes |  |  | business |
| `payment_info` | `JSONB` | yes |  |  | business |
| `product_groups` | `JSONB` | yes |  |  | business |
| `delivery_zones` | `JSONB` | yes |  |  | business |
| `testimonial_images` | `JSONB` | yes |  |  | business |
| `delivery_days_min` | `SMALLINT` | yes |  |  | business |
| `delivery_days_max` | `SMALLINT` | yes |  |  | business |
| `delivery_min_order` | `INTEGER` | yes |  |  | business |
| `order_lead_days` | `SMALLINT` | yes |  |  | business |
| `special_hours` | `JSONB` | yes |  |  | business |
| `extra_hours` | `JSONB` | yes |  |  | business |
| `has_physical_location` | `BOOLEAN` | NOT NULL | app: `True` |  | business |
| `offers_delivery` | `BOOLEAN` | NOT NULL | app: `False` |  | business |
| `by_arrangement` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `delivery_nationwide` | `BOOLEAN` | NOT NULL | app: `False` |  | business |
| `delivery_excluded_cities` | `TEXT[]` | NOT NULL | server: `'{}'::text[]`<br>app: `[]` |  | business |
| `partner_stores` | `TEXT[]` | NOT NULL | server: `'{}'::text[]`<br>app: `[]` |  | business |
| `sells_at_markets` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `delivery_fee` | `INTEGER` | yes |  |  | business |
| `free_delivery_above` | `INTEGER` | yes |  |  | business |
| `avg_rating` | `FLOAT` | yes | app: `0` |  | business |
| `reviews_count` | `INTEGER` | yes | app: `0` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | business |
| `last_active_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | on update: `now()` |  | business |
| `search_embedding` | `JSON` | yes |  |  | not-personal |
| `search_embedding_hash` | `VARCHAR(64)` | yes |  |  | not-personal |
| `phone_verified` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `ambassador` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `kashrut_badges` | `TEXT[]` | yes | app: `[]` |  | business |
| `kashrut_verified_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `kashrut_expires_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `kashrut_dairy` | `VARCHAR(5)` | yes |  |  | business |
| `kashrut_none_declared_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `cuisine_styles` | `TEXT[]` | NOT NULL | server: `'{}'::text[]`<br>app: `[]` |  | business |
| `dismissed_hints` | `TEXT[]` | NOT NULL | server: `'{}'::text[]`<br>app: `[]` |  | business |
| `custom_questions` | `TEXT[]` | yes |  |  | business |
| `rejection_reason` | `TEXT` | yes |  |  | business |
| `rejection_reason_code` | `VARCHAR(40)` | yes |  |  | business |
| `resubmission_count` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `resubmitted_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `claim_link_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `owner_invite_email` | `VARCHAR(200)` | yes |  |  | identity |
| `owner_invite_name` | `VARCHAR(200)` | yes |  |  | identity |
| `owner_invite_token_hash` | `VARCHAR(64)` | yes |  |  | business |
| `owner_invite_expires_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `owner_invite_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `owner_invite_accepted_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `owner_invite_consent_note` | `TEXT` | yes |  |  | business |
| `consent_screenshot_url` | `VARCHAR(500)` | yes |  |  | business |
| `owner_invite_created_by` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | business |
| `owner_invite_code_hash` | `VARCHAR(64)` | yes |  |  | business |
| `owner_invite_code_expires_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `owner_invite_code_attempts` | `INTEGER` | yes |  |  | business |
| `requested_changes` | `TEXT` | yes |  |  | business |
| `changes_requested_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `email_followup_2_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `email_followup_3_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `email_followup_4_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `email_followup_5_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `email_pending_nudge_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `last_confirmed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `freshness_email_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `weekly_summary_opt_out` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `weekly_summary_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `email_opt_outs` | `TEXT[]` | NOT NULL | server: `'{}'::text[]`<br>app: `list()` |  | business |
| `kashrut_reminder_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `changes_done_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `changes_reminder_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `delivery_cities` | `TEXT[]` | NOT NULL | server: `{}` |  | business |
| `is_available_today` | `BOOLEAN` | NOT NULL | server: `false` |  | business |
| `availability_status` | `VARCHAR(20)` | yes |  |  | business |

**CHECK**

- `ck_producers_amounts`: `delivery_min_order >= 0 AND delivery_fee >= 0 AND free_delivery_above >= 0 AND delivery_days_min >= 0 AND delivery_days_max >= 0`
- `delivery_excluded_requires_nationwide`: `delivery_nationwide OR delivery_excluded_cities = '{}'::text[]`
- `delivery_nationwide_xor_cities`: `NOT (delivery_nationwide AND array_length(delivery_cities, 1) > 0)`
- `producer_cuisine_styles_cap`: `cardinality(cuisine_styles) <= 3`
- `producer_kind_values`: `kind IN ('producer', 'organizer')`
- `producer_location_mode`: `has_physical_location OR offers_delivery OR cardinality(partner_stores) > 0 OR sells_at_markets`
- `producer_nationwide_requires_delivery`: `NOT (delivery_nationwide AND NOT offers_delivery)`
- `producer_partner_stores_cap`: `cardinality(partner_stores) <= 10`
- `producers_dismissed_hints_cap`: `cardinality(dismissed_hints) <= 40`
- `producers_kashrut_dairy_check`: `kashrut_dairy IN ('dairy', 'meat', 'parve')`
- `producers_order_lead_days_check`: `order_lead_days BETWEEN 1 AND 30`
- `producers_social_consent_check`: `(social_consent_at IS NULL) = (social_consent_source IS NULL) AND (social_consent_source IS NULL OR social_consent_source IN ('register', 'claim', 'dashboard', 'whatsapp_admin'))`

**UNIQUE**

- `uq_producers_slug`: (slug)

**Indexes**

- `idx_producers_availability_state` (availability_state) WHERE `(availability_state)::text <> 'accepting_orders'::text`
- `idx_producers_created_at` (created_at)
- `idx_producers_name` USING `gin` (to_tsvector('simple', name))
- `ix_producers_name_trgm` USING `gin` OPS `{'name': 'gin_trgm_ops'}` (name)
- `ix_producers_owner_invite_created_by` (owner_invite_created_by)
- `ix_producers_owner_invite_token_hash` (owner_invite_token_hash)
- `ix_producers_top_product_id` (top_product_id)

### `product_option_groups`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `name` | `VARCHAR(40)` | NOT NULL |  |  | business |
| `min_select` | `SMALLINT` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `max_select` | `SMALLINT` | NOT NULL | server: `1`<br>app: `1` |  | business |
| `max_per_option` | `SMALLINT` | NOT NULL | server: `1`<br>app: `1` |  | business |
| `options` | `JSONB` | NOT NULL |  |  | business |
| `position` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `product_option_groups_per_option_check`: `max_per_option >= 1`
- `product_option_groups_range_check`: `min_select >= 0 AND max_select >= 1 AND min_select <= max_select`

**Indexes**

- `ix_product_option_groups_producer_id` (producer_id)

### `product_option_links`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `product_id` | `UUID` | NOT NULL |  | PK<br>FK → `products.id` ON DELETE CASCADE | business |
| `group_id` | `UUID` | NOT NULL |  | PK<br>FK → `product_option_groups.id` ON DELETE CASCADE | business |
| `position` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**Indexes**

- `ix_product_option_links_group_id` (group_id)

### `product_order_destination_deliveries`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `destination_id` | `UUID` | NOT NULL |  | FK → `producer_order_destinations.id` ON DELETE CASCADE | orders |
| `order_id` | `UUID` | NOT NULL |  | FK → `product_orders.id` ON DELETE CASCADE | orders |
| `kind` | `VARCHAR(20)` | NOT NULL |  |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | orders |
| `outcome` | `VARCHAR(10)` | NOT NULL | server: `'pending'`<br>app: `'pending'` |  | orders |
| `send_after` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | orders |
| `attempts` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | orders |
| `last_error` | `VARCHAR(20)` | yes |  |  | orders |
| `sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | orders |

**CHECK**

- `product_order_destination_deliveries_kind_check`: `kind IN ('new_order', 'buyer_cancelled', 'change_accepted', 'expired', 'change_unanswered', 'change_asked')`
- `product_order_destination_deliveries_outcome_check`: `outcome IN ('pending', 'sent', 'failed', 'skipped')`

**Indexes**

- `ix_product_order_destination_deliveries_destination_id` (destination_id)
- `ix_product_order_destination_deliveries_due` (send_after) WHERE `outcome = 'pending'`
- `uq_product_order_destination_deliveries_once` UNIQUE (order_id, kind, destination_id)

### `product_order_events`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `order_id` | `UUID` | NOT NULL |  | FK → `product_orders.id` ON DELETE CASCADE | orders |
| `from_status` | `VARCHAR(20)` | yes |  |  | orders |
| `to_status` | `VARCHAR(20)` | NOT NULL |  |  | orders |
| `actor` | `VARCHAR(10)` | NOT NULL |  |  | orders |
| `actor_user_id` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | orders |
| `note` | `TEXT` | yes |  |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | orders |

**CHECK**

- `ck_product_order_events_note_len`: `char_length(note) <= 500`
- `product_order_events_actor_check`: `actor IN ('customer', 'business', 'admin', 'system')`
- `product_order_events_to_status_check`: `to_status IN ('pending', 'confirmed', 'change_proposed', 'ready', 'handed', 'declined', 'cancelled', 'expired', 'no_show')`

**Indexes**

- `ix_product_order_events_actor_user_id` (actor_user_id)
- `ix_product_order_events_order_id` (order_id)

### `product_order_items`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `order_id` | `UUID` | NOT NULL |  | FK → `product_orders.id` ON DELETE CASCADE | orders |
| `product_id` | `UUID` | yes |  | FK → `products.id` ON DELETE SET NULL | orders |
| `name` | `VARCHAR(200)` | NOT NULL |  |  | orders |
| `unit_price_agorot` | `INTEGER` | NOT NULL |  |  | orders |
| `price_is_estimate` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | orders |
| `price_unit` | `VARCHAR(10)` | NOT NULL | server: `'unit'`<br>app: `'unit'` |  | orders |
| `qty` | `INTEGER` | NOT NULL |  |  | orders |
| `contains_alcohol` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | orders |
| `variant_id` | `UUID` | yes |  | FK → `product_variants.id` ON DELETE SET NULL | orders |
| `variant_name` | `VARCHAR(40)` | yes |  |  | orders |
| `options` | `JSONB` | yes |  |  | orders |
| `note` | `VARCHAR(140)` | yes |  |  | orders |
| `unit_materials_agorot` | `INTEGER` | yes |  |  | business |
| `unit_labour_agorot` | `INTEGER` | yes |  |  | business |
| `discount_agorot` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | orders |

**CHECK**

- `product_order_items_discount_check`: `discount_agorot >= 0`
- `product_order_items_price_check`: `unit_price_agorot >= 0`
- `product_order_items_price_unit_check`: `price_unit IN ('unit', 'kg', '100g', 'bottle', 'box', 'pack', 'jar', 'liter', 'tray', 'pan', 'loaf', 'person')`
- `product_order_items_qty_check`: `qty >= 1 AND qty <= 99`
- `product_order_items_unit_labour_agorot_check`: `unit_labour_agorot >= 0 AND unit_labour_agorot <= 1000000`
- `product_order_items_unit_materials_agorot_check`: `unit_materials_agorot >= 0 AND unit_materials_agorot <= 1000000`

**Indexes**

- `ix_product_order_items_order_id` (order_id)
- `ix_product_order_items_product_id` (product_id)
- `ix_product_order_items_variant_id` (variant_id)

### `product_order_no_show_tombstones`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `phone_hash` | `CHAR(64)` | NOT NULL |  |  | orders |
| `closed_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | orders |

**Indexes**

- `ix_product_order_no_show_tombstones_closed_at` (closed_at)
- `ix_product_order_no_show_tombstones_phone_hash` (phone_hash)

### `product_order_notifications`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `order_id` | `UUID` | NOT NULL |  | FK → `product_orders.id` ON DELETE CASCADE | orders |
| `kind` | `VARCHAR(20)` | NOT NULL |  |  | orders |
| `channel` | `VARCHAR(10)` | NOT NULL |  |  | orders |
| `outcome` | `VARCHAR(10)` | NOT NULL | server: `'pending'`<br>app: `'pending'` |  | orders |
| `send_after` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | orders |
| `attempts` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | orders |
| `last_error` | `VARCHAR(20)` | yes |  |  | orders |
| `sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | orders |

**CHECK**

- `product_order_notifications_channel_check`: `channel IN ('whatsapp', 'email')`
- `product_order_notifications_kind_check`: `kind IN ('new_order', 'business_reminder', 'confirmed', 'change_proposed', 'closed', 'buyer_cancelled', 'day_before', 'review_request', 'received', 'closed_email', 'ready_email', 'ready', 'buyer_cant_come', 'day_of', 'change_accepted', 'expired', 'change_unanswered', 'change_email', 'no_show_email', 'buyer_thanks', 'late_email', 'items_removed', 'change_waiting', 'shipped', 'late', 'edited', 'edited_email', 'change_asked', 'change_answered', 'answered_email')`
- `product_order_notifications_outcome_check`: `outcome IN ('pending', 'sent', 'failed', 'skipped')`

**Indexes**

- `ix_product_order_notifications_due` (send_after) WHERE `outcome = 'pending'`
- `uq_product_order_notifications_once` UNIQUE (order_id, kind, channel)

### `product_order_payments`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `order_id` | `UUID` | NOT NULL |  | FK → `product_orders.id` ON DELETE CASCADE | orders |
| `amount_agorot` | `INTEGER` | NOT NULL |  |  | orders |
| `method` | `VARCHAR(20)` | NOT NULL |  |  | orders |
| `paid_on` | `DATE` | NOT NULL |  |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | orders |
| `created_by` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | orders |

**CHECK**

- `product_order_payments_amount_check`: `amount_agorot > 0 AND amount_agorot <= 10000000`
- `product_order_payments_method_check`: `method IN ('bit', 'paybox', 'bank_transfer', 'cash', 'credit_card')`

**Indexes**

- `ix_product_order_payments_created_by` (created_by)
- `ix_product_order_payments_order_id` (order_id)

### `product_order_phone_codes`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `phone` | `VARCHAR(20)` | NOT NULL |  |  | orders |
| `code_hash` | `CHAR(64)` | NOT NULL |  |  | orders |
| `expires_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | orders |
| `attempts` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | orders |
| `used_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | orders |

**Indexes**

- `ix_product_order_phone_codes_created_at` (created_at)
- `ix_product_order_phone_codes_phone_created` (phone, created_at)

### `product_order_repeats`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `delivery_city` | `VARCHAR(100)` | yes |  |  | orders |
| `delivery_address` | `TEXT` | yes |  |  | orders |
| `note` | `TEXT` | yes |  |  | orders |
| `runs_out` | `VARCHAR(10)` | yes |  |  | orders |
| `items` | `JSONB` | NOT NULL |  |  | orders |
| `last_slot_start` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | orders |
| `skipped_in_row` | `SMALLINT` | NOT NULL | server: `0`<br>app: `0` |  | orders |
| `state` | `VARCHAR(10)` | NOT NULL | server: `'active'`<br>app: `'active'` |  | orders |
| `stopped_by` | `VARCHAR(10)` | yes |  |  | orders |
| `stopped_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | orders |
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `customer_name` | `VARCHAR(200)` | NOT NULL |  |  | orders |
| `customer_phone` | `VARCHAR(20)` | NOT NULL |  |  | orders |
| `fulfilment` | `VARCHAR(10)` | NOT NULL |  |  | orders |
| `delivery_zone_name` | `VARCHAR(40)` | yes |  |  | orders |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | orders |
| `user_id` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | orders |
| `pickup_location_id` | `UUID` | yes |  | FK → `producer_locations.id` ON DELETE SET NULL | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | orders |

**CHECK**

- `product_order_repeats_fulfilment_check`: `fulfilment IN ('pickup', 'delivery')`
- `product_order_repeats_place_check`: `(pickup_location_id IS NULL OR fulfilment = 'pickup') AND (delivery_zone_name IS NULL OR fulfilment = 'delivery')`
- `product_order_repeats_runs_out_check`: `runs_out IS NULL OR runs_out IN ('replace', 'ask')`
- `product_order_repeats_skipped_check`: `skipped_in_row >= 0`
- `product_order_repeats_state_check`: `state IN ('active', 'stopped')`
- `product_order_repeats_stopped_by_check`: `stopped_by IS NULL OR stopped_by IN ('customer', 'business', 'system')`

**Indexes**

- `ix_product_order_repeats_phone` (customer_phone)
- `ix_product_order_repeats_pickup_location_id` (pickup_location_id)
- `ix_product_order_repeats_producer_state` (producer_id, state)
- `ix_product_order_repeats_user_id` (user_id)

### `product_order_slot_alerts`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | cookies |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | cookies |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | cookies |
| `slot_start` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | cookies |
| `slot_end` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | cookies |
| `fulfilment` | `VARCHAR(10)` | NOT NULL |  |  | cookies |
| `location_key` | `VARCHAR(36)` | NOT NULL | app: `''` |  | cookies |
| `zone_name` | `VARCHAR(40)` | NOT NULL | app: `''` |  | cookies |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | cookies |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | cookies |

**UNIQUE**

- `uq_product_order_slot_alerts_user_slot`: (user_id, producer_id, slot_start, fulfilment, location_key, zone_name)

**Indexes**

- `ix_product_order_slot_alerts_producer_id` (producer_id)

### `product_orders`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `delivery_address` | `TEXT` | yes |  |  | orders |
| `place_label` | `VARCHAR(255)` | yes |  |  | orders |
| `slot_start` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | orders |
| `slot_end` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | orders |
| `time_coordinated` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | orders |
| `handover_start` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `handover_end` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `late_from_start` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `note` | `TEXT` | yes |  |  | orders |
| `gift_recipient_name` | `VARCHAR(200)` | yes |  |  | orders |
| `gift_recipient_phone` | `VARCHAR(20)` | yes |  |  | orders |
| `gift_message` | `VARCHAR(300)` | yes |  |  | orders |
| `runs_out` | `VARCHAR(10)` | yes |  |  | orders |
| `estimated_total_agorot` | `INTEGER` | NOT NULL |  |  | orders |
| `final_total_agorot` | `INTEGER` | yes |  |  | orders |
| `delivery_fee_agorot` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | orders |
| `status` | `VARCHAR(20)` | NOT NULL | server: `'pending'`<br>app: `'pending'` |  | orders |
| `payment_status` | `VARCHAR(30)` | NOT NULL | server: `'direct_to_business'`<br>app: `'direct_to_business'` |  | orders |
| `pickup_code` | `CHAR(4)` | yes |  |  | orders |
| `age_declared` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | orders |
| `expires_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `confirmed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `seen_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `handed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `closed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `status_token_hash` | `CHAR(64)` | yes |  |  | orders |
| `idempotency_key` | `VARCHAR(64)` | yes |  |  | orders |
| `delivery_city` | `VARCHAR(100)` | yes |  |  | orders |
| `proposed_slot_start` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `proposed_slot_end` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `proposed_total_agorot` | `INTEGER` | yes |  |  | orders |
| `proposal_note` | `TEXT` | yes |  |  | orders |
| `owner_note` | `VARCHAR(500)` | yes |  |  | orders |
| `repeat_id` | `UUID` | yes |  | FK → `product_order_repeats.id` ON DELETE SET NULL | orders |
| `paid_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `prepay_timing` | `VARCHAR(10)` | yes |  |  | orders |
| `arrival_confirmed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `arrival_asked_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `arrival_cant_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `buyer_answer` | `VARCHAR(20)` | yes |  |  | orders |
| `buyer_answer_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `thanked_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `punch_gift_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `source` | `VARCHAR(10)` | NOT NULL | server: `'site'`<br>app: `'site'` |  | not-personal |
| `via_app` | `VARCHAR(200)` | yes |  |  | orders |
| `channel` | `VARCHAR(10)` | yes |  |  | orders |
| `buyer_locale` | `VARCHAR(2)` | yes |  |  | orders |
| `cancel_cutoff_hours` | `INTEGER` | yes |  |  | orders |
| `is_custom` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | orders |
| `guests` | `SMALLINT` | yes |  |  | orders |
| `inspiration_image_url` | `VARCHAR(500)` | yes |  |  | orders |
| `tracking_number` | `VARCHAR(60)` | yes |  |  | orders |
| `removed_items` | `JSONB` | yes |  |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | orders |
| `asked_slot_start` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `asked_slot_end` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `asked_address` | `VARCHAR(300)` | yes |  |  | orders |
| `change_asked_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `change_answer` | `VARCHAR(10)` | yes |  |  | orders |
| `change_asks` | `SMALLINT` | NOT NULL | server: `0`<br>app: `0` |  | orders |
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `customer_name` | `VARCHAR(200)` | NOT NULL |  |  | orders |
| `customer_phone` | `VARCHAR(20)` | NOT NULL |  |  | orders |
| `fulfilment` | `VARCHAR(10)` | NOT NULL |  |  | orders |
| `delivery_zone_name` | `VARCHAR(40)` | yes |  |  | orders |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | orders |
| `user_id` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | orders |
| `pickup_location_id` | `UUID` | yes |  | FK → `producer_locations.id` ON DELETE SET NULL | orders |

**CHECK**

- `ck_product_orders_amounts`: `proposed_total_agorot >= 0`
- `ck_product_orders_note_len`: `char_length(note) <= 500`
- `ck_product_orders_proposal_note_len`: `char_length(proposal_note) <= 500`
- `product_orders_amounts_check`: `estimated_total_agorot >= 0 AND delivery_fee_agorot >= 0 AND (final_total_agorot IS NULL OR final_total_agorot >= 0)`
- `product_orders_buyer_answer_check`: `buyer_answer IN ('came', 'received', 'not_received', 'paid_more')`
- `product_orders_buyer_answer_dated`: `(buyer_answer IS NULL) = (buyer_answer_at IS NULL)`
- `product_orders_buyer_locale_check`: `buyer_locale ~ '^[a-z]{2}$'`
- `product_orders_change_answer_check`: `change_answer IN ('accepted', 'declined')`
- `product_orders_channel_check`: `channel IN ('qr', 'wa', 'ig', 'fb')`
- `product_orders_custom_guests_check`: `(is_custom AND guests IS NOT NULL AND guests BETWEEN 1 AND 500) OR (NOT is_custom AND guests IS NULL)`
- `product_orders_fulfilment_check`: `fulfilment IN ('pickup', 'delivery', 'shipping')`
- `product_orders_gift_check`: `(gift_recipient_name IS NULL) = (gift_recipient_phone IS NULL) AND (gift_message IS NULL OR gift_recipient_name IS NOT NULL)`
- `product_orders_handover_check`: `(handover_start IS NULL AND handover_end IS NULL) OR (handover_start IS NOT NULL AND handover_end > handover_start)`
- `product_orders_payment_status_check`: `payment_status IN ('direct_to_business')`
- `product_orders_pickup_code_check`: `pickup_code IS NULL OR pickup_code ~ '^[0-9]{4}$'`
- `product_orders_place_check`: `(pickup_location_id IS NULL OR fulfilment = 'pickup') AND (delivery_zone_name IS NULL OR fulfilment = 'delivery')`
- `product_orders_prepay_timing_check`: `prepay_timing IS NULL OR prepay_timing IN ('advance', 'deposit', 'counter')`
- `product_orders_runs_out_check`: `runs_out IS NULL OR runs_out IN ('replace', 'ask')`
- `product_orders_slot_check`: `slot_end > slot_start`
- `product_orders_source_check`: `source IN ('site', 'owner')`
- `product_orders_status_check`: `status IN ('pending', 'confirmed', 'change_proposed', 'ready', 'handed', 'declined', 'cancelled', 'expired', 'no_show')`

**Indexes**

- `ix_product_orders_customer_phone` (customer_phone)
- `ix_product_orders_expires_at` (expires_at)
- `ix_product_orders_pickup_location_id` (pickup_location_id)
- `ix_product_orders_producer_slot` (producer_id, slot_start)
- `ix_product_orders_producer_status` (producer_id, status)
- `ix_product_orders_repeat_id` (repeat_id)
- `ix_product_orders_user_id` (user_id)
- `uq_product_orders_idempotency_key` UNIQUE (idempotency_key) WHERE `idempotency_key IS NOT NULL`
- `uq_product_orders_open_pickup_code` UNIQUE (producer_id, pickup_code) WHERE `status IN ('confirmed', 'ready')`
- `uq_product_orders_status_token_hash` UNIQUE (status_token_hash) WHERE `status_token_hash IS NOT NULL`

### `product_restock_requests`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | cookies |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | cookies |
| `product_id` | `UUID` | NOT NULL |  | FK → `products.id` ON DELETE CASCADE | cookies |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | cookies |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | cookies |

**UNIQUE**

- `uq_product_restock_requests_user_product`: (user_id, product_id)

**Indexes**

- `ix_product_restock_requests_product_id` (product_id)

### `product_tags`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `product_id` | `UUID` | NOT NULL |  | FK → `products.id` ON DELETE CASCADE | business |
| `code` | `TEXT` | NOT NULL |  |  | business |
| `source` | `TEXT` | NOT NULL |  |  | business |
| `confirmed_by` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | business |
| `confirmed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `product_tags_source_check`: `source IN ('owner', 'team', 'suggested', 'unknown')`

**UNIQUE**

- `uq_product_tags_product_code`: (product_id, code)

**Indexes**

- `ix_product_tags_code` (code)
- `ix_product_tags_confirmed_by` (confirmed_by)

### `product_variants`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `product_id` | `UUID` | NOT NULL |  | FK → `products.id` ON DELETE CASCADE | business |
| `name` | `VARCHAR(40)` | NOT NULL |  |  | business |
| `price_agorot` | `INTEGER` | yes |  |  | business |
| `cost_agorot` | `INTEGER` | yes |  |  | business |
| `in_stock` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | business |
| `position` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `daily_limit` | `SMALLINT` | yes |  |  | business |
| `external_id` | `VARCHAR(200)` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `product_variants_cost_check`: `cost_agorot IS NULL OR (cost_agorot >= 0 AND cost_agorot <= 1000000)`
- `product_variants_daily_limit_check`: `daily_limit >= 1 AND daily_limit <= 999`
- `product_variants_price_check`: `price_agorot IS NULL OR price_agorot >= 0`

**Indexes**

- `ix_product_variants_product_id` (product_id)
- `uq_product_variants_external` UNIQUE (product_id, external_id) WHERE `external_id IS NOT NULL`

### `products`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | business |
| `name` | `VARCHAR(200)` | NOT NULL |  |  | business |
| `description` | `TEXT` | yes |  |  | business |
| `price_range` | `VARCHAR(50)` | yes |  |  | business |
| `image_url` | `TEXT` | yes |  |  | business |
| `price_min` | `NUMERIC(10, 2)` | yes |  |  | business |
| `price_max` | `NUMERIC(10, 2)` | yes |  |  | business |
| `is_gluten_free` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `is_vegan` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `is_vegetarian` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `is_lactose_free` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `is_no_added_sugar` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `is_low_carb` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `ingredients` | `TEXT` | yes |  |  | business |
| `position` | `INTEGER` | yes |  |  | business |
| `group_id` | `VARCHAR(36)` | yes |  |  | business |
| `allergens` | `TEXT[]` | yes |  |  | business |
| `may_contain` | `TEXT[]` | yes |  |  | business |
| `storage_info` | `TEXT` | yes |  |  | business |
| `gluten_detail` | `TEXT` | yes |  |  | business |
| `nuts_detail` | `TEXT` | yes |  |  | business |
| `no_allergens` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `packaging_supervisor` | `TEXT` | yes |  |  | business |
| `packaging_stamp_url` | `TEXT` | yes |  |  | business |
| `packaging_stamp_status` | `VARCHAR(10)` | yes |  |  | business |
| `sale_price_agorot` | `INTEGER` | yes |  |  | business |
| `sale_percent` | `SMALLINT` | yes |  |  | business |
| `sale_started_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `sale_ends_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `price_changed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `multi_buy_qty` | `SMALLINT` | yes |  |  | business |
| `multi_buy_price_agorot` | `INTEGER` | yes |  |  | business |
| `qty_discounts` | `JSONB` | yes |  |  | business |
| `price_unit` | `VARCHAR(10)` | NOT NULL | server: `'unit'`<br>app: `'unit'` |  | business |
| `is_orderable` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | business |
| `in_stock` | `BOOLEAN` | NOT NULL | server: `true`<br>app: `True` |  | business |
| `contains_alcohol` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `alcohol_strong` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `available_weekdays` | `SMALLINT` | yes |  |  | business |
| `daily_limit` | `SMALLINT` | yes |  |  | business |
| `lead_days` | `SMALLINT` | yes |  |  | business |
| `available_from` | `DATE` | yes |  |  | business |
| `available_until` | `DATE` | yes |  |  | business |
| `min_order_qty` | `SMALLINT` | yes |  |  | business |
| `order_qty_step` | `SMALLINT` | yes |  |  | business |
| `pairs_with` | `UUID[]` | yes |  |  | business |
| `ships` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `cost_materials_agorot` | `INTEGER` | yes |  |  | business |
| `cost_labour_agorot` | `INTEGER` | yes |  |  | business |
| `is_draft` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | business |
| `hidden_by_admin_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `source_image_url` | `TEXT` | yes |  |  | business |
| `source_producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | business |
| `connection_id` | `UUID` | yes |  | FK → `catalog_connections.id` ON DELETE SET NULL | business |
| `external_id` | `VARCHAR(200)` | yes |  |  | business |
| `source_hash` | `VARCHAR(64)` | yes |  |  | business |
| `publish_hold` | `VARCHAR(80)` | yes |  |  | business |
| `owner_edited_fields` | `TEXT[]` | yes |  |  | business |
| `source_seen_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_products_amounts`: `price_min >= 0 AND price_max >= 0`
- `products_available_weekdays_check`: `available_weekdays >= 1 AND available_weekdays <= 127`
- `products_cost_labour_agorot_check`: `cost_labour_agorot >= 0 AND cost_labour_agorot <= 1000000`
- `products_cost_materials_agorot_check`: `cost_materials_agorot >= 0 AND cost_materials_agorot <= 1000000`
- `products_daily_limit_check`: `daily_limit >= 1 AND daily_limit <= 999`
- `products_lead_days_check`: `lead_days >= 1 AND lead_days <= 30`
- `products_min_order_qty_check`: `min_order_qty >= 2 AND min_order_qty <= 99`
- `products_min_order_qty_in_steps_check`: `min_order_qty % order_qty_step = 0`
- `products_multi_buy_check`: `(multi_buy_qty IS NULL AND multi_buy_price_agorot IS NULL) OR (multi_buy_qty >= 2 AND multi_buy_qty <= 20 AND multi_buy_price_agorot >= 1 AND multi_buy_price_agorot <= 1000000)`
- `products_order_qty_step_check`: `order_qty_step >= 2 AND order_qty_step <= 99`
- `products_packaging_stamp_status_check`: `packaging_stamp_status IN ('pending', 'approved', 'rejected')`
- `products_pairs_with_check`: `cardinality(pairs_with) <= 3`
- `products_price_unit_check`: `price_unit IN ('unit', 'kg', '100g', 'bottle', 'box', 'pack', 'jar', 'liter', 'tray', 'pan', 'loaf', 'person')`
- `products_qty_discounts_check`: `qty_discounts IS NULL OR (jsonb_typeof(qty_discounts) = 'array' AND multi_buy_qty IS NULL)`
- `products_sale_percent_check`: `sale_percent IS NULL OR (sale_percent >= 1 AND sale_percent <= 90 AND sale_price_agorot IS NULL)`
- `products_sale_price_agorot_check`: `sale_price_agorot >= 0 AND sale_price_agorot <= 1000000`
- `products_season_dates_check`: `available_until >= available_from`

**Indexes**

- `idx_products_dietary` (producer_id) WHERE `is_gluten_free OR is_vegan OR is_vegetarian OR is_lactose_free OR is_no_added_sugar OR is_low_carb`
- `ix_products_connection_id` (connection_id)
- `ix_products_name_trgm` USING `gin` OPS `{'name': 'gin_trgm_ops'}` (name)
- `ix_products_producer_id` (producer_id)
- `ix_products_source_producer_id` (source_producer_id)
- `uq_products_connection_external` UNIQUE (connection_id, external_id) WHERE `connection_id IS NOT NULL AND external_id IS NOT NULL`

### `registrations`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | registrations |
| `event_id` | `UUID` | yes |  | FK → `events.id` ON DELETE CASCADE | registrations |
| `experience_id` | `UUID` | yes |  | FK → `experiences.id` ON DELETE CASCADE | registrations |
| `name` | `VARCHAR(100)` | NOT NULL |  |  | registrations |
| `phone` | `VARCHAR(20)` | NOT NULL |  |  | registrations |
| `email` | `VARCHAR(200)` | NOT NULL |  |  | registrations |
| `cancel_token` | `VARCHAR(64)` | NOT NULL |  | UNIQUE | registrations |
| `status` | `VARCHAR(20)` | NOT NULL | server: `'registered'`<br>app: `'registered'` |  | registrations |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | registrations |
| `cancelled_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | registrations |
| `waitlist_offered_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | registrations |
| `reminder_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | registrations |
| `review_requested_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | registrations |
| `interest_notified_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | registrations |
| `note` | `VARCHAR(300)` | yes |  |  | registrations |
| `party_size` | `SMALLINT` | NOT NULL | server: `1`<br>app: `1` |  | registrations |
| `attendance` | `VARCHAR(10)` | yes |  |  | registrations |
| `session_date` | `DATE` | yes |  |  | registrations |
| `session_time` | `TIME WITHOUT TIME ZONE` | yes |  |  | registrations |
| `buyer_locale` | `VARCHAR(2)` | yes |  |  | registrations |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | registrations |

**CHECK**

- `ck_registrations_attendance`: `attendance IS NULL OR attendance IN ('attended', 'no_show')`
- `ck_registrations_one_item`: `(event_id IS NULL) <> (experience_id IS NULL)`
- `ck_registrations_party_size`: `party_size BETWEEN 1 AND 10`
- `ck_registrations_session_experience`: `session_date IS NULL OR experience_id IS NOT NULL`
- `ck_registrations_session_time_needs_date`: `session_time IS NULL OR session_date IS NOT NULL`
- `ck_registrations_status`: `status IN ('registered', 'cancelled', 'waitlisted', 'interested')`
- `registrations_buyer_locale_check`: `buyer_locale ~ '^[a-z]{2}$'`

**UNIQUE**

- `uq_registrations_cancel_token`: (cancel_token)

**Indexes**

- `ix_registrations_event_id` (event_id)
- `ix_registrations_experience_id` (experience_id)
- `ix_registrations_experience_session` (experience_id, session_date, session_time)

### `reports`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | ugc |
| `reporter_id` | `UUID` | yes |  | FK → `users.id` ON DELETE CASCADE | ugc |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | ugc |
| `target_kind` | `VARCHAR(16)` | NOT NULL | server: `'business'`<br>app: `'business'` |  | not-personal |
| `target_title` | `TEXT` | yes |  |  | ugc |
| `recipe_id` | `UUID` | yes |  | FK → `producer_recipes.id` ON DELETE SET NULL | ugc |
| `experience_id` | `UUID` | yes |  | FK → `experiences.id` ON DELETE SET NULL | ugc |
| `event_id` | `UUID` | yes |  | FK → `events.id` ON DELETE SET NULL | ugc |
| `group_buy_id` | `UUID` | yes |  | FK → `group_buys.id` ON DELETE SET NULL | ugc |
| `reason` | `TEXT` | yes |  |  | ugc |
| `category` | `VARCHAR(20)` | yes |  |  | ugc |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | ugc |
| `status` | `VARCHAR` | NOT NULL | server: `'open'`<br>app: `'open'` |  | ugc |
| `resolved_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | ugc |
| `resolved_by` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | ugc |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | ugc |

**CHECK**

- `ck_report_category`: `category IN ('food_safety', 'misleading', 'order', 'other')`
- `ck_report_target_column`: `(recipe_id IS NULL OR target_kind = 'recipe') AND (experience_id IS NULL OR target_kind = 'experience') AND (event_id IS NULL OR target_kind = 'event') AND (group_buy_id IS NULL OR target_kind = 'group_buy')`
- `ck_report_target_kind`: `target_kind IN ('business', 'recipe', 'experience', 'event', 'group_buy')`
- `ck_reports_reason_len`: `char_length(reason) <= 500`

**Indexes**

- `ix_reports_producer_id` (producer_id)
- `ix_reports_reporter_id` (reporter_id)
- `ix_reports_resolved_by` (resolved_by)
- `uq_report_business` UNIQUE (reporter_id, producer_id) WHERE `target_kind = 'business'`
- `uq_report_event` UNIQUE (event_id, reporter_id) WHERE `event_id IS NOT NULL`
- `uq_report_experience` UNIQUE (experience_id, reporter_id) WHERE `experience_id IS NOT NULL`
- `uq_report_group_buy` UNIQUE (group_buy_id, reporter_id) WHERE `group_buy_id IS NOT NULL`
- `uq_report_recipe` UNIQUE (recipe_id, reporter_id) WHERE `recipe_id IS NOT NULL`

### `rescue_no_show_tombstones`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `email_hash` | `VARCHAR(64)` | NOT NULL |  |  | orders |
| `pickup_end` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | orders |

**Indexes**

- `ix_rescue_no_show_tombstones_email_hash` (email_hash)
- `ix_rescue_no_show_tombstones_pickup_end` (pickup_end)

### `rescue_offers`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_location_id` | `UUID` | NOT NULL |  | FK → `producer_locations.id` ON DELETE CASCADE | business |
| `date` | `DATE` | NOT NULL |  |  | business |
| `qty_total` | `INTEGER` | NOT NULL |  |  | business |
| `qty_left` | `INTEGER` | NOT NULL |  |  | business |
| `price_agorot` | `INTEGER` | NOT NULL |  |  | business |
| `value_min_agorot` | `INTEGER` | yes |  |  | business |
| `value_max_agorot` | `INTEGER` | yes |  |  | business |
| `pickup_start` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | business |
| `pickup_end` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | business |
| `cancel_until` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | business |
| `status` | `VARCHAR(20)` | NOT NULL | app: `'active'` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `qty_donated` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | business |
| `codes_sent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `product_id` | `UUID` | yes |  | FK → `products.id` ON DELETE SET NULL | business |
| `item_name` | `VARCHAR(200)` | yes |  |  | business |
| `item_description` | `VARCHAR(200)` | yes |  |  | business |
| `item_image_url` | `TEXT` | yes |  |  | business |
| `reason` | `VARCHAR(20)` | yes |  |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**CHECK**

- `ck_rescue_offers_amounts`: `value_min_agorot >= 0 AND value_max_agorot >= 0`
- `rescue_offers_item_product_check`: `product_id IS NULL OR item_name IS NOT NULL`
- `rescue_offers_pickup_window_check`: `pickup_end > pickup_start`
- `rescue_offers_price_check`: `price_agorot >= 0`
- `rescue_offers_qty_donated_check`: `qty_donated >= 0 AND qty_donated <= qty_total`
- `rescue_offers_qty_left_check`: `qty_left >= 0 AND qty_left <= qty_total`
- `rescue_offers_qty_total_check`: `qty_total >= 1 AND qty_total <= 20`
- `rescue_offers_reason_check`: `reason IS NULL OR reason IN ('cancelled_order', 'leftover', 'made_extra')`
- `rescue_offers_status_check`: `status IN ('active', 'cancelled')`

**Indexes**

- `ix_rescue_offers_location_date` (producer_location_id, date)
- `ix_rescue_offers_product_id` (product_id) WHERE `product_id IS NOT NULL`

### `rescue_orders`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `offer_id` | `UUID` | NOT NULL |  | FK → `rescue_offers.id` ON DELETE CASCADE | orders |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | orders |
| `qty` | `INTEGER` | NOT NULL |  |  | orders |
| `pickup_code` | `CHAR(4)` | NOT NULL |  |  | orders |
| `status` | `VARCHAR(20)` | NOT NULL | app: `'reserved'` |  | orders |
| `handed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `handed_by` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | orders |
| `cancelled_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `paid_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `prepay_timing` | `VARCHAR(10)` | yes |  |  | orders |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | orders |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | orders |

**CHECK**

- `rescue_orders_pickup_code_check`: `pickup_code ~ '^[0-9]{4}$'`
- `rescue_orders_prepay_timing_check`: `prepay_timing IS NULL OR prepay_timing IN ('advance', 'deposit', 'counter')`
- `rescue_orders_qty_check`: `qty >= 1 AND qty <= 2`
- `rescue_orders_status_check`: `status IN ('reserved', 'handed', 'no_show', 'cancelled')`

**UNIQUE**

- `uq_rescue_orders_code`: (offer_id, pickup_code)

**Indexes**

- `ix_rescue_orders_handed_by` (handed_by)
- `ix_rescue_orders_user_id` (user_id)

### `rescue_reviews`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | ugc |
| `order_id` | `UUID` | NOT NULL |  | FK → `rescue_orders.id` ON DELETE CASCADE<br>UNIQUE | ugc |
| `rating` | `INTEGER` | NOT NULL |  |  | ugc |
| `contents_tags` | `JSONB` | yes |  |  | ugc |
| `highlight_tags` | `JSONB` | yes |  |  | ugc |
| `photo_url` | `VARCHAR(500)` | yes |  |  | ugc |
| `comment` | `TEXT` | yes |  |  | ugc |
| `owner_sees` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | ugc |
| `contents_text` | `VARCHAR(120)` | yes |  |  | ugc |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | ugc |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | ugc |

**CHECK**

- `ck_rescue_reviews_comment_len`: `char_length(comment) <= 500`
- `rescue_reviews_rating_check`: `rating >= 1 AND rating <= 5`

**UNIQUE**

- `uq_rescue_reviews_order`: (order_id)

### `rescue_typical_items`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE<br>UNIQUE | business |
| `items` | `JSONB` | NOT NULL | app: `list()` |  | business |
| `allergens` | `TEXT[]` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | business |

**UNIQUE**

- `uq_rescue_typical_items_producer`: (producer_id)

### `retired_slugs`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `slug` | `VARCHAR(100)` | NOT NULL |  | PK | business |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | business |
| `reason` | `VARCHAR(20)` | NOT NULL |  |  | business |
| `retired_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | business |

**Indexes**

- `ix_retired_slugs_producer_id` (producer_id)

### `review_photos`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | ugc |
| `review_id` | `UUID` | NOT NULL |  | FK → `producer_reviews.id` ON DELETE CASCADE | ugc |
| `url` | `VARCHAR(500)` | NOT NULL |  |  | ugc |
| `position` | `INTEGER` | NOT NULL |  |  | ugc |
| `is_hidden` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | ugc |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()` |  | ugc |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | ugc |

**CHECK**

- `ck_review_photos_position`: `position >= 0`

**UNIQUE**

- `uq_review_photos_position`: (review_id, position)

**Indexes**

- `ix_review_photos_review_id` (review_id)

### `saved_carts`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | orders |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | orders |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | orders |
| `picks` | `JSONB` | NOT NULL |  |  | orders |
| `created_at` | `TIMESTAMP WITHOUT TIME ZONE` | NOT NULL | app: `utc_now()` |  | orders |
| `updated_at` | `TIMESTAMP WITHOUT TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | orders |
| `reminded_at` | `TIMESTAMP WITHOUT TIME ZONE` | yes |  |  | orders |

**UNIQUE**

- `uq_saved_carts_user_producer`: (user_id, producer_id)

**Indexes**

- `ix_saved_carts_producer_id` (producer_id)
- `ix_saved_carts_updated_at` (updated_at)

### `saved_items`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | cookies |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | cookies |
| `item_type` | `VARCHAR(20)` | NOT NULL |  |  | cookies |
| `item_id` | `UUID` | NOT NULL |  |  | cookies |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | cookies |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | cookies |

**CHECK**

- `saved_items_item_type_check`: `item_type IN ('recipe', 'event', 'experience')`

**UNIQUE**

- `uq_saved_items_user_item`: (user_id, item_type, item_id)

### `search_queries`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | cookies |
| `query` | `TEXT` | NOT NULL |  |  | cookies |
| `results_count` | `INTEGER` | NOT NULL | app: `0` |  | cookies |
| `city` | `VARCHAR(80)` | yes |  |  | cookies |
| `searched_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | cookies |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | cookies |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | cookies |

### `share_links`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | not-personal |
| `code_hash` | `VARCHAR(64)` | NOT NULL |  | UNIQUE | not-personal |
| `scope` | `VARCHAR(20)` | NOT NULL |  |  | not-personal |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | not-personal |
| `expires_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | not-personal |
| `created_by` | `UUID` | yes |  | FK → `users.id` ON DELETE SET NULL | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |

**CHECK**

- `share_links_scope_check`: `scope IN ('draft_preview', 'producer_claim')`

**UNIQUE**

- `uq_share_links_code_hash`: (code_hash)

**Indexes**

- `ix_share_links_created_by` (created_by)
- `ix_share_links_expires_at` (expires_at)
- `ix_share_links_producer_id` (producer_id)

### `site_unanswered_topics_monthly`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `month` | `DATE` | NOT NULL |  | PK | not-personal |
| `topic` | `VARCHAR(30)` | NOT NULL |  | PK | not-personal |
| `asked` | `INTEGER` | NOT NULL | server: `0` |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |

### `social_posts`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | business |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | business |
| `status` | `VARCHAR(20)` | NOT NULL | server: `'queued'` |  | business |
| `scheduled_for` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | business |
| `image_url` | `VARCHAR(500)` | NOT NULL |  |  | business |
| `caption` | `TEXT` | NOT NULL |  |  | business |
| `consent_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | business |
| `collaborator` | `VARCHAR(100)` | yes |  |  | business |
| `published_via` | `VARCHAR(20)` | yes |  |  | business |
| `external_post_id` | `VARCHAR(200)` | yes |  |  | business |
| `post_url` | `VARCHAR(500)` | yes |  |  | business |
| `published_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `error` | `TEXT` | yes |  |  | business |
| `approved_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | not-personal |
| `publish_started_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | not-personal |
| `story_image_url` | `VARCHAR(500)` | yes |  |  | business |
| `story_published_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | business |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()` |  | business |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | server: `now()`<br>on update: `now()` |  | business |

**CHECK**

- `ck_social_posts_channel`: `published_via IS NULL OR published_via IN ('metricool', 'meta')`
- `ck_social_posts_failed_error`: `status <> 'failed' OR error IS NOT NULL`
- `ck_social_posts_published`: `(status = 'published') = (published_at IS NOT NULL) AND (published_at IS NULL) = (published_via IS NULL)`
- `ck_social_posts_status`: `status IN ('queued', 'published', 'cancelled', 'failed', 'skipped')`

**Indexes**

- `ix_social_posts_producer_id` (producer_id)
- `uq_social_posts_one_per_day` UNIQUE (((scheduled_for AT TIME ZONE 'Asia/Jerusalem')::date)) WHERE `status IN ('queued', 'published')`
- `uq_social_posts_one_queued` UNIQUE (producer_id) WHERE `status = 'queued'`

### `static_pages`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `slug` | `VARCHAR(50)` | NOT NULL |  | PK | not-personal |
| `title` | `VARCHAR(200)` | NOT NULL |  |  | not-personal |
| `body` | `TEXT` | NOT NULL | app: `''` |  | not-personal |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()`<br>on update: `utc_now()` |  | not-personal |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()` |  | not-personal |

### `user_phone_otp_tokens`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | technical |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | technical |
| `phone` | `VARCHAR(30)` | NOT NULL |  |  | technical |
| `code` | `VARCHAR(6)` | yes |  |  | technical |
| `code_hash` | `VARCHAR(64)` | yes |  |  | technical |
| `expires_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL |  |  | technical |
| `used` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | technical |
| `attempts` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | technical |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | technical |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | technical |

**Indexes**

- `ix_user_phone_otp_tokens_user_id` (user_id)

### `users`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | identity |
| `email` | `VARCHAR(200)` | NOT NULL |  | UNIQUE | identity |
| `name` | `VARCHAR(200)` | NOT NULL |  |  | identity |
| `password_hash` | `VARCHAR(200)` | yes |  |  | technical |
| `city` | `VARCHAR(100)` | yes |  |  | identity |
| `phone` | `VARCHAR(20)` | yes |  |  | identity |
| `role` | `VARCHAR(20)` | yes | app: `'consumer'` |  | identity |
| `producer_id` | `UUID` | yes |  | FK → `producers.id` ON DELETE SET NULL | identity |
| `google_id` | `VARCHAR(200)` | yes |  | UNIQUE | technical |
| `apple_id` | `VARCHAR(200)` | yes |  | UNIQUE | technical |
| `is_blocked` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | identity |
| `is_test` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | identity |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | yes | app: `utc_now()` |  | identity |
| `last_active_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `is_producer` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | identity |
| `avatar_url` | `VARCHAR` | yes |  |  | identity |
| `reset_token` | `VARCHAR(64)` | yes |  |  | technical |
| `reset_token_expires_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `terms_accepted_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | identity |
| `terms_version` | `VARCHAR(10)` | yes |  |  | identity |
| `token_version` | `INTEGER` | NOT NULL | server: `1`<br>app: `1` |  | technical |
| `password_changed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `email_verified` | `BOOLEAN` | NOT NULL | server: `false`<br>app: `False` |  | identity |
| `phone_verified_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | identity |
| `whatsapp_consent_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | identity |
| `email_verify_token` | `VARCHAR(64)` | yes |  |  | technical |
| `email_verify_expires` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `rescue_no_show_count` | `INTEGER` | NOT NULL | server: `0`<br>app: `0` |  | orders |
| `rescue_block_cleared_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `group_buy_block_cleared_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | orders |
| `pending_email` | `VARCHAR(200)` | yes |  |  | identity |
| `pending_email_token` | `VARCHAR(64)` | yes |  |  | technical |
| `pending_email_expires` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `pending_email_version` | `INTEGER` | yes |  |  | technical |
| `email_changed_at` | `TIMESTAMP WITH TIME ZONE` | yes |  |  | technical |
| `locale` | `VARCHAR(2)` | yes |  |  | identity |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | identity |

**CHECK**

- `users_locale_check`: `locale ~ '^[a-z]{2}$'`

**UNIQUE**

- `uq_users_apple_id`: (apple_id)
- `uq_users_email`: (email)
- `uq_users_google_id`: (google_id)

**Indexes**

- `ix_users_email_verify_token` (email_verify_token)
- `ix_users_last_active_at` (last_active_at)
- `ix_users_producer_id` (producer_id)
- `ix_users_reset_token` (reset_token)

### `waiting_alerts`

| column | type | null | default | key | privacy |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | app: `uuid4()` | PK | technical |
| `user_id` | `UUID` | NOT NULL |  | FK → `users.id` ON DELETE CASCADE | technical |
| `producer_id` | `UUID` | NOT NULL |  | FK → `producers.id` ON DELETE CASCADE | technical |
| `post_id` | `UUID` | yes |  | FK → `producer_posts.id` ON DELETE CASCADE | technical |
| `alert_type` | `VARCHAR(40)` | NOT NULL |  |  | technical |
| `content` | `JSONB` | NOT NULL |  |  | technical |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL | app: `utc_now()` |  | technical |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | yes | server: `now()`<br>app: `utc_now()`<br>on update: `utc_now()` |  | technical |

**UNIQUE**

- `uq_waiting_alerts_user_producer`: (user_id, producer_id)

**Indexes**

- `ix_waiting_alerts_post_id` (post_id)
- `ix_waiting_alerts_producer_id` (producer_id)
<!-- END GENERATED -->
