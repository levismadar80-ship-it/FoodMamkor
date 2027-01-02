# ADR-044: One catalog ingest pipeline for every source, with an open Catalog API as one of its doors — catalog and stock only, never orders

**Status:** Accepted
**Date:** 2026-12-08
**Deciders:** Sapir Levi (08/12/2026: «תבצע את הפתרון הנכון בלי קיצורי דרך … מאשרת מה שתחליט»)
**Source:** MEH-4412; the research thread «Plan Mehamakor's open catalog API» (05–08/12/2026) and its doc https://claude.ai/artifact/HT4Rdj1SmBXBmkZLTMXe9E; an independent Fable review of plan v1 (08/12).

## Context
Sapir saw how Wolt connects to every restaurant's POS through an open API plus middleware partners (HubRise, Deliverect, Otter), and asked for the right, infrastructural version of that layer for Mehamakor, sized for the leads already collected and for growth.

**How the big platforms do it.** Wolt publishes an open API; POS vendors and middleware integrate with Wolt, not the other way round ([Wolt POS integration, Israel](https://merchant.wolt.com/en/isr/learning-center/pos-integration)). Auth is OAuth 2.0; a menu push replaces the previous menu whole; item updates and stock counts are separate calls; rate limits are per venue (menu 1 per 15 minutes, inventory 1 per 5 minutes); Wolt advises against mixing a numeric stock count with a boolean in-stock flag ([Wolt Menu API](https://developer.wolt.com/docs/api/menu), [Retail assortment guide](https://developer.wolt.com/docs/retail-guide-assortment)). DoorDash additionally requires a menu *pull* endpoint and reports that integrations supporting it are about 10× likelier to activate on time ([DoorDash onboarding](https://developer.doordash.com/docs/marketplace/overview/onboarding/epm)).

**Who our businesses are.** A census of the leads sheet «לידים» on 08/12/2026 (2,544 filled rows; classified from the website column and the notes, because the sandbox cannot fetch the sites):

| Lead type | Count | Share |
|---|---|---|
| No website and no social link recorded | 1,493 | 59% |
| Instagram or Facebook only | 443 | 17% |
| Own website, platform unknown | 560 | 22% |
| Tenant of another platform (mypips 35, machine.co.il 12, yummi 11, marketeat 5) | 63 | 2.5% |
| Wix / WooCommerce / Rexail known | 7 | <1% |
| A known POS | 0 | 0 |

477 notes mention Wolt or 10bis; what they say was not checked. The largest categories are made-to-order: cakes and patisserie (378), prepared food and catering (182).

**What already exists in the repo.** Catalog import of ready rows as drafts (`backend/app/services/product_import.py`, MEH-2312); menu photo/PDF → AI rows → owner approves (`backend/app/routers/menu_import.py`, MEH-3430); an OAuth 2.1 authorization server behind the owner MCP (`backend/app/services/oauth_server.py`); moderation of product text (`backend/app/services/approved_edit_moderation.py`); per-business caps (`backend/app/limits.py`, `MAX_PRODUCTS = 100`, drafts included); a separate worker service (`backend/app/worker.py`, docs/SYSTEM_MAP.md), which today runs only the outbox and the order tick. For an imported image only the source URL is kept (`source_image_url`), never uploaded or shown, until the image-licence decision (MEH-1184, `backend/app/models/catalog.py`). Orders already exist on the site: on-site product orders (MEH-3216, docs/features/product-orders.md) and the owner MCP that reads and confirms them (`backend/app/services/mcp_owner_orders.py`).

**Hard constraints.** «מגזין, לא marketplace»; the 21/11/2026 decision not to act as a food retailer («משווק», [private folder](../legal/README.md)); manual approval of every business; publishing a page only with the business's written consent; drafts are never deleted (Sapir, 02/12/2026); schema only through Alembic, risky changes Expand-Contract (ADR-007); every table with a FK to `producers` has a cap (MEH-3022).

## Decision

### 1. One pipeline, many doors
Every source — a sheet, a CSV, a store platform, an owner-connected Instagram account, and later an outside integrator calling our API — produces the same **normalized catalog snapshot** (`CatalogSnapshot` in [`docs/api/catalog-v1.openapi.yaml`](../api/catalog-v1.openapi.yaml)). One ingest service diffs it against the products of that connection and applies the change policy below. No source writes `products` any other way. Our own connectors call the same ingest service with the same schema from day one, so the open API is exercised before anyone outside uses it.

### 2. Catalog and stock only, never orders
The API and every connector carry product facts (name, description, price, unit, variants, availability, stock) one way: from the business's system into Mehamakor. There is no scope, endpoint or connector that sends or receives orders, and nothing is written back to the business's system. Orders already flow through on-site ordering and the owner MCP; this API and its connectors never touch them. This keeps the magazine model and the 21/11 decision.

Field mapping: `available` writes `products.in_stock` (or the variant's `in_stock`) and never `is_orderable` or `daily_limit`, so on-site ordering keeps its own settings. There is no stock-count column: until one is needed, `stock_count` 0 sets `in_stock` false and more than 0 sets it true. `price` is stored as `price_min`; with `price_max` it is a range, without it an exact price.

### 3. The open API: contract now, door opens with a partner
The OpenAPI spec is written and kept current now. It is exposed to outside integrators only when a named partner exists or 20 businesses run a structured system we cannot read ourselves. Exposure adds the scopes `catalog:read`, `catalog:write` and `inventory:write` to the **existing** OAuth 2.1 server, with the owner approving each integrator on a «חיבורים» screen; it does not add a second authorization server (workflow.md Smell #1). Writes carry an `Idempotency-Key`; limits follow Wolt's shape (snapshot 1 per 15 minutes, item PATCH 1 per 15 minutes in a bucket of its own, inventory 1 per 5 minutes, per business) and answer 429 with `Retry-After`.

### 4. Change policy
- **Auto-applied:** price, availability and stock on a product that is already approved, from a structured source (sheet, CSV, platform feed, API), when the price moves less than 50% and the name still matches.
- **Proposed for review:** a new product (arrives as a draft, `is_draft`), a rename, a description change, any change from an unstructured source (AI reading of a photo, a page or a post), any price move of 50% or more. The owner reviews; the admin reviews for an unclaimed draft. Admin approval is per business in one action.
  - **Amendment 30/12/2026 (Sapir, on a card: «גם וגם»):** a new product from an owner's sheet or CSV on an approved page goes live once the AI approved its name and description, with one line in the admin's morning email. A doubt, a no, no answer, a unit or a price we could not read, a drink that may be alcoholic, or a kashrut claim with no certificate behind it stays a draft for the admin, and so does everything of a page not approved yet. A text the AI did not approve is remembered (`products.publish_hold`) and asked about again only once it changes. A draft the admin deletes is hidden, not removed, so the next read does not bring it back.
- **Missing from the snapshot:** marked out of stock, never hidden or deleted.
- **Shrink guard:** a snapshot that is empty, or smaller than 70% of the last good one, aborts the run without changing anything. The first failure pauses the connection.
- **Owner edits win:** a field the owner edited on Mehamakor is not overwritten; the owner sees the source's different value.
  - **Amendment 27/12/2026 (MEH-4467):** stock is the one field that follows the source again. A person's stock switch on Mehamakor (the product screens, «נגמר» for the day, a decline for «אזל», the AI connector) holds while the source says otherwise; once the source says the same as the site, the lock is released and stock follows the source from then on. Without it, one «נגמר» on the site would cut the product off the sheet for good.
- **One primary source per business.** Others only propose; a normalized-name match shows «already exists» instead of creating a twin.
- **Never imported automatically:** kashrut, allergens, organic and other claims (admin-approved facts, `backend/app/models/catalog.py`). A connector may set «contains alcohol» to true, never to false.
- **Caps hold:** a source with more items than `MAX_PRODUCTS` imports the first 100 in source order and the run records that it was truncated. Variants beyond the per-product cap collapse to a price range.
- **Units and prices:** the price stored is what the consumer pays. A source price that is ex-VAT or of unknown VAT status, or a unit outside the closed set, becomes a proposal. Per-500g and per-lb convert to kg.
- **Made-to-order products** (cakes, catering) get no stock sync: a price range («החל מ») and lead days.

### 5. Doors by lead type
| Leads | Door | Phase |
|---|---|---|
| 59% nothing online | weekly «מה יש השבוע» quick edit, bulk price edit, menu-photo import (exists), Google Sheet/CSV | 1–2 |
| 17% Instagram/Facebook only | the owner connects her own Instagram account; posts become proposals only. Admin drafts before outreach keep the «הוסף למהמקור» extension | 5 |
| 22% own website | a platform-detection run first (report only); a connector only for a platform with 20+ leads. Shopify and WooCommerce have public read endpoints | 1 (detect), 3 (sync) |
| 2.5% tenants of another platform | ask the platform (mypips, yummi, machine.co.il) for a feed or written permission; no fetching of tenant pages without it | 2 |
| POS and middleware | the open API; HubRise first if a partner appears, then Israeli POS vendors | 6–7 |

### 6. Safety
All fetching of outside sites runs as a new job in the worker service (a new capability, not one it has today), rate-limited per host, with an AI cost cap per business. A shared SSRF guard: https only, resolve and refuse private, link-local and metadata ranges, re-check every redirect, 5 MB and 10 s limits. Fetched text is data: it only fills schema-validated rows that pass moderation, and the model gets no tools. Only product fields are stored, never contact details, and no raw HTML outlives the run. A synced price shows «עודכן ב-<date> מהאתר של בית העסק». Images follow MEH-1184 until it is decided.

### 7. Data model (first migration, phase 2, expand only)
- `catalog_connections` — `producer_id` (FK, cascade), `kind` (`sheet` / `csv` / `mypips` / `shopify` / `woocommerce`, CHECK), `source_url`, `source_key` (normalized host or host/tenant, reusing `website_key`), `status` (`active` / `paused` / `error` / `revoked`, CHECK), `is_primary` (one per business, partial unique), `consent_at`, `consented_by`, `last_run_at`, `last_ok_at`, `failure_count`, `last_error`. Unique (`producer_id`, `kind`, `source_key`). Cap: 3 per business.
- `catalog_sync_runs` — `connection_id`, start/finish, `outcome` (`ok` / `aborted` / `error`), counts seen/created/updated/skipped, `truncated`, `snapshot_hash`, `error`. At most one open run per connection (partial unique on `finished_at IS NULL`). Purged after 90 days.
- `products` gains, all nullable: `connection_id` (FK, SET NULL), `external_id`, `source_hash`, `owner_edited_fields` (text[]), `source_seen_at`; partial unique (`connection_id`, `external_id`). `product_variants` gains a nullable `external_id`, partial unique per product (the API's `variant_external_id`).
- Built in MEH-4422 (revision `fc48a0f70c23`). Two rules the ingest card owns, not the schema: deleting a synced product hides it (`is_draft`) instead of deleting the row, so the next run does not create it again; and a merge of two pages drops the other page's connections (`services/draft_merge_policy.py` LEFT_TABLES), so its moved products stop syncing until the owner reconnects.
- Later migrations, each in the phase that needs it: `catalog_change_proposals` (phase 3, when changes to published products arrive); integrator scopes on the OAuth tables, client registration for outside integrators (today `oauth_clients.py` accepts client metadata only from Claude and ChatGPT hosts, `backend/app/services/oauth_clients.py`) and an integrator audience beside owner and customer, all on the same single OAuth server (phase 6).
Every status column gets its row in docs/STATE_MACHINES.md, the worker job and outside fetching go into docs/SYSTEM_MAP.md, and each migration waits for Sapir's OK on the revision file.

> **Amendment 24/12/2026 (Sapir, MEH-4467):** a migration that only adds (a table, a nullable column, an index) no longer waits for her. It waits for `Migrations on a copy of staging` and `squawk on new migrations`. A migration that deletes or changes existing data still waits for her. The rule is in [db.md](../../.claude/rules/db.md).

### 8. Phases and stop gates
A. This ADR and the spec (docs). 1. Quick edit, bulk price edit, platform detection (no migration). 2. First migration, ingest service, sheet/CSV, mypips with permission, admin bulk approval, run log. 3. Recurring sync for the most common structured platform, with the proposals table — **stop gate: the 21/11 legal opinion ([private folder](../legal/README.md)) is re-read against automatic price and stock sync before this phase ships.** **Passed 01/01/2027 (MEH-4821):** re-read for a daily sync of price and stock from the business's own Google Sheet, on Sapir's approval; it touches none of the points that reopen the opinion. Another platform needs its own check. 4. Owner «חיבורים» screen and review queue. 5. Owner-connected Instagram. 6. Open API exposure on the existing OAuth server — **gate: a named partner or 20 businesses on a structured system.** 7. HubRise and Israeli POS.

## Alternatives considered

**HubRise (or Deliverect) as the whole layer.**
For: one integration reaches hundreds of POS and store systems; it is the industry pattern; HubRise has a free tier and a public API ([Shopify App Store](https://apps.shopify.com/hubrise), [G2](https://www.g2.com/products/hubrise/reviews)).
Against: built around orders into a POS; no source confirms a connection to Tabit, Beecomm or Caspit; the cost falls on the business; and 0 of 2,544 leads has a known POS. It stays as phase 7 behind our own API.

**An adapter per POS / platform, built by us, without a common pipeline.**
For: each adapter is simple and free for the business; nothing generic to design.
Against: every adapter would reimplement diffing, guards, moderation and caps; the 59% with nothing online get nothing; a second and third owner of «how a product changes» (Smell #1).

**No sync: keep one-time imports and manual editing.**
For: zero new infrastructure; menu-photo import and the extension already cover onboarding; the census shows few structured sources.
Against: prices and stock on the site go stale, which is the misleading-display risk the magazine model can least afford; onboarding 2,500 leads by hand does not scale; Sapir asked for the infrastructural solution.

## Consequences
- Every later catalog feature builds against `docs/api/catalog-v1.openapi.yaml`; a change to the snapshot shape is a spec change first.
- The open API exists as a contract before it is served, so an integrator conversation can start from a published spec.
- Phase 3 cannot ship before the legal re-read; phase 6 cannot ship without a partner or the 20-business threshold.
- `MAX_PRODUCTS` and the image rule of MEH-1184 are not changed by this ADR.
