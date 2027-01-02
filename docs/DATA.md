# מהמקור — DB Schema + API

> Canonical reference for backend tables and endpoints. Read before any
> schema or routing change. Last full refresh: **April 2026** (during the
> experiences-moderation feature).
>
> The codebase is the source of truth — when this file drifts, fix this
> file. Code lives at:
> - Models: `backend/app/models/` — core tables in `models.py`, the rest one file per area (`catalog`, `engagement`, `home_products`, `events`, `analytics`, `admin_ops`, `recipes`, `rescue`); every name is importable from `app.models.models`
> - Schemas: `backend/app/schemas/` — shared field validators in `schemas.py`, the models one file per area (`registration`, `catalog`, `producer`, `producer_out`, `admin_review`, `community`, `experiences`, `recipes_outreach`, `group_buys_requests`, `events`, `reviews`, `site`); every name is importable from `app.schemas.schemas`
> - Routers: `backend/app/routers/`
>
> **Database:** PostgreSQL on Railway, **no PostGIS**. Distance queries
> use the Haversine formula against `producer_locations.lat/lng` (the
> nearest row per business — MEH-1402; since MEH-1938 chunk 5a the ONLY
> source, with no fallback to the legacy `producers.lat/lng` mirror).
> See [DEPLOYMENT.md](./DEPLOYMENT.md) for why.

---

## Tables overview

| # | Table | Purpose | Model |
|---|---|---|---|
| 1 | `producers` | Approved + pending businesses that own a public listing | `Producer` |
| 2 | `users` | Consumers, producers, admins (role column) | `User` |
| 3 | `categories` | Producer categories (6 rows seeded) | `Category` |
| 4 | `producer_categories` | Many-to-many producer↔category | `ProducerCategory` |
| 5 | `products` | Producer's catalog items | `Product` |
| 6 | `delivery_areas` | Cities a producer delivers to | `DeliveryArea` |
| 7 | `favorites` | User bookmarks on a producer | `Favorite` |
| 8 | ~~`producer_followers`~~ | Dropped in MEH-2392 (migration `e5b2d8f4a913`); interest is a favorite | — |
| 9 | `producer_reviews` | Public star+text reviews (one per user per producer); up to 3 photos each in `review_photos` (MEH-3034) | `ProducerReview` · `ReviewPhoto` |
| 10 | `home_products` | "מהמטבח של השכן" — community food listings | `HomeProduct` |
| 11 | `home_product_whatsapp_clicks` | Track when a buyer taps WhatsApp (for 24h rating prompt) | `HomeProductWhatsAppClick` |
| 12 | `home_product_ratings` | 1-5 star rating per click | `HomeProductRating` |
| 13 | `reports` | User-submitted reports on a producer | `Report` |
| 14 | `events` | Producer-hosted farm events (no moderation) | `Event` |
| 15 | `experiences` | Community-hosted workshops (**admin-moderated**) | `Experience` |
| 16 | `newsletter_subscribers` | Footer newsletter signups | `NewsletterSubscriber` |
| 17 | `contact_messages` | /about contact form submissions; deleted after 365 days. Every table's window: `docs/data/retention.tsv` (MEH-4467) | `ContactMessage` |
| 18 | `admin_settings` | Key-value admin config | `AdminSetting` |
| 19 | `static_pages` | Old slug-based content (about, terms); no route reads or edits it | `StaticPage` |
| 20 | `search_queries` | Analytics log of every smart-search query (MEH-99); deleted after 90 days | _(raw SQL, no ORM model)_ |
| 21 | `producer_recipes` | Producer-owned recipes promoting their products (admin-moderated) | `ProducerRecipe` |
| 22 | `producer_recipe_products` | Many-to-many recipe ↔ product link (same-producer enforced in router) | _(association `Table`)_ |
| 23 | `inbound_messages` | Inbound WhatsApp messages, deleted after 365 days except a phone's latest when it is an opt-out word — populated by future PR2c receiver, consumed by MEH-509 PR2b watchdog | `InboundMessage` |
| 24 | `outbound_messages` | Outbound WhatsApp sends, deleted after 30 days — one row per real send written by the send layer (MEH-771 Chunk A); `status` lifecycle `accepted`→`delivered`/`failed` reconciled via the Chunk B delivery webhook; outside production also `blocked_nonprod` rows with the would-be content in `error_message` (MEH-3402, OTP codes masked, 7-day window, deduped 24 h); `meta_message_id` (wamid) UNIQUE for idempotency. Mirrors `inbound_messages` phone-key pattern (no FK) | `OutboundMessage` |
| 25 | `producer_locations` | Physical presence points of a producer — branch / pickup / market_stand (a business can have many; e.g. 10 pickup points). Multi-location model (epic MEH-1388) | `ProducerLocation` |
| 26 | `producer_offers` | ONE owner-declared, typed, expiring offer per business — free delivery / gift / first-order / pickup discount, with an optional non-monetary threshold. At most one row ACTIVE at a time (unique partial index); superseded rows persist as history (MEH-1823) | `ProducerOffer` |
| 27 | `holiday_campaigns` | MEH-4210: holiday email campaigns to newsletter subscribers. `status` draft→approved→sending→sent, or cancelled (CHECK `ck_holiday_campaigns_status`). The calendar writes each row already approved; the hourly job sends only to rows whose `consent_version` said "פרסומת" (MEH-4467), prefixes "פרסומת: ", holds on Shabbat and holidays, at most 2 sent per 30 days | `HolidayCampaign` |
| 28 | `agent_usage_daily` | Refs MEH-2109 (07/12/2026): how often AI assistants call the MCP servers. One count per Israel day × server × assistant family (`kind='client'`, one per POST) or tool (`kind='tool'`); since 12/12 also `kind='connect'` (each `initialize`, by family) and `kind='call'` (each `tools/call`, as `family:tool`). Counts only; bounded by fixed names; the admin analytics card "סוכני AI באתר" reads only `call` and `connect` | `AgentUsageDaily` |
| 29 | `holiday_hours_reminders` | MEH-4568: the pre-holiday hours reminder. One row per business (the business id is the key); `season` is the holiday season last asked about, written when the email is claimed and sent, and when the owner answers on the signed link; `opted_out_at` stops future reminders | `HolidayHoursReminder` |
| 30 | `producer_agent_daily` | MEH-4610: how often AI assistants showed a business in the MCP search results (`kind='shown'`) or opened its card with `get_business` (`kind='opened'`). One count per business × Israel day × kind × assistant family; scripts, inspectors and readiness scanners not counted. Counts only; standard `created_at` / `updated_at`; rows go with the business (CASCADE); read by the owner's insights card "עוזרי AI הציגו אתכם" | `ProducerAgentDaily` |
| 31 | `producer_search_terms_monthly` | MEH-4613: the site searches whose results showed a business (`shown`, reported by the browser), and how many visitors then opened it from that list (`clicked`) or contacted it (`contacted`). One row per business × Israel month × term; a term with a digit, "@" or "/" is never stored, a click never creates a term, a business keeps at most 300 terms a month (MEH-4900), bots and the owner's own visits are not counted. Standard `created_at` / `updated_at`; rows go with the business (CASCADE); read by the owner's insights card "מה חיפשו כשמצאו אתכם", a term searched fewer than 5 times shown without numbers | `ProducerSearchTermMonthly` |
| 32 | `ai_visibility_runs` | AI-visibility test (13/12/2026): one row per test run of one business — the customer questions asked, what Gemini (Google Search grounding) and Claude (web search) answered about it (`results`), the card's `summary`, and the real API call counts (`gemini_calls`, `claude_calls`) that the hard day/month limits sum. `status` running → done / failed. Written only by `services/ai_visibility_runner.py` (admin trigger `POST /admin/ai-visibility/runs`); read by the owner's insights card (`ai_visibility` in `GET /producers/me/analytics`). Rows go with the business (CASCADE) | `AiVisibilityRun` |
| 33 | `saved_carts` | Refs MEH-4069: a signed-in buyer's cart at one business, mirrored from the browser (`picks` = the browser's line key → qty). One row per buyer × business (UNIQUE), at most 30 per buyer (409). An empty cart deletes it; so does an order sent since. `reminded_at` = the one reminder email went. Kept only while she has a live consent; purged 7 days after `updated_at` (`retention_purge.py`). CASCADE with the account and the business | `SavedCart` |
| 34 | `cart_reminder_consents` | Refs MEH-4069: the buyer asked for the cart reminder (s. 30A prior consent): one row per account, `consent_version` = the wording she ticked (per source: order sheet or settings), and only a current wording counts, because the earlier ones did not say "פרסומת" (MEH-4467); kept when she turns it off or unsubscribes, with `withdrawn_at` set and her saved carts deleted; `last_reminded_at` = the account's one-a-week cap. Agreeing again writes over the row; if a reminder went out under the old consent, that one is first copied to `cart_reminder_past_consents` (revision `d7a3e9c1f5b8`). CASCADE with the account | `CartReminderConsent`, `CartReminderPastConsent` |
| 35 | `producer_item_clicks_daily` | MEH-4623: how often visitors opened each product (its sheet) and each gallery photo on one business's page. One row per business × Israel day × kind (product / photo) × item; `item` is the product id or a 16-hex hash of the photo URL, never the URL. Bots, the owner and admins are not counted, and only the business's own items. Rows go with the business (CASCADE); read by the owner's insights card "מה מעניין אצלכם" | `ProducerItemClickDaily` |
| 36 | `producer_unanswered_topics_monthly` | MEH-3506: how many times customers asked the site chat about a topic one business's page does not answer. One row per business × Israel month × topic of a closed list. Counts only: no question, visitor or time of day. Cleared for a topic when the business answers it; rows go with the business (CASCADE) | `ProducerUnansweredTopicMonthly` |
| 37 | `newsletter_past_consents` | MEH-4467: what someone who left the mailing list had agreed to, kept 7 years as proof (s. 30A). Never read to pick recipients | `NewsletterPastConsent` |
| 38 | `site_unanswered_topics_monthly` | MEH-4821: how many times people asked the site chat about the site itself and it had no answer. One row per Israel month × topic of a closed list. Counts only: no question, visitor or business | `SiteUnansweredTopicMonthly` |

> **MEH-1388 — `producer_locations` (multi-location, 2026-07-21):** moves the map from one-pin-per-business to one-marker-per-location. Columns: `id` · `producer_id` (FK CASCADE) · `kind` (`branch`\|`pickup`\|`market_stand`, CHECK) · `label` · `city` · `address` · `lat` · `lng` · `opening_hours` · `phone` · `is_primary` · `location_precision` (`exact`\|`approximate`, CHECK) · `created_at`/`updated_at`. **MEH-3512 (20/11, `a3d5f7b9c1e2`):** `pickup_days` (`varchar[]`, the `DELIVERY_DAYS` names; NULL/[] = "בתיאום", renders as before) · `order_cutoff_day` + `order_cutoff_time` (the point's own "מקבלים הזמנות עד", day and HH:MM together or neither; NULL = the business `order_window`). **MEH-3593 (21/11, `f2b4d6e8a0c3`):** `pickup_note` (`text`, "הוראות איסוף" for the point; see the MEH-3593 note below). Emitted on the public `ProducerLocationOut` and the owner `ProducerLocationOwnerOut`, written by the owner and admin location CRUD (`schemas/order_cutoff.py` → Hebrew 422). The page shows "איסוף ביום…", the cutoff and "האיסוף הבא" under the point (`components/PickupSchedule.jsx`). **Expand-Contract** (ADR-007, chunk 1 `MEH-1395`): a `primary` row is backfilled from `Producer.lat/lng/city`; the old producer columns stay as a mirror during overlap. **Serialization (chunk 2 `MEH-1402`):** `ProducerListOut.locations[]` / `ProducerDetailOut.locations[]` emit `{kind, label, city, lat, lng, is_primary, precision}` plus `opening_hours` + `phone` since MEH-1509 (public — only the street `address` is withheld per MEH-829; the owner-facing `ProducerLocationOwnerOut` on the CRUD includes it). The business page renders a pickup / market-stand row's hours and, since MEH-2477, its phone as a tap-to-call link (`DeliveryBlock.jsx` `PickupRow`). **Geo (chunk 2):** "near me" distance = `MIN(Haversine)` over a correlated scalar subquery on `producer_locations`, with a `COALESCE` fallback to the producer's own `lat/lng` during the Expand overlap — **removed in MEH-1938 chunk 5a (02/09): rows are the only source, `ProducerListOut.lat/lng` are derived from the `is_primary` row (or null), the owner `PUT /producers/me` ignores `city/lat/lng`, and `producers.lat/lng` carry a `LEGACY(…, MEH-4083)` marker ahead of the chunk-5b drop**; BOTH the list query and the count query stay `DISTINCT` on `producer.id` so a multi-location business counts as **one** result, not N (the historic `_build_base_queries` trap). A delivery-only producer that has a `pickup` location now reappears on the map (controlled reversal of the MEH-213 delivery-only filter); a zero-location delivery-only producer stays hidden. **Map (chunk 3 `MEH-1412`):** per-location markers (pickup/market_stand = a secondary outline), a pickup-layer toggle (removed from /map 13/11/2026 at Sapir's call; pickup pins always draw), a location-label tooltip, and a cluster badge that counts **unique businesses** (dedup by `producerId`), not markers. **Owner CRUD (chunk 4a `MEH-1421`):** `GET/POST/PUT/DELETE /producers/me/locations` (see the API section) with an IDOR ownership 403, a single-primary invariant, and a same-city-label rule. Admin sees a read-only name/city dedup badge on `/admin/producers`; since MEH-3408 `GET /admin/producers` also returns `ProducerAdminOut.dup_name` / `dup_phone`, counted over every business in every status (`services/producer_duplicates.py`, one 2-column query), so the badge fires on a shared phone and on a twin outside the loaded filter. No PostGIS (Haversine in raw SQL, per DEPLOYMENT.md). **Town-only coordinates (MEH-2480, 28/10):** when a location is written with a `city` but no `lat/lng` — at registration (`create_primary_branch_location`) or on the owner `POST`/`PUT` — the server fills the town's seeded centre from `cities.lat/lng` (`services/city_centroid.py`, exact `name_he` first, then `city_key`) and stamps `location_precision='approximate'`. Explicit coordinates are never touched; an unknown town or a delivery-only registration (`has_physical_location=false`) still writes no row. This is how a business passes the submission gate's location requirement with no address provider at all.

> **MEH-509 PR3 (2026-05-22):** `producers.risk_score` (Integer nullable) + `producers.risk_reasoning` (Text nullable) added by migration `92afa3cb76e2`. Populated asynchronously by `app/services/producer_risk.py` via FastAPI BackgroundTasks after producer signup using Claude Haiku 4.5. NULL on both = "not scored yet OR Anthropic call failed (fail-open)". Admin-only — `ProducerAdminOut` schema surfaces them; `ProducerDetailOut` (public) intentionally does not. The admin reads them on the producer list (`RiskBadge` in `AdminProducersTable.jsx`); the separate `GET /admin/producers/{id}/risk-score` route had no caller and was deleted in MEH-3527.

> **MEH-339 (04/12, `d8b2f4a6c1e9`):** one video per business, as a LINK. `producers.video_provider` (`youtube`\|`instagram`\|`facebook`) + `video_id` (the provider key; the URL is built by `services/producer_video.py::canonical_url`, never stored) + `video_verified_at` = the approved video. `video_pending_provider` / `video_pending_id` / `video_pending_at` = an owner's link sent before 30/12/2026, awaiting review, `video_rejection_reason` = the admin's last reason, `video_status` (`unchecked`\|`ok`\|`broken`, NOT NULL default `unchecked`) + `video_checked_at` = a liveness verdict reserved for phase 2 (not built: nothing writes `ok`/`broken` yet). Approve and reject take `{provider, id}` of the reviewed video and answer 409 `video_pending_changed` when the owner swapped the link meanwhile (MEH-4251). Public `ProducerDetailOut.video` = `{provider, id, url, plays_in_page}` from the model property `Producer.video`: approved and not `broken` only; the pending columns never leave the owner / admin routes.

> **MEH-3912 (26/11):** `producers.admin_notes` ("הערות פנימיות", the admin's own note) is now READ BACK on `ProducerAdminOut` (admin GET/PUT/POST/list). It had a write path only, so the edit form reopened empty and its next save sent `""` over the note. Never on `ProducerListOut` / `ProducerDetailOut` / `ProducerOwnerOut` (asserted by name in `tests/test_meh3912_admin_notes_readback.py`).

> **MEH-4652 (20/12):** `website` and `external_order_form` moved from `ProducerDetailOut` up to `ProducerListOut` (detail still has them by inheritance). The business card, on every list, uses them to show "הזמנה באתר העסק" when the order form is on the business's own site (`CardFulfillmentLine.jsx`). Both were already public on the business page; no new data.

> **MEH-4622 (21/12):** `instagram`, `facebook` and `reservation_url` moved from `ProducerDetailOut` up to `ProducerListOut` (detail still has them by inheritance). The /map picked card shows the business's own main channel, whichever it chose (`MapPickedCardExtras.jsx` `pickedCardContact`, Sapir 21/12). All three were already public on the business page; no new data.

> **MEH-4572 (10/12):** public `ProducerDetailOut.popular_product_ids` (`list[str]`, default `[]`) = up to 4 product ids the business's customers ordered most: orders the business took (site orders and those it added by hand), in `confirmed`/`ready`/`handed` with `slot_start` in the last 60 days, counted once per order, 2+ orders each (`services/popular_products.py`). Set by the business page route only, and only while `takes_site_orders`; no buyer data, product ids only. Read by the page's "הכי מוזמנים" chip and the "הכי מוזמן" mark on up to 3 products (MEH-4863).

> **MEH-759 (ADR-022 gate 2, 2026-06-06):** `producers.declared_at` (TIMESTAMP WITH TIME ZONE, nullable, migration `a7f3e9c14d28`, Chunk A) + `producers.declaration_version` (VARCHAR(10), nullable) record the binding tier-2 licensing declaration. Chunk B stamps them in `POST /auth/register/producer` (both new-account and MEH-143 upgrade paths) when the new **required** `declaration_accepted: bool` body field is truthy — the handler 422s (`יש לאשר את הצהרת הרישוי כדי להמשיך`) when it is falsy/absent, so a producer row is only ever created with both columns set. Constant `DECLARATION_VERSION` lives in `app/constants.py`. Admin-create / Excel-import paths leave both NULL (no owner declaration). Admin-only exposure — `ProducerAdminOut` surfaces them; `ProducerDetailOut`/`ProducerListOut` (public) intentionally do not.

> **MEH-3457 (signup import ownership record, 2026-12-21):** `producers.import_consented_at` (TIMESTAMP WITH TIME ZONE, nullable) + `producers.import_source_url` (VARCHAR(500), nullable), migration `f3a8c1d5e7b9`. Stamped in `POST /auth/register/producer` (both branches) from the optional body fields `import_consented_at` / `import_source_url`, sent only when the owner imported from her site or a menu file in the signup opener and ticked its ownership box. A tick time older than 15 days or ahead of the server clock is replaced by the server time (`services/import_consent.py`). Both NULL = no import. Admin-only (`ProducerAdminOut`).

> **MEH-1995 (Amendment-13 consent evidence, 2026-08-09):** `users.terms_accepted_at` (TIMESTAMP WITH TIME ZONE, nullable, migration `b8d3e7a1c604`) + `users.terms_version` (VARCHAR(10), nullable) record acceptance of the terms of service. Deliberately shaped after the `producers.declared_at` / `declaration_version` pair above — a timestamp proves *that* someone agreed, the version proves *what* they agreed to once the wording changes. Constant `TERMS_VERSION` lives in `app/constants.py`. Stamped from the new **optional** `terms_accepted: bool` body field on `UserRegister` / `ProducerRegister` when truthy, at **all three** password paths: consumer registration, producer registration, and the MEH-143 producer **upgrade** (which mutates `current_user` rather than constructing a `User` — the upgrade renders the checkbox and hard-gates submit, so its consent event is as real as the other two). Optional rather than required so the field is additive: an omitted flag leaves both columns NULL and 422s nothing. **NULL means "no record of acceptance held", never "consent refused"** — there is deliberately NO backfill (Expand-only, ADR-007), because a retroactive timestamp would assert consent at a moment we cannot evidence, manufacturing the very proof the columns exist to provide. **The three OAuth account-creation paths (`/auth/google`, `/auth/apple`, `/auth/register/producer/oauth` step-0) leave both NULL** — those buttons are not gated by the checkbox, so no consent event occurs there; closing that is a product decision, not a code gap. **Exposed nowhere** — neither `UserOut` nor `UserAdminOut` declares them (audit-only; stricter than the sibling pair, which is admin-visible).
>
> **MEH-2080 (age self-declaration, 2026-09-06) — the field is no longer optional.** `terms_accepted: bool` is **required and must be `True`** on `UserRegister` and `ProducerRegister` (a `field_validator` refuses `False` and an omitted key alike with a Hebrew 422 — "יש לאשר את תנאי השימוש ולהצהיר על גיל 18 ומעלה"), because the single checkbox now carries two claims: acceptance of the terms **and** the 18+ self-declaration ("אני מעל גיל 18 ומסכימה ל…"). `TERMS_VERSION` moved to `2026-09-v2` so a v1 stamp is distinguishable from one that includes the age claim. No date of birth is collected (ADDENDUM-9 ruling: self-declaration only). The additive-NULL semantics above still hold for rows stamped before this change and for the three OAuth paths, which remain ungated — chunk 2 of MEH-2080.

> **MEH-3026 (2026-11-21) — `TERMS_VERSION` → `2026-11-v3`.** Terms section 2 no longer says the business holds every required licence; it says the business is responsible for finding out what it needs, and that a business without "מאומת" was not checked (legal reasoning: private folder, `docs/legal/README.md`). Rows stamped `2026-09-v2` keep naming the wording they accepted.

> **MEH-4432 (2026-12-08) — `TERMS_VERSION` → `2026-12-v4`.** Terms section 4 adds the business's responsibility for extra order addresses (MEH-4424): only people who handle its orders receive them, and customer details are kept there with the business's own care; and the business uses a customer's details only to handle the order, with no advertising without consent. The privacy policy's "הזמנות" item says the same from the customer's side. Rows stamped `2026-11-v3` keep naming the wording they accepted.

> **MEH-4437 (2026-12-08) — `TERMS_VERSION` → `2026-12-v5`.** Terms gain §12 (orders, group buys and sign-ups), §13 (reviews: shown with the first name and the last-name initial, `reviews.py::public_reviewer_name`) and §14 (orders placed through an AI assistant); contact moves to §15. Rows stamped earlier keep naming the wording they accepted.

> **MEH-4815 (2026-12-25) — `TERMS_VERSION` → `2026-12-v8`.** The business-only clauses (licensing, indemnity, customer details, pricing) moved from /terms to /terms/business (`terms_business` in the messages), which /terms §13 makes part of the terms of use. Same obligations, so no re-consent screen, as with v3–v7. Old "business terms §4" references now read "business terms §4"; /terms is renumbered 1–14.

> **MEH-4843 (2026-12-25) — `TERMS_VERSION` → `2026-12-v9`, `DECLARATION_VERSION` → `2026-12-v5`.** Clearer wording in the sign-up licensing declaration and in business terms §3 and §4, and terms §4 "declared" now describes the declaration businesses sign today. One addition: §4 names the surprise bag among what a page-only or unpaid business cannot open. No re-consent screen while nothing is billed; `SWITCH_ON_BLOCKERS` holds the notice about the bag.

> **MEH-3180 (2026-12-23, rewritten 2026-12-24) — `TERMS_VERSION` → `2026-12-v7`, and `2026-12v10` (the column holds ten characters) once joined with the two rows above (the same clauses in their new place, with v9's clearer "cancel", "unpaid" and "vat").** Business terms §4 "nochoice" has three tracks (monthly, yearly, "without a subscription"): the page-only track is gone. A business is charged only after it approves the payment terms with a tick; without it the page stays free and new paid orders stop. A price increase needs a new approval. It also says what "paid bookings" are: product orders, group-buy orders and paid sign-ups recorded in the site's tools. Same unreleased v7, so no v8. No re-consent screen, as with v3–v6.
>
> **MEH-4467 (2026-12-15, Sapir 15/12) — `TERMS_VERSION` → `2026-12-v6`.** Business terms §4 "nochoice" and "unpaid" now name what a closed business cannot open (a new paid registration or group buy) instead of "the paid tools close": product orders are not closed in a closed billing state (`capabilities.PAID_TOOL_ROUTES["product_orders"]` is empty). §12.2 says an order binds once it is approved, by the business or automatically (`product_order_create._may_auto_confirm`). No re-consent screen exists: as with v3–v5, the new string is stamped only at the next acceptance, and rows stamped earlier keep naming the wording they accepted. The same v6 (stacked PR, never released apart) also rewrites §1 (the site passes requests and approves automatically in the business's name; "אינה מתווכת" and "מציגה מידע בלבד" dropped), opens §4 "nochoice" with what a track and the notice period are; written notice is an email to the account's address, deemed received on sending), gives "unpaid" a deadline (`constants.UNPAID_SETTLE_DAYS`, 14, exported as `unpaid_settle_days`) and a good-faith dispute, and §12.2 says an automatic approval happens on sending.

> **MEH-4821 (2027-01-01) — `TERMS_VERSION` → `2026-12v18`.** §11.1 also names whoever signed up on the site for an event or workshop that took place; the site accepted them already. No re-consent: stamped on the next acceptance only.

> **MEH-4821 (2026-12-31) — `TERMS_VERSION` → `2026-12v17`.** §10.10-10.11 name the pause on ordering and on joining group buys after two no-shows, and §5 the pages that carry a report button. No re-consent: stamped on the next acceptance only.

> **MEH-4467 (2026-12-30) — `TERMS_VERSION` → `2026-12v16`.** §11.1 also names the review link a business sends; the site accepted it already. No re-consent: stamped on the next acceptance only.

> **MEH-4467 (2026-12-30) — `TERMS_VERSION` → `2026-12v15`.** The operator named in /terms, /privacy and the sender line of advertising emails (`advertising_mail.SENDER_LINE`, `notice_copy_en.SENDER_LINE`) is Sapir Schnapp. No duty or right changed, so no re-consent: stamped on the next acceptance only.

> **Refs MEH-2109 (2026-12-27) — `TERMS_VERSION` → `2026-12v14`; `oauth_grants.customer_details_since`** (migration `c7d1e5a9f3b8`, one nullable column + CHECK: owner grants only). When the owner let that app see customer details; NULL = no, so every connection made before it is off. Set on the consent page (`customer_details` in the approve body) or by `PATCH /oauth/connections/{id}`. Without it the owner tools hide a customer's name and notes (`services/mcp_customer_details.py`). Business terms §3 says what a business may do with them. No re-consent: stamped on the next acceptance only.

> **MEH-4467 (2026-12-26) — `TERMS_VERSION` → `2026-12v12`.** §3 who answers for products, workshops and events, with no release from bodily injury (Standard Contracts Law s.5(b)); §5 the report button on those pages; §7 notice before a material change; §10.6 four months to cancel for a senior citizen, a person with a disability and a new immigrant; §14 rules of conduct (new; contact is now §15); business terms §1 workshops and events. No re-consent: stamped on the next acceptance only.

> **MEH-4467 (2026-12-25) — `TERMS_VERSION` → `2026-12v11`.** §4 says what the kashrut badge means; §6.5 adds the photographer and the people in a photo; §8 leaves the place of jurisdiction to the law; §10.6 how a paid sign-up is cancelled and refunded, §10.8 returning food, §10.9 surprise bags. No re-consent: stamped on the next acceptance only.

> **MEH-2080 chunk 2 (2026-10-29) — OAuth signup from /register records the consent.** `GoogleAuthRequest` / `AppleAuthRequest` gained an **optional** `terms_accepted: bool = False`. `/register` forwards its checkbox to both buttons (read when the provider answers, not at mount); `/auth/google` and `/auth/apple` stamp `terms_accepted_at` + `TERMS_VERSION` only when it is `True` — new or existing user, same as `register_producer`. An absent/`False` flag writes nothing and erases nothing, so `/login` (no checkbox) is unchanged and its new accounts stay NULL (the honest state; a sign-in-time consent banner would need new copy). Owners are covered elsewhere: Step 2 of `/register/producer` and `/producer-claim` both stamp it, so `/auth/register/producer/oauth` step-0 is deliberately left alone.

> **MEH-762 (ADR-022 public tier contract, 2026-06-06):** `producers.verified_at` (TIMESTAMP WITH TIME ZONE, nullable, migration `f1c7b9a3e264`, Chunk 1) + `producers.verification_doc_type` (VARCHAR(20), nullable; `license`\|`exemption`\|`cosmetics`) record the tier-1 "מאומת" document review. **Chunk 2:** admin stamping via `POST /admin/producers/{id}/grant-verified` (`{doc_type}`) + `/revoke-verified`; the legacy `is_verified` column was fully retired and DROPPED in MEH-766 (writers ch3 #1420, contract ch5 #1578, column ch6 revision `d4e7a92c81b5`). **Chunk 3 public exposure:** `ProducerListOut`/`ProducerDetailOut` now carry `verification_tier` (`"verified"`\|`"declared"`\|`null` — **computed** in `_compute_verification_tier`, never stored), `verified_at` (**date granularity only** — the TIMESTAMPTZ is truncated so no time leaks), and `verification_doc_type`. Resolver (D2/D3): `verified_at` set → `"verified"`; else if no category has `requires_license` (MEH-3255; was the `LICENSE_REQUIRED_CATEGORIES` name list) → `"declared"`; else `null` (no badge, no negative label). Same predicate as `license_validation.categories_require_license`, read from the loaded categories' `requires_license`. Privacy: `verified_at`(date)/`doc_type`/`tier` are public; `declared_at`/`declaration_version`/`producer_license_number` stay admin-only (`ProducerAdminOut`, which also inherits the three public fields at date granularity).

> **MEH-2520 (2026-10-28) — the tier says only what is still true.** The resolver above is narrowed, not replaced; predicate in `app/services/verification_status.py`, shared by the schema tier and the `?verified` filter. `"verified"` additionally requires that the admin-captured `license_expires_at` (MEH-2072) is not before `israel_today()` — NULL = not captured, never expired; the business stays listed, only the badge drops, and a lapsed row counts under `?verified=false`. `"declared"` additionally requires `declared_at IS NOT NULL` — an admin-created, unclaimed business signed nothing, so it gets `null` and the "חתם על הצהרה מחייבת" line is not shown. No backfill (ADR-007): a retroactive `declared_at` would assert a signature nobody gave. Production impact, as last recorded 26/10 (not re-measured here — CC cannot query prod): 1 business, status draft, so no approved row loses a tier.

> **MEH-1011 (2026-07-03):** producer **request-changes** (completion request) flow — the non-terminal twin of reject. Two nullable `producers` columns (migration `a1b2c3d4e5f6`): `requested_changes` (TEXT — the admin's free-text feedback) + `changes_requested_at` (TIMESTAMPTZ, tz-aware). `POST /admin/producers/{id}/request-changes` (`{feedback}`, empty → 400) records the feedback, KEEPS status `pending`, emails the producer, WhatsApps the producer (**MEH-1051** — Meta-approved `producer_changes_requested_v2`, 2 body params `{name, missing}`, fail-open post-commit), and WhatsApps admin; `approve_producer` clears both columns on success. Admin-only exposure via `ProducerAdminOut` (both fields), never public `ProducerListOut`/`ProducerDetailOut`.

> **MEH-2210 chunk A (2026-09-04):** the **rejected → resubmit** loop. Three additive `producers` columns (migration `2c1033ca5745`, expand-only, no backfill): `rejection_reason_code` (VARCHAR(40), nullable — the admin's `preset_key` from `PRODUCER_REJECTION_PRESETS`, stored beside the composed text so the owner banner can branch on it; NULL on legacy rows and free-text rejections), `resubmission_count` (INTEGER NOT NULL DEFAULT 0 — history, never reset by approve), `resubmitted_at` (TIMESTAMPTZ, nullable). `POST /producers/me/request-review` now also admits `status=rejected`: cap `constants.MAX_PRODUCER_RESUBMISSIONS` (3) → 409 "הגעתן למספר השליחות המקסימלי", otherwise the same MEH-2120 completeness gate (unverified phone → 422 `missing=["phone_verified"]` — no `pending_whatsapp`, removed in MEH-2124), then `status=pending`, `resubmission_count += 1`, `resubmitted_at=now()`, admin ping "🔁 שליחה חוזרת #n". `reject` persists the code; `approve` clears `rejection_reason` + `rejection_reason_code` (symmetric with MEH-1011's clearing) and keeps the count. Exposed on `ProducerAdminOut`, `ProducerOwnerOut` and `GET /auth/me` (`producer_rejection_reason_code`, `producer_resubmission_count`). **MEH-4467:** `approve` (query) and `reject` (body) take an optional `expected_status`, the status the admin's list showed; a different one is 409 `admin_business_status_changed` and nothing is written or sent.

> **MEH-2496 (2026-10-28):** `producers.claim_link_sent_at` (`TIMESTAMPTZ`, **nullable**, migration `8600916f1942`, Expand-only, **no backfill**) — when an admin last minted an owner-claim link for the draft. `POST /admin/producers/{id}/claim-link` now loads the draft `FOR UPDATE` (serialising with a concurrent claim, which locks the `users` row and then this one — no cycle), keeps every 404/409 before any write, and stamps `now()` in the transaction that mints; a refused mint stamps nothing and a re-mint overwrites. NULL means "no link minted since the column existed" — links minted before it left no trace. It records the **latest** link only. Since MEH-4106 a re-mint also expires every earlier `/c/` code of the draft (`revoke_share_codes`), so the latest link is the only live one; a legacy `/claim/<JWT>` link is not revocable and still lives until its `exp`. Admin-only via `ProducerAdminOut.claim_link_sent_at`; absent from `ProducerListOut` / `ProducerDetailOut` / `ProducerOwnerOut`. The revision is pinned by an `ast` reader in `tests/test_meh2496_claim_link_sent_at.py` (self-tested on `2c1033ca5745` first). No new table — `EXPECTED_TABLES` unchanged.
>
> **MEH-2072 (2026-08-21):** `producers.license_expires_at` (**DATE**, nullable, migration `c3e9a1f7b204`) records the business-licence expiry the admin reads off the document at approval. Before it, `producer_license_number` recorded *that* a licence was seen and never *until when* — so the "licensed businesses only" promise was verified on day one and never again. **DATE, not TIMESTAMPTZ, and it deliberately diverges from the sibling `kashrut_expires_at`:** a licence is valid *through a calendar day*, so a timestamp would make "expires today" answer differently either side of 00:00 UTC, which in Israel falls inside the same working day; pairing the column with `israel_today()` keeps the comparison calendar-day vs calendar-day. Expand-only, **no backfill** (ADR-007) — the date lives only on a document, so `NULL` means "not captured yet" and **never** "no expiry" (the reminder query filters `IS NOT NULL`, so a NULL row is never reminded about rather than treated as expired). Admin-only exposure via `ProducerAdminOut`, never public `ProducerListOut`/`ProducerDetailOut` (MEH-530 privacy precedent); present on `ProducerUpdate` but **withheld from `_PRODUCER_WRITABLE_FIELDS`** so only the admin PUT can write it — the `google_place_id` (MEH-1490) arrangement, and for the same reason: it is a record of what the *admin* verified, so an owner-writable version would be self-certification. Deliberately **no validator** — a past date is legitimate input when the licence has already lapsed. **No enforcement anywhere:** nothing hides or un-verifies a lapsed producer; v1 is capture + remind, and auto-hiding a live business on a typo is more dangerous than the gap. Surfaced by `GET /admin/license-expiry-reminders` and edited in the admin `ProducerForm` beside the licence number ("תוקף רישיון (מהמסמך)").
>
> **MEH-1399 (2026-08-21):** the pre-approval review checklist becomes DATA, and every tick becomes an audit record (migration `d4a9c31e6f82`, two tables). Phase 1 (MEH-1396) put `docs/VERIFICATION.md`'s knowledge in front of the admin as a frozen frontend constant with session-local ticks; that left two gaps — editing an item required a deploy, and the ticks evaporated, so nothing recorded WHAT was verified before a business went live.
>
> `admin_checklist_items` — `id` UUID PK, `position` INT NOT NULL (indexed), `label` TEXT NOT NULL, `hint` TEXT NULL, `active` BOOL NOT NULL DEFAULT true, `updated_at` TIMESTAMPTZ NOT NULL DEFAULT now() with model-level `onupdate=func.now()`. Seeded in the migration with the same 7 items `frontend/lib/admin-review-checklist.js` already shipped, so the switch is a change of source and not of content; the constant itself was deleted in MEH-2954 (the migration is the only copy in the repo; the admin edits the live rows in `/admin/settings`). `position` is written as `index * 10` by the router (never accepted from the client — a client-supplied position lets two items claim one slot and makes the order depend on an unspecified tiebreak), spaced so a later insertion needs no renumbering. **Only `updated_at`, no `created_at`:** the question anyone asks of a config row is when it last changed; the audit surface is the other table.
>
> `admin_audit_log` (MEH-3306) — `id` UUID PK, `actor_id` UUID NOT NULL (indexed, **deliberately not a FK**: CASCADE would erase the record with the account, SET NULL is an UPDATE on an append-only table), `action` VARCHAR(160) NOT NULL (method + route template, e.g. `PUT /admin/users/{user_id}/role`), `target_type` VARCHAR(40) NULL, `target_id` VARCHAR(64) NULL (the first path parameter), `details` JSONB NULL (reduced before/after: a role, a status, a flag — never names, phones or free text), `ip` VARCHAR(64) NULL, `created_at` TIMESTAMPTZ NOT NULL DEFAULT now() (indexed). **One row per SUCCESSFUL change made by an admin account**: `get_current_user` (`auth.py`) schedules the write for every signed-in mutating request whose user is an admin, so it covers the `/admin` routes and equally an owner route an admin enters by an inline role check (delete an event, a review). Reads, refused requests and changes that did not go through (404/409/422) leave no row. Append-only in the code (`services/admin_audit.py` inserts; nothing updates or deletes). Not logged: telemetry sent with `get_current_user_lenient`. Fail-open: the row is written after the response, and a failed write is logged, never raised.
>
> `admin_passkeys` + `admin_recovery_codes` (MEH-3305, migration `b4f2c8e1d6a3`, expand-only) — an admin account's second factor. `admin_passkeys`: `id` UUID PK, `user_id` FK users ON DELETE CASCADE (indexed), `credential_id` BYTEA UNIQUE (one credential never signs in as two accounts), `public_key` BYTEA, `sign_count` BIGINT DEFAULT 0 (a counter that goes backwards = a cloned key), `aaguid` VARCHAR(36) NULL (authenticator model), `backup_eligible` / `backup_state` BOOLEAN DEFAULT false (a synced passkey), `transports` VARCHAR(120) NULL, `name` VARCHAR(60) NULL, `created_at`, `last_used_at` NULL. `admin_recovery_codes`: `id`, `user_id` FK CASCADE (indexed), `code_hash` VARCHAR(128) (the code is shown once and never stored), `used_at` NULL (set = spent), `created_at`. A business owner's passkeys sit in `admin_passkeys` too (MEH-4467, no migration; the table keeps its first name), with no recovery codes. A role change to or from admin, and "ניתוק בעלים", delete the account's rows in both tables (`admin_passkey.forget_all`). CASCADE on both: a deleted account leaves no usable key or code.
>
> `producer_review_checks` — `id` UUID PK, `producer_id` UUID → `producers.id` **ON DELETE CASCADE** (indexed), `item_id` UUID → `admin_checklist_items.id` **ON DELETE RESTRICT** (indexed **in its own right** — the composite unique below leads with `producer_id`, so it cannot serve the `item_id`-only lookup Postgres runs to enforce the RESTRICT on every parent DELETE), `label_snapshot` TEXT NOT NULL, `checked_by` UUID → `users.id` **ON DELETE SET NULL**, nullable, `checked_at` TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE `(producer_id, item_id)`. **An unchecked item is the ABSENCE of a row**, not a row with a false flag — "never ticked" and "ticked then un-ticked" are deliberately indistinguishable, because the ticket asks for a record of what was verified, not a keystroke log.
>
> **The three delete behaviours are each a decision.** CASCADE on the producer: the checks describe a business, and with the business gone there is nothing left to attest about. **RESTRICT on the item: this is the ticket's "no delete — deactivate only" rule enforced in the schema rather than trusted to the router** — a DELETE against an item that has ever been ticked fails at the database, so audit history cannot be destroyed by removing its subject; `active = false` is the sanctioned retirement path, and the settings UI therefore offers "הפסקת שימוש" and no bin. SET NULL on the actor: deleting an admin account must not delete the record that a check happened; a null actor is a weaker record than a named one and a far better one than none (matches the existing `users.id SET NULL` precedent).
>
> **`label_snapshot` looks redundant next to the FK and is the opposite.** The FK says WHICH item was ticked; the snapshot says what that item SAID at the moment of ticking. It is written at TICK time, never read back at display time — without it, an admin rewording an item next month would silently rewrite the meaning of every historical attestation, and the trail would describe a check nobody performed. Same reasoning as `producer_name_change_requests.current_name`.
>
> **Ticks never gate approval.** The hard gates (photo 422; the licence 422 was removed in MEH-3026) live in `admin_decisions.py::approve_producer` (rules: `services/producer_approval.py`) and are untouched; a tick is a record that a human looked, never a permission. **Re-ticking does not restamp** — an item already ticked keeps its FIRST `checked_by`/`checked_at`, or every autosave would rewrite the audit trail to the most recent page load.

> **MEH-971 chunk 3 (2026-06-28):** `ProducerAdminOut` gains a derived **`license_pending: bool`** — **computed** in `_compute_license_pending` (`@model_validator(mode="after")`), never a stored column / no migration. True iff the producer is in ≥1 category with `requires_license` (MEH-3255; was the name list) AND `producer_license_number` is empty/NULL; status-independent (an override-approved producer still shows it). Mirrors the MEH-762 `_compute_verification_tier` predicate over the already-loaded `categories` (no DB round-trip). **Admin-only** — on `ProducerAdminOut` only, NOT public `ProducerListOut`/`ProducerDetailOut`. Surfaced as the "רישיון ממתין" badge on the `/admin/producers` queue so an admin verifies the license before approving (since MEH-3026 the license no longer blocks approval; the badge only says the business will go live without "מאומת").

> **MEH-2495 (2026-10-28):** `ProducerAdminOut` gains a derived **`has_owner: bool | None`** (default `None`, so a route that forgot to hydrate it **fails closed** — the admin UI renders neither chip nor action for a non-boolean) — True iff at least one `users` row has `producer_id` = the producer (the same predicate as `producer_claim._has_owner`, which 409s the claim link). **Never stored, no migration.** Hydrated by `services/admin_producer_reads.py::attach_has_owner` in **one** `SELECT DISTINCT users.producer_id … IN (…)` per response (no N+1; DISTINCT because `users.producer_id` has no unique index) on every route that returns `ProducerAdminOut` (`GET /admin/producers`, `/pending`, `/{id}`, `PUT /{id}`, `POST`). **Admin-only** — absent from `ProducerListOut` / `ProducerDetailOut` / `ProducerOwnerOut` (asserted in `tests/test_meh2495_admin_draft_owner.py`). Drives the drafts-list chips "מחכה לבעלים" / "נקלט, בהשלמה" and the row action "העתקת הודעה עם קישור" (ownerless drafts only). The set of routes returning `ProducerAdminOut` is pinned by an OpenAPI-derived inventory test, so a sixth route has to be added — and hydrated — on purpose.

> **MEH-3409 (2026-11-19):** `ProducerAdminOut` gains a derived **`draft_missing: list[str] | None`** — for a draft its owner has claimed (`has_owner` true), the submission requirement codes still missing, from the one definition in `services/submission_gate.py::submission_missing_items` (`image` / `product` / `category` / `location` / `phone_verified`; organizers `image` / `description` / `upcoming_event` / `phone_verified`). `[]` = ready, waiting for her to submit. `None` = not a claimed draft, or a route that does not hydrate it. **Never stored, no migration.** Hydrated by `services/admin_draft_missing.py::attach_draft_missing` on `GET /admin/producers` only, after `services/admin_producer_reads.py::attach_has_owner`; organizer drafts' upcoming events are counted in **one** `COUNT … GROUP BY producer_id` for the page (tests/test_meh3409_admin_draft_missing.py pins the query count). Admin-only.

> **MEH-2974 (2026-11-12):** owner invite for a business an admin built end to end. Eleven nullable columns on `producers` (migration `a7f3c2e94d18`, Expand-only, **no backfill**, `EXPECTED_TABLES` unchanged): `owner_invite_email` / `owner_invite_name` (`VARCHAR(200)`), `owner_invite_token_hash` (`VARCHAR(64)`, **indexed**), `owner_invite_expires_at` / `owner_invite_sent_at` / `owner_invite_accepted_at` (`TIMESTAMPTZ`), `owner_invite_consent_note` (`TEXT`), `owner_invite_created_by` (`UUID` FK `users.id` `ON DELETE SET NULL`), and the three the card's v3 revision added for the email code — `owner_invite_code_hash` (`VARCHAR(64)`), `owner_invite_code_expires_at` (`TIMESTAMPTZ`), `owner_invite_code_attempts` (`INTEGER`). The three joined revision `a7f3c2e94d18` rather than chaining a second one because it had not shipped: nothing had run `upgrade head` against it outside a scratch database, so there was no deployed schema to expand FROM. Columns rather than a table for the same reason as `f4a1e9c3b7d2` and `c4e81b7a2f96` — `EXPECTED_TABLES` lives in a workflow file CC cannot edit — and because a business has at most ONE outstanding invite: re-inviting REPLACES the token, which is also how an outstanding link is revoked. **Only the sha256 hex of the link token is stored**, so a reader of the database cannot accept an invite; the raw token exists only in the creating response and in the email, and `owner_invite_token_hash` is on **no** schema at all. The FK carries `use_alter=True` and an explicit name (`fk_producers_owner_invite_created_by_users`): `users.producer_id` already references `producers`, so this closes a cycle and an unnamed constraint makes SQLAlchemy's `drop_all` raise `CircularDependencyError` — which breaks `conftest._bootstrap_schema` and therefore the whole pytest suite. The same cycle is why `User.producer` now carries `foreign_keys="User.producer_id"`. `ProducerAdminOut` exposes six of the eleven plus a derived **`owner: {name, email} | None`**, hydrated beside `has_owner` in that same single query (a `relationship` would be read per row by Pydantic and reintroduce the N+1 MEH-2541 removed); `owner_invite_token_hash` and `owner_invite_created_by` are on no response shape, asserted structurally against `backend/openapi.json`. Onboarding follow-ups now count from `COALESCE(owner_invite_accepted_at, created_at)` — a self-registered business is byte-identical, an admin-built one counts from the day its owner arrived. **Suspending a live page revokes any outstanding invite on it** (`admin.py::toggle_producer_status`): `inactive` otherwise means two things the row cannot tell apart — hidden-while-building and taken-down — and acceptance publishes the first, so a week-old link could put a suspended page back on the site. An ACCEPTED invite is left alone; the consent note, `created_by` and `sent_at` survive either way. **v3 also widened the precondition**: an invite may be created for a business that is `approved` OR `inactive` (hidden), and accepting a hidden one flips it to `approved` in the same statement that claims the token — the owner's approval is what publishes the page, and IndexNow is pinged only on that real transition.

> **MEH-4443 (2026-12):** text that is too long for its column is refused as a 422 before it reaches the database: every request field carries the `max_length` of the column it fills, and a `DataError` that still gets through (SQLSTATE 22001) becomes a 422 with code `text_too_long` (params `max`, from the Postgres message) or `text_too_long_plain` (`app/db_errors.py`, answered as a problem document when asked), not a 500. The forms read the same limits from `frontend/lib/server-constants.json` (`field_max`, generated from the schemas by `scripts/shared_constants.py`). A number or time Postgres cannot hold (SQLSTATE 22003, 22008, 22009) and a NUL character answer a plain Hebrew 422 there too (MEH-4467, found by `scripts/ops/api_fuzz.sh`).
>
> **MEH-4443 (21/12/2026, revision `87f92b7a76b5`):** eight free-text `Text` columns also carry a database CHECK at the largest length their API schema accepts: `producer_reviews.body` 500 and `.reply` 1000, `rescue_reviews.comment` 500, `product_orders.note` and `.proposal_note` 500, `product_order_events.note` 500, `reports.reason` 500, `contact_messages.message` 5100 (5000 typed + the stored "נושא:" prefix). `char_length` counts characters, as `max_length` does. So a writer that skips the schema (a script, an import) cannot store more. The API never reaches them, so a hit is an IntegrityError (500), a bug in the new writer. Columns with an uncapped writer (opening hours, admin notes, static pages) or a composed value (delivery address) have none. `tests/test_meh4443_text_length_checks.py` holds the limits equal to the schemas.

> **MEH-4467 (23/12/2026, revision `f4d8b1e6a3c9`):** a negative price, fee, order minimum or quantity, and a star rating outside 1 to 5, are refused by the database too. One CHECK per table, `ck_<table>_amounts`, on the 13 tables that had none; the exact rule is on each table's `CHECK` line in [DB_SCHEMA.md](./DB_SCHEMA.md). The schemas already refused these with a 422, except an event's `max_participants`, which now has `ge=0` (0 stays legal). `tests/test_meh4467_amount_checks.py` fails on a new amount column with no CHECK.

> **MEH-1255 (2026-07-17):** delivery-exclusion mode ("משלוחים לכל הארץ חוץ מ:"). `producers.delivery_excluded_cities` (`TEXT[] NOT NULL DEFAULT '{}'`, migration `e7c4b1f95a2d`) holds the cities a nationwide-delivery producer does NOT ship to (ShipperHQ include/exclude zone model). CHECK `delivery_excluded_requires_nationwide` (`delivery_nationwide OR delivery_excluded_cities = '{}'`) keeps it empty unless nationwide — the sibling of `delivery_nationwide_xor_cities`. Schema (`ProducerUpdate`/`ProducerAdminCreate`) validators reject an exclusion list without nationwide; partial-update effective-state (list sent alone, or nationwide switched off over a stored list) is guarded in the routers (`app/services/delivery_validation.py`) so it 422s instead of a DB CHECK 500 — detail `{code: "excluded_requires_nationwide", message: "ערים מוחרגות אפשריות רק עם משלוחים לכל הארץ", params: {}}` since MEH-1943 chunk 3 (its MEH-1879 sibling: `nationwide_requires_delivery`, and since MEH-3977 `location_mode_required`); the owner DeliveryCard and admin ProducerForm resolve the code to `dashboard.producer.delivery.errors.<code>` (`lib/delivery-errors.js`, whose code list is generated from the three `*_DETAIL` dicts into `frontend/lib/server-constants.json`). **Public** — `ProducerListOut`/`ProducerDetailOut` carry `delivery_excluded_cities` so `DeliveryBlock` renders "משלוחים לכל הארץ (למעט …)". **Consumer filter:** `GET /producers?delivery_city=X` (`producer_listing.py`) switched from an inner `JOIN delivery_areas` to `NOT X = ANY(delivery_excluded_cities) AND (EXISTS (…) OR delivery_nationwide)` (an excluded city beats a row of its own, MEH-4821) — a nationwide producer now matches any city except its exclusions (previously nationwide producers were never returned by the city filter, their `delivery_areas` being empty by the XOR).

> **MEH-1291 (2026-07-18):** producer freshness signal. `producers.updated_at` (`TIMESTAMP WITH TIME ZONE`, **nullable**, migration `a3f1c9d2e4b7`, Chunk A) is stamped by the model-level `onupdate=func.now()` (`models.py`) on every real producer UPDATE — owner edits (`producer_me.py:update_my_producer`) and admin edits (`admin.py:admin_update_producer`), both of which load the ORM object + `setattr` + `commit` (a bulk `update()` execute would skip the stamp — no such path exists on producers). **No `server_default`, NO backfill** (ADR-007 Expand-only): the column stays NULL for producers never edited since the migration, so the public "עודכן לאחרונה: {חודש שנה}" line renders nothing for them (honest signal). **Public** — `ProducerDetailOut` (Chunk B) carries `updated_at` read-only; since MEH-4455 (08/12) `ProducerListOut` carries it too (the detail inherits it), so `frontend/app/sitemap.js` emits it as `<lastmod>` on business pages — a NULL emits none. Rendered as a modest month-year footnote at the page end (`ProducerSections.jsx`, `frontend/lib/format-date.js` → he-IL/en-US).

> **MEH-1644 (2026-07-27):** structured delivery-day capture. `delivery_areas.delivery_day` (existing column, NO migration) gains a **write-path whitelist**: `DeliveryAreaCreate.delivery_day` is a `DeliveryDayField` (`schemas.py` — canonical bare Hebrew day names `DELIVERY_DAYS = ["ראשון".."שבת"]`; blank → `None`; anything else 422 `יום משלוח לא מוכר`). `None` stays legal = "בתיאום מראש". **Expand-only:** `DeliveryAreaOut` carries NO whitelist — legacy free-text rows still serialize until Sapir runs `scripts/normalize_delivery_days.py` (dry-run by default, `--apply` to write, refuses non-localhost `DATABASE_URL` without `--allow-remote`). **New owner write path:** `PUT /producers/me` now accepts `delivery_areas: [DeliveryAreaCreate]` (structured rows: city · min_order · delivery_day) — takes precedence over the flat `delivery_area_cities` when both are sent; the nationwide-XOR covers the rows field too (`ProducerUpdate._validate_location_mode`). The dashboard `DeliveryCard` saves rows (per-city day select from `frontend/lib/delivery-days.js`, the frontend mirror of `DELIVERY_DAYS`) and preserves registration-captured `min_order` (the flat delete+insert path used to wipe it). Admin form still uses the flat list (no day input). New-city `delivery_area` alerts (MEH-54/MEH-1360) fire identically on both paths.

> **MEH-1883 (2026-08-04):** timezone sweep — four public read paths moved from the server clock to the Israel calendar day. `date.today()` returns the **UTC** date on Railway, so for the ~3 hours between Israeli midnight and 03:00 the backend still believed it was yesterday. Four call-sites were affected, all comparing against a plain `Date` column: the vacation auto-clear on `ProducerListOut` (a business whose `vacation_until` had passed stayed `on_vacation`, and therefore stayed **hidden from the listings**, until the server clock caught up), and the three "upcoming" filters on `GET /events` (×2) and `GET /experiences` (an event happening today dropped out of the public feed at 21:00 the evening before). All four now call `israel_today()` (`app/utils/clock.py`), which the **write** path had used since AUD-039/040 — the two halves of the same feature had disagreed for three hours a night. No schema change, no migration; response *shapes* are unchanged, only which calendar day the comparison uses. **Two further `date.today()` call-sites were deliberately NOT swept** — the 30-day analytics windows in `producer_me.py` and `admin_extra.py`. Their day buckets come from `func.date(<naive UTC timestamp column>)`, i.e. UTC dates, so converting only the Python label would have put Israel-dated labels on UTC-bucketed counts. Making those correct means converting the SQL bucketing too, which changes every existing number and is its own ticket.

> **MEH-3219 B5 (2026-11-14):** the catalog default-hide rule (`catalog_default_availability_condition`, `services/producer_listing.py`) now reads `vacation_until` too. MEH-1883 fixed the *response* auto-clear, but the SQL filter behind `/producers`, `/producers/count`, `/producers/cities`, `/producers/random` and `/stats` still hid every `on_vacation` row, so a business whose return date had passed stayed off every browse surface until its owner flipped the switch by hand. Rule now: hidden only while `vacation_until >= israel_today()` (or NULL). No schema change.

> **MEH-3219 B12 (2026-11-14):** a recurring experience (`is_recurring`) stores its FIRST occasion in `event_date`. `GET /experiences` (and the nav count that shares `listed_experiences_query`) and `POST /experiences/{id}/registrations` now treat it as live after that date, as the host cap already did; a cancelled one (`is_active=false`) still drops out / answers 409. The 30-day registration purge ages a recurring experience's sign-ups by their own `created_at` instead of the experience date. No schema change.

> **MEH-1880 (2026-08-04):** `order_window` joins the **list** contract. The JSONB column (MEH-1543, migration `f4a1e9c3b7d2`; per-day range LIST since MEH-1869) was serialized on `ProducerDetailOut` only, so no listing surface — home grid, `/producers`, `/map` cards, `/favorites` — could tell whether a business is accepting orders right now. `ProducerListOut` now carries `order_window: dict | None` (Detail inherits it, the MEH-1823 `active_offer` / MEH-1577 `delivery_fee` precedent). **Serializer-only:** the column already existed, so there is **no Alembic revision** and `EXPECTED_TABLES` is unchanged; a producer that never set a window serves an explicit `null`, not a missing key. **Frontend contract, and the part that is easy to miss:** `lib/schemas.js` `ProducerListSchema` had to declare it in the same PR — `z.object` strips undeclared keys, so on the two Zod-parsed feeds the field would have arrived and been discarded in silence (the MEH-826 / 901 / 902 / 1704 / 1719 / 1823 mechanism). **UI:** `ProducerCard` renders one derived line while the business declares a window: "פתוח להזמנות · עד {שעה}" when it is open now, and the business page's closed copy (`orders_closed`, or `preorder` when `takes_site_orders`) when it is closed (Sapir 09/12: always a line, so the card height never changes); null / on-vacation render no node. Decided from the render moment (`useNow`), so it is in the server HTML and hydration agrees.

> **MEH-1889 chunk A (2026-09-04):** `producers.special_hours` — a nullable **JSONB** column (migration `c4e81b7a2f96`, expand-only; `EXPECTED_TABLES` unchanged — a column, not a table) holding per-DATE overrides above the weekly hours axes: `{"2026-09-22": {"ranges": [{"open": "09:00", "close": "13:00"}], "note": "ערב ראש השנה"}}`, where `"ranges": []` means **closed** on that date. **ORDER-AXIS AUTHORITATIVE, and this is the load-bearing part:** `ranges` overrides `order_window` on that date and nothing else. It does **not** override `opening_hours`, because that column is unbounded free text (`models.py:380`, MEH-102) and there is no arithmetic to do against free text — the same split `services/producer_listing.py:508-514` already draws ("`opening_hours` is when the shop is staffed; `order_window` is when the owner said she takes orders"). `note` is **display only**; the store-hours surface renders it and derives nothing from it, which is why JSON-LD (`lib/seo.js:311`, built from `resolveStoreHours()`) is unaffected by this chunk. **Range validation is `_validate_order_day` REUSED VERBATIM**, so `special_hours` and `order_window` cannot drift on what a valid range is. **chunk A is storage + validation only** — reader precedence, the editor, the holiday-suggestion chips and the `today-30` retention rule are all chunk B, and `special_hours` is deliberately **not** in `_PRODUCER_WRITABLE_FIELDS` until the editor ships with it.

> **MEH-3484 (2026-11-20) — delivery zones, several days per city:** migration `f2c6a8e4b0d7` (on `e4b8d2f6a1c3`; expand-only, four NULLable columns, no backfill, no table, `EXPECTED_TABLES` unchanged) adds `producers.delivery_zones` (JSONB NULL, `[{name, delivery_days, min_order, delivery_fee, free_delivery_above}]`, ≤ 20 zones, name ≤ 40), `delivery_areas.zone_name` (varchar(40) NULL — membership, stored once), `delivery_areas.delivery_days` (varchar(10)[] NULL; NULL = read `delivery_day`) and `delivery_areas.free_delivery_above` (int NULL; NULL = the business-level threshold). **Write:** `PUT /producers/me` and `PUT /admin/producers/{id}` take `delivery_zones` `[{name, cities[], delivery_days[], min_order, delivery_fee, free_delivery_above}]` — omitted = zones and memberships stay; `[]` = no zones (each city keeps the values it had, the zone threshold goes). Each `delivery_areas` row (`DeliveryAreaCreate`) also takes `delivery_days[]`; `delivery_day` is then written as the first day so single-day readers answer as before. `services/delivery_zones.py` is the one writer: it stores the zone and COPIES its days / minimum / fee / threshold onto each of its cities' rows (a zone city with no row gets one), so the public page, DeliveryChecker, the "משלוחים" filter and the order flow read a city row exactly as before, and a business without zones is untouched. **422 (Hebrew):** a city in two zones, a zone without a name, two zones with one name, an unknown day, money out of range, more than 20 zones (`MAX_DELIVERY_ZONES`) or 100 cities in a zone (`MAX_CITIES_PER_ZONE`), nationwide together with zone cities (lifted in MEH-3511). **Read:** `DeliveryAreaOut` gains `delivery_days` (`[delivery_day]` for an older row), `zone_name`, `free_delivery_above`; `ProducerOwnerOut` / `ProducerAdminOut` gain `delivery_zones` with each zone's `cities`. The day filter (`?delivery_days=`) matches any of a city's days. The order flow's free-delivery threshold is the city's zone threshold, else the business's.

> **MEH-3511 (2026-11-20) — delivery zones stage 2: delivery time, own cutoff, nationwide zones:** migration `b4e6a8c0d2f3` (on `a3d5f7b9c1e2`; expand-only, seven NULLable columns, no backfill) adds `producers.delivery_days_min` / `delivery_days_max` (smallint, business days, the business default) and `producers.delivery_min_order` (int, the business-wide minimum), and `delivery_areas.delivery_days_min` / `delivery_days_max` / `order_cutoff_day` / `order_cutoff_time` (copied from the city's zone; no per-city editor). **Write:** `PUT /producers/me` and `PUT /admin/producers/{id}` take the three producer fields; each `delivery_zones` item also takes `delivery_days_min`, `delivery_days_max`, `order_cutoff_day`, `order_cutoff_time`. **422 (Hebrew, `schemas/delivery_time.py` · `schemas/order_cutoff.py`):** a day count outside 1..30, "from" above "to", a bad HH:MM, an unknown day, half a cutoff. **Nationwide + zones is now allowed** (the MEH-3484 422 is gone): a nationwide business may hold zones — "אזורים בתנאים אחרים", cities picked freely — whose cities get `delivery_areas` rows; a nationwide business with zones keeps only zone rows, one without zones is untouched. **Read:** `ProducerOut` gains the three producer fields; `DeliveryAreaOut` and the zone items gain the four. The page shows "מגיע תוך …ימי עסקים", the minimum and "מקבלים הזמנות עד" per city / zone (`components/DeliveryTerms.jsx`) and the nationwide zones under "כל הארץ" (`components/NationwideZones.jsx`); DeliveryChecker answers a zone city with the zone's terms; "המשלוח הבא" (MEH-3485) uses the zone cutoff when there is one. The order flow's minimum is the city's, else `delivery_min_order`. A business that fills none of these renders and answers exactly as before.

> **MEH-4478 (2026-12-10) — place features:** `producer_locations.place_features` (`varchar(30)[]`, nullable, Alembic `e7c1a5d9b3f2`, expand-only). What a visitor finds at the place, declared by the business: a closed list `app.constants.PLACE_FEATURES` (`dine_in`, `takeaway`, `outdoor_seating`, `kid_friendly`, `dogs_allowed`, `accessible_entrance`, `accessible_parking`, `accessible_restroom`), checked by `ProducerLocationCreate` / `ProducerLocationUpdate` (an unknown key is 422 in Hebrew; kept once each, in the list's order; `[]` clears). Read on `ProducerLocationOwnerOut` and on the public `ProducerLocationOut`.

> **MEH-4564 follow-up (2026-12-23) — TikTok page:** `producers.tiktok` (String 200, nullable, Alembic `a5c7e1d9b3f4`, expand-only). Owner-writable on `PUT /producers/me` and admin-writable. A handle or any TikTok link is stored as `https://www.tiktok.com/@name` (a short app link is kept); anything else is a 422. Public on `ProducerDetailOut` and the organizer page. `"tiktok"` joins the `POST /producers/{id}/contact-click` methods; it is a link only, not in `CONTACT_METHODS`.

> **MEH-4564 (2026-12-10) — table-booking link:** `producers.reservation_url` (String 500, nullable, Alembic `d4b8e2f6a1c3`, expand-only). Owner-writable on `PUT /producers/me` and admin-writable; http(s) only and never a Mehamakor link (same guards as `external_order_form`). Public on `ProducerDetailOut`. `"reservation"` joins `app.constants.CONTACT_METHODS` (last in the fallback order) and the `POST /producers/{id}/contact-click` methods.

> **MEH-3625 (2026-12-23) — two people editing one record:** no migration, no response change. The edit routes of a business (owner and admin), product, location, event and workshop accept an optional `seen`: the values the form was opened with, as its GET sent them (at most 100 keys). Per field, under a lock (`services/edit_conflict.py`): changed only by the other editor → kept; changed by both, or two halves of one linked group (coordinates, a phone and its label, a date and its hours) → 409 `{code: "edit_conflict", message}` and nothing is saved. A body without `seen` (one-field toggles, the AI connector) saves as before. A workshop date that has started is not a change. The routes that take a whole list or object follow the same rule, compared as a unit: product variants (`PUT /products/{id}/variants`), menu groups (`PUT …/product-groups`), the bag list (`PUT /producers/me/rescue/typical-items`), recipes, static pages, the review checklist and `PUT /admin/settings` (its `seen` is a key of the body). Whether and where a business delivers (the switches, cities, zones and excluded cities) is one linked group; the fee, minimum and lead time compare on their own. Special hours ignore dates that passed and the ranges of "as usual" dates. Since 24/12 so do the order settings (`PUT /producers/me/order-settings`; the automatic confirmation and its cap are one group, "open for orders" and the business number are another, and so are the shipping fields), the order hours (`PUT …/order-windows`, the week as a unit, order of rows ignored), a FAQ answer (`PUT …/faqs/{id}`; question and answer are one group), the add-on groups and which products carry them, and a point's bag routine (`PUT …/rescue/locations/{id}/schedule`; `seen` with only nulls = there was no routine, and one that was removed since answers 409). Not covered (saved as before): one-field switches, product order (its own 409) and group-buy settings (they send only what changed).
> **MEH-3999 (2026-11-29) — no link back to Mehamakor:** the owner `PUT /producers/me` answers 422 `{code: "own_page_link", message, params: {field}}` (Hebrew) when `website` or `external_order_form` is set to a NEW link whose host is `mehamakor.co.il` / `mehamakor.online` or a subdomain (`services/own_page_link.py`). A value already stored (compared stripped) still saves; the admin `PUT /admin/producers/{id}` is not checked. No schema change.
> **MEH-4077 (2026-11-30) — the duplicate-business check on two more paths:** no route, schema or response change. `POST /producers` (a signed-in user creates a draft; route deleted by MEH-4139) and the owner `PUT /producers/me` now queue the same one admin email as signup and submit-for-review (`services/business_identity.py` → `queue_identity_alerts`, moments `create` / `edit`; `create` left with the route, MEH-4139). The owner's own account (`PATCH /users/me`, phone or email) counts too, since a business's identity includes its accounts. The edit looks only when the body carries a contact field (`CONTACT_FIELDS`: phone, secondary_phone, contact_email, instagram, website, facebook) and names only businesses that did not match before the save (`skip_ids`). None blocks the caller; a failed lookup is logged, rolls back only its own savepoint, and the write stands. `scripts/checks/identity-check-guard.sh` fails a new `Producer(` construction under `backend/app` that is not paired with a file running the check. Pinned by `tests/test_meh4077_identity_create_edit.py`.

> **MEH-4089 (2026-12-01) — the nightly duplicate-business scan:** no route, schema or response change. A scheduled job (`_run_identity_scan_job`, 03:15 UTC) compares every real business with every other one through the same rule (`services/identity_nightly_scan.py` → `business_identity._match`; test businesses left out) and emails the admin ONE list of the pairs not reported before (at most 10 named, the rest counted). No new pair → no email. The pairs already emailed live in `admin_settings` under the key `identity_scan_reported` (a JSON list of `id:id`); the list is replaced by tonight's pairs only after a sent email or when nothing is new, so a fixed pair is forgotten and a failed send is retried the next night. Pinned by `tests/test_meh4089_identity_nightly_scan.py`.

> **MEH-3977 (2026-12-03) — the nightly "אולי מבית" scan:** no route, schema or response change. The same job (`_run_identity_scan_job`), in its own `try`, runs `services/product_source_scan.py`: every product, business description and `partner_stores` list of a real business (drafts included, test rows left out) is read against every live business through `product_source_match.reasons_for`, and each (seller, maker) pair not reported before is one line in the admin's 08:00 digest ("כדאי לבדוק", at most 10; the rest are counted and named on later nights). A shop's products, its description and the maker's "נמכר גם דרך" list all fold into that one line. A product already linked (`source_producer_id`) is skipped, and so are two pages that share a phone, Instagram or website (the identity scan reports those). No `ADMIN_EMAIL` → nothing is queued or saved. The pairs already reported live in `admin_settings` under `product_source_scan_reported` (a JSON list of `seller:maker`). Pinned by `tests/test_meh3977_product_source_scan.py`.
> **MEH-3883 (2026-12-02) — shared links no longer pair businesses:** no route, schema or response change. In `services/business_identity.py`, a website on an ordering platform where the business is the path (`_PATH_TENANT_HOSTS`: `mypips.app`) keys on host + first path segment, and the platform home page keys on nothing. A Facebook `groups/…` link names no business. A host that `PLATFORM_TENANTS_MIN` (3) businesses use, each under a different first path segment, is treated as such a platform too, with the business being checked counted as well. Duplicate pages of one business on its own domain share the host with the same path or none, so they still pair. This applies to the signup check, the admin create 409, the alerts and the nightly scan alike. Pinned by `tests/test_meh3883_shared_platform_links.py`.

> **MEH-3999 follow-up (2026-11-29) — the owner read says whether she takes orders:** `GET /producers/me` fills `ProducerOwnerOut.takes_site_orders` (already on the schema, inherited from `ProducerDetailOut`, default false) with the public page's answer (`services/product_order_menu.attach_takes_site_orders`; no query while `PRODUCT_ORDERS_ENABLED` is off). The contact-card preview in "עריכה" reads it. No schema change.

> **MEH-3055 (2026-11-13) — product order and product groups:** migration `b7d4e2a9c615` (on `e3a5c1d7f904`; expand-only, no backfill, no table, `EXPECTED_TABLES` unchanged) adds `products.position` (int NULL — the owner's order, 0-based; NULL = never ordered), `products.group_id` (varchar(36) NULL, no FK — an id in the business's list) and `producers.product_groups` (JSONB NULL, ordered `[{id, name}]`, ≤ 20, name ≤ 40). Owner routes 👤 in `routers/product_organize.py`: `GET`/`PUT /producers/me/product-groups` (PUT replaces the whole ordered list — add without id, rename, reorder, delete by omission; products of a removed group become ungrouped; 60/hour), `PUT /producers/me/product-order` (`product_ids` must be exactly the business's products, else 409 Hebrew; 120/hour), `PUT /producers/me/products/{id}/group` (`group_id` or null; unknown group or another business's product → 404; 120/hour). Read on `ProductOut.position/group_id` and `ProducerDetailOut.product_groups` (`[]` when NULL). Display order has one owner: `frontend/lib/product-display-order.js` (owner order, else photos first; grouped products laid out by group, ungrouped last). The public page shows group chips only when 2+ groups hold products. **MEH-3477:** `PUT /producers/me/product-groups/assign` `{moves: [{group_id|null, product_ids[]}]}` (≤ 21 moves, ≤ 100 products in all, each once, else 422) moves many products in one all-or-nothing transaction under the producer lock; an unknown group or a product outside the business (or a draft) → 404 and nothing changes; 120/hour. **MEH-3478:** `POST /producers/me/product-groups/suggest` (no body) asks Claude (`AI_MENU_MODEL`, `services/group_suggester.py`) to group the products that are in no live group, from their names, and answers `{groups: [{id|null, name, product_ids}]}` — `id` set when the name matches an existing group; new groups stop at the room left under 20; nothing is saved; no key or a failed call → 503 Hebrew; 10/hour per IP and **10/day per business** (MEH-3497). Both have admin twins under `/admin/producers/{producer_id}/…` with drafts in scope (suggest 30/hour).

> **MEH-2936 (2026-11-19) — what a product's price is per:** no new column. `products.price_unit` and the order-line snapshot `product_order_items.price_unit` widen their CHECK to `unit · kg · 100g · bottle · box` (migration `c7e2a9d4f1b8`, expand-only; downgrade fails while a bottle/box row exists). `POST /producers/me/products` and `PUT /producers/me/products/{id}` accept `price_unit` (default `unit`; omitted on PUT keeps it; explicit null → 422), and every product read returns it. Only `kg` / `100g` make an exact price an estimate in orders (`WEIGHED_PRICE_UNITS`); bottle and box count like `unit`. One vocabulary: `PRODUCT_PRICE_UNITS` in `app/models/product_orders.py`, mirrored by `frontend/lib/product-price.js` and checked by `tests/test_meh2936_product_unit.py`.

> **MEH-3474 (2026-11-20) — "למארז":** the same CHECK on both tables widens again to `unit · kg · 100g · bottle · box · pack` (migration `e4b8d2f6a1c3`, expand-only; downgrade fails while a pack row exists). `pack` counts like `unit` in orders. The admin import now maps "מארז" / "למארז" / package / pack to `pack` (it used to store them as `unit`); existing products are not rewritten. Pinned by `tests/test_meh3474_pack_unit.py`.

> **MEH-4271 (2026-12-04) — customer-praise screenshots:** migration `f1a3c5e7b9d2` (on `7b2e4c9a1d58` since train 8, written on `fc48a0f70c23`; expand-only, no new table) adds `producers.testimonial_images` (JSONB NULL, ordered `[{id, url, status, created_at}]`, status `pending`/`approved`/`rejected`, ≤ `MAX_TESTIMONIAL_IMAGES` = 10). Owner routes 👤 in `routers/testimonials.py`: `GET /producers/me/testimonials` (all, with status), `POST /producers/me/testimonials` (multipart `file`; same 5 MB cap and magic-byte sniff as `/upload/image`, stored in our R2 bucket under `people/praise/`, MEH-4839; born `pending`; full list → 409 `testimonial_cap` before anything is uploaded; 30/hour), `DELETE /producers/me/testimonials/{testimonial_id}` (another business's id → 404 `testimonial_not_found`; 60/hour; the file is destroyed after the commit). The column is in the `image_refs` registry (`JSONB_URL_SOURCES`), so the orphan sweep keeps every stored screenshot. Admin 🔒: `GET /admin/testimonials?status=pending|approved` (businesses with a screenshot in that status, oldest first, as `{producer_id, producer_name, items}`; `approved` is the take-down view), `PUT /admin/producers/{producer_id}/testimonials/{testimonial_id}` `{status: approved|rejected}`. Public read: `ProducerDetailOut.testimonial_images` = the **approved URLs only**. Not a review: never in `avg_rating`, `reviews_count` or review JSON-LD. `GET /admin/dashboard` stats carry `pending_testimonials` (businesses with a pending screenshot), which shows the `/admin/testimonials` queue in the admin menu. The owner's card lives on `/producer/dashboard/reviews`.
> **MEH-4423 (2026-12-08) — six more units:** the same CHECK on both tables widens to `… · pack · jar · liter · tray · pan · loaf · person` ("לצנצנת · לליטר · למגש · לתבנית · לכיכר · לאדם", migration `9ac559e2a63a`, expand-only; downgrade fails while a row uses one). All six count like `unit` in orders and rescue offers. The admin import maps the Hebrew words to them. Pinned by `tests/test_meh4423_price_units.py`.

> **MEH-3430 (2026-11-19) — upload a menu, publish the products:** no migration. Owner routes 👤 in `routers/menu_import.py`. `POST /producers/me/menu-import/read` (multipart `files`, 1–5 photos JPG/PNG/WebP/GIF or PDF ≤ 10 pages, 4 MB a file, 6 MB in all — the browser shrinks photos to fit Vercel's ~4.5 MB body; magic bytes decide the type, HEIC → 415; 10/hour + 30/day per IP and 30/day per business → 429) sends the files to Claude (`config.AI_MENU_MODEL`, structured output) and returns `{rows: [{name, description, section, price_min, price_max, price_unit, uncertain[]}]}` — **nothing is saved, the files are not kept**; no key or a failed read → 503 Hebrew. `POST /producers/me/menu-import/publish` (`{products: [{name, description, price_min, price_max, price_unit}]}` — validated as `ProductCreate` with `price_min` required (MEH-2924), any other field → 422; 1–100; 10/hour) runs one MEH-3261 text check for the whole batch first, then creates the products under a row lock on the business, skips names the business already has (same rule as the admin import), refuses past the 100-product cap (409, nothing saved), and fires **no** new-product alerts (MEH-2312 precedent). `GET /producers/me/dashboard` `attention` gains `products` (count; `-1` when the count failed). **MEH-3478:** each publish item may carry `section` (≤200 chars, the menu heading); it is not stored on the product — it becomes the product's group, matched by name (strip + casefold) to the business's `product_groups`, new groups appended in menu order under the same lock. A heading that fails the group-name rule (1–40 chars) or would pass `MAX_PRODUCT_GROUPS` (20) leaves that product ungrouped; the publish is never refused over a heading. **MEH-4554:** a read row carries `variants: [{name, price}]` (two or more sizes of one product, each with its own price or `null`; `price_min`/`price_max` span the priced sizes), and a publish item may carry the same list (≤ 10, name by the sizes editor's rule `clean_variant_name`, unique by casefold, price 1–10,000 with at most 2 decimals). Each size becomes a `product_variants` row in menu order; size names go through the batch text check with the product names. **MEH-4590 (21/12) — "ייבוא מוולט":** `/read` takes an optional form field `source` (only `"wolt"`, anything else → 422): the files are the owner's own screenshots of her Wolt store, and the reader gets extra rules (ignore the app's fee, rating and promotions, list a product once across screenshots and the "פופולרי" row, leave add-ons out). Our server never fetches Wolt and there is no link field (Wolt IL terms 12.3). The browser now sends up to 20 files as reads of 5 and merges the rows by the publish route's name rule; one failed read keeps the others' rows. A read row also carries `diet` (any of `vegan`, `vegetarian`, `gluten_free`, `lactose_free`, `no_added_sugar`): only a label the menu writes next to the product, never inferred. A publish item may carry the matching `is_<label>: true` flags (`is_low_carb` stays refused). **MEH-4590 (22/12) — "ייבוא מקטלוג וואטסאפ":** no migration. `source` also takes `"whatsapp"`. The read answer gains `delivery: [{name, fee, pickup, cities[]}]` (delivery and pickup rows, taken out of `rows`; a city only from the site's own list) and each row may carry `existing: {id, name, price_min, price_max, same_name, can_update}`, the page's product it matches. A publish item may carry `image_url`, `allergens` (the product form's codes, else 422) and `update_id`: that row updates the price and photo of a product of this business (another business's id or photo is refused) and never its name; the answer gains `updated`. The publish now also records who set each diet tag (`product_tags`), which it had missed.

> **MEH-3479 (2026-11-20) — "הצעת תיאור" for a product:** no migration, nothing saved. `POST /producers/me/product-description/suggest` 👤 (body `{name, group?, price_min?, price_unit?, description?}` — what the form holds, a new product included; 10/hour per IP and 30/day per business → 429) and its admin twin `POST /admin/producers/{producer_id}/product-description/suggest` 🔒 (60/hour; unknown business → 404) return `{description}` from Claude (`services/description_writer.py` via `services/ai_text.py`, the fast tier `config.AI_FAST_MODEL`, thinking off). Admin twin: hourly limit only, no daily cap. A sentence claiming kashrut, organic, gluten-/sugar-/lactose-/dairy-/nut-/egg-/soy-free, vegan, parve, natural, "דל …" or health benefits that the input does not already say is dropped (niqqud and maqaf ignored); ≤ 400 chars. No key, a failed call, or nothing left → 503 Hebrew. The text is stored only by the product POST/PUT, which moderate it like a typed description (MEH-3261).

> **MEH-4467 (2026-12-30) — "הצעת ניסוח" for the owner's own words:** no migration, nothing saved. `POST /producers/me/writing-help` 👤 (body `{kind: update|faq|story, text, question?}`; 20/hour per IP and 30/day per business → 429) returns `{text}` from Claude (`services/writing_helper.py` via `services/ai_text.py`). An empty text → 422: it never writes from nothing. A sentence with a number, a weekday, a claim, an offer or a link that the owner did not write is dropped; an answer that lost a number or a day of the owner's, moved one to another fact (price and hour swapped), or added, dropped or moved a "לא" or a "רק" is not shown (`services/wording_facts.py`). At most what the field holds (300 / 500 / 300). No key, a failed call, or nothing left → 503 Hebrew. The text is stored only when the owner saves the field, with that field's moderation.

> **MEH-3483 (2026-11-20) — "ספרו לנו על העסק", a page draft from free text:** no migration, nothing saved. `POST /producers/me/page-fill/read` 👤 (body `{text}`, 20–6,000 chars after trim, shorter → 422 Hebrew; 10/hour per IP and 20/day per business → 429) and its admin twin `POST /admin/producers/{producer_id}/page-fill/read` 🔒 (60/hour; unknown business → 404) return `{draft: {description, category_ids[], delivery_cities[], opening_hours, phone, instagram, facebook, website, contact_email, primary_contact_method}}` from Claude (`services/page_filler.py`, the fast tier, structured output). Nothing the text does not say survives: a contact detail must appear in the text (a phone by its digits), a category id must be one of `categories`, a city must be on the city list (`data/cities.py`, canonical spelling), hours must parse as the `opening_hours` grammar, the contact method must be an allowed one, and the description loses any claim sentence the text does not make (the MEH-3479 filter). No key or a failed call → 503 Hebrew. The screen saves the approved fields with `PUT /producers/me` (admin: `PUT /admin/producers/{id}`) and menu photos through `POST /producers/me/menu-import/read` + `/publish`.

> **MEH-3740 (2026-11-23) — a form draft from free text, one route for every dashboard form:** no migration, nothing saved. `POST /producers/me/ai-fill/{form}` 👤 (body `{text}`, the page-fill limits: 20–6,000 chars after trim, 10/hour per IP and 20/day per business → 429) returns `{form, draft: {<field key>: value}}` for the field map `backend/app/data/form_maps/<form>.json` (`services/form_filler.py`, the fast tier, structured output, behind the MEH-3498 ceiling). `form=recipe` today: `{title, description, ingredients, instructions, prep_time_min, cook_time_min, servings, product_ids[]}`. A product comes only from the owner's own products (numbered in the prompt, mapped back to ids), a number only when the text writes it (or its hours), a description sentence with a claim the text does not make is dropped. Unknown form → 404 Hebrew; no key, ceiling or a failed call → 503 Hebrew. The recipe form saves through `POST/PATCH /producers/me/recipes` as before. **MEH-3751 adds `form=event`** (`data/form_maps/event.json`): `{title, description, category (one of the four), event_date (today to a year out), event_time, end_time (HH:MM), location, city (on the site's list and named in the text), price, max_participants}`; today's Israel date is in the prompt so "ביום שישי" can be dated. The event form saves through `POST /events` as before. **MEH-3752 adds `form=order_setup`** (`data/form_maps/order_setup.json`): `{slot_cap, cancel_cutoff_hours, min_order (whole shekels), slot_minutes (30/60/120 only), lead_time_hours, windows: [{weekday 0=Sunday, start_time, end_time, fulfilment}], product_ids[]}`. A window is kept only when the text names its day and its hours, and only if the week passes `OrderWindowsIn` (no overlap, ends after it starts). Never drafted: the business ID, `enabled`, `auto_confirm`. Each card saves through its own route (`PUT /producers/me/order-settings`, `PUT /producers/me/order-windows`, `PUT /producers/me/products/{id}/ordering`) as before. **MEH-4057 adds `form=delivery`** (`data/form_maps/delivery.json`): `{nationwide ("nationwide" or null), delivery_cities[], excluded_cities[], delivery_fee, free_delivery_above, delivery_min_order (whole shekels), zones: [{cities[], delivery_fee, free_delivery_above, delivery_min_order}]}`. A city is kept only when the text names it and it is on the site's list, which for this form includes the seeded `cities` table (passed under the reserved choices key `form_filler.KNOWN_CITIES`, never in the prompt). A zone needs a city and a stated term, and a city sits in one zone. A drafted number is kept only when it is written in its own clause next to one of the term's words (`near` in the map: "מעל 500" for free-above, "29 ש״ח למשלוח" for the fee, "מינימום הזמנה 250") and not right after another term's word. `FormFillOut.draft` widens to allow a list of objects with a list of strings inside. The owner's delivery card saves through `PUT /producers/me` as before; the admin's copy of the card has no fill box. **04/12 (MEH-3751 follow-up) adds `form=experience`** (`data/form_maps/experience.json`: `{title, description, category (the experience set), event_date, event_time, duration_minutes (minutes or hours, 15–1440), city, address, price_per_person, max_participants, requirements, included}`; never `allergens`, `location_type` or `min_participants`) **and `form=group_buy`** (`data/form_maps/group_buy.json`: `{title, description, product_name, unit, price_per_unit_regular, price_per_unit_group (whole shekels), min_participants, max_participants, deadline_date, deadline_time, city, pickup_note, delivery_note}`; the form fills its deadline only from both). Both pass the `cities` table like `delivery`. They save through `POST /experiences` and `POST /group-buys` as before; neither box is shown on edit. **The admin's twin, `POST /admin/producers/{producer_id}/ai-fill/{form}`** 🛡️ (admin only, 60/hour, same body and answer), takes `form=event` or `form=experience` only — the forms an admin builds on a business's behalf (`routers/admin_business_content.py`); the owner-only forms read the caller's own rows and answer 404 here, as does an unknown business. Nothing saved. **"או העלו צילום של המודעה": `POST /producers/me/ai-fill-image`** 🔒 (owner, 10/hour + 20/day per business) **and `POST /admin/producers/{producer_id}/ai-fill-image`** 🛡️ (admin, 30/hour and 100/day, 404 for an unknown business) take one multipart `file` (JPEG/PNG/WebP/GIF or a PDF of up to 10 pages, 4 MB, checked by magic bytes through `menu_import.read_upload`: 415 / 413) and answer `{text}`, the post's text as written (`form_filler.transcribe`, the menu reader's model and its daily ceiling; 503 when it cannot read, `""` when the photo has no text). Nothing is stored. The event, experience and group-buy boxes put the text in the box and read the draft from it through the text route above. **10/12 (MEH-4554):** a number written as a word ("לשש מנות", "שלוש שעות", "מאה וחמישים ש״ח", "שבוע מראש") and an evening hour on the 12-hour clock ("8 בערב" = 20:00) back a field the same as digits (`services/hebrew_numbers.py`, also used by the page fill's opening hours); "60 ₪ לשעה" and "בשעה 3" no longer back a duration.

> **MEH-4124 v2 (2026-12-06) — the pricing calculator from free text:** no migration, nothing saved. `POST /pricing/ai-fill` 🌐 (public: the guide "איך לתמחר מוצר" is read before sign-up; body `{text, now?}` (`text` 3–6,000 chars; `now` = the calculator's current numbers, each bounded, so a question's answer can use them); 20/hour and 60/day per IP (5 and 15 until 10/12), 300/day site-wide → 429) returns `{draft: {ingredients, units, waste_pct, minutes, hourly_rate, packaging, delivery, quantity, overhead_pct, profit_pct, fee_pct, vat ("exempt" | "licensed" | null), answer (string ≤ 600 | null)}}` (`services/pricing_reader.py`, the fast tier, structured output, behind the MEH-3498 ceiling). A number is kept only when the text writes it (decimals and "1,500" read; hours become minutes); ingredients listed one by one are summed on the server from their written costs, and one unwritten cost makes the field null; VAT only when the text says מורשה / מע״מ or פטור. No key, ceiling or a failed call → 503 Hebrew. The calculator fills its fields and asks for the costs that came back null. After a fill the same box is "שאלה או תיקון?": a fix ("המשלוח בעצם 100") comes back as that one field, a question comes back as `answer` (≤ 3 Hebrew sentences, never a final price) with every number null. `POST /pricing/ai-fill-image` 🌐 (multipart `file`, the `/ai-fill-image` magic-byte checks, 413/415; 3/hour and 6/day per IP, 40/day site-wide) returns `{text}`, a photo of the message read to text, nothing stored; the box then sends that text to `/pricing/ai-fill`.

> **MEH-3480 (2026-11-20) — "הצעת תשובה" to a review:** no migration, nothing saved. `POST /reviews/{review_id}/reply/suggest` 👤 (no body; the owner of the reviewed business only — anyone else, the admin included, gets the reply route's 404 "ביקורת לא נמצאה"; 10/hour per IP and 30/day per business → 429) returns `{reply}`: a Claude draft from the stars and the review text (`services/reply_writer.py` via `services/ai_text.py`, fast tier). A sentence offering a refund, credit, discount, gift or anything free is dropped; ≤ 600 chars. No key, a failed call, or nothing left → 503 Hebrew. Only `PUT /reviews/{review_id}/reply` stores, moderates (MEH-3259) and notifies.

> **MEH-3035 chunk 1 (2026-11-13):** `producers.payment_info` — a nullable **JSONB** column (migration `e3a5c1d7f904`, on top of `a7f3c2e94d18`; expand-only, no backfill, `EXPECTED_TABLES` unchanged) describing how a business takes payment: `{"methods": [...], "timing": str|null, "note": str|null}`. `methods` ⊆ `bit · paybox · bank_transfer · cash · credit_card` (unique; stored in that order), `timing` ∈ `advance · on_pickup · deposit`, `note` one optional line, stripped, ≤ 80 chars, ≥ 3 letters (MEH-555). An all-empty value is stored as NULL. Validated by `schemas._payment_info_validator` (422 Hebrew); read on `ProducerDetailOut` (and so `ProducerOwnerOut`), not on the list contract. **Chunk 2:** owner-writable through `PUT /producers/me` (`_PRODUCER_WRITABLE_FIELDS`; explicit `null` clears), edited in the dashboard card "איך משלמים לעסק?" (`PaymentInfoEditor.jsx`, contact group, anchor `#payment-info`). **Chunk 3:** rendered on the business page as the "איך משלמים?" answer-first chip in the "שאלות נפוצות" section under "משלוחים" (`WhatsAppQuestionChips.jsx`, after the delivery question when that is asked — MEH-3460 — only when something is set) and in JSON-LD as `paymentAccepted` (methods only, English names). **MEH-3895:** an optional `link` key — the business's own prepay link (https only, no `user:pass@`, ≤ 300 chars; `schemas/payment_link.py`), stored only when set. A buyer is shown it only while `timing` ∈ `advance · deposit`: `GET /rescue/offers/{id}` returns it as `producer.prepay_link` + `producer.prepay_timing`, and the group-buy page reads it from the producer detail. A buyer's cancel at such a business emails the owners the amount to return.
>
> **MEH-1889 chunk B (MEH-2264, 2026-09-05):** the rest landed, no migration. `special_hours` is now **owner-writable** (`_PRODUCER_WRITABLE_FIELDS`, row 45 of the guidance audit) and **serialized on `ProducerListOut`** — the list contract, not only the detail one, for the MEH-1880 reason (ProducerCard's "open for orders" line and the open-now chip read the order axis from list data). The validator additionally **rejects dates older than `israel_today() − 30`** (422 "התאריך … כבר עבר — אפשר להגדיר שעות מיוחדות רק לתאריכים מה-30 הימים האחרונים ואילך"), after the shape checks. **Readers:** `GET /producers?open_for_orders_now=` consults today's override first (`special_hours -> <today> -> ranges` via JSONB subscripts; `[]` = closed; no key = the weekly answer byte-for-byte; an override with no weekly window is still a declaration, so it lands on the closed side rather than vanishing from both), and the frontend `getOrderWindowStatus(orderWindow, now, specialHours)` does the same for the header status, the card line and the chip evaluator, scanning 14 days ahead. Past dates are ignored by every reader and dropped by the editor on its next save. **Editor:** `SpecialHoursEditor.jsx` in the dashboard's זמנים group; holiday suggestion chips read `holidaysOn(today)` in `frontend/lib/holidays.js` (Purim among them since MEH-4283); since MEH-3017 the dates are computed from the Hebrew calendar (`frontend/lib/hebrew-holidays.js`), not typed per year.

> **MEH-4563 (2026-12-10) — "שעות נוספות" (Google's "More hours"):** `producers.extra_hours`, a nullable **JSONB** column (migration `b3e7d1a9c524`, expand-only, no backfill). A list of services with hours of their own beside the opening hours: `[{"kind": "self_service", "always_open": true, "hours": null}, {"kind": "kitchen", "always_open": false, "hours": {"sunday": [{"open": "12:00", "close": "22:00"}]}}]`. `kind` is one of `schemas.EXTRA_HOURS_KINDS` (self_service, kitchen, takeout, delivery, breakfast, brunch, lunch, dinner, happy_hours), each at most once, so the list is capped at the number of kinds; `hours` is the `order_window` day shape and goes through `_order_window_validator` verbatim; `always_open` stores `hours: null` (a full day cannot be a range, HH:MM stops at 23:59). Validated by `_extra_hours_validator` (422 Hebrew); explicit null or `[]` clears it. Owner-writable (`_PRODUCER_WRITABLE_FIELDS`) and admin-writable (admin PUT inherits `ProducerUpdate`); on `ProducerListOut`, so the search card can say "המקרר פתוח עכשיו"; MCP `get_business` returns it as `more_hours`; the site chat context carries it as `extra_hours`. **Not counted** by the "פתוח עכשיו" / "פתוח בשבת" filters (`services/open_saturday.py` reads only the opening hours and the order window). The open-now check is client-side (`frontend/lib/extra-hours.js`): vacation hides it, and a date marked closed in `special_hours` closes every service that day.
> **MEH-1456 chunk A (2026-09-04, night session):** `categories.is_system` — `BOOLEAN NOT NULL server_default false` (revision `b7d3e5a9c1f4`, expand-only; `EXPECTED_TABLES` unchanged). Declared ownership **on the row** for the 18 `seed_data.CATEGORIES` categories (Oracle Siebel *Protect Seed Data*, IBM RDU `WRITE_PROTECTED`; GBP's closed taxonomy and Etsy's immutable `taxonomy_id` say the same thing). **Two writers, on purpose:** the revision backfills existing databases by `name` — `name` is UNIQUE and is the seed's own conflict key (`seed_data.py:283`), so a seed-named row *is* the seed row and no prod measurement is needed — and `seed_categories` writes `is_system=True` on its own INSERT, because on a fresh database migrations run **before** the boot seed inserts anything, so a migration-only backfill would leave every seeded row `False`. The revision fails loud if categories exist but none carries a seed name (CATEGORIES drifted from its snapshot). `slug` already existed (`a7c3e91d5f28` / `c9f2a41e8b03`), `emoji` is **live** (`search.py:182`, admin stats) and is not dropped. Exposed read-only as `is_system: bool` on `CategoryOut` (ADR-006 R1, same PR — the CI reviewer caught its absence), so it rides every nested `categories[]` in the producer responses and is recorded in `producer_contract_snapshot.json`; deliberately **not** on `CategoryHit` (a search hit never gates an edit). **Chunk 2b** makes `update_category` / `delete_category` refuse a rename or delete while `is_system` is `True`.

> **MEH-3255 (grill retro D10, 2026-11-14) — expand step:** `categories.requires_license` — `BOOLEAN NOT NULL server_default false` (revision `f1a7c3e9b5d2`, ADR-007 expand-only; `EXPECTED_TABLES` unchanged). Backfilled by name from a snapshot of `constants.LICENSE_REQUIRED_CATEGORIES` (9 names); fresh databases get it from `seed_categories` on INSERT. `POST /admin/categories` now takes `CategoryCreate`, where `requires_license` is **required** (no default → 422), and the admin form asks "הקטגוריה דורשת רישיון ייצור ממשרד הבריאות?". `PUT` keeps `CategoryIn` — the flag is not editable there. Exposed as `requires_license: bool` on `CategoryOut`. **Contract step (same card):** every reader now uses the column — `license_validation.categories_require_license`, `_compute_verification_tier`, `_compute_license_pending`, the category rename guard (`admin_extra.update_category`, now `if cat.requires_license`) and the frontend `requiresProducerLicense` (falls back to the name list only for an object without the field). `constants.LICENSE_REQUIRED_CATEGORIES` stays as the seed's source; `tests/test_meh3255_requires_license_parity.py` keeps the seed and the migration snapshot equal to it.

> **MEH-1494 chunk A (2026-09-04, night session):** `producers.recommended_at` (`TIMESTAMPTZ`, nullable) + `producers.recommended_note` (`TEXT`, nullable) — revision `e2a7c9d4b6f1`, expand-only, `EXPECTED_TABLES` unchanged. The editor's pick (`is_recommended`, MEH-18) gets a **date** and a **reason**, the way the programmes it imitates work in cycles: TripAdvisor Travelers' Choice is a 12-month window, the MICHELIN Guide re-inspects every 12–18 months and withdraws stars. **No backfill** — rows already recommended keep `recommended_at = NULL`, which chunk B's review list reads as "picked before the clock existed, due now" rather than a fabricated date. **`recommended_note` is admin-only and is on no public schema**; `test_meh1494_recommended_at_note.py` asserts its absence from `ProducerListOut` and `ProducerDetailOut` by name. Chunk B: the admin toggle stamps `recommended_at` (False→True = now(), True→False = NULL), the note field joins `admin/ProducerForm.jsx`, the review list is `recommended_at IS NULL OR < now() - 12 months`, and `ProducerUpdate`'s stale `is_recommended` declaration (`schemas.py:1841`, ignored on write) is removed. **MEH-4406 (2026-12):** nobody acts on that list any more. A daily run (`services/editor_pick_expiry.py`, inside the group-buy expiry job) ends a pick older than 365 days and stamps today on an undated one, and the admin filter now lists picks that end within 30 days (`REVIEW_NOTICE_DAYS`).

> **MEH-1287 chunk A (2026-09-04, night session):** `producers.in_season_until` (`DATE`, nullable) — revision `f5b8d2c7a3e9`, expand-only, `EXPECTED_TABLES` unchanged. Storage for the editorial "עכשיו בעונה" homepage module: the admin sets the date the business is in season **until** (Israel calendar day, compare with `israel_today()`); `NULL` = not curated. **A date, not a boolean**, so it expires by itself instead of being a flag someone forgets in winter — the same clock-not-flag shape as `recommended_at`, and the way Etsy/Instacart treat seasonal curation (time-bound moments, not attributes). No flag/tag/collection store existed on `producers` (measured; `lib/featured-producer.js` reuses `is_recommended`, which is already the editor's pick), so a column was needed; it migrates into a `homepage_collections` table trivially once MEH-391 opens. **Not owner-writable** — `test_meh1287_in_season_until.py` asserts absence from `ProducerUpdate` by name. Chunk B: admin date field, homepage module rendered only when `count(in_season_until >= today) >= 3` (ADDENDUM-4), with tests for both sides of the gate.

> **MEH-1823 (2026-08-02):** typed expiring offers — `producer_offers` (migration `b6e1d94a3f27`, EXPECTED_TABLES 38 → 39). **Why a table:** an offer is a bounded, dated object with its own lifecycle, not a property of the business. **Why threshold_value + threshold_unit:** the evidence that opened the ticket ("בהזמנה של 10 ליטרים ומעלה – המשלוח חינם") had nowhere to live — `producers.free_delivery_above` is INTEGER *shekels*. The pair is both-or-neither (CHECK), and is optional for **every** `offer_type` — deliberately not gated by type. **Public read:** `ProducerListOut.active_offer` (so `ProducerDetailOut` inherits it — the MEH-1577 `delivery_fee` precedent) emits `{id, offer_type, threshold_value, threshold_unit, headline, starts_at, expires_at}`. **Filtered SERVER-side, never client-side:** `Producer.active_offer` (models.py) is the single place the window rule is applied — `is_active AND (starts_at IS NULL OR starts_at <= israel_today()) AND expires_at >= israel_today()` — so an expired or not-yet-started offer cannot leave the API through any read path; `selectinload(Producer.offers)` at all four query sites keeps it O(1). Both boundaries are inclusive: an offer starting today is live today, one expiring today is live today. **Owner write:** `PUT /producers/me` carries `active_offer`, three-valued — omitted = no change, explicit `null` = deactivate, an object = replace (deactivate the current row, insert a new one; the superseded row stays as history). The omitted-vs-null distinction needs `model_fields_set`, not `exclude_unset`, or an unrelated dashboard save would silently wipe the offer. A concurrent double-save collides on the unique partial index and returns **409**, not 500. **Validation** (`ProducerOfferCreate`): closed vocabularies, `threshold_value > 0`, `expires_at` must be future by `israel_today()`, `headline` ≤ 60 chars and Emoji-LOCK rejected. **UI:** `OfferBadge` above the delivery block on the business page + a short chip on `ProducerCard`; a business with no offer renders nothing at all.
>
> **MEH-2598 (2026-10-29) — "קנייה במקום" filter:** `GET /producers?on_site=true` (`producer_listing._on_site_condition`) = `has_physical_location` AND NOT `by_arrangement` (MEH-2447) AND non-blank opening hours on the primary location, else the legacy `producers.opening_hours` (the same resolver as `frontend/lib/hours.js` `resolveStoreHours`). A third peer of the service group: OR-ed with the delivery axes and `pickup_points`, never AND-ed. No migration. `ProducerListOut.sells_on_site` (computed in `attach_badge_fields`) mirrors the predicate; `tests/test_meh2598_on_site_filter.py` asserts flag = filter membership. The map card's "קנייה במקום" tag reads `sells_on_site` and now shows beside "משלוח" / "איסוף עצמי" instead of only when neither is declared. The chip is data-gated (≥ 5 businesses) like every new axis.

> **MEH-4222 (2026-12-03) — the store folds into "איסוף עצמי":** `GET /producers?pickup_points=true` now matches a pickup / market-stand row **or** `_on_site_condition` (a walk-in store). With a delivery city or `near_city` the store arm is city-scoped too (`Producer.city` or the primary location's city). The `on_site` chip left home, /producers and /map; `?on_site=true` still answers for old links. The card tag reads "חנות". So `offers_pickup` is no longer the exact twin of `?pickup_points=true`: a store with no pickup row is in the filter with `offers_pickup = false` (`tests/test_meh2598_on_site_filter.py::test_pickup_also_matches_walk_in_stores`).

> **MEH-4786 (2026-12-23) — site orders collected at the main address count as pickup:** `GET /producers?pickup_points=true` also matches a business that takes site orders (`site_orders_condition`) with pickup hours tied to no point (or whole-day mode with no pickup hours), no pickup point, and a main address (`store_condition.home_pickup_condition`; city-scoped like the store arm). `offers_pickup` says the same on the listing, `/users/me/favorites`, the business page and `/producers/me` (`product_order_menu.attach_home_pickup`); `pickup_points` in the payload still means "has a pickup point".

> **MEH-4000 (2026-11-29) — "הזמנה במהמקור" filter:** `GET /producers?site_orders=true` (`producer_listing.site_orders_condition`) = a live business (`is_business()`) with a `producer_order_settings` row that is `enabled` and carries a `business_id_number`; nothing matches while `PRODUCT_ORDERS_ENABLED` is off. AND-ed with every other filter (not a service-group peer). **Follow-up 29/11:** the business also needs one product the order menu lists (`product_order_menu.menu_product_clause`: not a draft, orderable, priced, no alcohol unless `alcohol_licensed`), the same clause the menu route uses, so "להזמנה" never leads to a list with nothing to add. The order-menu route itself still answers on `takes_orders` alone. `ProducerListOut.takes_site_orders` (moved up from `ProducerDetailOut`) is set per page by `product_order_menu.attach_takes_site_orders_list`; `tests/test_meh4000_site_orders_filter.py` asserts flag = filter membership = the business page's answer. Not `open_for_orders_now` (the WhatsApp order window). The chip is gated at 1 business (`gateMin: 1`). No migration.

> **MEH-2109 (2026-12-13) — map pin in MCP results:** each `search_businesses` result carries `lat` / `lng` from `ProducerListOut` (the primary `producer_locations` row as the site's map shows it, so an approximate point stays on its ~1 km grid), rounded to 5 decimals, or null. The MCP Apps view pins them on its fullscreen map. `search_events` results carry the event's own `lat` / `lng`, and `search_rescue_bags` results the pickup point only when it is exact (`rescue_reads._exact_pin`, the bag page's rule; the list route's schema drops them). No migration.

> **MEH-4475 (2026-12-08) — "פתוח בשבת" filter:** `GET /producers?open_saturday=true` (`services/open_saturday.open_saturday_condition`, applied from `cuisine_filter.apply_declared_filters`) = `opening_hours` of the business or of one of its `producer_locations` matches Saturday (`sat…` / `שבת`) followed by a time, or `order_window["saturday"]` is a non-empty list. `ProducerListOut.open_saturday` is the same rule in Python (`opens_on_saturday`), and MCP `search_businesses` takes `open_saturday` and returns it per card. No hours = not listed. No migration.

> **MEH-4166 (2026-12-02) — the next pickup / delivery date, from the server:** `GET /producers/{id}` fills `upcoming` on every pickup point (`ProducerLocationOut`) and every delivery area (`DeliveryAreaOut`): up to three `{date, open_until}` items, `date` the Israel day, `open_until` the UTC instant after which an order no longer makes it (the row's own cutoff, else the business `order_window` when exactly one day is open, else 00:00 of that day). `services/next_handover.py` skips festivals (`hebrew_calendar.festival_days`), dates the owner closed in `special_hours` and her vacation (`product_order_menu.closed_days`); Shabbat is offered only when the owner chose it. The page is cached, so the browser takes the first item whose `open_until` is still ahead (`frontend/lib/next-delivery.js` `nextDeliveryDate`); `[]` means no date. Absent (`null`) on the list endpoint, where the browser computes it as before. One fixture (`tests/fixtures/next_handover_cases.json`) is read by pytest and vitest. No migration.

> **MEH-4360 (2026-12-06) — `?allergen_free=`, for the "התאמה אישית" quiz:** `GET /producers?allergen_free=peanuts&allergen_free=sesame` keeps the businesses with at least ONE published product declared free of EVERY listed code: a filled allergen list (or "אין אלרגנים"), the code in neither `allergens` nor `may_contain` (`producer_listing.allergen_free_condition`, reading `natural_search.allergen_free_product`, MEH-4342). One product for all codes: a sesame-free bread and a peanut-free cake do not make a business safe for someone allergic to both. A product with no list never counts. Codes are `backend/app/allergens.py`; an unknown code or more than 15 is a 422 (`קוד אלרגן לא מוכר`). AND-ed with every other filter. The quiz itself (`frontend/lib/personal-match.js`) keeps its answers in `localStorage` `personal_match_v1` and only re-orders the list. No migration.

> **MEH-4821 (2027-01-01) — one answer for a fact about a business:** no migration. The public payload sends `delivery_areas: []` while `offers_delivery` is false (the rows stay stored, and the owner's and the admin's answers still carry them). `ProductOut.sold_out` is worked out on read, for a business that takes orders on the site; elsewhere it is false, which means not known. The same payload holds the delivery terms an order is held to (`app/delivery_promises.py`): `free_delivery_above` is the lower of the business's own total and a live "free delivery" offer counted in shekels (an offer with no total and no headline makes `delivery_fee` 0), and `delivery_min_order` is the higher of the delivery minimum and the minimum of site orders. The owner's and the admin's answers carry what was written. A rescue item made from a product also carries `may_contain`, `gluten_detail`, `nuts_detail` and `no_allergens`.

> **MEH-4074 (2026-11-30) — "למתי?", order date filter:** `GET /producers?order_date=YYYY-MM-DD` (an Israel date) keeps the businesses that take site orders (`site_orders_condition`) and have at least one slot a buyer can pick that day: `services/order_date_filter.producer_ids_open_on` runs the slot engine (`product_order_slots.compute_slots`, the same rules as the order menu: windows, lead time, Shabbat, the owner's closed days, the longest product lead) for every candidate in a fixed number of queries (the delivery-price check reads every business's `delivery_areas` in one query), drops delivery slots no city can be priced for (MEH-3970) and slots at their auto-confirm cap. `tests/test_meh4074_order_date_filter.py` checks it agrees with each business's own `offered_slots` on every day of the next two weeks. A delivery filter (`has_delivery`, `delivery_city`, `delivery_cities`) asks for a delivery slot, `pickup_points` for a pickup slot, both or neither for any slot. 422 (Hebrew) for a date before today or 60 days ahead or later (the engine offers days 0..59, `SLOT_HORIZON_MAX_DAYS`). AND-ed with every other filter. Not `?delivery_days=` (weekday of the delivery areas). No migration.
>
> **MEH-4074 (2026-12-22) — "מתי?", every way to receive:** `GET /producers?available_on=YYYY-MM-DD` keeps the businesses a customer can receive from on that Israel date: a delivery day (for the city, on the same `delivery_areas` row), a pickup day, opening hours that weekday, or an open site-order slot (`services/available_on.py`). Each row carries `date_match`: `"day"`, or `"arrangement"` for a business that stated no day, which comes last under every sort and across pages. A business whose stated days all miss is left out, and so is one that is closed, on vacation or not open yet on that date. A business that takes site orders answers from its slots (and its store hours), not from its delivery areas. On a date past how far ahead it takes orders, it is `"arrangement"` when it hands over on that weekday. A vacation is read against the asked date, so a business that is back by then is listed. The cutoff and festival rule is `next_handover.offered_on`. A delivery filter asks about delivery only, `pickup_points` about pickup and stores only; `near_city`, `delivery_city` and `delivery_cities` scope the places. Same 422 range as `order_date`, whose own meaning (site orders only, used by the MCP tool) is unchanged. No migration.

> **MEH-1645 (2026-07-27):** consumer delivery-day filter. `GET /producers?delivery_day=` accepts ONE canonical Hebrew day (`schemas.DELIVERY_DAYS` — the MEH-1644 vocabulary; anything else 422 `יום משלוח לא מוכר`). **v1 semantics:** only EXPLICIT `delivery_areas` rows with a matching day count — nationwide producers and day-less rows ("בתיאום מראש") are excluded from day filtering (integrity of "משלוח ביום X" over recall). With `delivery_city` the city+day must match on the SAME row — a single EXISTS (`listing_delivery_filters._delivery_day_condition`), which REPLACES the `_delivery_city_condition` (its nationwide OR-branch is deliberately dropped when a day is present; the MEH-1487 shared helper is untouched). Home UI: progressive-disclosure day-pill row beside the ActiveFilterChip (renders only while a city filter is active — never a primary chip), chip label "משלוח ל{city} · יום {day}", `?day=` deep-link (city-guarded: a day-only URL drops the day — invisible-filter guard), and a zero-result "הסרת סינון היום" suggestion above the region fallback.

> **MEH-2459 (2026-10-28) — `producers.kind` (ADR-036):** `VARCHAR(20) NOT NULL DEFAULT 'producer'`, CHECK `producer_kind_values` (`producer`\|`organizer`), migration `f1a2b3c4d5e6`. An **organizer** (markets / events, sells nothing) is a `producers` row, not a new entity — `events.producer_id` is NOT NULL. One predicate, `producer_listing.is_business()` = `status='approved' AND kind='producer'`, is composed by every business surface: `GET /producers` (list, `?q=`, geo), `/producers/count` · `/cities` · `/random` · `/by-slug/{slug}` (organizer → 404) · `/producers/{id}` (public 404; owner/admin 200), `GET /search`, `GET /stats`, `cities.py`, public experiences/recipes joins, the dashboard city rank, admin stats/analytics/map pins. **Not** applied to `GET /events` / `/events/upcoming` (organizer events are the point) or the admin queue (`ProducerAdminOut.kind`, "מארגן" chip). `POST /admin/producers/{id}/grant-verified` → **409** for an organizer (never "מאומת"). Serialized as `ProducerListOut.kind`; `EventOut` gains `owner_kind` (`producer`\|`organizer`) + `owner_slug` for the event card's owner link (chunk 3).
>
> **MEH-2465 (2026-10-28) — existence-only gates closed:** endpoints that used to check only that the row exists now refuse or skip `kind='organizer'`: `POST /favorites/{id}` → 404, `GET /favorites` skips organizer rows; `POST /producers/{id}/reviews` → **409** "אי אפשר לכתוב ביקורת על מארגן", `GET /producers/{id}/reviews` + legacy `GET /reviews` return nothing for an organizer; `GET /producers/{id}/google-rating` → 404; `POST /reports/producer-info` → 404 (slug or id); `GET /producers/{id}/kashrut-cert/{code}` → 404 before any fetch (`servable_kashrut_certs` in `services/kashrut_cert_proxy.py` checks `kind`). Admin `total_producers`, `new_producers_this_week` and the monthly series (dashboard + `/admin/analytics`) count `kind='producer'`; since 20/12 (refs MEH-2109) the monthly series also leave out `is_test` businesses and users, while the home's totals and "this week" counts still include them; `pending_producers` and recent activity still include organizers (they are approved through the same queue).

> **MEH-2952 (2026-11-11) — `producers.is_test` + `users.is_test` (MEH-2892 §C.3):** `BOOLEAN NOT NULL DEFAULT false`, migration `b8cb5480552f` (on top of `19ac967d78fb`; expand-only, no backfill, `EXPECTED_TABLES` unchanged). A seeded test business for the post-release smoke. **One rule:** `producer_listing.is_business(include_test=False)` now also requires `is_test = false`, so a test row is absent from every surface that already composed it (list, `?q=`, map, count, cities, random, `/search`, `/stats`, `/cities`, group buys, experiences, recipes, favorites, follower alerts, delivery waitlist, admin business counts). Readers that keep organizers visible add the building block `not_test_producer()` instead: the events feed and `/events/upcoming`, saved events, the organizer pages, the rescue list. Gates on a loaded row use `is_business_row()`: `GET /producers/{id}` and `POST /producers/{id}/view` (404 to strangers, owner/admin still see), the experience host link. `is_live_owner_row()` (approved, not test, any `kind`) gates `GET /events/{id}` and event sign-up and is IndexNow's owner check; `indexnow.producer_urls()` / `recipe_urls()` return nothing for a test row, so no path pings one (the admin toggle / approve / reject ping without a public check). The remaining hand-written ORM checks of the form `<producer>.status ==/!= 'approved'` (or `.in_([...])`) are an inventory in the guard file, with a count and reason per file; raw SQL, `filter_by(status=...)` and other variable names are not counted. `POST /rescue/orders` refuses a test row's bag by id (404, same as a missing bag). `include_test=True` is allowlisted by file in `tests/test_meh2952_is_test_guards.py` (`services/product_order_menu.py`, for a signed-in admin). **Writers (chunk 4, 20/11):** exactly two, allowlisted by file in the same guard (`WRITERS_ALLOWED`), which still fails on any other write outside `tests/` and on any response model with an `is_test` field: the admin switch "עסק בדיקה, מוסתר מהאתר" (`routers/admin_test_business.py`, below; body key `hidden`, so the column name is in no schema) and `seed_demo_business.py --mark-test` (opt-in, **off by default**, and refused when `RAILWAY_ENVIRONMENT=staging` — the staging demo businesses stay visible for the /join clips and E2E). A failed read of the id list renders neither the switch nor the tag (unknown ≠ public). IndexNow on a flip announces the business page only; its recipe / event / experience / group-buy URLs already 404 to strangers (chunk 1) and drop at the next recrawl. **Chat tools:** `chat_db_tools` (role `mcp_reader`) filter `p.is_test IS FALSE` in all four tools; migration `c05dbc247ca1` grants that one column (`READER_COLUMNS` = the union of `a29c7a4a41e7` and `c05dbc247ca1`, pinned by `test_grant_mirror_matches_migration`). **Send layer (chunk 2):** `send_email` / `send_text` / `send_template` take `test_cause: bool = False`, and every caller whose send is caused by a business or a user passes it from the row it holds (`producer.is_test` / `user.is_test`), so a send caused by a test row is dropped with one INFO log line before any transport call — staging and production alike, no allowlist, pinned per call site in `tests/test_meh2952_send_layer.py`. **The business page (26/12/2026, refs MEH-4467; replaces chunk 3's open direct URL):** `GET /producers/by-slug/{slug}` composes `is_business()`, so a test row is 404 to everyone; an admin opens `/producer/<id>?preview=1`, which reads `GET /producers/{id}` with the admin's token. `ProducerDetailOut.noindex` (bool, no column) is in **every** answer of by-slug and `GET /producers/{id}`: false for a live business, true for a test row. The page (`app/[locale]/[slug]/page.js`) then sets `robots: noindex, nofollow` and renders no JSON-LD. `GET /producers/{id}` and `POST /producers/{id}/view` keep the 404 to strangers. The sitemap needs no change: it lists `GET /producers`, which never returns a test row. The page's own resources (google-rating, reviews, kashrut-cert, contact/WhatsApp clicks, `POST /reports/producer-info`) follow the page and answer for a test row, so the golden path can walk them; sends from them are already dropped by the send layer.

> **Test run of an order (2026-12-23, refs MEH-4467):** no migration. A business with `is_test = true` takes on-site orders from a signed-in admin only: `takes_orders(producer, row, buyer)` and `is_test_run()` in `services/product_order_menu.py`. `GET /producers/{id}`, `GET /producers/{id}/order-menu`, `POST /product-orders/quote`, `/phone-code`, `/product-orders` and `/custom` read the optional bearer token for it; everyone else gets the same 404 as before. `order_people()` sends that order's messages for real, its reminders included; a weekly order is refused, and a handed order writes no `billable_events` row. Lists, search, the map, by-slug and the customer MCP server are unchanged, and the order stays out of billing and the admin's site-order count.

> **MEH-2513 (2026-10-28) — not-live businesses gated the same way:** a business whose `status` is not `approved` (inactive / rejected / pending / draft) is treated like a missing one on the side doors: `POST /users/me/favorites/{id}` → 404, `GET /users/me/favorites` skips it (the row is kept, so a reinstated business returns to the list), `POST /producers/{id}/reviews` → 404 "בית עסק לא נמצא", and `fire_alerts` sends nothing for it (one gate for new product / event / delivery area / recipe alerts). All three use `is_business()`. `GET /producers/{id}/reviews` and `GET /reviews` answer an empty list for such a business, except to its owner and to an admin, whose page preview reads it (MEH-4900; open to all until then). The click counters answer 404 the same way.
> **MEH-2460 (2026-10-28) — registering as an organizer:** `POST /auth/register/producer` accepts `kind` (`producer` default \| `organizer`). For an organizer the schema drops any `category_ids` (and skips the ≥1 rule), and writes `has_physical_location=true, offers_delivery=false, delivery_nationwide=false`, no delivery cities/areas, no license — the one shape CHECK `producer_location_mode` accepts with no delivery claim (the row is never shown as a business). `GET /auth/me` → `UserOut.producer_kind`. Submission gate (`services/submission_gate.py`): an organizer needs image + description + ≥1 active event dated today-or-later (Israel) + verified WhatsApp — codes `image` · `description` · `upcoming_event` · `phone_verified` (`ORGANIZER_SUBMISSION_REQUIREMENTS`); never product / category / location. `ProducerOwnerOut.upcoming_events_count` (filled by `GET`/`PUT /producers/me` for organizers, 0 otherwise) feeds the client mirror. An organizer row stores no `address` / `lat` / `lng` and gets no `producer_locations` row (no map point). The registration placeholder description ("אכתוב אחר כך" → `auth.register.producer.default_description`) counts as missing (`DEFAULT_PRODUCER_DESCRIPTIONS`, parity-tested against `lib/producer-completeness.js`). Onboarding follow-up emails (`services/onboarding_followup.py`) select `kind='producer'` only. Edit hub: an organizer sees the profile + contact groups; a deep link or `?group=` into another group stays on the hub, and the "חובה" chips follow her gate (bio required).
> **MEH-2475 (2026-10-28) — organizer page fields + organizer city:** `OrganizerPublicOut` also carries the dashboard's profile + contact fields (null when unfilled). `PUT /producers/me` writes `city` for `kind='organizer'` only (stripped, 1–100 chars, blank → 422 "יש לבחור עיר"); for a business `city` is still ignored, because its city follows the primary location row (MEH-1938 ruling A) and an organizer has no location rows. Editor: `OrganizerCityCard` in the dashboard "קשר" group (anchor `#organizer-city`).
> **MEH-3137 (2026-11-14) — grower declaration after registration:** `farmer_declaration_accepted: bool = false` is also accepted by `PUT /producers/me`, `POST /producers/{id}/claim`, `POST /auth/owner-invite/{token}/accept` (and `POST /producers` until MEH-4139 deleted it). A business with `farmer_declared_at` NULL that ends up in ירקות/פירות (`FARMER_DECLARATION_CATEGORIES`) without the flag gets 422 "יש לאשר את הצהרת המגדל כדי להמשיך" (after the license 422; on the invite, before the email code is spent). The owner paths stamp `farmer_declared_at` / `farmer_declaration_version` once; an already-declared business is never asked again, and a `PUT` that sends no `category_ids` is not gated. `POST /producers` gated but did **not** stamp — that row is an ownerless draft, so the claim or invite asks the real owner. Admin writes drop the key (the line is the owner's to sign), so an admin can still place a business in a grower category with the column NULL; the owner's next categories save asks her. `ProducerOwnerOut.farmer_declared_at` lets the dashboard categories card show the box only when needed; the invite lookup's `requires_farmer_declaration` is false once the line is recorded.
> **MEH-2461 (2026-10-28) — public organizer page:** `GET /organizers/{slug}` (`routers/organizers.py`) → `OrganizerPublicOut` {id, name, slug, description, short_description, city, images, phone, instagram, website, facebook, owner_bio, owner_photo_url, contact_name, established_year, primary_contact_method, contact_email, whatsapp_group, external_order_form (MEH-2475), upcoming_events: `EventOut[]`} for an **approved organizer only** — 404 "מארגן לא נמצא" for a business slug, a pending organizer or an unknown slug; upcoming = active, dated today-or-later (Israel), soonest first. No address / license / business fields. `GET /organizers` → `[{slug, name}]` (approved organizers with a slug) — the sitemap's source for `/organizers/{slug}`. `organizers` is a reserved slug (backend `slug_utils.RESERVED_SLUGS`, frontend `lib/slug.js` RESERVED). Since 03/12/2026 the backend takes every page name from `backend/app/data/site_route_names.json`, generated from `frontend/lib/static-routes.json` and `lib/slug.js` by `scripts/site_route_names.py`; only names with no page are kept by hand in `slug_utils.py`. A stale copy fails `tests/test_reserved_slugs_cover_site_routes.py` and `frontend/__tests__/ReservedSlugsBackendSync.test.js`. Both routes: 120/min (parity with `/producers/by-slug` and `/events/{id}`), `Cache-Control: public, s-maxage=30, stale-while-revalidate=30` on 200 only. Event JSON-LD (`lib/seo.js buildEventJsonLd`) points an organizer's event at `/organizers/{slug}` (no URL when the organizer has no slug).
>
> **MEH-3348 (2026-11-17) — JSON-LD from fields the pages already fetch (no API change):** `/organizers/{slug}` emits `Organization` + `BreadcrumbList` (`buildOrganizerJsonLd`). An `Event` (events and workshops) states `maximumAttendeeCapacity` from `max_participants`, and `remainingAttendeeCapacity` + `offers.availability` (`InStock` / `SoldOut`) from `spots_left`; nothing when there is no cap or the item is cancelled. A workshop also states `endDate` (start + `duration_minutes`, same day only), `organizer.url` (the host's business page) and keeps its `BreadcrumbList` when it has no date or city. A business with a location that also delivers states `areaServed` (`"Israel"` when `delivery_nationwide`, else the `delivery_areas` cities). All in `frontend/lib/seo.js`.
>
> **MEH-2469 (2026-10-28) — event end time:** `events.end_time TIME NULL` (revision `b7e3c1d9a2f4`, Expand-only). `EventCreate` / `EventUpdate` / `EventOut` carry `end_time`; an end time needs a start time and must be after it (same day) → 422 "שעת הסיום צריכה להיות אחרי שעת ההתחלה" — on create via the schema, on `PUT /events/{id}` against the values the row will hold. Shown as "09:30–15:00"; JSON-LD `endDate`.
>
> **MEH-3975 (2026-11-27) — sign-up from the claim link comes back to the claim:** `UserRegister` (`POST /auth/register`) accepts an optional `claim_code` — the 12-character `/c/<code>` share code, shape-checked (`^[A-Za-z0-9]{12}$`, 422 otherwise). It is not stored: `send_verify_email` appends it to the emailed link as `&claim=<code>` (only when it passes `looks_like_share_code`), and `/verify-email` strips it from the address, stashes it in the tab (`lib/claim-return.js` → `lib/claim-token.js`) and sends the signed-in owner to `/claim`. It grants nothing by itself; `/producer-claim` still validates the code. No migration.

> **MEH-2938 (2026-11-19):** `POST /auth/register/producer` accepts an optional `external_order_form` (online shop / order-form link, ≤500, same http(s)-only guard as `ProducerUpdate`) and writes it to the existing `producers.external_order_form` column (MEH-296) on both the new-account and MEH-143 upgrade paths. No migration. Same request, MEH-2925: `MAX_PRODUCER_CATEGORIES` is 5 (was 3) on every schema that carries `category_ids`.

> **MEH-1471 (2026-07-22):** self-reported attribution ("מאיפה שמעת עלינו?"). `producers.referral_source` (`VARCHAR(40)`, **nullable**) + `producers.referral_source_other` (`VARCHAR(120)`, **nullable**), migration `d7b2f4a9c6e1`. `referral_source` stores an **English key** from `constants.REFERRAL_SOURCE_KEYS` (`business_referral`\|`friends_family`\|`instagram`\|`facebook`\|`google`\|`whatsapp_group`\|`direct_outreach`\|`other`\|`prefer_not_to_say`) chosen at the final registration step; Hebrew labels are rendered from i18n. `referral_source_other` holds the optional free-text answer, revealed only when the key is `other`. Validated at the API boundary (`ProducerRegister._validate_referral_source` → **422** on an unknown key; `referral_source_other` bleach-sanitised) — **no DB CHECK/enum** (app-layer, like `availability_state`/`verification_doc_type`). Field is optional at the Pydantic layer (nullable column, MEH-143 upgrade path); required-ness is a **front-end** registration gate only. **No `server_default`, NO backfill** (ADR-007 Expand-only) — existing rows stay NULL (admin renders "—"). **Admin-only** — `ProducerAdminOut` surfaces both; public `ProducerListOut`/`ProducerDetailOut` do NOT (internal supply-side data, MEH-530 privacy precedent). Displayed read-only under the producer name in the `/admin/producers` table (`AdminProducersTable.jsx`, `"אחר: <text>"` for the `other` case). **MEH-2937 (2026-11-19):** a supplied `referral_source_other` must hold ≥3 letters after sanitising (`_min_letters_validator`, 422 "שדה זה חייב להכיל לפחות 3 תווים"); an empty or whitespace-only answer is accepted and stored as NULL.

> **MEH-2286 (2026-10-21):** `direct_outreach` ("מהמקור פנו אליי ישירות") added to `REFERRAL_SOURCE_KEYS` — 9 keys. Code-side allowlist only; no migration.

> **MEH-3079 (2026-11-14):** weekly summary email to business owners. `producers.weekly_summary_opt_out` (`BOOLEAN NOT NULL`, `server_default false`) and `producers.weekly_summary_sent_at` (`TIMESTAMP WITH TIME ZONE`, **nullable**), migration `0cfa83f0f53e`, Expand-only (ADR-007), no backfill. opt_out is written by `POST /weekly-summary/unsubscribe` and its one-click twin (signed token, scope `weekly_summary_unsubscribe`, sub = producer id), and since MEH-3212 by the owner's own `PATCH /producers/me/weekly-summary`, which can also turn it back off; sent_at only by `services/weekly_owner_summary.py::send_weekly_summaries` (Sunday 08:00 Asia/Jerusalem, registered only when `WEEKLY_OWNER_SUMMARY_ENABLED`). A business is skipped when stamped within the last 6 days, opted out, not live (`is_business()`), its owner has no verified email, or its deduped 7-day page views are 0 — or, since MEH-3476, below `MIN_VIEWS` (5) with no WhatsApp or contact click in the week (`worth_sending`; skipped rows are not stamped). Exposed to the owner only, as `enabled` on `GET /producers/me/weekly-summary` (MEH-3212). Each email carries `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058).

> **Notifications audit (2026-12-10):** `producers.email_opt_outs` (`TEXT[] NOT NULL`, `server_default '{}'`) holds the owner-email categories a business stopped (`services/owner_email_prefs.py` `KINDS`: `tips`, `info_reminders`, `customer_activity`, `order_reminders`; the weekly summary keeps `weekly_summary_opt_out`, and since this change also skips a week whose Sunday is a festival). Written only by `POST /owner-emails/unsubscribe` and its one-click twin (signed token, scope `owner_email_unsubscribe`, claims `sub` = producer id and `kind`). `producers.kashrut_reminder_sent_at` (`TIMESTAMP`, nullable) is stamped by `POST /admin/kashrut/expiry-reminders` on a successful send; a business stamped in the last 7 days is left out. Migration `a7c3e9d1f5b2`, Expand-only (ADR-007), no backfill.

> **Page freshness (2026-11-18):** the monthly "is everything still correct?" email. `producers.last_confirmed_at` and `producers.freshness_email_sent_at` (both `TIMESTAMP WITH TIME ZONE`, **nullable**), migration `a8d41c2e7f90`, Expand-only (ADR-007), no backfill. `freshness_email_sent_at` is written only by `services/page_freshness.py::send_freshness_emails` (daily tick, off until `PAGE_FRESHNESS_ENABLED`); a live business older than 30 days whose owner has a verified email gets at most one email per 30 days, and none while she confirmed within them. `last_confirmed_at` is written only by `POST /page-freshness/confirm` (signed token, scope `page_freshness_confirm`, `exp` 21 days). `last_confirmed_at` is on `ProducerAdminOut` only. `GET /admin/producers?freshness_stale=true` lists live businesses older than 60 days not confirmed within 60 days, ownerless pages included.

> **MEH-4568 (2026-12-11):** pre-holiday hours reminder. New table `holiday_hours_reminders` (migration `d6b2f8a4c1e7`, expand-only): `producer_id` (PK, FK producers ON DELETE CASCADE), `season` (`VARCHAR(20)`, "<hebrew year>-<tishrei|pesach|shavuot>", the last season emailed; the claim), `sent_at`, `opted_out_at` (naive UTC, nullable). The answer itself goes to `producers.special_hours`: "פתוחים כרגיל" writes the weekday's ranges plus `as_usual: true` (a JSONB value change, no column), "סגורים" writes `ranges: []`. Written by `services/holiday_hours.py` only.

> **MEH-1818 (2026-08-02):** day-1 pending-nudge email. `producers.email_pending_nudge_sent_at` (`TIMESTAMP WITH TIME ZONE`, **nullable**, migration `d3b7f1a92c64`) records when a business still awaiting approval was sent the one-time "here is what is missing" email. Mirrors the MEH-539 `email_followup_*` tracking columns exactly — `nullable=True`, **no `server_default`, NO backfill** (ADR-007 Expand-only; a backfill would retro-suppress the nudge for the exact pending businesses the feature exists to reach). No new index: the candidate query filters `created_at`, already covered by `idx_producers_created_at`. **Not exposed on any schema** — public, owner, and admin serializers all omit it; the sole consumer is `app/services/pending_nudge.py:send_pending_nudges`, invoked from the daily 10:00 UTC scheduler tick. Candidate predicate: `status IN ('draft','pending') AND created_at <= now()-24h AND email_pending_nudge_sent_at IS NULL`; the day-marks then count from `max(created_at, declared_at)` (MEH-2340), so an admin draft its owner claimed by link starts the sequence at the claim, not at the admin's creation (MEH-2100 added `draft`; MEH-2124 removed `pending_whatsapp`) — status membership is an explicit tuple, so a status value added later is excluded by default (fail-closed, same reasoning as the MEH-1587 approved-only gate). **The stamp is written even when nothing was missing and no email was sent** (a complete-but-unapproved business is waiting on admin review, not on itself): that is what removes it from the candidate set permanently and holds the send to exactly one email per producer.
>
> **MEH-4467 (2026-12-26) — how customers receive the goods is required before a page goes live:** `services/submission_gate.py` adds code `receiving` after `location` in `SUBMISSION_REQUIREMENTS` (businesses only). `declares_receiving` is met by any one of: delivery to a named city or nationwide, a pickup point, a market stand, `partner_stores`, or a place to come to with opening hours or `by_arrangement`. A host with only workshops is not asked. The admin paths ask it too: approve, publish with consent and un-pause answer 422 `approve_no_receiving` (pickup of site orders at the main address also counts there), `POST /admin/producers` without `as_draft` answers 422 `admin_create_no_receiving`, and an accepted invite leaves a paused page hidden with the gap named. No override. A page that is already live is not taken down, but a save that would remove its last way is refused with 422 `receiving_required` (`producer_approval.live_and_says_how` / `assert_still_says_how`): `PUT /producers/me`, `PUT /admin/producers/{id}`, and `PUT` / `DELETE` on both `locations` routes. A live page that never had an answer goes on saving. Turning site orders off, or adding a first product to a page of workshops only, is not checked. A pickup point or a stand counts only with a town or an address. The browser's copy is `frontend/lib/submission-gate.js`; both are held to `tests/fixtures/receiving_cases.json`.

> **MEH-3660 (2026-11-21) — the owner's email is a submit requirement (businesses only):** `services/submission_gate.py` adds code `email_verified` last in `SUBMISSION_REQUIREMENTS`; it is missing until a `User` with `producer_id` = this business has `email_verified=true` (a Google signup has it from the start). So `POST /producers/me/submit-for-review` and `POST /producers/me/request-review` answer 422 `params.missing=["email_verified"]` for an unconfirmed owner. `ProducerOwnerOut.owner_email_verified` (bool, filled by `GET`/`PUT /producers/me` for a business; `False` for an organizer and elsewhere) feeds the client mirror and the dashboard checklist's email row. Organizers are unchanged. The admin drafts list (`draft_missing`) reads the owners' confirmation for all its business drafts in one query. The pending nudge has no line for this code and drops it (`pending_nudge._ITEM_COPY`): an owner missing only this is stamped and mailed nothing.

> **MEH-4423 (2026-12-08) — a workshop counts as the offering:** the `product` requirement of `services/submission_gate.py` is also met by a workshop (`Experience`) hosted by a user who owns the business, with status `pending`, `approved` or `changes_requested` (`LIVE_EXPERIENCE_STATUSES`; a rejected one does not count). `ProducerOwnerOut.owner_experiences_count` (int, filled by `GET`/`PUT /producers/me` for a business; 0 elsewhere) feeds the client mirror in `lib/submission-gate.js`. The admin drafts list counts workshops for all its business drafts in one query. Organizers are unchanged.

> **MEH-2100 (2026-08-16):** draft → submit-for-review state machine. `producers.submitted_for_review_at` (`TIMESTAMP WITH TIME ZONE`, **nullable**, migration `e2a7c9d41b06`) records the instant the owner pressed "שליחה לבדיקה" and the row moved `draft` → `pending` — the point from which the 3-business-day review SLA is counted, replacing `created_at` in that role. **No `server_default`, NO backfill** (ADR-007 Expand-only): NULL is honest and permanent for two populations — a producer still in `draft`, and any row seeded before this revision (staging fixtures; production had no businesses, Sapir 16/08). Readers needing a submission instant use `submitted_for_review_at or created_at`, which is what makes the absent backfill correct rather than merely deferred. No new index — nothing filters or sorts on it. The paired `status` value `"draft"` needs no migration at all: `Producer.status` is a free `String(20)` with no enum and no DB CHECK, so a new value is data, not schema. **Not exposed on any schema** — public (`ProducerListOut`), owner (`ProducerOwnerOut`) and admin (`ProducerAdminOut`) serializers all omit it, deliberately: the dashboard banner and the admin queue both key on `status`, so nothing renders a submission instant and adding a field no surface reads would be dead API. Its only writer is `POST /producers/me/submit-for-review` (MEH-2100 PR2); it has **no reader yet**, and the `submitted_for_review_at or created_at` contract above is the rule for the first one that appears. Exposing it (e.g. a "submitted N days ago" column in the admin queue) is a deliberate follow-up, not an oversight.
>
> **MEH-2869 (2026-11-10, supersedes the two-term fallback above for the admin queue):** the admin queue (`attach_aging` badge and the oldest-first sort, `services/admin_producer_reads.py`) reads **`resubmitted_at or submitted_for_review_at or created_at`**. A resubmission after a rejection writes only `resubmitted_at`, and `submitted_for_review_at` keeps the first submission, so without it a business that resubmitted today topped the queue with weeks of "waiting". Drafts still age from `created_at`.
>
> **MEH-589 (2026-05-15):** `producer_recipes` + `producer_recipe_products`
> added (chunk 1/4 = MEH-588 schema + chunk 2/4 = MEH-589 endpoints +
> moderation). Producer-owned recipes go through Claude Haiku pre-check
> then admin approval. Chunks 3-4 add the UI.
>
> **MEH-587 (2026-05-15):** `recipes` and `recipe_ingredients` removed
> (chunk 0/4) ahead of the producer-recipes feature. See
> `backend/alembic/versions/20260515_1430_d7e3c9a82f5b_meh_587_remove_zombie_recipes.py`
> and CHANGELOG.

Auto-created on boot via `Base.metadata.create_all(engine)` +
`_migrate_columns()` in `backend/app/main.py`. The initial seed DDL
in `backend/init_db.sql` is for cold-start Railway deploys only.

---

## DB Schema

> The exact columns, types, defaults, FKs, CHECKs and indexes of every table are in
> [DB_SCHEMA.md](./DB_SCHEMA.md), generated from the models (MEH-3929). The DDL below
> is hand-kept prose; where it differs, DB_SCHEMA.md is right.

> **Boolean flags (MEH-4443 C2, revision `9494f32ec563`, 14/12/2026).** The 26 nullable
> boolean columns listed as `bool_null` in `tests/table_rules_exempt.txt` now have a server
> default equal to their model default, and their NULLs were set to what NULL meant in code
> (`events.is_active` → false, `producer_reviews.is_hidden` → true, `favorite_alerts`
> group-buy/rescue alerts → true, other alerts and `whatsapp_opt_in` → false, the rest →
> false). The update routes answer an explicit `null` for `is_active` (events),
> `is_recurring` (experiences), `grass_fed` / `has_delivery` / `organic_certified`
> (producers) with 422. NOT NULL follows in a later revision.

> **Dates on every table (MEH-4467, revision `a6d2f8b4c1e7`, 24/12/2026).** The 66 older tables
> that lacked `created_at`, `updated_at` or both now have them (`timestamptz`, nullable, default
> `now()`). NULL means the row is older than the column. The DDL below does not repeat them.

> **Constraint names (MEH-4443 C4, revision `5c1e9a7d3b20`, 15/12/2026).** Every primary key,
> foreign key and unique constraint follows `NAMING_CONVENTION` (`backend/app/database.py`):
> `pk_<table>`, `fk_<table>_<columns>_<referred table>`, `uq_<table>_<columns>`. Error logs now
> say e.g. `uq_users_email`, not `users_email_key`. CHECK constraints keep their hand-written names.

> **Instants are aware UTC in code and in the database (MEH-4443 C3: code 15/12/2026, revision
> `7c3e9a1d5b20` 23/12/2026).** Every such column is declared `UtcDateTime`
> (`backend/app/models/utc_datetime.py`) and is `timestamptz`; it reads back a timezone-aware
> UTC value. `utc_now()` (`app/utils/clock.py`) is aware. Every app connection sets
> `timezone=UTC` (`app/database.py`). The API writes these fields with an offset
> (`2026-12-15T17:30:00Z`), not as a bare `2026-12-15T17:30:00`. Where this file still says a
> column is "naive UTC", that was its type before the revision; `docs/DB_SCHEMA.md` has the
> type of each column today.

### Core

```sql
producers (
  id uuid PK,
  name, description, short_description,
  city, lat float, lng float,   -- lat/lng: LEGACY mirror of the primary producer_locations row (MEH-1938 5a: no reader, drop in 5b)
  phone, instagram, website, whatsapp_group, facebook, tiktok, external_order_form,
  status: draft|pending|approved|rejected|inactive,   -- MEH-2100: draft is where every new producer starts; MEH-2124 removed pending_whatsapp
  images text[],
  plan: free|premium,
  slug text unique,
  -- MEH-1490: admin-mapped Google Maps Place ID. The ONLY Google datum stored —
  -- rating/userRatingCount are live-fetched (never persisted; ToS §3.2.3(b)).
  google_place_id varchar(300) nullable,
  -- MEH-4369: meaning-based search fallback (services/semantic_search.py).
  -- 256 normalised floats from gemini-embedding-001 + sha256 of the text, model
  -- and size they came from. Written only by the hourly refresh, updated_at held.
  -- Deferred on the model; never in an API response. Revision c4e8a2f6b913.
  search_embedding json nullable, search_embedding_hash varchar(64) nullable,
  contact_name, top_product_name,
  -- MEH-2137 expand step: the featured-product vote by IDENTITY. top_product_name
  -- is a free-text string, so the dashboard picked the featured product by name
  -- and two products called "לחם" both got the badge. FK -> products.id,
  -- ON DELETE SET NULL ("no featured product any more", which is true).
  -- NULL is HONEST here and stays common after the backfill: a producer whose
  -- name matched two products, or none, is deliberately left NULL rather than
  -- guessed at. Readers fall back to top_product_name, which is unchanged and
  -- still the only writer until the switch step. Revision f4b1c8e0a297.
  top_product_id uuid nullable references products(id) on delete set null,
  -- MEH-3339: optional second phone + label (migration c3e8a1f05d72, expand-only).
  -- Public on ProducerDetailOut as one text line "{label}: {number}" ("טלפון נוסף"
  -- when unlabelled). Every CTA, phone verification and WhatsApp notification
  -- stays on `phone`. Owner PUT /producers/me + admin PUT; label without number → 422.
  secondary_phone       VARCHAR(20) NULL,
  secondary_phone_label VARCHAR(30) NULL,
  -- MEH-1335: owner story (public OwnerCard data; bio app-capped at 300)
  owner_bio text nullable, owner_photo_url varchar(500) nullable,
  logo_url varchar(500) nullable (MEH-3611: the business logo; owner saves it via PUT /producers/me after /upload/image, own-upload guard MEH-3247; the admin sets it on POST /admin/producers (ProducerAdminCreate.logo_url) and PUT /admin/producers/{id}, replaced logo destroyed after commit; public on ProducerListOut and the rescue bag summary),
  -- MEH-1541: self-reported founding year → public "מאז {שנה}" masthead line
  -- (app-validated 1800..current year; NULL = line absent from DOM)
  established_year integer nullable,
  -- MEH-1577: structured delivery cost → public DeliveryBlock line. Whole
  -- shekels (INTEGER, matching delivery_areas.min_order, not the NUMERIC(10,2)
  -- of products.price — display-only, no cent arithmetic). delivery_fee = 0 is
  -- a VALUE meaning "משלוח חינם" and is distinct from NULL ("not stated" → no
  -- line renders); free_delivery_above rejects 0 (a threshold every order
  -- clears says nothing). Independent: a threshold with no fee is legal.
  -- App-validated in ProducerUpdate, so a bad payload is a clean 422; the DB
  -- CHECK ck_producers_amounts (MEH-4467) refuses negatives behind it. Declared on ProducerListOut (Detail inherits).
  delivery_fee integer nullable, free_delivery_above integer nullable,
  -- MEH-3511 (b4e6a8c0d2f3): business-wide delivery time (business days, 1..30,
  -- min ≤ max) and minimum order for delivery; NULL = not stated.
  delivery_days_min smallint nullable, delivery_days_max smallint nullable,
  delivery_min_order integer nullable,
  -- MEH-4145 (a7c3e9d1f5b8): days ahead to order, any channel (WhatsApp, phone, site),
  -- CHECK 1..30; NULL = not stated, no line on the page. When it changes to a number,
  -- producer_order_settings.lead_time_hours follows (days × 24, up to a week); when that
  -- one changes, a page that states days states the new number (rounded up; under 24
  -- hours the page goes silent), and a page that states none stays silent (`app/services/product_lead_days.py`).
  order_lead_days smallint nullable,
  -- MEH-1471: self-reported attribution (admin-only; English key + free-text "other")
  referral_source varchar(40) nullable, referral_source_other varchar(120) nullable,
  price_range,  -- MEH-1855 chunk 2 dropped the legacy alias (9849fab1637a)
  grass_fed bool, organic_certified bool, kosher,
  kashrut_dairy varchar(5) nullable CHECK IN ('dairy','meat','parve'),  -- MEH-4367 owner-declared "חלבי · בשרי · פרווה"; shown/filtered beside verified kashrut only (c4e8a2f6b1d9)
  kashrut_none_declared_at timestamp nullable,  -- MEH-4476 "בלי תעודת כשרות": the OWNER said she has no certificate (PUT /producers/me/kashrut-none only; cleared on certificate approval, kashrut request, owner detach). Never sent out; derived ProducerListOut.no_kashrut_certificate (e1c7a3f9b5d2)
  cuisine_styles text[] NOT NULL DEFAULT '{}' CHECK cardinality <= 3,  -- MEH-4368 "סגנון מטבח": codes from app/cuisine_styles.py, no CHECK on values; ?cuisine= (d5b9e3f7a2c4)
  reservist_owned bool NOT NULL default false,  -- owner-declared "עסק של מילואימניקים"; badge only, never ranking (f1c7a2b9d4e6)
  has_delivery bool, pickup_points bool,
  -- MEH-213 location mode + MEH-1255 nationwide exclusion list
  has_physical_location bool, offers_delivery bool,
  by_arrangement bool NOT NULL default false (MEH-2447: "איסוף או ביקור בתיאום מראש"; read only AND has_physical_location — no "קנייה במקום" / not in ?on_site; written by POST /auth/register/producer, PUT /producers/me, admin create/update; no CHECK),
  delivery_nationwide bool, delivery_excluded_cities text[] NOT NULL default '{}',
  partner_stores text[] NOT NULL default '{}' (MEH-3977: other stores that sell its products, ≤10, CHECK producer_partner_stores_cap; satisfies producer_location_mode alone; written by POST /admin/producers, PUT /admin/producers/{id} and PUT /producers/me, names trimmed + deduped, 2–60 chars each, normalised in `backend/app/schemas/partner_stores.py`; a partial update that would leave no place, delivery or store is a 422 `location_mode_required` from `ensure_location_mode` in `backend/app/services/delivery_validation.py` (the admin form resolves it to its he/en copy; a full owner-card save that empties all three is refused earlier by the schema validator, same Hebrew sentence); public on ProducerDetailOut),
  sells_at_markets bool NOT NULL default false (MEH-4423, T9: "דוכן בשוק" — sells at a market stand; the stands are producer_locations rows kind='market_stand'; satisfies producer_location_mode alone, which is now CHECK (has_physical_location OR offers_delivery OR cardinality(partner_stores) > 0 OR sells_at_markets), migration 654539e3d1c9; written by POST /auth/register/producer (with `market_stands`: 1–5 rows of label 2–120 chars ≥3 letters, city, optional opening_hours ≤120 — each becomes a producer_locations market_stand row at the town's centre, `approximate`, in `create_market_stand_locations`, `backend/app/services/producer_queries.py`), POST /admin/producers (with the same `market_stands`; the flag with no stand is 422, stands without the flag are dropped), PUT /admin/producers/{id} and PUT /producers/me; `ensure_location_mode` counts it only with a market_stand row behind it (a PUT that leaves the stand as the only way, with no such row, is 422 `market_stand_required`); a stand in a town with no known centre is 422 at registration and on admin create; DELETE /producers/me/locations/{id} and DELETE /admin/producers/{producer_id}/locations/{location_id} (and a PUT that re-kinds it, on either) answer 409 `last_market_stand` on the last stand of a business with no place, delivery or store; in both merges the flag follows the surviving stand rows, and the other page's stands are appended, never a replacement of its branch rows; public on ProducerDetailOut),
  admin_notes, is_available_today bool (legacy column — not mapped by the ORM since MEH-903, only in the table; dropped by MEH-2273),
  avg_rating float, reviews_count int,
  created_at, last_active_at,
  -- MEH-51: trust ladder + kashrut
  phone_verified bool default false,
  ambassador bool default false,
  kashrut_badges text[] default '{}',
  kashrut_verified_at timestamp nullable,
  kashrut_expires_at timestamp nullable
)
  -- MEH-2137 SWITCH step: `PUT /producers/me` now accepts `top_product_id`
  -- (422 unless the product belongs to the caller; writing it syncs
  -- top_product_name from the product). ProducerListOut/DetailOut/AdminOut
  -- expose BOTH: the id is the authority, and top_product_name is DERIVED
  -- from the FK in attach_badge_fields when set, else the legacy column —
  -- so a product renamed after the vote no longer strands the name.

-- MEH-51: one-time WhatsApp OTP for phone verification
-- MEH-3171: rows are deleted one day after expires_at (retention_purge, daily)
-- One-time secrets (03/12/2026, migration f2a8c4e6b9d1): the code is stored only
-- as code_hash = HMAC(server secret, phone:code) (services/one_time_secret);
-- `code` is NULL on every row and waits for its drop. 5 wrong guesses kill a code.
phone_otp_tokens (
  id uuid PK, producer_id FK,
  phone varchar, code varchar(6) NULL (retired), code_hash varchar(64),
  attempts int default 0,
  expires_at timestamp, used bool default false, created_at
)

-- MEH-3301 (D14): one-time WhatsApp code that verifies a USER's phone.
-- `phone` = the canonical number the code is bound to; `attempts` = wrong guesses
-- (5 per token). Written only by the MEH-3302 routes. Migration c7d3e1a9f4b2.
user_phone_otp_tokens (
  id uuid PK, user_id FK → users ON DELETE CASCADE (indexed),
  phone varchar(30), code varchar(6) NULL (retired), code_hash varchar(64),
  expires_at timestamp, used bool default false, attempts int default 0, created_at
)  -- code_hash: same HMAC as phone_otp_tokens (f2a8c4e6b9d1)

-- MEH-51: producer uploads cert → admin approves → badge activates
kashrut_badge_requests (
  id uuid PK, producer_id FK,
  badge_code varchar,           -- VALID_BADGE_CODES | CERT_BADGE_CODES in services/trust_tier.py (artisan-dairy removed, MEH-4352)
  cert_url text nullable,
  status varchar default 'pending',  -- pending|approved|rejected
  reviewed_by FK → users nullable,
  notes text, created_at,
  expires_on date nullable,     -- MEH-4159, MEH-4467: set on certificate and supervising-body rows
  supervisor_name varchar(80) nullable  -- MEH-4467: only for badge_code 'sup-other', the name as typed
)

users (
  id uuid PK,
  email unique, name, password_hash (nullable for OAuth),
  phone, city,
  phone_verified_at timestamptz nullable,   -- MEH-3301: when THIS phone was verified; a phone change clears it
  whatsapp_consent_at timestamptz nullable, -- MEH-3301: WhatsApp-updates consent; "הסר" clears it
  role: consumer|producer|admin,
  producer_id FK nullable,
  google_id, apple_id (unique when set),
  is_blocked bool,
  created_at
)

categories     (id, name unique, emoji,
                slug VARCHAR(50) NOT NULL UNIQUE)  -- MEH-2139: stable ASCII identity; matching keys on this, not on `name`. Added nullable in a7c3e91d5f28 (chunk 1), tightened to NOT NULL in c9f2a41e8b03 (chunk 2) once every writer produced one — the column default in models.py derives it from `name`, so no writer has to remember. Renaming a category does NOT re-derive its slug; surviving a rename is the point.
producer_categories (producer_id FK, category_id FK, PK(both),
                     position INT NOT NULL default 0)  -- MEH-1297: 0 = primary (first selected); categories ordered by it
products       (id, producer_id FK, name, description,
                price_range,                        -- LEGACY free-text; drop tracked in MEH-295 follow-up
                image_url,
                price_min Numeric(10,2) NULL,       -- MEH-295: canonical min, Pydantic ge=1 le=10000; optional since MEH-2924 (NULL = "מחיר בפנייה" on the page, MEH-3973 — was "מחיר משתנה לפי עונה"; the admin import and the menu import still require it)
                price_max Numeric(10,2) NULL,       -- MEH-295: canonical max, optional, validator: >= price_min
                is_gluten_free Boolean NOT NULL DEFAULT FALSE,   -- MEH-293/MEH-479: single source of truth post column drop. EXISTS subquery powers /producers?gluten_free=true
                is_vegan Boolean NOT NULL DEFAULT FALSE,         -- MEH-293/MEH-479: same
                is_vegetarian Boolean NOT NULL DEFAULT FALSE,    -- MEH-1438: 4th dietary axis. ?vegetarian filter matches is_vegetarian OR is_vegan (a vegan product is vegetarian by definition), or a business whose vegetarian_scope or vegan_scope is 'all' (MEH-1508, MEH-4459); migration c5d9f3a1b2e8 seeded TRUE for existing vegan rows
                is_lactose_free Boolean NOT NULL DEFAULT FALSE,   -- MEH-293/MEH-479: same
                is_no_added_sugar Boolean NOT NULL DEFAULT FALSE, -- MEH-1934: 5th dietary axis ("ללא סוכר מוסף"). NO backfill — no existing flag implies it, so seeding would invent a nutrition claim on the business's behalf
                is_low_carb Boolean NOT NULL DEFAULT FALSE,
                ingredients Text NULL,                           -- MEH-2662: owner-declared free-text ingredient list; NULL = not filled
                price_unit String(10) NOT NULL DEFAULT 'unit',   -- MEH-3218: unit | kg | 100g; MEH-2936: + bottle | box; MEH-3474: + pack; MEH-4423: + jar | liter | tray | pan | loaf | person (CHECK products_price_unit_check). The price itself stays price_min/price_max; min == max is an exact price
                is_draft Boolean NOT NULL DEFAULT false,         -- MEH-2312 (b1d19ee0e8c1): an admin-imported product waiting for approval. Invisible to every public read: the Producer.products relationship filters it (page, list, ?q=, diet/pickup .any(), favorites) and search.py / producer_listing.py has_product filter it too; the owner's own list / edit / reorder / featured / recipe-link skip it
                hidden_by_admin_at TIMESTAMPTZ NULL,             -- MEH-3926 (b3e7d1a9c5f2): the admin hid it from the page (PUT …/hidden). Out of every public read like a draft (Producer.products, search, spelling, order menu and order, recipe link, featured, bags); the owner's own list shows it with the time (OwnerProductOut), and GET /admin/producers/{id} lists it in hidden_products. No owner write clears it
                source_image_url Text NULL,                      -- MEH-2312: the source store's image URL, stored only (MEH-1184 pending); never on a public schema, never uploaded
                source_producer_id UUID NULL FK producers(id) ON DELETE SET NULL, -- MEH-3977: "מבית", the business on the site that makes it; public only while that business is live
                is_orderable Boolean NOT NULL DEFAULT TRUE,      -- MEH-3218: the opt-in is per BUSINESS (producer_order_settings.enabled); the owner can take a single product out
                in_stock Boolean NOT NULL DEFAULT TRUE,          -- MEH-3218
                contains_alcohol Boolean NOT NULL DEFAULT FALSE, -- MEH-3218: an alcoholic drink; unset on create = by its name (app/alcohol_names.py), the owner corrects it in the product form
                alcohol_strong Boolean NOT NULL DEFAULT false,   -- MEH-3218: that drink is above 15.5% alcohol (the other legal warning text); never true while contains_alcohol is false
                available_weekdays SmallInteger NULL,            -- MEH-3618: the days the product is made, bitmask Sun=1 … Sat=64; NULL = every day; CHECK 1..127 (products_available_weekdays_check). Migration d6a8b0c2e4f5
                daily_limit SmallInteger NULL,                   -- daily stock (27/11/2026): how many units can be ordered for one pickup day, summed over the product's variants; NULL = no limit; CHECK 1..999 (products_daily_limit_check). Migration c6e2a4f8b1d9
                ships Boolean NOT NULL DEFAULT false,            -- MEH-4293: can go in a "משלוח לכל הארץ" parcel. Migration e5c1a7f3b9d4
                lead_days SmallInteger NULL,                     -- MEH-3932: how many days ahead it must be ordered — the pickup's Israel day is at least today + lead_days; NULL = no product rule; CHECK 1..30 (products_lead_days_check; 1..7 until MEH-4012). Migrations e3b7d1f5a9c2, f4b8d2a6c1e9
                available_from Date NULL,                        -- 26/12/2026: the first pickup day it is sold (Israel day, included); NULL = no bound. Migration a9d3f7b1e5c2
                available_until Date NULL,                       -- 26/12/2026: the last one (included); past = off every public read. CHECK available_until >= available_from (products_season_dates_check). Migration a9d3f7b1e5c2
                min_order_qty SmallInteger NULL,                 -- 27/12/2026: the fewest units one buyer's order may take, over all its lines; CHECK 2..99 and a whole number of steps. Migration c4e8b2d6f0a3
                order_qty_step SmallInteger NULL,                -- 27/12/2026: ordered in multiples of this; CHECK 2..99. Migration c4e8b2d6f0a3
                pairs_with UUID[] NULL,                          -- 27/12/2026: "מתאים גם", up to 3 of the business's own products, in its order; ids, no FK (read only against the order menu). CHECK cardinality <= 3. Migration d1b6f8a4c3e7
                allergens Text[] NULL,                           -- MEH-2662: owner-declared codes from app/allergens.py (15-item closed list since MEH-3439: EU 14 + fava_beans "פול", canonical order, unknown → 422); NULL = not filled, never "none"      -- MEH-1934: 6th dietary axis ("דל פחמימות"). Partial index idx_products_dietary on (producer_id) WHERE any flag TRUE — predicate extended with is_vegetarian in MEH-1438 and with both MEH-1934 flags in revision a2f7d4c8e153 (a product marked only low-carb would otherwise fall outside the index)
                may_contain Text[] NULL,                         -- MEH-3439: "עלול להכיל" (cross-contact), same closed list; a code in allergens is dropped from it ("מכיל" wins, drop_contained); NULL = not filled. Migration f1a7c3e9b2d5
                storage_info Text NULL,                          -- MEH-3444: "אחסון ותוקף", owner free text, ≤300 chars on input, bleached; NULL = not shown. Migration b4d8e2f6a1c3
                gluten_detail Text NULL,                         -- MEH-3442: "איזה דגן?", ≤80 chars, bleached; dropped when gluten is in neither list (detail_if_declared). Migration c9e1a5d3f7b2
                nuts_detail Text NULL,                           -- MEH-3442: "איזה אגוז?", same rule for tree_nuts
                no_allergens Boolean NOT NULL DEFAULT false,     -- MEH-3445: "אין במוצר אלרגנים מהרשימה"; never true while a code is in allergens/may_contain
                packaging_supervisor Text NULL,                  -- MEH-4254: the supervising body as printed on the package ("כשרות: X"); a product fact, never the business kashrut badge. Migration e5b7d9f1a3c6
                packaging_stamp_url Text NULL,                   -- MEH-4254: the owner's photo of the package stamp (Cloudinary)
                packaging_stamp_status String(10) NULL,           -- MEH-4254: pending / approved / rejected, NULL = nothing submitted; public only on approved; CHECK products_packaging_stamp_status_check
                cost_materials_agorot Integer NULL,              -- MEH-3962: what one unit costs her in materials and packaging; owner-only (OwnerProductOut, POST/PUT /producers/me/products); CHECK 0..1,000,000. Migration c6d3c555b20c
                cost_labour_agorot Integer NULL)                 -- MEH-3962: what one unit costs her in her own work; same rules
producer_offers (id, producer_id FK CASCADE, offer_type text NOT NULL,
                 threshold_value int nullable, threshold_unit text nullable,
                 headline text nullable, starts_at date nullable (no API input since MEH-4856; the window rule still reads it),
                 expires_at date NOT NULL, is_active bool NOT NULL DEFAULT true,
                 created_at, updated_at)
  -- MEH-1823 (b6e1d94a3f27). FIVE CHECKs, all declared on the model too so a
  -- fresh create_all test DB carries them (the MEH-272 precedent):
  --   producer_offer_type              offer_type IN (free_delivery_above,
  --                                    gift_above, first_order, pickup_discount,
  --                                    custom)   -- MEH-1898 (e4b1c72d9a35)
  --   producer_offer_threshold_unit    threshold_unit IN (ils, units, liters, kg)
  --   producer_offer_threshold_pair    (threshold_value IS NULL) = (threshold_unit IS NULL)
  --   producer_offer_threshold_positive threshold_value IS NULL OR > 0
  --   producer_offer_date_order        starts_at IS NULL OR expires_at > starts_at
  -- threshold_value/unit exist because producers.free_delivery_above is INTEGER
  -- SHEKELS, so a litres/units/kg threshold ("10 ליטרים ומעלה") had nowhere to
  -- live. The pair is both-or-neither. The threshold is optional for EVERY
  -- offer_type and deliberately NOT gated by type (Sapir 02/08) — "10% off
  -- pickup over ₪100" and "first order over ₪150" are real offers.
  -- expires_at is NOT NULL by design: an offer that cannot expire is a
  -- permanent discount nobody decided to give.
  -- MEH-1898 widened producer_offer_type to FIVE values by DROP + re-ADD
  -- (Postgres has no ALTER CHECK). The CHECK COUNT is still five — only the
  -- value list changed. `custom` = the owner words the offer herself: it has
  -- no platform sentence, so `headline` IS the offer text on the consumer
  -- surface instead of a secondary line under one, and a custom row with an
  -- empty headline renders NOTHING (OfferBadge.jsx). That empty row is a 200
  -- at the API on purpose — validation stays uniform across offer_types, with
  -- no type-conditional branch and no sixth CHECK; the dashboard requires the
  -- headline client-side, which is where the owner can act on it.
  -- uq_producer_offers_active_per_producer: UNIQUE partial index on
  -- (producer_id) WHERE is_active — enforces at-most-one-active AND serves the
  -- active-row lookup. One index, not two; a non-unique twin would carry the
  -- same columns and predicate for zero read benefit.
delivery_areas (id, producer_id FK, city, min_order int, delivery_day,
                delivery_fee int nullable, zone_name varchar(40) nullable,
                delivery_days varchar(10)[] nullable,
                free_delivery_above int nullable,
                delivery_days_min smallint nullable, delivery_days_max smallint nullable,
                order_cutoff_day varchar(10) nullable, order_cutoff_time varchar(5) nullable)
  -- MEH-3511 (b4e6a8c0d2f3): the four new columns are copied from the zone.
  -- MEH-3484 (f2c6a8e4b0d7): zone_name / delivery_days / free_delivery_above,
  -- and min_order / delivery_fee / delivery_day of a zoned city, are copied
  -- from producers.delivery_zones by services/delivery_zones.py.
  -- MEH-1772: per-area OVERRIDE of producers.delivery_fee (a4f7c2e91b58).
  -- NULL = no override → inherit the business-level fee; 0 = "משלוח חינם" to
  -- THIS city, distinct from NULL. INTEGER to match both min_order above and
  -- the producer-level column it overrides — a Decimal/int fork would
  -- serialize two JSON shapes for the same rendered "₪".
  -- The fallback resolves CLIENT-SIDE, on purpose: DeliveryAreaOut does not
  -- coalesce (schemas.py:849-855), because an already-resolved value cannot
  -- distinguish "overrides with the same number" from "inherits", and that
  -- distinction is exactly what the "משלוח מ-X₪" variance line consumes.
  -- MEH-3968: a city that resolves to NULL (no override, no business fee) is
  -- "not stated", never 0. Beside a stated city it is variance: the page top
  -- line and the card show no single fee, each row shows its own (or none).
  -- App-validated on DeliveryAreaCreate (clean 422), with the DB CHECK
  -- ck_delivery_areas_amounts behind it, like the producer-level pair above.
favorites      (user_id FK, producer_id FK, PK(both), created_at)
favorite_share_links (user_id PK FK users ON DELETE CASCADE, token varchar(32) UNIQUE, created_at, updated_at)
  -- MEH-4783 (b3f7d2a9c6e1): one row while the user shares their favourites; stopping deletes it.

-- producer_followers (MEH-2392) and referral_clicks (MEH-2393): dropped in
-- e5b2d8f4a913. users.referral_code (+ ix_users_referral_code): dropped in
-- 1cd44149cc20 (MEH-2393 chunk 3).

producer_reviews (
  id uuid PK, producer_id FK, user_id FK,
  stars int (1-5), title, body,
  created_at,
  source varchar(20) NOT NULL DEFAULT 'click' CHECK (source IN ('click','invite_link','order','signup')),  -- MEH-1428: how the contact gate was passed — 'click' (a contact/WA click row) | 'invite_link' (signed "request a review" token) | 'order' (MEH-4242: an order this business handed over — a product order or a rescue bag; also every review a bag rating writes). 'signup' (MEH-4467: a sign-up on the site to its event or workshop that took place). Revisions 3f9a7c2e5d18, e4b7d2a9c1f3, d6e1a4c8b3f7 (ck_producer_reviews_source)
  ai_moderation_status varchar(16) NULL CHECK (ai_moderation_status IN ('APPROVED','FLAGGED')),  -- MEH-2349: AI verdict on the body at the last write. NULL = no verdict: rows that predate the column, or a fail-open (MEH-2390 — it was stored as APPROVED and so never re-checked on an unchanged re-save; the review still publishes, its signal is the Sentry report). REJECTED is never stored (422). Informational — a FLAGGED review still publishes. Revision c4e81a2f9b6d
  reply_ai_moderation_status varchar(16) NULL CHECK (reply_ai_moderation_status IN ('APPROVED','FLAGGED')),  -- MEH-3259: AI verdict on the owner `reply` at its last write; same NULL rules as ai_moderation_status (no reply, fail-open, or predates the column). REJECTED is a 422 and never stored. An unchanged reply keeps its verdict. Revision f2c7a9d4b1e6
  edited_after_hidden_at timestamp NULL,  -- MEH-2381: the author's last change to body or stars while is_hidden. NULL = not edited since the admin last hid/unhid it; PUT /hide (also on an already-hidden row) and /unhide clear it. Admin-only (AdminReviewOut). Revision d7a3f5c1e2b8
  UNIQUE(producer_id, user_id)   -- one review per user per producer
)

review_photos (                 -- MEH-3034, revision 7b2e4c9a1d58
  id uuid PK,
  review_id uuid FK → producer_reviews.id ON DELETE CASCADE (indexed),
  url varchar(500) NOT NULL,    -- the author's upload in R2 people/reviews/<owner_key>/ (MEH-4837; POST /upload/review-photo: no EXIF/GPS, AI-checked)
  position int NOT NULL CHECK (position >= 0),  -- order on the review; a hidden photo keeps its row and does not count toward the 3 visible (max_length on photo_urls)
  is_hidden boolean NOT NULL DEFAULT false,  -- the admin's per-photo hide (PUT /admin/review-photos/{id}/hide|unhide); the review stays up
  created_at timestamp NOT NULL,
  UNIQUE(review_id, position)
)
```

### Home products (מהמטבח של השכן)

```sql
home_products (
  id uuid PK, user_id FK,
  title, description, photo,
  quantity, price numeric(10,2),
  neighborhood, city,
  street, zip_code,         -- PRIVATE: never in HomeProductOut
  phone,                    -- used by WhatsApp button
  available_until timestamp,
  is_active bool, is_hidden bool,   -- auto-hidden after 3 negative ratings

  category, prep_date date, expiry_date date,
  storage_type, allergens, kosher,
  is_organic bool, unit, delivery_method, location_notes,
  images text[],

  moderation_status: APPROVED|FLAGGED|REJECTED,   -- Claude verdict
  moderation_reason, moderation_suggestion,
  created_at
)

home_product_whatsapp_clicks (
  id uuid PK, user_id FK, home_product_id FK,
  clicked_at, rating_sent bool, rated bool,
  rating_token text unique
)

home_product_ratings (
  id uuid PK, click_id FK UNIQUE,
  user_id FK, home_product_id FK,
  stars int (1-5), comment varchar(100),
  created_at
)

reports (
  id uuid PK, reporter_id FK NULL,   -- NULL = a visitor with no account (MEH-1266, 27/12/2026, rev c7e2a9f4d1b8)
  producer_id FK,
  reason text, created_at,
  category varchar(20) NULL,         -- food_safety|misleading|order|other; NULL on item reports and older ones
  status varchar NOT NULL default 'open',   -- open|resolved|dismissed (MEH-1266)
  resolved_at timestamp NULL,               -- (MEH-1266)
  resolved_by uuid FK users NULL,           -- ON DELETE SET NULL (MEH-1266)
  target_kind varchar(16) NOT NULL default 'business',
                                     -- business|recipe|experience|event|group_buy (MEH-4182; a review has its own email-only report, MEH-3260)
  target_title text NULL,            -- item title when reported; kept after the item is deleted
  recipe_id / experience_id / event_id / group_buy_id uuid NULL
                                     -- FK to the item, ON DELETE SET NULL; only the column of target_kind
  -- one per reporter per kind (MEH-4182, rev e5b7c3d9a1f4, replaces uq_report_reporter_producer):
  --   uq_report_business (reporter_id, producer_id) WHERE target_kind = 'business'
  --   uq_report_<kind>   (<kind>_id, reporter_id)   WHERE <kind>_id IS NOT NULL
)
```

### Events (producer farm events — no moderation)

```sql
events (
  id uuid PK,
  producer_id FK NOT NULL,           -- REQUIRED — only approved producers
  title, description,
  event_date date NOT NULL,          -- YYYY-MM-DD
  event_time time,                   -- HH:MM
  end_time time,                     -- MEH-2469: optional, > event_time, same day
  location, city, lat float, lng float,
  image_url text,                    -- single image
  category: שוק|קטיף|טעימות|אחר,   -- MEH-1657: 6 → 4
  price int,                         -- 0 = free, unless price_on_request
  price_on_request bool NOT NULL DEFAULT false, -- MEH-4423: "מחיר בפנייה"; CHECK events_price_on_request_check: then price NULL/0
  max_participants int,
  participants_count int NOT NULL DEFAULT 0, -- MEH-4800: signed up off the site, typed by the owner; shares max_participants
  registration_url text,             -- external signup link
  registration_method varchar(20) NOT NULL DEFAULT 'site_form',
                                     -- MEH-2763 "איך נרשמים?": site_form|whatsapp|phone|external_url (CHECK)
                                     -- MEH-4080: + none ("בלי הרשמה", events only; revision c4e7a2f9b1d6)
  is_active bool,
  created_at
)
```

### Registrations (on-site sign-ups — MEH-2763, migration `e8c4a1f2b7d9`)

```sql
registrations (
  id uuid PK,
  event_id FK events ON DELETE CASCADE,          -- exactly one of the two
  experience_id FK experiences ON DELETE CASCADE,-- (CHECK ck_registrations_one_item)
  name varchar(100), phone varchar(20), email varchar(200),  -- what the visitor typed; no account
  cancel_token varchar(64) UNIQUE,               -- the visitor's only credential (cancel link in her email)
  status: registered|cancelled|waitlisted|interested, -- waitlisted: MEH-3314; interested: MEH-4019
  interest_notified_at,                          -- MEH-4019: the one "נפתח מועד" email went out
  created_at, cancelled_at,
  reminder_sent_at,                              -- MEH-3312
  review_requested_at,                           -- MEH-4467: the one "איך היה" email went out
  waitlist_offered_at,                           -- MEH-3314: the one offer email went out
  party_size smallint DEFAULT 1 CHECK 1..10,     -- MEH-3315: places this sign-up takes
  attendance NULL|attended|no_show,              -- MEH-3315: the owner's note, blocks nothing
  session_date date NULL, session_time time NULL, -- MEH-3440: the workshop date this sign-up is for; NULL = no date. CHECK: a date only with experience_id, a time only with a date
  buyer_locale varchar(2) NULL,                  -- MEH-4467: the site she signed up on (en); NULL = Hebrew
  note varchar(300) NULL                         -- MEH-4467: what she wrote to the business; its list, its email and its CSV
)
```

Only items whose owner picked `registration_method = 'site_form'` take rows.
PII is returned to the owner/admin only. Purged 30 days after the item's
date (`retention_purge._purge_registrations`, the promise under the form);
an `interested` row 180 days after it was left (MEH-4019, below).

### Billable events (ledger of bookings through the site — MEH-3179, migration `d5b8f2a6c341`; kept after the business is deleted — MEH-3208, migration `e6c9a3b7d452`)

```sql
billable_events (
  id uuid PK,
  producer_id FK producers ON DELETE SET NULL,  -- NULL once the business is deleted; the row stays (MEH-3208)
  producer_ref uuid NOT NULL,     -- the same business id, kept after the delete; NOT a FK. Fills itself from producer_id
  kind: event_registration|experience_registration|group_buy_order|rescue_bag|product_order,  -- product_order (MEH-3216): written on handover of a site order (MEH-4320; not source=owner)
  source_id uuid,                 -- the registration / group-buy commit / rescue order / product order; NOT a FK (outlives it)
  occurred_at timestamptz,
  quantity int >= 1,              -- units in a group-buy order, bags in a rescue order
  base_amount_agorot bigint,      -- the price of the booking (0 = free)
  fee_agorot bigint,              -- the NON-subscriber fee of that price list; a subscriber's reduced fee is computed at summary time. Nothing is charged in the launch phase
  price_list_version int,         -- app/pricing.py
  status: counted|voided, voided_at,
  item_date date NULL,            -- the day the sign-up is for (follows the item while it is moved ahead of time); once it has passed, no cancel or delete voids the row
  created_at,
  UNIQUE (kind, source_id)        -- a booking is counted once
)
```

Rows are never deleted, by a business delete or by any job: they are the
record of what a business was, or would be, billed (bookkeeping records are
kept seven years from the end of the tax year, or six from the yearly report,
the later; source: secondary guides, the regulation text itself was not read).
The admin screen lists only businesses that still exist.

No personal data. Written only by `app/services/billing_ledger.py`, in the
booking's own transaction behind a SAVEPOINT (a ledger error never fails the
booking): on a sign-up (`registrations.py`), when a group buy becomes
`fulfilled` — one row per participant's order (`group_buys.py`), and when a
rescue order is marked handed (`rescue.py`). A sign-up cancelled before the
item's date is `voided`, and so are the rows of an upcoming event / experience
that is deleted (`events.py`, `experiences.py`); a late cancel and a past item
stay counted. Test businesses (`is_test`) are recorded like any other and left
out where the numbers are read (the admin view, MEH-3181). The numbers come from `app/pricing.py`, held
equal to `docs/PRICING.md` by `tests/test_meh3179_pricing_mirror.py`; the site
reads them through the generated `frontend/lib/server-constants.json`. Adds one table →
**`EXPECTED_TABLES` 50 → 51**.

**Monthly summary (MEH-3181, `routers/billing.py` → `services/billing_summary.py`).**
Read-only; nothing is charged (`phase: "launch"`, `charged_agorot: 0`). A month is
an Israel calendar month (`?month=YYYY-MM`, default the current one; a malformed
value → 422). Voided rows are never counted. A rescue order counts one booking
per bag; every other row counts one. The threshold is an AMOUNT: a month is
over it when the value of its paid bookings reaches `threshold_agorot`.

- 👤 `GET /producers/me/billing/summary` (60/minute) — the caller's own business
  only (the id comes from the session). `{month, phase, bookings, value_agorot,
  by_kind[{kind, bookings, value_agorot}], threshold_agorot, over_threshold,
  fee_without_subscription_agorot, fee_with_subscription_agorot, charged_agorot,
  price_list_version, product_orders, product_orders_value_agorot}`. The last two
  (MEH-3980) are the month's handed product orders that have no ledger row, and
  their value (final total, else the estimate). Since MEH-4320 a handover writes
  its own ledger row (`record_product_order_handed`), counted in `bookings` and
  the fields above like any other row; these two hold only the orders handed
  before that, so nothing is counted twice. The dashboard line adds them in. The two fee figures are what the month WOULD cost on each
  track of the price list that applies to the business (the newest one it was told
  about in writing, else the published one): plain commission, or subscription + reduced
  commission. The plain figure is the fee stored on each row (its own price
  list); the subscriber figure is recomputed per booking by the row's own list.
  Read by the dashboard home's monthly line (`MonthValueLine.jsx`, MEH-3194),
  which shows `bookings` and `value_agorot` only, never a fee.
- 🔒 `GET /admin/billing/overview` (60/minute) — every real business (test
  businesses excluded) with a counted booking that month, highest value first:
  `{month, threshold_agorot, businesses_over_threshold, businesses_over_two_months,
  start_billing_businesses, start_billing_months,
  start_billing_min_commission_agorot, expected_commission_agorot, start_ready,
  would_pay_total_agorot, phase, year{year, income_agorot, ceiling_agorot, ceiling_year, percent, alert_percent},
  history[{month, businesses, businesses_over_threshold, value_agorot,
  would_pay_total_agorot}],
  rows[{producer_id, name, bookings, value_agorot, over_threshold,
  months_over_in_a_row, would_pay_agorot}], notices_open, notice_days}`.
  `start_ready` is the one answer to "is it time to charge" (MEH-3180): enough
  businesses, and an expected commission of at least
  `START_BILLING_MIN_COMMISSION_AGOROT` (300 shekels; None = not asked).
  `expected_commission_agorot` is at the rate each business would really pay, so
  a launch joiner's is the reduced one. `year` (MEH-3189) sums the same
  would-pay rule from January to the month, against the exempt-dealer ceiling in
  `app/pricing.py` for that year (`EXEMPT_DEALER_CEILINGS_AGOROT`); `alert_percent` is 0, 70 or 90.
  `months_over_in_a_row` looks back at
  most 6 months. `would_pay_agorot` is the month's stored fees for a business at
  or over the threshold and 0 under it; nothing is charged. `phase` is `launch`
  until billing is switched on. `history` is the month and the five before it,
  newest first, each as it would have been billed (shadow billing; computed on
  read, nothing stored). Read by `/admin/billing` (MEH-3182).

**Notice and track (MEH-3180 stage 3, `services/billing_notice.py`,
`services/billing_track.py`).** Business terms §4: nobody is charged before a written
notice, `notice_days` ahead.
- 🔒 `POST /admin/producers/{producer_id}/billing/notice` (60/hour) → `{ sent_on,
  ends_on }`. Emails the notice to the owner's verified address, once per
  business; the day is recorded only when the mail service took the email. 409
  while `pricing.BILLING_NOTICES_OPEN` is False (today), when it was already
  sent, for a business that is not live, or with no verified owner email; 502
  when the email did not leave.
- 👤 `GET /producers/me/billing/account` (60/minute) → `{ state, choose_until,
  stopped_since, reduced_ended, offered, approved, reduced_rate, track,
  track_starts_on, prices, receipts_open,
  receipt_details }`. `offered`: what can be approved now; one entry for
  a launch joiner, who picks no track. `stopped_since`: the first day without
  paid orders, after a notice that ended with no approval; `reduced_ended`: that
  notice was the end of the reduced months. `reduced_rate`: the prices to show
  are the launch joiner's. The `joiner_end` notice, sent by the daily run after
  the last reduced month was charged, offers all the tracks while `state` stays
  `active`. After the last day,
  before the daily run, `track` is already the track that applies. Read by
  `/producer/dashboard/billing`.
- 👤 `GET /producers/me/billing/receipts` (60/minute) →
  `[{ id, kind: receipt|refund, number, issued_on, amount_agorot, month, document_url }]`,
  newest first (`services/billing_receipts.py`). `month` is null for a document
  that is not about one month. Empty for every business today: nothing writes a
  row before a receipts provider is connected.
- 👤 `POST /producers/me/billing/receipt-details` `{ payer_name, email, consent:
  true, consent_version }` (20/hour, verified email) → the same shape
  (`services/billing_receipt_details.py`). On whose name receipts are issued and
  where they are emailed. 409 while `receipts_open` is false (the notices switch
  is off, or the business is neither under notice nor charged), and when the
  consent sentence changed since the page was opened. Unchanged details write
  nothing; a change closes the old row. At most 50 rows a business.
- 👤 `POST /producers/me/billing/track` `{ track, price_list_version,
  terms_accepted: true }` (20/hour, verified email) → the same shape. 422 without
  the tick. Only while a notice runs or after one ended with no approval, and
  only on the prices shown (409 otherwise). May be changed until the last day;
  each approval is confirmed by email and stamps `users.terms_accepted_at` /
  `terms_version`. A late one starts the same day and opens paid orders.
- The daily job (`billing-notice-daily`, 09:10 Israel, not on Shabbat or a
  festival) ends the notices whose last day passed (no approval → state `page_only`, no
  track, and an email that paid orders stopped) and queues reminders 14 and
  3 days before the end. It also emails every charged business, once per list,
  about the price lists in `pricing.PRICE_CHANGES_TO_ANNOUNCE` (kind
  `price_change`, `about` = the version, `services/billing_price_change.py`).
  A list that raises a price is never sent: the approval business terms §4 ask for is not built.
- Which list a business pays by comes from its sent notices, not from today's
  date alone (`billing_track.price_list_for`): the ledger, the statement and
  `prices` above all read it, so a list the business was not told about never
  applies to it.

**Monthly summary and reports (MEH-3180 stage 4, `services/billing_month.py`,
`services/billing_report.py`).** Business terms §4 "dispute": a summary before every
charge, and `dispute_days` to report a booking that did not take place.
- The daily job (`billing-month-daily`, 09:20 Israel, not on Shabbat or a
  festival, nothing while `BILLING_NOTICES_OPEN` is False) writes a statement for
  every finished month a business in `active` / `unpaid` has none for, emails it,
  and closes it (`due`) after the last day to report, once no report is open. A
  month with nothing to pay is `nothing_due` and gets no email. A summary that did
  not leave stays `draft`, is counted again and retried the next day. At the close,
  bookings cancelled since the summary come off; the total never rises.
- Before that, the same job follows up on confirmed product orders the business
  never marked (`services/billing_unmarked_orders.py`): one email a day, and 48
  hours without Shabbat or a festival after it left, a ledger row. The order
  itself does not move. A no-show or a cancel takes the row back until its month
  closes; after that the charge stands. The same for
  a reserved rescue bag and a funded group buy (no pickup time, or delivery
  only: from 14 days after joining closed); past unmarked bags then also show
  in `GET /producers/me/rescue/orders`. Nothing while
  `pricing.UNMARKED_ORDERS_COUNT` is False; the sentences that say so are shown by
  the same switch (docs/PRICING.md "הנוסחים").
- 👤 `GET /producers/me/billing/statements` (60/minute) → the business's own
  summaries, newest first, drafts left out.
- 👤 `GET /producers/me/billing/statements/{id}` (60/minute) → the same plus `rows`,
  the counted bookings: item, date and time, value, commission and the report on it. No
  personal data. Another business's id answers 404.
- 👤 `POST /producers/me/billing/statements/{id}/reports` `{ event_id, reason, refunded_agorot? }`
  (60/hour, verified email). Once per booking, while the summary is `sent` and
  until `report_until`, included; 409 otherwise. The admin gets a line in the
  morning email.
- 🔒 `GET /admin/billing/statements?month=` (60/minute) → `{ month, statements,
  reports }`; `reports` are the open ones of every month, oldest first.
- 🔒 `POST /admin/billing/reports/{id}/answer` `{ accept, answer }` (60/minute) →
  204. Accepting voids the ledger row and lowers the total; the owner gets the
  answer by email either way.
- 🔒 `POST /admin/billing/statements/{id}/lower` `{ amount_agorot, reason,
  seen_total_agorot }` (60/minute) → 204. Only lowers, while `sent` or `due`; a second
  press carries the old total and gets 409.
- 🔒 `GET /admin/billing/accounts` (60/minute) → `[{ producer_ref, business,
  balance_agorot, due_on, payments[{ id, amount_agorot, paid_on, way, reference,
  reversed }] }]`: every business that was ever charged, the one that owes most
  first; a negative balance is in its favour. MEH-3180.
- 🔒 `POST /admin/billing/accounts/{producer_ref}/payments` `{ amount_agorot,
  paid_on, way, reference }` → 204: a payment that arrived. The same `way` and
  `reference` again is refused with 409 and writes nothing; 409 too while
  `pricing.payments_are_open()` is False.
- 🔒 `POST /admin/billing/payments/{id}/reverse` → 204: takes back a payment
  written by mistake; its row stays. 409 while the same switch is False.
- 🔒 `GET /admin/billing/notices` (60/minute) → `{ rows[{ producer_id, name,
  billing_state, notice_ends_on, undelivered, no_owner }] }`: every live
  business, with or without a booking, for the notice button
  (`services/billing_notice_reach.py`). `no_owner` = nobody to send it to, by the
  send's own rule; `undelivered` = the newest notice bounced, was suppressed or
  failed at Resend. Such a notice is taken back (`notice_ends_on` is null again),
  so it can be sent once more.
- 🔒 `GET /admin/billing/signals` (60/minute) → `{ days, rows }`: per business, in
  the last 90 days, orders it cancelled after accepting, those it entered again
  itself for the same phone, orders whose delivery fee is higher than the goods,
  no-shows and how many the
  customer contests, what customers answered, events and workshops cancelled or
  deleted with sign-ups on them, and which other selling businesses share its phone or email
  (`services/billing_signals.py`). Names and counts of businesses, no customer.
  Nothing else reads it, and it changes no charge.

**Billing-start signal (MEH-3413, `services/billing_start_signal.py`).** On the
1st, 2nd and 3rd of each month at 05:00 UTC the scheduler reads `overview()`
for the month that just ended and emails `ADMIN_EMAIL` "הגיע הזמן" when
`businesses_over_two_months >= start_billing_businesses` — once per month per
process (three mornings, so a restart over the 1st does not lose the month).
Below that, nothing is sent; once `BILLING_PHASE` is `billing`, nothing is
sent. Repeats each month the rule holds. Writes nothing; the same numbers are
on `/admin/billing`.

**Monthly statement (MEH-3180, `services/billing_statement.py`).** What one
business would owe for one month by business terms §4: commission, subscription fee,
the launch joiner's twelve months, the trial days, cancelling and refunds. A
pure calculation; `services/billing_month.py` stores its result and nothing
charges by it yet. The price
list is chosen by date (`pricing.price_list_on`), and a counted booking keeps
the list on its row. How to change a price: `docs/PRICING.md` "איך משנים מחיר".

**Business terms §4 → code (MEH-3413).** Every paragraph of "terms_business.sections.pricing"
is classified in `tests/test_meh3413_terms11_enforcement.py`: kept by a named
test, or listed in `pricing.SWITCH_ON_BLOCKERS`, which keeps billing off until
it is built. Price list 1 is frozen by the same file. One more line,
`launch-copy-still-promises-launch` (MEH-4459), keeps billing off while site
copy or the chat prompt still promises the launch period
(`tests/test_meh4459_launch_copy_blocker.py`).

**Capabilities (MEH-3181, `services/capabilities.py`).** What a business may do is
asked of this module, not read off `producers.plan`. Today it owns one rule, moved
from `upload.py` unchanged: a business whose `plan` is exactly `free` may hold 3
gallery images.

**Billing state and paid tools (MEH-3180), switched off.**

```sql
business_billing (                -- migration f7d1b4c8e563; one row per business that left the launch default
  producer_id uuid PK FK producers ON DELETE CASCADE,
  state: launch|notice|active|page_only|unpaid,   -- no row = launch; page_only = a notice ended with no approval: not charged, no new paid orders
  state_since timestamptz,
  price_list_version int NULL,    -- the list the business joined billing under (app/pricing.py)
  subscribed bool NOT NULL DEFAULT false,
  created_at, updated_at
)
```

**Billing records (MEH-3180 stage 2, migration `b7e3d9c1a5f2`).** Notices, tracks
and state changes are written by the notice and track routes; statements and
adjustments by the monthly summary and its reports (above).
The receipt details (`billing_receipt_details`, migration `c4e7a1d9b3f6`) are
written by their own route (above). `billing_receipts` (migration
`d9f2b6a4c8e1`) has no writer yet: the receipts provider's integration adds it.
All seven carry `producer_id` (FK producers, SET NULL) and `producer_ref` (the
same id, kept), so they outlive the business like the ledger; the receipt
details of a business that was never asked to pay are deleted with it. No card,
bank account or payment token; the only name and email address are the receipt
details.

```sql
billing_notices (       -- a written notice business terms §4 requires; UNIQUE (producer_id, kind, about)
  kind: start|joiner_end|price_change|unpaid,
  about varchar(20),    -- '' | the price-list version | the month
  sent_at NULL, ends_on date NULL,   -- both or neither; NULL again once its email came back
  resend_email_id NULL,  -- finds the email in email_events
  undelivered_at NULL,   -- copied from there when it is reported: that table is kept 30 days
  price_list_version
)
billing_tracks (        -- the track in force from a day, and who agreed; one row with ends_before NULL per producer_id
  track: monthly|yearly|commission|page_only,   -- page_only: dropped 24/12/2026, never written
  starts_on, ends_before NULL, price_list_version,
  chosen_by: owner|admin|notice_ended, chosen_at, chosen_by_user_id FK users SET NULL
)
billing_statements (    -- UNIQUE (producer_id, month); month is a 1st (CHECK)
  month date, status: draft|sent|due|paid|unpaid|nothing_due, price_list_version,
  bookings, value_agorot, threshold_agorot, commission_agorot, subscription_fee_agorot,
  adjustment_agorot, total_agorot,   -- CHECK total = commission + subscription + adjustment, never negative
  uses_joiner_month, sent_at, dispute_until   -- CHECK: only draft / nothing_due may be unsent
)
billing_adjustments (   -- FK billing_statements and billable_events, both RESTRICT
  kind: dispute|objection|refund|manual, status: open|accepted|rejected,
  billable_event_id NULL, amount_agorot, refunded_agorot NULL, reason, answer, answered_at
)
billing_account_entries (   -- the running account; what is owed = SUM(amount_agorot); rows are only added
  kind: charge|payment|credit|reversal, source,   -- UNIQUE (kind, source): nothing is written twice
  amount_agorot,        -- CHECK: charge and reversal > 0, payment and credit < 0
  happened_on date, request_id NULL FK billing_payment_requests, way: card|bit|transfer|other NULL
)
billing_payment_requests (  -- one bill for all that is owed; one open per producer_ref
  statement_id FK, status: open|paid|cancelled, amount_agorot, charged_through_agorot,
  sent_at, due_on, reminded_on, provider, provider_ref, pay_url   -- the link; NULL until a company is chosen
)
billing_last_letters (  -- the address the last summary of a deleted page goes to; the row goes after 90 days or sooner
  statement_id PK FK billing_statements CASCADE, email varchar(255), business varchar(255), created_at, updated_at
)
billing_state_changes (from_state, to_state, reason, created_at)   -- history of business_billing.state
billing_receipt_details (   -- one row with replaced_at NULL per producer_id; a change closes it and opens another
  payer_name varchar(200), email,
  consent_version,      -- the sentence that was ticked (app/pricing.py RECEIPT_CONSENT_VERSION)
  consented_at, consented_by_user_id FK users SET NULL, replaced_at NULL
)
billing_receipts (      -- a document the provider issued; UNIQUE (provider, provider_document_id)
  statement_id NULL FK billing_statements RESTRICT, kind: receipt|refund,
  number, issued_on date, amount_agorot,   -- CHECK > 0; kind says which way the money went
  provider, provider_document_id, document_url   -- CHECK https; the document stays with the provider
)
```

`business_billing` is its own table, not columns on `producers`: the page and the billing account are
separate things. No payment details, no personal data. Read only through
`services/capabilities.py`. The state and the switch `app.pricing.BILLING_PHASE` (`launch` today; a
code constant, not an env var). While the switch is `launch` every state is
open. Once it is `billing`, a customer cannot place a paid order of any kind with
a `page_only` business (`capabilities.orders_stopped`; free sign-ups go on), and a
business in `page_only` or `unpaid` gets **403**
(`capabilities.APPROVE_FIRST_DETAIL` / `PAID_TOOL_CLOSED_DETAIL`) on a NEW paid booking:

| Tool | Routes that ask |
|---|---|
| paid sign-up (price > 0 **and** `registration_method = site_form`) | `POST /events`, `PUT /events/{id}`, `POST /experiences`, `PUT /experiences/{id}` — an edit asks only when it OPENS one: makes the item a paid site sign-up, reactivates a cancelled one, or moves a past one forward |
| group buy | `POST /group-buys` |
| rescue bags | `POST /rescue/offers`, `PUT /producers/me/rescue/locations/{id}/schedule`, `DELETE …/schedule/skips/{day}` (route dependency `capabilities.bags_open`; it also refuses an organizer, 403 `ORGANIZER_NO_BAGS_DETAIL`, whatever the billing state, MEH-4503) |
| product orders (MEH-3216) | none yet — the route that turns ordering on joins the list with that work |

Never closed: the page, WhatsApp / link / free sign-ups, editing or running an
item that already exists. `tests/test_meh3180_billing_state.py` fails when a route listed
in `capabilities.PAID_TOOL_ROUTES` stops asking.

### Experiences (community workshops — **admin-moderated**)

```sql
experiences (
  id uuid PK,
  title, description text NOT NULL, image_url,
  category,                          -- free text: בישול | תזונה | סיור אוכל | ...
  host_user_id FK NOT NULL,          -- any logged-in user can host

  event_date date NOT NULL, event_time time, duration_minutes int,
  is_recurring bool, recurring_schedule text,
  by_arrangement bool NOT NULL DEFAULT false, -- MEH-4019: "בתיאום מראש"; event_date is then a placeholder (the save day), is_recurring true
  sessions jsonb NULL,               -- MEH-3440: [{date, time, participants_count}] a recurring workshop's dates, each with its own off-site tally; NULL/[] = one pool of places
  course_meetings jsonb NULL,        -- MEH-3898: [{date, time}] a course's meetings, ONE sign-up for all; event_date/event_time = the first; NULL = not a course

  location_type: home|public,        -- producer_farm lives on Event
  city, address text,                -- address PRIVATE — redacted from public list
  lat float, lng float,

  max_participants int, participants_count int,  -- count: host-reported, clamped to max (MEH-2663); not counted while there are upcoming dates (MEH-4799)
  min_participants int,              -- nullable; minimum to run, ≤ max or 422 (MEH-2665, migration c4d8e1f05a27)
  min_notice_for date,               -- MEH-4467: the day the business was told is below the minimum; NULL = never (migration d2f7a4c9e6b1)
  price_per_person numeric(10,2),    -- NULL/0 = free, unless price_on_request
  price_on_request bool NOT NULL DEFAULT false, -- MEH-4423: "מחיר בפנייה"; CHECK experiences_price_on_request_check: then price_per_person NULL/0
  requirements text,                 -- "what to bring / prerequisites"
  included text,                     -- what the price covers; NULL = not said (MEH-4467)
  allergens text[],                  -- codes from app/allergens.py; NULL = not declared, [] never persists (MEH-4467)
  registration_method varchar(20) NOT NULL DEFAULT 'site_form',  -- MEH-2763; rows before it backfilled to whatsapp
  registration_url varchar(500),     -- MEH-2763: used by external_url only

  is_active bool NOT NULL DEFAULT true,  -- MEH-1419: reversible host cancel (mirrors Event.is_active). Public list filters is_active IS TRUE; /mine returns inactive too.

  -- Moderation
  status: pending|approved|rejected|changes_requested,
  moderation_status: APPROVED|FLAGGED|REJECTED,  -- Claude Haiku verdict
  moderation_reason, moderation_suggestion,
  admin_feedback,                    -- set on "request changes"
  rejection_reason,                  -- set on "reject"

  created_at, updated_at
)
```

**Key distinction — `events` vs `experiences`:**

|  | `events` | `experiences` |
|---|---|---|
| Host | Approved producer only | Any logged-in user |
| Key FK | `producer_id` (NOT NULL) | `host_user_id` (NOT NULL) |
| Moderation | None (create = live) | Claude pre-mod + admin approval |
| Location types | `location` freetext | `home` / `public` enum |
| Pricing | `price` int (shekels) | `price_per_person` numeric(10,2) |
| Admin UI | `/admin/producers` (implicit) | `/admin/experiences` (dedicated) |
| Why separate | Simple producer calendar | Full trust-and-safety flow |

### Producer recipes (producer-owned, **admin-moderated** — MEH-588/589)

```sql
producer_recipes (
  id uuid PK,
  producer_id FK → producers.id ON DELETE CASCADE (indexed),
  title text NOT NULL, description text,
  ingredients text NOT NULL,         -- Hebrew markdown
  instructions text NOT NULL,        -- Hebrew markdown
  prep_time_min int, cook_time_min int, servings int,
  image_url text,                    -- Cloudinary

  -- Moderation (Claude Haiku pre-check, then human admin)
  moderation_status text NOT NULL DEFAULT 'pending'
    CHECK IN ('pending','approved','rejected','needs_revision'),
  moderation_notes text,             -- Claude verdict reason OR admin feedback
  published bool NOT NULL DEFAULT false,

  created_at, updated_at
  -- Partial index on (published, moderation_status) WHERE published=true
  -- supports the public producer-page read path.
)

-- M2M: a recipe can promote 1..N of the SAME producer's products.
-- Cross-producer linking blocked at router level (FINDER#6 defense from
-- MEH-588 adversarial review).
producer_recipe_products (
  recipe_id  FK → producer_recipes.id  ON DELETE CASCADE,
  product_id FK → products.id          ON DELETE CASCADE,
  PRIMARY KEY (recipe_id, product_id)
  -- Reverse index on product_id for "which recipes mention X".
)
```

### Producer posts (owner-written page updates — MEH-4569)

```sql
producer_posts (
  id uuid PK,
  producer_id FK → producers.id ON DELETE CASCADE,
  body text NOT NULL,                -- 1–300 chars (CHECK), markup stripped
  image_url text,                    -- Cloudinary, her own upload
  expires_at timestamp NOT NULL,     -- naive UTC; created_at + 7, 30 or 90 days
  alert_due_at timestamptz,          -- the 08:00 a held alert waits for; NULL = told at once, or nobody to tell (MEH-4467)
  alert_sent_at timestamptz,        -- when the morning job took a held alert, before its messages; NULL = still waiting, or never held
  alert_told_nobody boolean NOT NULL DEFAULT false, -- true only when it is certain that nobody got its alert; false = somebody did, or not known
  created_at, updated_at
  -- Indexes: (producer_id, expires_at) for the page read and the cap;
  -- expires_at for the retention purge (90 days after expiry).
)
-- favorite_alerts.notify_new_post bool NOT NULL DEFAULT true (7th alert type).
```

### Producer FAQs (questions the business answers itself — MEH-3506)

```sql
producer_faqs (
  id uuid PK,
  producer_id FK → producers.id ON DELETE CASCADE,
  question text NOT NULL,            -- 1–120 chars (CHECK), markup stripped
  answer text NOT NULL,              -- 1–500 chars (CHECK), markup stripped
  created_at, updated_at
  -- Index: producer_id. Cap: MAX_FAQS (10) per business, in the router.
)
```

```sql
-- What the site chat could not answer about one business (MEH-3506). Written
-- by services/unanswered_topics.py, read as `unanswered_topics` on
-- GET/PUT /producers/me (the last 3 months, most asked first). Never the question.
producer_unanswered_topics_monthly (
  producer_id uuid REFERENCES producers ON DELETE CASCADE,
  month date,                                        -- first day of the Israel month
  topic varchar(30),                                 -- a key of TOPICS, a closed list of ten
  asked integer NOT NULL DEFAULT 0,                  -- one visitor address adds at most 1 a day
  created_at, updated_at,
  PRIMARY KEY (producer_id, month, topic)
)

-- The same about the site itself (MEH-4821). Read as `assistant_misses` on
-- GET /admin/analytics (this month and the two before, most asked first).
site_unanswered_topics_monthly (
  month date,                                        -- first day of the Israel month
  topic varchar(30),                                 -- a key of SITE_TOPICS, a closed list
  asked integer NOT NULL DEFAULT 0,                  -- one visitor address adds at most 1 a day
  created_at, updated_at,
  PRIMARY KEY (month, topic)
)
```

### Business push subscriptions (new-order Web Push — MEH-4650)

```sql
business_push_subscriptions (
  id uuid PK,
  producer_id FK → producers.id ON DELETE CASCADE,  -- indexed
  user_id     FK → users.id     ON DELETE CASCADE,  -- indexed; owner or order staff who turned it on
  endpoint text NOT NULL UNIQUE,                    -- the browser's push-service URL
  subscription jsonb NOT NULL,                      -- {endpoint, keys: {p256dh, auth}}
  created_at, updated_at
  -- At most MAX_PUSH_DEVICES (20) per business. A row is deleted when the
  -- push service answers 404/410. Read at send time joined to users /
  -- producer_staff: a revoked staff member's browser hears nothing.
)
```

### Analytics (feature/producer-analytics, April 2026)

```sql
-- One row per GET /producers/{id} hit (minus bot user-agents).
-- Feeds the producer dashboard (profile_views, search_appearances,
-- views_by_day, top_cities) and the admin dashboard top_cities panel.
-- IP is HASHED (SHA-256 with a fixed salt from SECRET_KEY), never
-- stored raw — privacy minimization per חוק הגנת הפרטיות תיקון 13.
-- MEH-4467 (Sapir 30/12/2026): owners, their emails and the admin screens see
-- views and clicks from COUNT_SINCE on (services/count_start.py), because most
-- rows before it came from browsers driven by a program. The rows stay.
producer_page_views (
  id uuid PK,
  producer_id FK producers.id ON DELETE CASCADE (indexed),
  viewer_ip_hash varchar(64) NULL,       -- SHA-256 hex
  city varchar(100) NULL,                -- from authed user.city, else NULL
  referrer varchar(30) NULL,             -- search|map|category|home|favorites|follow|producers-index|similar|nearby|share|home-holiday|home-seasonal|story|region-landing|diet-landing|holiday-landing|NULL (allowlist: services/analytics.py _ALLOWED_REFERRERS; share = MEH-3331; home-holiday to diet-landing = MEH-4211; holiday-landing = MEH-4285)
  created_at timestamp (indexed)
)

-- One row per WhatsApp CTA click on a producer detail page.
-- Distinct from home_product_whatsapp_clicks — producer clicks don't
-- trigger the 24h rating SMS loop, they're just counted.
producer_whatsapp_clicks (
  id uuid PK,
  producer_id FK producers.id ON DELETE CASCADE (indexed),
  clicked_at timestamp (indexed),
  -- MEH-1677: the city a coverage-request click ("לא מגיעים אליך?") asked
  -- about. NULL on every ORDINARY WhatsApp click and on every pre-existing
  -- row, so NULL means "not a coverage click" rather than "we lost it".
  -- Validated softly: a locality outside the canonical list is STORED, not
  -- dropped -- those are the rows worth having. Trim, then cap at 60 to
  -- match the column width.
  city varchar(60) NULL
)

-- MEH-2079: the ANONYMOUS daily roll-up of the two raw tables above — one
-- row per (business, Israel calendar day), kept forever so the raw rows can
-- be purged (chunk C, 90 days) without the owner's dashboard numbers moving.
-- No viewer identifiers of any kind (that is its licence to be unbounded).
-- `producer_contact_clicks` has no column here, so its rows are never deleted:
-- past the same 90 days the purge sets their `ip_hash` and `user_id` to NULL
-- and keeps the row, so the contact total does not move (MEH-3244).
-- Written ONLY by services/analytics_rollup.py (daily 01:30 UTC via the
-- startup.py scheduler, or `scripts/rollup_analytics.py --from/--to`) with
-- INSERT … ON CONFLICT DO NOTHING: a rolled-up day is immutable, never
-- re-rolled (MEH-2283). Read ONLY by the `total` arm of
-- GET /producers/me/analytics: Σ aggregate + deduped raw rows whose Israel
-- day is ABOVE max(day) — the raw side never reads a day the aggregate owns.
-- The `last_7d` / `last_30d` arms stay raw-only.
producer_analytics_daily (
  id uuid PK DEFAULT gen_random_uuid(),   -- MEH-2282: the DB mints it (raw INSERT path)
  producer_id FK producers.id ON DELETE CASCADE (indexed),
  day date (indexed),                     -- Israel calendar day, same grain as the dedupe
  views_unique int NOT NULL DEFAULT 0,    -- unique_views_count() per day, NOT raw rows
  views_search_unique int NOT NULL DEFAULT 0,  -- same, referrer='search' only
  whatsapp_clicks int NOT NULL DEFAULT 0,
  UNIQUE (producer_id, day)               -- uq_producer_analytics_daily_producer_day
)

-- MEH-1676: the owner's switch for the coverage-request CTA (MEH-1675), under
-- the delivery card of the edit page. Off until the owner turns it on (Sapir
-- 31/12/2026, revision c5e8a2f7d1b4); it was on for everyone before that.
-- Exposed on ProducerDetailOut.
producers.coverage_cta_enabled boolean NOT NULL DEFAULT false

-- DAU tracking column on users. Updated by get_current_user() on every
-- authenticated request, throttled to at most 1 write per 5 minutes
-- per user. Feeds /admin/dashboard daily_active_users chart.
users.last_active_at timestamp NULL
```

### Search analytics (MEH-99)

```sql
-- One row per /producers?q= search, and per search left in the box with no results
-- (POST /search/miss). Never read in public: /search/trending was removed (MEH-3257).
-- Table created by _migrate_columns() in main.py; no ORM model.
search_queries (
  id uuid PK DEFAULT gen_random_uuid(),
  query text NOT NULL,
  results_count integer NOT NULL DEFAULT 0,
  city varchar(80),                      -- the town the search was filtered by (MEH-4872); NULL = none
  searched_at timestamp NOT NULL DEFAULT NOW()
)
```

### AI assistant usage (MEH-2109)

```sql
-- How often AI assistants call the MCP servers: one row per Israel day × server ×
-- kind × name. Counts only, no per-request or per-person column. Written by
-- services/agent_usage.py (batched flush), read by the admin analytics card.
agent_usage_daily (
  day date, server varchar(40), kind varchar(10),   -- kind: client|tool|connect|call (connect/call since 12/12)
  name varchar(60),                                  -- family from a fixed list, a registered tool name, or 'family:tool' (call)
  calls integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day, server, kind, name)
)

-- MEH-4610: how often AI assistants showed or opened one business. Counts only.
-- Written by services/agent_usage.py (same batched flush), read by the owner's
-- insights card "עוזרי AI הציגו אתכם" (producer_insights.agent_appearances).
producer_agent_daily (
  producer_id uuid REFERENCES producers ON DELETE CASCADE,
  day date, kind varchar(10),                        -- kind: shown|opened
  family varchar(20),                                -- assistant family from the fixed list
  calls integer NOT NULL DEFAULT 0,
  PRIMARY KEY (producer_id, day, kind, family)
)

-- MEH-4623: how often visitors opened each product and photo of one business.
-- Counts only. Written by services/item_interest.py (POST
-- /producers/{id}/item-click), read by the owner's card "מה מעניין אצלכם".
producer_item_clicks_daily (
  producer_id uuid REFERENCES producers ON DELETE CASCADE,
  day date, kind varchar(8),                         -- kind: product|photo
  item varchar(36),                                  -- product id, or a hash of the photo URL
  clicks integer NOT NULL DEFAULT 0,
  created_at timestamp, updated_at timestamp,
  PRIMARY KEY (producer_id, day, kind, item)
)

-- MEH-4613: which site searches showed one business, and what came after.
-- Written by services/search_terms.py (POST /producers/search-impressions,
-- and the view / contact beacons' `search_term`), read by the owner's
-- insights card "מה חיפשו כשמצאו אתכם" (search_terms_summary).
producer_search_terms_monthly (
  producer_id uuid REFERENCES producers ON DELETE CASCADE,
  month date,                                        -- first day of the Israel month
  term varchar(60),                                  -- lowercased, no digit / @ / slash
  shown integer NOT NULL DEFAULT 0,
  clicked integer NOT NULL DEFAULT 0,
  contacted integer NOT NULL DEFAULT 0,
  PRIMARY KEY (producer_id, month, term)
)

-- AI-visibility test (13/12/2026): Gemini and Claude answers about one business.
-- Written by services/ai_visibility_runner.py, read by the owner's insights card.
ai_visibility_runs (
  id uuid PRIMARY KEY,
  producer_id uuid NOT NULL REFERENCES producers ON DELETE CASCADE,  -- indexed
  status varchar(20) NOT NULL,                       -- running|done|failed
  questions jsonb NOT NULL, results jsonb NOT NULL, summary jsonb,
  gemini_calls integer NOT NULL DEFAULT 0, claude_calls integer NOT NULL DEFAULT 0,
  error varchar(300),
  created_at timestamp NOT NULL, updated_at timestamp NOT NULL, finished_at timestamp
)
```

### Marketing + admin + content

```sql
newsletter_subscribers (id, email unique, created_at, consented_at, consent_version, earlier_consented_at, earlier_consent_version)  -- MEH-4210: consent proof, set on confirm; NULL = not proven, gets no campaign, and neither does a version whose wording did not say "פרסומת" (MEH-4467, services/advertising_mail.py)
holiday_campaigns      (id uuid PK, holiday_key varchar(30), subject varchar(120), body text, cta_path varchar(200), send_at (UTC),
                        status CHECK draft|approved|sending|sent|cancelled, approved_at, approved_by FK→users,
                        sent_at, recipients_count, created_at)  -- MEH-4210; admin-only; written approved, by the calendar or by an admin's change
holiday_hours_reminders (producer_id PK FK→producers CASCADE, season varchar(20), sent_at, opted_out_at,
                        created_at, updated_at)  -- MEH-4568: pre-holiday hours reminder, one row per business; opted_out_at = no more reminders
contact_messages       (id, name, email, message text, created_at, source 'contact'|'wrong_info'|'review_report'|'new_link' nullable,
                        producer_id FK→producers SET NULL nullable, answered_at nullable)  -- MEH-4467: /admin/requests; source NULL = before the screen; a report's row has no name or email
admin_settings         (key text PK, value text)
static_pages           (slug text PK, title, body, updated_at)
retired_slugs          (slug varchar(100) PK, producer_id uuid FK→producers SET NULL nullable,
                        reason 'deleted'|'renamed', retired_at)  -- MEH-2528
saved_items            (id uuid PK, user_id uuid FK→users CASCADE,
                        item_type 'recipe'|'event'|'experience' (CHECK), item_id uuid (no FK),
                        created_at, UNIQUE(user_id,item_type,item_id))  -- MEH-2556
delivery_waitlist      (id uuid PK, producer_id uuid FK→producers CASCADE,
                        city varchar(60), city_key varchar(60), email varchar(200),
                        user_id uuid FK→users SET NULL nullable, created_at, notified_at nullable,
                        wants_to_host bool NOT NULL DEFAULT false,
                        host_confirm_sent_at nullable, host_confirmed_at nullable,  -- MEH-2673
                        buyer_locale varchar(2) nullable,  -- MEH-4467
                        UNIQUE(producer_id,city_key,email), INDEX(producer_id,city_key))  -- MEH-2618
category_requests      (id uuid PK, requested_name varchar(100), examples text nullable,
                        producer_id uuid FK→producers SET NULL nullable (indexed),
                        status varchar(20) default 'pending' (indexed), admin_notes text nullable,
                        created_at, reviewed_at nullable)  -- MEH-141 (a business asks for a missing category at sign-up)
```

> **MEH-2618 — `delivery_waitlist` (30/10/2026):** "תודיעו לי כשתגיעו ל{עיר}". A visitor whose city the business does not deliver to leaves an **email + city** under the delivery checker's negative verdict — no account needed (Oddbox-style waitlist). `city` is her own spelling (used in her email); `city_key` is `app.data.cities.city_key`, the ONE comparison form (MEH-2456). `user_id` is set when she was signed in, and her empty profile `users.city` is filled from the form (never overwritten). `notified_at` is the once-only guard: when `PUT /producers/me` adds a city to `delivery_area_cities`, `services/delivery_waitlist.notify_cities` runs as a BackgroundTask (the same hop as the `delivery_area` favorite alert), mails every un-notified entry whose `city_key` matches, and stamps it; a send that raises leaves the row un-notified so the next add retries. Nothing is sent for a non-live business (`is_business()`, MEH-2513). Unsubscribe = a signed stateless token (`sub` = entry id, scope `delivery_waitlist_unsubscribe`, same pattern as the newsletter's) → `/delivery-waitlist/unsubscribe?token=` → `POST /delivery-waitlist/unsubscribe` deletes the row. Migration `d4e7a1b2c3f5`; **`EXPECTED_TABLES` 43 → 44**. **MEH-2673 (05/11/2026):** `wants_to_host` = she ticked "אשמח לארח נקודת מסירה ב{עיר}" **and clicked the confirmation link** mailed to that address (Sapir 05/11: the waitlist has no email verification, so the box alone must not hand a typed-in stranger's email to a business). Ticking sends `services/delivery_waitlist.send_host_confirmation` as a BackgroundTask (signed token, scope `delivery_waitlist_host_confirm`, distinct from the unsubscribe scope so neither link can do the other's job) → `/delivery-waitlist/host-confirm?token=` → `POST /delivery-waitlist/host-confirm` sets the flag and stamps `host_confirmed_at` (the consent record). The confirmation token expires after 7 days (`exp`, checked in `_decode`; unsubscribe tokens still never expire), and `host_confirm_sent_at` caps the mail at one per ENTRY per 24 h plus `HOST_CONFIRM_ADDRESS_CAP` (3) per ADDRESS per 24 h across every business and city — each link confirms one entry only, so a second business the same day still gets its own mail, while a re-submitted form cannot flood an inbox (serialised per address with `pg_advisory_xact_lock`; index `ix_delivery_waitlist_email_host_sent`). The POST answers `host_confirm: sent | already_sent | limit_reached | confirmed | null` so the form never claims a mail that was not sent (`already_sent` = this entry's link is already in the inbox; `limit_reached` = the address cap, nothing sent for this one); an expired link is **410** and, since the token still names the entry, the endpoint mails a fresh link to the same address under the same cooldown/cap and answers `{detail, resent: bool}` (no dead end, no confirmation); a bad or unsubscribed one is 400. Only ever False → True; an unticked repeat signup never clears it. The owner reads the list as `pickup_hosts` on `GET /producers/me/analytics`. Migration `e5a9c3d17b28` (additive column, `EXPECTED_TABLES` unchanged). The sibling for signed-in users stays `favorite_alerts.notify_delivery_area` (+ `whatsapp_opt_in`); the form points a signed-in visitor there for WhatsApp.

### Rescue bags (pilot, flag-gated — MEH-2644)

```sql
rescue_offers          (id uuid PK, producer_location_id uuid FK→producer_locations CASCADE,
                        date, qty_total, qty_left, price_agorot,
                        value_min_agorot nullable, value_max_agorot nullable,
                        pickup_start, pickup_end, cancel_until,
                        status 'active'|'cancelled' (CHECK), created_at,
                        CHECK qty_total 1..20, CHECK 0<=qty_left<=qty_total,
                        CHECK price_agorot>=0, CHECK pickup_end>pickup_start,
                        qty_donated int NOT NULL DEFAULT 0
                          (CHECK 0<=qty_donated<=qty_total),             -- MEH-2703
                        codes_sent_at timestamptz nullable,              -- MEH-2756
                        product_id uuid nullable FK→products SET NULL,   -- MEH-4421
                        item_name varchar(120) nullable,                 -- MEH-4421
                        item_description varchar(200) nullable,          -- MEH-4421
                        item_image_url text nullable,                    -- MEH-4421
                        reason varchar(20) nullable
                          (CHECK NULL or cancelled_order|leftover|made_extra), -- MEH-4421
                        CHECK product_id IS NULL OR item_name IS NOT NULL,     -- MEH-4421
                        INDEX (producer_location_id, date),             -- MEH-2644
                        INDEX (product_id) WHERE product_id IS NOT NULL) -- MEH-4421
rescue_orders          (id uuid PK, offer_id uuid FK→rescue_offers CASCADE,
                        user_id uuid FK→users CASCADE, qty (CHECK 1..2),
                        pickup_code char(4) (CHECK ^[0-9]{4}$),
                        status 'reserved'|'handed'|'no_show'|'cancelled' (CHECK),
                        handed_at nullable, handed_by uuid FK→users SET NULL nullable,
                        cancelled_at nullable, created_at,
                        UNIQUE(offer_id,pickup_code), INDEX (user_id))   -- MEH-2644
rescue_reviews         (id uuid PK, order_id uuid FK→rescue_orders CASCADE UNIQUE,
                        rating (CHECK 1..5), contents_tags jsonb nullable, contents_text varchar(120) nullable,
                        highlight_tags jsonb nullable, photo_url nullable,
                        comment text nullable, owner_sees boolean not null default false,
                        created_at)              -- MEH-4467: `owner_sees` TRUE = the buyer was told the business sees the rating, without a name; only those are summed for the owner (`GET /producers/me/rescue/ratings` 👤: count, average, per star, ticked contents, and the latest ten `contents_text`). FALSE = an older form, stays with us. MEH-2644; MEH-4242: `comment` written only when no producer_reviews row was written from it (she had one, or guards 1–2b refuse); otherwise it is that row's body; a comment under 10 characters stays here and the review is stars only; MEH-4467: `photo_url` the same way, and a photo that goes public must pass `review_photos.check_photos` (403, nothing written)
rescue_typical_items   (id uuid PK, producer_id uuid FK→producers CASCADE UNIQUE,
                        items jsonb NOT NULL, allergens text[] nullable,
                        created_at, updated_at)            -- MEH-2644, MEH-2752
alembic_lineage        (revision varchar(64) PK, recorded_at timestamptz
                        NOT NULL default now())                       -- MEH-2903
producer_order_settings (producer_id uuid PK FK→producers CASCADE,
                        enabled bool default false, auto_confirm bool default false,
                        auto_confirm_slot_cap int nullable (>=1),
                        auto_confirm_repeats bool default false,      -- MEH-4467
                        cancel_cutoff_hours int default 24 (0..168),
                        shabbat_observant bool default false,
                        min_order_agorot int nullable, alcohol_licensed bool default false,
                        business_id_number varchar(9) nullable (9 digits),  -- MEH-3216
                        seller_address varchar(160) nullable,         -- MEH-4467
                        created_at, updated_at)                       -- MEH-3218
product_orders         (id uuid PK, producer_id uuid FK→producers CASCADE,
                        user_id uuid FK→users SET NULL nullable,
                        customer_name, customer_phone, fulfilment pickup|delivery|shipping (MEH-4293),
                        delivery_address, slot_start, slot_end, note,
                        estimated_total_agorot int, final_total_agorot int nullable,
                        delivery_fee_agorot int default 0, status, payment_status,
                        pickup_code char(4) nullable, age_declared bool,
                        expires_at, confirmed_at, handed_at, closed_at,
                        status_token_hash char(64) nullable, idempotency_key varchar(64) nullable,
                        delivery_city varchar(100) nullable,
                        late_from_start nullable,                     -- MEH-4035: the first agreed hour, once the business said it runs late; the new hour is in handover_start/end
                        tracking_number varchar(60) nullable,         -- MEH-4467: a parcel's, as the carrier wrote it
                        asked_slot_start, asked_slot_end, asked_address varchar(300),
                        change_asked_at, change_answer varchar(10) nullable accepted|declined, change_asks smallint default 0,
                                                                      -- MEH-4467: the buyer's request to move a confirmed order; NULL change_asked_at = none waits
                        proposed_slot_start, proposed_slot_end, proposed_total_agorot,
                        proposal_note,                                -- MEH-3263
                        owner_note varchar(500) nullable,             -- MEH-4038: business view only
                        channel varchar(10) nullable qr|wa|ig|fb,     -- MEH-4575: the buyer's way in
                        created_at, updated_at)                       -- MEH-3218
product_order_items    (id uuid PK, order_id uuid FK→product_orders CASCADE,
                        product_id uuid FK→products SET NULL nullable,
                        name, unit_price_agorot int, price_is_estimate bool,
                        price_unit unit|kg|100g|bottle|box|pack|jar|liter|tray|pan|loaf|person, qty int (1..99),
                        contains_alcohol bool,                        -- MEH-3218
                        variant_id uuid FK→product_variants SET NULL nullable,
                        variant_name varchar(40) nullable,            -- MEH-3617: copied at order time
                        note varchar(140) nullable,                   -- MEH-4073: the buyer's note on this dish
                        unit_materials_agorot int nullable,           -- MEH-3962: the product's cost copied at order time,
                        unit_labour_agorot int nullable)              --   CHECK 0..1,000,000; null on a size line; feeds BusinessOrderOut.margin. Migration fd1da04f4c60
catalog_connections    (id uuid PK, producer_id uuid FK→producers CASCADE,
                        kind varchar(20) CHECK sheet|csv|mypips|shopify|woocommerce, source_url text, source_key varchar(300),
                        status varchar(20) CHECK active|paused|error|revoked default 'active', is_primary bool default false,
                        consent_at timestamptz NOT NULL, consented_by uuid FK→users SET NULL nullable,
                        last_run_at, last_ok_at timestamptz nullable, failure_count int default 0, last_error text nullable,
                        created_at, updated_at; UNIQUE (producer_id, kind, source_key),
                        UNIQUE (producer_id) WHERE is_primary AND status <> 'revoked')  -- MEH-4422, ADR-044 §7; no writer yet
catalog_sync_runs      (id uuid PK, connection_id uuid FK→catalog_connections CASCADE, started_at, finished_at nullable,
                        outcome varchar(20) NULL|ok|aborted|error, items_seen/created/updated/skipped int,
                        truncated bool, snapshot_hash varchar(64), error text;
                        INDEX (connection_id, started_at), UNIQUE (connection_id) WHERE finished_at IS NULL)  -- MEH-4422
                        products gains connection_id FK SET NULL, external_id varchar(200), source_hash varchar(64), publish_hold varchar(80) NULL|unit|price|text:<sha256>|reading:<seconds>:<sha256>,
                        owner_edited_fields text[], source_seen_at; UNIQUE (connection_id, external_id) WHERE both set.
                        product_variants gains external_id varchar(200); UNIQUE (product_id, external_id) WHERE set.
social_posts           (id uuid PK, producer_id uuid FK→producers SET NULL nullable (a published post stays findable),
                        status varchar(20) CHECK queued|published|cancelled|failed|skipped default 'queued',
                        scheduled_for timestamptz, image_url varchar(500), caption text, consent_at timestamptz (copy of the consent), collaborator varchar(100) nullable,
                        published_via varchar(20) CHECK metricool|meta nullable, external_post_id, post_url, published_at, error nullable,
                        story_image_url varchar(500) nullable, story_published_at timestamptz nullable (MEH-4467: the Instagram story that goes up after the post and tags `collaborator`; no image = no story),
                        created_at, updated_at; published ⇔ published_at set ⇔ published_via set; failed ⇒ error;
                        UNIQUE (producer_id) WHERE queued, UNIQUE (Israel date of scheduled_for) WHERE queued|published)  -- MEH-3325; written by services/social_post_queue.py and the admin outcome route (MEH-3327)
                        producers gains social_consent_at timestamptz + social_consent_source varchar(20) (MEH-3326: written at register and claim when `social_consent` is true in the body, and by the two routes above; ProducerAdminOut carries both)
                        CHECK register|claim|dashboard|whatsapp_admin, set and cleared together (MEH-3325)
product_tags           (id uuid PK, product_id uuid FK→products CASCADE,
                        code text (app/diet_tags.py DIET_TAGS; no CHECK — a new tag is code, not a migration),
                        source text CHECK owner|team|suggested|unknown,
                        confirmed_by uuid FK→users SET NULL nullable, confirmed_at timestamptz nullable,
                        created_at timestamptz default now();
                        UNIQUE (product_id, code), INDEX (code), INDEX (confirmed_by))  -- MEH-4237 §6 part A:
                        written by the owner's POST/PUT /producers/me/products next to products.is_*
                        (services/product_tags.py), backfilled as 'unknown'; nothing reads it yet
                        'owner' = any account with role producer on that business (a team member counts too);
                        a tick she did not change in this save that has no row is written 'unknown'
product_variants       (id uuid PK, product_id uuid FK→products CASCADE,
                        name varchar(40), price_agorot int nullable (NULL = the product's price; CHECK 0..),
                        cost_agorot int nullable (what one costs the business, owner-only; CHECK 0..1,000,000),
                        in_stock bool default true, position int default 0,
                        daily_limit smallint nullable (NULL = no limit; CHECK 1..999, daily stock 27/11);
                        INDEX (product_id))                           -- MEH-3617
product_order_repeats  (id uuid PK, producer_id uuid FK→producers CASCADE,
                        user_id uuid FK→users SET NULL nullable, customer_name, customer_phone,
                        fulfilment pickup|delivery (a parcel never repeats, MEH-4293), delivery_city, delivery_address, note,
                        items jsonb [{product_id, variant_id, qty}], last_slot_start,
                        skipped_in_row smallint default 0, state active|stopped,
                        stopped_by customer|business|system nullable, stopped_at, created_at;
                        INDEX (producer_id, state), INDEX (customer_phone)) -- MEH-3933
producer_customer_notes (id uuid PK, producer_id uuid FK→producers CASCADE,
                        phone varchar(20) (= product_orders.customer_phone), note varchar(500),
                        updated_at; UNIQUE (producer_id, phone))      -- MEH-4038
product_order_events   (id uuid PK, order_id uuid FK→product_orders CASCADE,
                        from_status nullable, to_status, actor customer|business|admin|system,
                        actor_user_id uuid FK→users SET NULL nullable, note,
                        created_at)                                   -- MEH-3218
product_order_phone_codes (id uuid PK, phone varchar(20), code_hash char(64),
                        expires_at, attempts int default 0, used_at nullable,
                        created_at)                                   -- MEH-3263
product_order_notifications (id uuid PK, order_id FK→product_orders CASCADE,
                        kind, channel, outcome default 'pending', send_after,
                        attempts int default 0, last_error varchar(20),
                        sent_at, created_at;
                        UNIQUE (order_id, kind, channel))             -- MEH-3296
producer_order_destinations (id uuid PK, producer_id FK→producers CASCADE,
                        channel whatsapp|email, address, label nullable,
                        step 1|2, pickup_location_id FK→producer_locations
                        CASCADE nullable, staff_id FK→producer_staff CASCADE
                        nullable, verified_at, verify_hash, verify_expires_at,
                        failures smallint default 0, paused_at, pause_reason
                        failures|opted_out, removed_at, created_at,
                        orders_scope all|point|deliveries (MEH-4467);
                        UNIQUE (producer_id, channel, address)
                        WHERE removed_at IS NULL)                     -- MEH-4424
product_order_destination_deliveries (id uuid PK, order_id FK→product_orders
                        CASCADE, destination_id FK→producer_order_destinations
                        CASCADE, kind new_order|buyer_cancelled|change_accepted|
                        expired|change_unanswered|change_asked, outcome
                        default 'pending', send_after, attempts int,
                        last_error varchar(20), sent_at, created_at;
                        UNIQUE (order_id, kind, destination_id))      -- MEH-4424
saved_carts (id uuid PK, user_id FK→users CASCADE, producer_id FK→producers
                        CASCADE, picks jsonb, created_at, updated_at,
                        reminded_at nullable; UNIQUE (user_id, producer_id))
                                                                      -- Refs MEH-4069
cart_reminder_consents (user_id uuid PK FK→users CASCADE, consent_version
                        varchar(40), created_at, updated_at,
                        last_reminded_at nullable, withdrawn_at nullable) -- Refs MEH-4069
cart_reminder_past_consents (id uuid PK, user_id FK→users CASCADE, consent_version
                        varchar(40), given_at, ended_at)          -- MEH-4467
newsletter_past_consents (id uuid PK, email indexed, consent_version varchar(40),
                        given_at, ended_at indexed)               -- MEH-4467: written on unsubscribe, 7 years
email_outbox (id uuid PK, kind varchar(40), to_email, subject text, body, html,
                        reply_to, about varchar(60) (all nullable: cleared when finished),
                        outcome default 'pending', send_after, attempts int
                        default 0, last_error varchar(20), sent_at,
                        created_at)                                   -- MEH-3535
email_events (id uuid PK, svix_id varchar(64) UNIQUE, event_type varchar(40),
                        kind varchar(40), user_id FK→users SET NULL,
                        recipient_domain varchar(255), resend_email_id,
                        detail varchar(80), created_at)               -- MEH-3839
email_log (id uuid PK, kind varchar(40), outcome sent|redirected|failed (CHECK),
                        user_id FK→users SET NULL, producer_id uuid (no FK),
                        recipient_hash varchar(64)
                        (keyed HMAC, never the address), recipient_domain,
                        resend_email_id, error varchar(80), resent_at,
                        created_at, updated_at)                       -- MEH-3404
share_links (id uuid PK, code_hash varchar(64) UNIQUE (sha256 of the code,
                        never the code), scope draft_preview|producer_claim
                        (CHECK), producer_id FK→producers CASCADE, expires_at,
                        created_at, created_by FK→users SET NULL)    -- MEH-3896
oauth_grants (id uuid PK, user_id FK→users CASCADE, audience varchar(10)
                        owner|customer default 'owner' (CHECK, MEH-2109),
                        producer_id FK→producers CASCADE, NULL exactly when
                        audience='customer' (CHECK), client_id varchar(1024), client_name, scope,
                        token_version int, created_at, last_used_at,
                        code_hash/access_token_hash/refresh_token_hash
                        varchar(64) UNIQUE (sha256 only), code_expires_at,
                        code_used_at, code_challenge, redirect_uri,
                        access_expires_at, refresh_expires_at,
                        previous_refresh_hash (index), refreshed_at;
                        index (user_id, audience))
                        -- owner MCP, one AI app an owner connected (refs MEH-2109)
producer_staff (id uuid PK, producer_id FK→producers CASCADE,
                        user_id FK→users CASCADE nullable (set on accept),
                        invited_email varchar(255), role 'orders',
                        token_hash varchar(64) nullable (sha256; NULL once used),
                        expires_at, invited_by FK→users SET NULL,
                        status pending|active|revoked, created_at,
                        accepted_at, revoked_at,
                        orders_scope all|point|deliveries default all,
                        pickup_location_id FK→producer_locations SET NULL
                        nullable (MEH-4467);
                        UNIQUE (user_id) WHERE status='active')     -- MEH-3526
ended_sessions (id uuid PK (the `sid` its tokens carry), expires_at (index),
                        created_at, updated_at)                     -- MEH-4467
```

> **MEH-3911 — English category slugs (26/11/2026):** revision `b3d5f7a9c1e2` on `a9c3e5f7b1d2`, data only: renames the slugs of the three admin-created categories by their old slug (`kph`→`coffee`, `byshvl-lpy-hzmnh`→`cooked-to-order`, `avgvt-vkynvchym`→`cakes-desserts`; reversible, fail-loud if a target is taken). `POST /admin/categories` takes an optional `slug` (`^[a-z0-9]+(-[a-z0-9]+)*$`, max 50; a taken one is 400); the admin screen requires it, so a new category no longer falls back to a letter-by-letter transliteration. `/admin/pages/{slug}` accepts English slugs only (422 otherwise).

> **MEH-3896 — short preview and claim links (26/11/2026):** revision `d2f4b6a8c0e1` on `c6e8a0b2d4f5` (MEH-3526), additive: table `share_links` (**`EXPECTED_TABLES` +1**, 69 → 70). The two admin "create link" routes now return `{frontend_url}/v/<code>` (preview) and `{frontend_url}/c/<code>` (claim), where `<code>` is 12 random base62 characters (~71 bits, `secrets.choice`). Only the SHA-256 of the code is stored. `services/share_links.py` mints and resolves it; every read route accepts the code OR the old JWT (`link_producer_id`), so links sent before this keep working until their own `exp`. Rows go with the draft (CASCADE) and are deleted 90 days after `expires_at` by the retention purge (the "send me a new link" request reads a lapsed claim code for 90 days, like a lapsed JWT).

> **MEH-3839 — what Resend reports back (24/11/2026):** revision `e1a3c5b7d9f2` on `b7d9f1a3c5e8` (MEH-3703), additive: table `email_events` (**`EXPECTED_TABLES` +1**). One row per delivery event Resend reports for an email we sent: `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.suppressed`, `email.failed`, `email.clicked` (`EMAIL_EVENT_TYPES`; `email.sent`, `email.opened` and the rest are acknowledged and dropped — opens are inflated by Apple Mail). Written only by `POST /webhook/resend`. `kind` is the tag `send_email(kind=…)` put on the email (`order_new_order`, `weekly_summary`, `onboarding_2`, …; `other` when untagged or invalid). No address and no text from the receiving server: the recipient's domain, and the user id when the address belongs to an account; `detail` is the bounce `type/subType` or the suppression type. Retried deliveries are one row (`svix_id` unique). Deleted 30 days after `created_at` (`services/retention_purge.py`). We keep no suppression list of our own: Resend skips a hard-bounced or complained address itself and reports `email.suppressed`.

> **MEH-3535 — the durable email queue (20/11/2026):** revision `c5e7a9b1d3f6` on `b4e6a8c0d2f3`, additive: table `email_outbox` (**`EXPECTED_TABLES` +1**). An email the site owes, queued by `services/email_outbox.py::enqueue_email` and sent by `dispatch_due` (same rules as the order outbox below: `SKIP LOCKED`, one commit per row, at least once). A Resend `failed` is retried after 2 min doubling, up to 5 tries, then `failed`, and ends that batch (an outage costs one 10 s timeout per tick); an unexpected error on a row (a DB blip at the commit, a bug) is retried the same way, never final at once; `unconfigured` (no Resend key in that process) leaves the row untouched and stops the batch, so a dispatcher with the key takes it; any other non-`sent` answer is a final `skipped` with the code in `last_error`; a row more than 2 days old is `skipped` / `stale`. A finished row keeps only `kind`, `outcome` and the times: address, subject, body, html, reply-to and `about` are set to NULL. Rows are deleted 30 days after `created_at` (`services/retention_purge.py`), and a restored copy deletes them all (`scripts/anonymize_restored_db.sql`). A **pending** row does hold the address and the words (for an owner's "הרשמה חדשה", the registrant's name, phone and email) until it is finished: minutes normally; if no dispatcher runs at all nothing marks it stale, and it holds them until the 30-day purge. An email caused by a test business or user is never queued (MEH-2952). **Who queues today:** the admin decisions on a business (`producer_approved`, `producer_rejected`, `producer_changes_requested`, `routers/admin_decisions.py`, in the decision's own commit — the approval's through `_persist_approval(before_commit=…)`, re-queued on its slug-collision retry) and an event or workshop sign-up (`visitor_confirmation`, `waitlist_confirmation`, `owner_new_registration`, `routers/registrations.py`, in the sign-up's own transaction; a composer or queue error is reported and the sign-up kept). **Who dispatches:** the web scheduler every minute while `OUTBOX_EXTERNAL_WORKER` is false (default); the worker service `python -u -m app.worker` every 30 s once it is true. No route.
>
> **MEH-4467 — an email that waited is checked again before it leaves (29/12/2026):** revision `d8f1a4c6e2b9`, additive: `email_outbox.about` (varchar(60), nullable), what the email speaks of as `<what>:<id>` (`registration`, `rescue_order`, `group_buy`, `group_buy_commit`, `delivery_waitlist`, `producer`; `booking_still_true.cause_ref`). Before every try `services/email_still_true.py::still_true` asks the check of the row's kind (`CHECKS`) if the email is still true: she cancelled, the date moved, the place was taken, the group fell below its goal, the admin decided otherwise about the page (`joining_still_true.py`). If not, the row ends `skipped` / `not_relevant`. A row with no `about` goes out as before, a check that breaks is asked once more two minutes later and then lets the email out (`URGENT` kinds at once), and a deleted cause drops it. A new kind needs a check or a reason (`tests/test_email_still_true.py`).
>
> **MEH-4148 (02/12/2026):** no schema change. The admin's morning digest reuses `email_outbox`: one row per line, `kind="admin_digest"`, `subject` = the section (`approve` / `check` / `auto`, the last added by MEH-4188 for content the AI published on its own), `body` = the line, `send_after` = 9999-12-31 so the dispatcher never takes it (`_claim` also skips the kind). `services/admin_digest.py::send_morning_digest` sends them as one email at 08:00 Israel and closes and clears them only when it was sent.

> **MEH-3218 — on-site ordering, stage 1 (14/11/2026):** the tables behind "בקשת הזמנה" (parent MEH-3216), all dormant until `PRODUCT_ORDERS_ENABLED` (default off). A buyer picks products, pickup or delivery and a time; the business confirms. **No payment anywhere:** the buyer pays the business directly, so `payment_status` has the single value `direct_to_business` and the CHECK refuses anything else (ADR-042 §5). The column exists so on-site payment can be added later as a CHECK widening. Money is integer agorot; `estimated_total_agorot` is what the buyer saw, `final_total_agorot` is set at confirmation (weighed goods), `delivery_fee_agorot` is separate. An order line **copies** the product's name and price, and `product_id` is SET NULL, so renaming or deleting a product does not rewrite past orders. `status` is one of pending · confirmed · change_proposed · ready · handed · declined · cancelled · expired · no_show, and the **only writer** is `services/product_order_state.py::apply_transition`, which also appends the `product_order_events` row (from, to, who). Ordering is **opt-in per business**: no `producer_order_settings` row, or `enabled=false`, means off. `alcohol_licensed` is admin-only. Also adds four columns to `products`, each NOT NULL with a server default (no backfill): `price_unit` ('unit' · 'kg' · '100g'), `is_orderable` (true), `in_stock` (true), `contains_alcohol` (false). **No new price column:** `price_min == price_max` is the exact price. Vocabularies live once in `app/models/product_orders.py`; `tests/test_meh3218_product_orders.py` reds if the revision's CHECK literals drift. Migration `d5a7c3e9f1b4`; **`EXPECTED_TABLES` +4**. Routes (all 404 while the flag is off): `GET /producers/me/order-settings` 👤 (the defaults, ordering off, when never saved) · `PUT /producers/me/order-settings` 👤 (saves the whole form; auto-confirm needs a per-slot cap; never touches `alcohol_licensed`) · `PUT /admin/producers/{producer_id}/order-settings/alcohol` 🛡️ · `GET /admin/producers/{producer_id}/order-settings` 🛡️ (MEH-3524: what the admin edit page's alcohol switch reads; the defaults when never saved, no row created). Stage 1 itself has no route that creates or changes an order; those arrive in stage 2b (MEH-3263, below).
>
> **MEH-3216 — "מספר עוסק" (19/11/2026):** `producer_order_settings.business_id_number` (varchar 9, nullable; CHECK `producer_order_settings_business_id_check`: NULL or exactly 9 digits; migration `e3b9d1f7a2c4`, additive). The consumer-protection rules on distance selling require the seller's identity, including its ID number or company number (§14ג), to be shown to the buyer before the order, so the number appears on the order form. `PUT /producers/me/order-settings` takes `business_id_number` as a required field (null allowed): spaces and dashes are stripped, an 8-digit number is padded with a leading 0, anything else → 422 "המספר צריך להיות 9 ספרות.". Since 31/12/2026 a new number must also pass its check digit (the same sum for an ID, a business and a company number), else 422 "המספר לא תקין. כדאי לבדוק אם נפלה טעות בהקלדה."; a number already saved is not checked again (`refuse_mistyped_business_id`, `services/product_order_guards.py`), so her other settings still save. Saving with `enabled=true` and no number → 422 "כדי לקבל הזמנות באתר צריך למלא מספר עוסק או תעודת זהות.". `takes_orders()` also requires the number, so a business that switched ordering on before this change stops offering orders until it fills it in (no business takes orders in production yet: the flag is off). A buyer reads it from `GET /producers/{producer_id}/seller`, on opening "פרטי המוכר" (MEH-4467, 28/12/2026).
>
> **MEH-4022 — admin switches site orders on for a business (29/11/2026):** `GET /admin/producers/{producer_id}/orders-on-behalf` 🛡️ (the switch, whether a business number is saved, the week, priced / unpriced / open product counts; no row created) · `PUT /admin/producers/{producer_id}/orders-on-behalf` 🛡️ (body `enabled`, `owner_consent: true` required, optional `week` = the owner's `OrderWindowsIn` replacing the whole week, `open_priced_products` = set `is_orderable` on every priced non-draft product). Optional `business_id_number` (14/12): the number the owner gave, same check as the owner's settings (9 digits, an 8-digit one gets its leading zero); written only when none is saved, never over a saved one. One commit; `enabled=true` with neither a saved nor a sent `business_id_number` is 409 (`code: "orders_on_behalf_needs_business_id"`, MEH-1943) and writes nothing. No consent column: the consent, the switch and the opened count are on the admin audit row (as MEH-3873). `backend/app/routers/admin_order_on_behalf.py`; both 404 while `PRODUCT_ORDERS_ENABLED` is off.

> **MEH-3618 — a product made only on some days (21/11/2026):** `products.available_weekdays` (above), expand-only migration `d6a8b0c2e4f5`, no new table. Bits Sunday = 1 … Saturday = 64, the same Sunday-first week as `producer_order_windows.weekday`; NULL = every day, which every existing row is. Written through the product routes (`POST` / `PUT /producers/me/products/{id}` 👤 owner, `POST /admin/producers/{id}/products` 🛡️ on an ownerless draft or, MEH-4286, an ownerless approved or inactive page) as a field of `ProductCreate` / `ProductUpdate`: 0 or anything outside 1..127 → 422, 127 is stored as NULL (one spelling of "every day"), omitted on a PUT = unchanged, null = every day again. Every product read carries it (`ProductOut`), and so does each product of `GET /producers/{id}/order-menu`. `POST /product-orders` answers **409** "'{product}' לא זמין ביום שנבחר…" when the slot's day **on the Israel clock** (`services/product_weekdays.py::slot_weekday`, Asia/Jerusalem) is outside a line's mask; the quote has no slot and does not check it. A business proposing a new time (`ProposeChangeIn`) is not checked: that is her own call. The page and the order sheet apply the same rule (`frontend/lib/product-weekdays.js`). The assistant chat gets `made_only_on_days` for a limited product.

> **Daily stock (Fischgrund bakery, 27/11/2026):** `products.daily_limit` and `product_variants.daily_limit` (above), migration `c6e2a4f8b1d9`, expand-only. A product's limit counts all its variants together; a variant's limit counts that variant alone; both apply. Units are counted per Israel day of `slot_start`, over orders in `pending`, `change_proposed`, `confirmed`, `ready` and `handed`; a declined, cancelled, expired or no-show order gives its units back (`app/services/product_daily_stock.py`). `POST /product-orders` refuses past the limit with 409 + Hebrew (`refuse_over_limit`, under the business row lock that already serialises the per-slot cap). `PUT /producers/me/products/{id}/ordering` takes `daily_limit` (1..999 or null) and `variant_limits` (`[{id, daily_limit}]`, max 10; a variant of another product → 404). `GET /producers/{id}/order-menu` carries `stock`: one row `{day, product_id, variant_id, left}` per offered day for every limited product and variant. New `GET /producers/me/orders/prep` (owner or orders staff, `require_order_access`, 120/minute, 404 while `PRODUCT_ORDERS_ENABLED` is off): "מה להכין" — for each pickup day from today for 7 days that has a booked order, each product and variant with `confirmed`, `waiting` (pending + change_proposed) and its limit. The new-order email to the business adds one line when the order filled a product's day.

> **MEH-4462 (08/12/2026):** each day of `GET /producers/me/orders/prep` also carries `group_buys` (`{id, title, product_name, unit, units, funded}` — the business's open or funded group buys whose `pickup_starts_at` falls on that Israel day; `units` is the sum of `group_buy_commits.quantity`) and `bags` (`{id, item_name, qty_total, reserved, pickup_start, pickup_end}` — its active `rescue_offers` of that date; `reserved = qty_total - qty_left`). A day with only these is listed. Counts only, never a buyer or a pickup code (staff read it; MEH-1651). Service: `app/services/prep_other_tools.py`. No schema change.
>
> **MEH-4821 (01/01/2027), "הוכן":** every line, group buy and bag of that answer also carries `key` (64 hex characters, the row's identity for this reader) and `done` (how many were ready when it was marked, 0 = not marked). 👤 `PUT /producers/me/orders/prep/done` `{day, key, qty}` (owner or order staff, 240 a minute) saves the mark and 0 takes it off → 204; 404 for a day outside the week. Table `prep_done_marks` (`producer_id`, `day`, `line_key`, `qty`, `created_at`, `updated_at`; unique per business, day and key), migration `d4b8e2a6c9f1`, expand-only; marks of past days are deleted at the business's next mark.

> **MEH-4518 — order search (09/12/2026):** `GET /producers/me/product-orders?q=` (2–60 characters; read-only, no schema change). A `q` of digits (with spaces, `-`, `+`, brackets) of at least 3 digits matches the stored phone anywhere (a leading `0`, or `9720` from "+972 0…", becomes `972`, so `054…`, `+972 54…`, `+972 054…` and the number's tail all match); a `q` that is blank once trimmed finds nothing; anything else matches part of `customer_name`, case-insensitive, `%` and `_` as plain text (`services/product_order_search.py`). It runs after `visible_orders`, so staff keep their window, and combines with `?status=` and `?payment=`. With `q` the list is newest slot first.

> **MEH-4200 — the business adds an order it took by phone or WhatsApp (03/12/2026):** `product_orders.source` (varchar 10, NOT NULL, default `'site'`, CHECK `site`/`owner`), migration `a4c2e8f1b6d3`, expand-only. `POST /producers/me/product-orders/manual` (the business or its order staff, 60/hour, `no-store`, behind `PRODUCT_ORDERS_ENABLED`) takes the buyer's `OrderCreateIn`; `producer_id` must be the caller's own business (else 404). It runs `create_order` with `owner`: no own-business refusal, no phone code, no phone standing, no minimum order; `code` and `repeat_weekly` are ignored. The slot, the place, the products, the product days, lead days, daily stock, alcohol and the business's open-order limit are checked as for any order. The order is written with `source = 'owner'`, `user_id` NULL, the birth and the confirmation logged with actor `business`, `final_total_agorot` = the estimate, and a pickup code → `OwnerOrderCreatedOut` (the business view + `status_token`, shown once, so the business can send the buyer her order page). `POST /producers/me/product-orders/manual/quote` prices it the same way, without the minimum. **An owner order owes no message** (`product_order_outbox.on_status`): no "new order" to the business and nothing to the buyer, at any move — except the business's email when the buyer cancels through the link. `BusinessOrderOut.source` carries `site` / `owner`. **MEH-4467 (27/12/2026):** at a business that works by days the body carries `handover_from` (Israel clock), because the order is born confirmed: the rule and the refusals of `confirm` (`services/product_order_handover.py`; without it 422 `order_handover_needed`). Ignored where the slot is the hour, and for a parcel.

> **MEH-4518 — the orders board in one read (09/12/2026):** `GET /producers/me/product-orders/board` (the business or its staff, 60/min, `Cache-Control: no-store`, behind `PRODUCT_ORDERS_ENABLED`) → `BusinessOrdersOut`: every open order (`pending`, `change_proposed`, `confirmed`, `ready`; soonest first, up to 500 each), the latest 50 of each closed status, and every order still owed (`only_unpaid`), each order once; `total` is how many came. Staff see the same 7-day window as the list (`visible_orders`). It replaces the tab's ~15 reads of `GET /producers/me/product-orders` (one per status, two per closed status, the owed pages), which a few reloads in a minute pushed past that route's 120/minute. Read-only; no schema change. Test: `tests/test_meh4518_order_board.py`.

> **MEH-4033 — "היסטוריית ההזמנה" (29/11/2026):** `GET /producers/me/product-orders/{order_id}/history` (the business or its staff, 120/min, `Cache-Control: no-store`; another business's order, or one outside a staff member's window → 404) → `{events:[{to_status, actor, actor_name, at}]}` read from `product_order_events`, oldest first, at most 50 (`services/product_order_history.py`). `actor_name` is the first name of the account, and only when `actor` is `business` (the owner or a staff member); a buyer, an admin and the system carry none. Read-only; no schema change.

> **MEH-4012 — day orders ("יום שלם, השעה בתיאום") and the business's own horizon (03/12/2026):** migration `d5a8c1e4f7b2`, expand-only. `producer_order_settings` gains `time_mode` (`slots` · `day`, default `slots`) and `horizon_days` (14..60, default 14); `product_orders` gains `time_coordinated` (bool, default false) and `handover_start` / `handover_end` (nullable, both or neither). `PUT /producers/me/order-settings` takes both new fields as optional (omitted = keep, so an older form never resets them); `GET` returns them, and `GET /producers/{id}/order-menu` carries `time_mode`. In `day` mode (`app/services/product_order_slots.py`) each window of a weekday gives one slot spanning it; a business with no windows hands over by pickup on any day, 08:00–20:00 Israel (`windows_for`), spread over her pickup points; for a `shabbat_observant` business a day is out only when the day itself is Shabbat or a festival (`is_rest_day`), so Friday stays; the lead time goes by the span's start. Slots are offered for `horizon_days`, or a week past the longest `lead_days`, at most 60. A day order is written with `time_coordinated=true` and is never confirmed automatically. `POST /producers/me/product-orders/{id}/confirm` takes `handover_from` / `handover_to` (`HH:MM`, Israel clock, on the order's day; `to` defaults to an hour after): required for a pending day order (422 `order_handover_needed`), refused when past (`order_handover_passed`), ending before it starts (`order_handover_order`), on Shabbat/festival for an observant business (`order_handover_rest`) or 23:00–07:00 with alcohol (`order_handover_night`); `app/services/product_order_handover.py`. The hour is stored in `handover_start/end`; `slot_start/end` keep the day's span, so the per-slot cap, daily stock and repeats still match on them. Order shapes (`_OrderOut`) carry `time_coordinated`, `handover_start`, `handover_end`. Messages (`product_order_outbox.py`) use the agreed hour; before it, emails say "השעה בתיאום" and the WhatsApp templates (fixed hour fields) carry the day as "{day} (השעה בתיאום)" with the span's hours. The "מחר" reminder is timed from the agreed hour. After review: `POST …/propose-change` takes the same `handover_from` / `handover_to`, required for a day order (the buyer's yes confirms it, so the proposal carries the hour, on the proposed day); a day order can be confirmed until its span ends, not starts (`answer_by`, also its `expires_at` cap); the buyer's cancel cutoff and `no_show` run from the agreed hour. Two windows of one weekday at the same place give one day; a day-mode business with no pickup window still offers pickup on any day; a day slot takes alcohol (the agreed hour is checked). Known limits: the lead time goes by the span start, so with a 0-hour lead today closes once the span has begun; switching between hours and days skips weekly repeats until the buyer orders again (as a change of slot length already does).

> **MEH-3932 — how many days ahead a product must be ordered (Fischgrund bakery, 27/11/2026):** `products.lead_days` (above), migration `e3b7d1f5a9c2`, expand-only. The pickup's day **on the Israel clock** must be at least today + `lead_days` (`app/services/product_lead_days.py::days_ahead`); `POST /product-orders` answers **409** "את '{product}' צריך להזמין לפחות {N ימים} מראש. צריך לבחור מועד מאוחר יותר או להסיר מההזמנה" otherwise, naming the first such line. It adds to the business-wide `lead_time_hours`, which still drops slots for every product. `PUT /producers/me/products/{id}/ordering` takes `lead_days` (1..30 or null since MEH-4012, 1..7 before; omitted = keep; slots are offered for 14 days, or a week past the longest `lead_days` on the menu, at most 60: `app/services/product_order_slots.py::horizon_days`, migration `f4b8d2a6c1e9`), `GET /producers/me/products/ordering` and each product of `GET /producers/{id}/order-menu` carry it, and the order sheet offers only slots that far off (`frontend/lib/product-weekdays.js::takesSlot`). A time the business proposes herself (`ProposeChangeIn`) is not checked. The assistant chat gets `order_days_ahead`.

> **A product sold only between two dates (26/12/2026):** `products.available_from` / `available_until` (above), migration `a9d3f7b1e5c2`, expand-only. Written as fields of `ProductCreate` / `ProductUpdate` (omitted on a PUT = unchanged, null clears that end; a last day before the first → 422, checked against the stored row, code `product_season_order`). One season at a time, never yearly: a holiday item moves with the Hebrew calendar. `POST /product-orders` answers **409** "'{product}' נמכר רק …" when the pickup's Israel day is outside (`app/services/product_weekdays.py`); the quote has no day and does not check it. A product whose last day has passed is out of every public read (`Product.on_public_page()`: `Producer.products`, the order menu, search, spelling, filters), on the database's clock in Israel time; the owner's own list keeps it. Before the first day it is shown with its dates. An order that holds a product with a last day cannot start a weekly repeat (409). The page and the order sheet apply the same rule (`frontend/lib/product-weekdays.js`, shared cases in `tests/fixtures/product_season_cases.json`). AI tools: `sold_from` / `sold_until` in `get_business`, `get_order_menu` and `list_my_products`, written by `update_product` / `create_product`; the site chat gets `sold_from_date` / `sold_until_date`.
>
> **How many units of a product one order may take (27/12/2026):** `products.min_order_qty` / `order_qty_step` (above), migration `c4e8b2d6f0a3`, expand-only. Written by `PUT /producers/me/products/{id}/ordering` (the orders tab) and by `ProductCreate` / `ProductUpdate`; omitted = unchanged, null = no rule. 422 `product_min_not_in_steps` when the minimum is not a whole number of steps, `product_min_above_daily` when it is above `daily_limit`. `POST /product-orders` answers **409** `order_below_product_min` / `order_off_product_step`, counted over all of the order's lines of the product (`app/services/product_daily_stock.py`). Not checked: an order the business writes itself, a running weekly repeat, moving an order, and the quote. The order menu, `GET /producers/{id}` and `GET /search/products` carry both; the page's rule is `frontend/lib/order-quantity.js`. AI tools: `min_order_qty` / `order_qty_step` in `get_business`, `get_order_menu` and `list_my_products`, written by `update_product` / `create_product`.
>
> **"מתאים גם" (27/12/2026):** `products.pairs_with` (above), migration `d1b6f8a4c3e7`, expand-only. One way: naming jam beside bread does not name bread beside jam. Written by `PUT /producers/me/products/{id}/ordering` and `ProductUpdate`; omitted = unchanged, null or [] = none; 422 `product_pair_not_own` for the product itself, a draft or another business's (`app/services/owner_products.py` `own_pairs`), except an id already stored, which is dropped quietly once its product is gone. The order menu returns only ids that are on that menu. The order sheet offers up to three that one tap can add and that keep the order a time (`frontend/lib/product-pairs.js`); nothing is added by itself and the site never picks a pair. AI tools: `goes_with` in `get_order_menu` and `list_my_products`, written by `update_product`. `can_pair` in `GET /producers/me/products/ordering` says which products one tap can add (no sizes, add-ons or alcohol, season not over); that list no longer holds drafts.
>
> **"כרטיסייה ללקוחות" (27/12/2026):** migration `e7a2c5f9b1d4` on `d1b6f8a4c3e7`, expand-only. `producer_order_settings` gains `punch_card_needed` (SMALLINT NULL, CHECK 2..20), `punch_card_reward` (VARCHAR(80) NULL), `punch_card_started_at` and `punch_card_stopped_at` (TIMESTAMPTZ NULL; on = started and not stopped; a CHECK keeps number and reward beside a start) and `punch_card_off_spans` (JSONB NULL, `[[off, on], …]`: what was handed while the card was off never counts, also after it is on again) and `punch_card_past_rewards` (JSONB NULL, `[[until, gift], …]`: a full card keeps the gift that was promised when it filled). `product_orders` gains `punch_gift_at` (TIMESTAMPTZ NULL), on the order that FILLED a card, when the gift was handed over. No stamp is stored: `app/services/product_order_punch.py` counts site orders (`source = 'site'`) with status `handed` since the start, at most one for each day ordered for and phone; the next card starts after the marked order. While on, the number only goes down; a raise needs the card off and no gift owed, and starts new cards. A full card never expires; an unfinished one shows for 30 days after the card is switched off. `GET / PUT /producers/me/punch-card` (owner), `POST /producers/me/product-orders/{id}/punch-gift` (owner or staff). `punch_card` on both order views; the buyer's is null on an order the business typed in (nobody proved that phone). No message is sent about it.
> **MEH-3962 — "סיכום החודש" (09/12/2026):** `GET /producers/me/product-orders/month?month=YYYY-MM` (`routers/product_order_month_report.py`, behind `PRODUCT_ORDERS_ENABLED`, 30/min, `no-store`, the owner only via `require_producer`; a bad month → 422 "חודש לא תקין", as billing) → `{month, orders, total_agorot, received_agorot, cost_agorot|null, left_agorot|null, without_cost, payments:[{paid_on, customer_name, order_day, method, amount_agorot}], has_reservations}`. `has_reservations`: a group-buy join or a bag, ever; with no product ordering the card then shows the orders file alone. Orders by `slot_start` in the Israel month (`billing_summary.Month`), declined / cancelled / expired / no-show left out; `total_agorot` is what the buyers pay (goods + delivery); cost and left add up `order_margin` of the orders that have one, the rest are counted in `without_cost`. Payments by `paid_on` in the month, whichever month the order is in (cash basis, as an עוסק פטור reports income). No phone in the rows. No schema change. **MEH-4575 (10/12/2026):** the answer adds `channels: {qr, wa, ig, fb, other}`, the month's counted orders with `source = 'site'` by `product_orders.channel` (NULL → other); orders the business typed are not in it. The column is new (migration `7d2e4c6a8b10`, expand-only, nullable, CHECK `qr|wa|ig|fb`), written once by `product_order_create` from `POST /product-orders`'s optional `channel` (lower-cased; an unknown value is stored as NULL, never a 422) and NULL on an owner order. **MEH-3180 (24/12/2026):** `accepted_orders` and `cancelled_by_business`: site orders due to be handed over in the month (`slot_start`, Israel time, whenever they were accepted) that the business accepted, and those it then cancelled itself; both `null` while `pricing.CANCELLATIONS_SHOWN` is False.
> **MEH-3962 — "הורדת קבצים" (25/12/2026):** `GET /producers/me/product-orders/export?period=YYYY-MM|YYYY` (`routers/product_order_month_report.py` → `services/product_order_export.py`, the same flag, owner only, 10/min, `no-store`; a bad period → 422 `orders_period_invalid`) → `{orders:[{kind, order_day, ordered_on, customer_name, pickup_code, status, source, items:[{name, variant_name, qty}], total_agorot, paid_agorot}], payments:[…as in /month]}`. `kind` is `product`, `group_buy` (a join, by the group's pickup time, or its deadline when it has none, and then `order_day` is null) or `rescue` (a bag, by `pickup_start`); the last two carry `pickup_code` and never a name, and `paid_agorot` is null; `total_agorot` is null while a group's price can still drop. Every order in the period, whatever its status; `paid_agorot` is all that was ever recorded on the order. Payments by `paid_on`. No phone and no address. No sign-ups to workshops and events. More than 5,000 of either → 409 `orders_export_too_many`, never a cut file. No schema change.

> **MEH-4650 — new-order Web Push (17/12/2026):** `POST|GET|DELETE /producers/me/push-subscription` (`routers/business_push.py`, behind `PRODUCT_ORDERS_ENABLED`; the owner or active order staff via `require_order_access`; POST/DELETE 30/hour). POST body = the browser's `PushSubscription.toJSON()` (`endpoint` https ≤ 2048, `keys.p256dh`, `keys.auth` base64url; `expirationTime` accepted and dropped) → `{subscribed: true}`; the same endpoint again updates its keys; a 21st browser → 409 (Hebrew, `MAX_PUSH_DEVICES`). GET `?endpoint=sha256:<hex>` → `{subscribed}` for the caller's business only; the browser hashes the capability URL before the request so it stays out of the query string (legacy raw endpoint input is still accepted). DELETE body `{endpoint}` → 204, removes only a row of the caller's business. `POST /producers/me/push-subscription/test` `{endpoint}` → 204 (5/hour, MEH-4882): one "התראת ניסיון" push to that browser if it is the business's own and still eligible, TTL 60 s, no `app_badge`; anything else → 502 (Hebrew), and a browser the push service calls gone is deleted. `POST /producers/me/push-subscription/sign-out` (open, 30/hour per IP; body `{endpoint, account_id?}`) → `{subscribed}`: a deliberate sign-out ends this browser's row by its endpoint, also with no live session (27/12/2026). Sending: `services/business_push.push_new_order`, called once by the order outbox on the first attempt of a new order's `new_order`/`email` row; title "הזמנה חדשה", body "<first name> · N פריטים" (no phone), url `/he/producer/dashboard/orders`, `app_badge` = how many orders are `pending` (the number on the installed app's icon; 25/12/2026), TTL 12 h. Table `business_push_subscriptions`, revision a7c4e2f9b1d3.

> **MEH-3962 — the owner's calendar link (09/12/2026):** `GET|POST|DELETE /producers/me/orders-calendar` (`routers/product_order_feed.py`, behind `PRODUCT_ORDERS_ENABLED`, the owner only via `require_producer`; POST/DELETE 10/hour) → GET `{active, created_at|null}`, POST `{url}` (a new link; the old one stops working; the link is returned only here), DELETE 204. `GET /calendar/orders/{token}.ics` (no login, 60/min, 404 for an unknown token or while ordering is off, `private, no-store`) → `text/calendar` (RFC 5545): one VEVENT per confirmed / ready / handed order from 7 days back to 90 ahead, at the agreed hour when there is one; SUMMARY = buyer's first name · items. No phone, address, note or price. Table `producer_order_feeds` (producer_id PK, token_hash sha256 unique, created_at), revision 3b7e5f1c9d24.

> **MEH-4232 — a link to one list of orders (22/12/2026):** `GET|POST|DELETE /producers/me/orders/handover-link` (`routers/order_handover.py`, behind `PRODUCT_ORDERS_ENABLED`, the owner only via `require_producer`; POST/DELETE 120/hour). The list = `day`, `fulfilment` (`pickup|delivery`; a parcel goes with the deliveries) and `place` (the day sheet's place name, `""` = the list with no name): in the query for GET / DELETE, in the body for POST → GET `{active, expires_at|null}`, POST `{url, expires_at}` (a new link; the old one for that list stops working; the link is returned only here; 409 `handover_list_empty` when nothing waits), DELETE 204. `POST /product-orders/handover-list` `{token}` (no login, 60/min, `no-store`; 404 `handover_link_not_found` for an unknown, stopped or expired link) → `HandoverListOut`: the confirmed and ready orders of that list, read live. A pickup host gets first name, pickup code (none on an order the business typed in: its buyer got no code), items and the sum left to collect; a driver gets the full name, phone, address, items and the sum, no code. The buyer's notes are in neither. Expires 24 h after the last handover on the list at the time the link was made. Table `order_handover_links` (one row per business, day, fulfilment and place; `token_hash` sha256 unique), revision c3d8f1a6b2e7; `retention_purge` deletes expired rows daily.

> **MEH-4038 — the business's private notes (30/11/2026):** `product_orders.owner_note` and table `producer_customer_notes` (above), migration `e8f2b4d6a1c3`, expand-only; **`EXPECTED_TABLES` +1** (`docs/ci/meh-4038-expected-tables-72.patch.md`). Routes (`routers/product_order_notes.py`, behind `PRODUCT_ORDERS_ENABLED`, 240/hour each, `no-store`): `PUT /producers/me/product-orders/{order_id}/owner-note` `{note: str|null}` (≤500, trimmed, blank → null) — the owner or her order staff, the same `visible_orders` rule as the order moves, another business's order → 404 "ההזמנה לא נמצאה"; answers with the business order view. `PUT /producers/me/product-orders/customers/note` `{phone, note}` — the owner only (`require_producer`); the phone must be on one of her business's orders (not an erased one) → else 404 "הלקוח הזה לא הזמין מכם דרך האתר"; a blank note deletes the row; a new row past `limits.CAPS["customer_notes"]` (2,000) → 409. `BusinessOrderOut.owner_note` and `BusinessCustomerOut.note` (`GET /producers/me/product-orders/customers`, one extra query for the whole list) carry them. **No buyer view and no message carries either** (`tests/test_meh4038_owner_notes.py`). Deleting the buyer's account nulls `owner_note` on her orders and deletes the notes whose (business, phone) match her orders (`services/product_order_privacy.py`).
> **MEH-2109 step 2a — orders from an AI chat (04/12/2026):** `product_orders.via_app` (varchar(200), nullable): the name of the AI app a buyer sent the order through (the connection's `client_name`, e.g. "Claude"), NULL for an order from the site. Not a new `source` value: `source = 'site'` is what turns on the buyer's open-order cap, the codeless cap and the no-show block in `services/product_order_create.py`, and an order from a chat must stay under them. Same revision `f3a7c9e1b5d2` adds `oauth_grants.audience` (above). Expand-only. Written since step 3 by the customer MCP server's `send_order` (`create_order(..., via_app=)`, in the order's own transaction). Since 13/12 `BusinessOrderOut.via_app` carries it to the owner's order list and board (the card says which app sent it), and a repeated `send_order` confirm answers `already_sent: true, applied: false` with the order it sent the first time. Every time an MCP tool returns is Israel local time with its offset (`utils/clock.py::israel_iso`), never `+00:00`.

> **MEH-3962 — the business marks an order paid (27/11/2026; idea from KAMA):** `product_orders.paid_at` (timestamp, nullable; NULL = not marked), migration `253d84bdd6cf`, expand-only. The buyer still pays the business directly (`payment_status` stays `direct_to_business`, ADR-042 §5); the mark is the business's own record and moves no money. `POST /producers/me/product-orders/{order_id}/paid` `{paid: bool}` (the business or its staff, 240/hour; another business's order → 404; `no-store`): `true` sets `paid_at` once (a second tap keeps the first time) and is allowed only on `confirmed` / `ready` / `handed` / `no_show` (else 409 `{code: "order_paid_mark_not_payable", message: "אפשר לסמן 'שולם' רק בהזמנה שאישרתם", params: {}}`, MEH-1943); `false` clears it on any order, so a mis-tap can be undone after the order closed. It is not a state: `status` and `product_order_events` are untouched (`services/product_order_paid.py`). `GET /producers/me/product-orders?payment=unpaid` lists the orders still owed for: `paid_at` NULL and status `confirmed` / `ready`, or `handed` with `handed_at` from 28/11/2026 00:00 Israel (`OWED_HANDED_SINCE`, so orders handed before the mark existed are not counted as unpaid); it combines with `?status=`. The business view carries `paid_at` and `owed` (the same rule, `is_owed`); the buyer view carries neither. The payment reminder is a WhatsApp link the business opens itself; the site sends nothing.

> **MEH-3962 — the owner's orders by day, week or month (09/12/2026; idea from Cake it):** `GET /producers/me/product-orders` takes optional `from` / `to` (`YYYY-MM-DD`, Israel days, both included): it keeps the orders whose `slot_start` is from Israel midnight of `from` to before Israel midnight of the day after `to` (`ZoneInfo`, so a 23- or 25-hour day is right). Both or neither, `to` not before `from` → else 422 `orders_range_invalid`; at most 42 days → else 422 `orders_range_too_long` (`params.days`). Combines with `?status=` and `?payment=`. Read-only; no schema change. The dashboard's "לפי תאריך" view (`frontend/lib/order-calendar.js`) reads every page of a range.
> **MEH-4770 — undo a mistaken no-show (22/12/2026):** no schema change. `POST /producers/me/product-orders/{id}/undo-no-show` (owner and order staff, 240/hour, no body) → `BusinessOrderOut`: a `no_show` order goes back to the status it was marked from, `closed_at` is cleared and `product_order_events` gets a row; 409 from any other status, 404 for another business's order. No message is owed, `confirmed_at` stays, and the pickup code changes only when another open order took it meanwhile (`services/product_order_actions.py::business_undo_no_show`).
>
> **MEH-4467 — whose no-show counts (24/12/2026):** no schema change. `POST /producers/me/product-orders/{id}/no-show` still takes the owner and the order staff, and closes the order for both. The ninety-day phone block (`product_order_create._check_phone_standing`) counts only an order whose last `no_show` row in `product_order_events` has the business's own account as `actor_user_id`; a staff mark, or one whose account was deleted, is not counted. The count on the business's own order card (`customer_no_shows`) still includes both.

> **MEH-3962 — a returning customer and what each customer's orders came to (09/12/2026; idea from Cake it):** no schema change. Every business order view (`BusinessOrderOut`: the list and every owner action that answers with an order) carries `customer_orders`, the buyer's orders with this business counted by phone exactly as `GET …/customers` counts them (not declined / expired / cancelled, this one included; 0 for an erased phone). The list reads the whole page in one grouped query (`services/product_order_customers.py::customer_order_counts`). `BusinessCustomerOut.total_agorot` is the sum of what those orders cost (final price, else the estimate, plus delivery; a no-show counts as 0). Staff see the count on the orders they already see, and it counts all the buyer's orders, including older ones outside staff's closed-orders window: a number, never the orders themselves (accepted 09/12; counting through `visible_orders` would make the card and the owner's list disagree). The sum stays on the owner-only customers list.

> **MEH-4769 — a customer's no-shows at this business in the last year (22/12/2026):** no schema change. `BusinessOrderOut.customer_no_shows` and `BusinessCustomerOut.no_show_count` both count the buyer's orders with this business, by phone, whose status is `no_show` and whose slot was in the last 365 days (`NO_SHOW_HISTORY` in `services/product_order_customers.py`; /privacy and the tags say "בשנה האחרונה"). One grouped query per page (`customer_no_show_counts`). Another business's no-shows never count; the platform-wide block (`NO_SHOW_LIMIT` in `services/product_order_create.py`) is separate and unchanged. No buyer view carries either (`tests/test_customer_no_shows.py`).
> **Pickup arrival confirmation (15/12/2026, Sapir; Refs MEH-4467):** `product_orders.arrival_confirmed_at` (timestamp, nullable; NULL = the buyer did not confirm), migration `c5c6b6e6da62` on `5c1e9a7d3b20`, expand-only. The day-before WhatsApp of a pickup order is `product_order_tomorrow_v3` (UTILITY): v2's text plus "מגיעים לאסוף? אשרו בכפתור למטה, וכך בית העסק יידע." and a quick-reply button "אני מגיע/ה לאסוף" whose payload is `arrive:<order id>`; a delivery order keeps v2. It is sent while `product_order_outbox.PICKUP_CONFIRM_LIVE` is on (on since 15/12, Sapir); a 4xx from Meta on v3 (still in review, rejected) sends v2 at once. A tap arrives at `POST /webhook/whatsapp` as a `button` message; `services/product_order_arrival.py` sets the column once, only when the sender's phone is the order's and the order is `confirmed` / `ready`, marks that inbound row `bot_replied` (no after-hours auto-reply), and answers in the 24-hour window ("תודה, בית העסק … יודע שאתם מגיעים.", or for a closed order "ההזמנה שלכם מבית העסק … כבר לא פעילה. לכל הפרטים: <link>"). Not a status: `status` and `product_order_events` are untouched. The business view carries `arrival_confirmed_at`; the buyer view does not.

> **"לא מסתדר לי" and "עוד לא ענו" (16/12/2026, Sapir; Refs MEH-4467):** migration `26028fa95662` on `c5c6b6e6da62`, expand-only: `product_orders.arrival_asked_at` and `product_orders.arrival_cant_at` (timestamps, nullable), and the `product_order_notifications` kind CHECK gains `buyer_cant_come`. The day-before WhatsApp of a pickup order is now `product_order_tomorrow_v4` (UTILITY) while `PICKUP_CANT_LIVE` and `PICKUP_CONFIRM_LIVE` are on: v3's text with the last line "מגיעים לאסוף? אשרו בכפתור 'אני מגיע/ה לאסוף'. אם לא מסתדר לכם, לחצו על 'לא מסתדר לי' ובית העסק יחזור אליכם." and two quick-reply buttons, payloads `arrive:<order id>` and `cant:<order id>`. A 4xx from Meta on v4 sends v3, then v2. When Meta accepts v3 or v4, `arrival_asked_at` is set (the business card says "עוד לא ענו לתזכורת בוואטסאפ" until a tap). A `cant:` tap, under the same phone and open-order rules as `arrive:`, sets `arrival_cant_at`, clears `arrival_confirmed_at` (the latest tap wins; an `arrive:` tap clears `arrival_cant_at`), answers "קיבלנו. ההזמנה עדיין שמורה, ובית העסק … יחזור אליכם כדי לתאם מועד אחר.", and owes the business one `buyer_cant_come` email at once (subject "<business>: בקשה לתאם מועד איסוף אחר"; once per order by the outbox key). It does not cancel and writes no `product_order_events` row. Order destinations (MEH-4424) are not told. The business view carries both columns; the buyer view does not.

> **An order as a gift (26/12/2026, Sapir; MEH-4876):** migration `a3d7f1c9e5b2` on `b581d5ac8774`, expand-only: `product_orders.gift_recipient_name` (varchar 200), `gift_recipient_phone` (varchar 20, digits with the calling code, a landline too) and `gift_message` (varchar 300), all NULL for an ordinary order. `POST /product-orders` takes an optional `gift {recipient_name, recipient_phone, message?}`; with a pickup or `repeat_weekly` → 422. The buyer's view carries `gift_recipient_name` only; the business's carries `gift {recipient_name, recipient_phone, message}`. The driver's list (`/product-orders/handover-list`) gives the recipient's name and phone in place of the buyer's, `is_gift`, and nothing to collect. Nothing is sent to the recipient. The recipient, the delivery address and the greeting are erased by the nightly purge 30 days after the order closed, or after its slot when the business never closed it (`GIFT_RECIPIENT_RETENTION`), and earlier with the buyer (`erase_buyer_details`).
>
> **"אם משהו נגמר" (26/12/2026, Sapir; MEH-4875):** migration `b6e2d9a4c7f1` on `a3d7f1c9e5b2`, expand-only: `runs_out` (varchar 10: `replace` · `ask`, NULL = take it off, the default) on `product_orders` and `product_order_repeats`. `POST /product-orders` takes an optional `runs_out` (`remove` is stored as NULL, and so is any choice on an order of one product or one the business typed). The business's view and the new-order email carry it when it is not the default; the buyer's view does not. `POST /producers/me/product-orders/sold-out` leaves such an order as it is and returns it in `asked` (business views); the same call with `order_id` takes the product off that one order, after the business has spoken to the buyer.
>
> **The customer's answer (24/12/2026, Sapir; MEH-3180):** migration `f3b8d1c6e4a7` on `a6d2f8b4c1e7`, expand-only: `product_orders.buyer_answer` (`came` · `received` · `not_received` · `paid_more`) and `buyer_answer_at`, both or neither, and the `product_order_notifications` kind CHECK gains `no_show_email`. `POST /product-orders/status/report` (the order's token or the buyer's login, 30/hour) `{answer}` → the buyer's view, which now carries `answer_options` and `buyer_answer`; an answer the order does not take now → 409, everything 404 while `pricing.BUYER_REPORTS_OPEN` is False. Which answers fit: `services/product_order_buyer_answer.py`. On an order marked "לא הגיע", `came` or `received` takes the mark out of the phone block's count, and the business's view says `buyer_says_came`; the other answers are never sent to the business. A buyer with an account is owed one `no_show_email` an hour after the mark, dropped if the mark is undone or already contested.

> **A private thank-you (26/12/2026, Sapir; MEH-4867):** migration `c7d2a9e4f1b6` on `b581d5ac8774`, expand-only: `product_orders.thanked_at` (timestamp, nullable), and the `product_order_notifications` kind CHECK gains `buyer_thanks`. `POST /product-orders/status/thank` (the order's token or the buyer's login, 30/hour) → the buyer's view, which now carries `can_thank` and `thanked`. Only an order that was handed over and came through the site (`source` = `site`); any other → 409, a second tap changes nothing. The business is owed one `buyer_thanks` email, and its view carries `thanked_at`. Never public and not a review; cleared with the buyer's other details when the account is deleted. Rules: `services/product_order_thanks.py`.
>
> **Pickup-day reminder (22/12/2026, Sapir; MEH-4772):** migration `d4b7e1c93a58` on `e842bbe84449`, expand-only: the `product_order_notifications` kind CHECK gains `day_of`. Owed together with `day_before` when a pickup is confirmed (window from 10:00 Israel on), due 3 hours before the window and never before 08:00. Sent as `product_order_today_v1` (UTILITY, v4's two buttons and payloads) only while the order is `confirmed`, `arrival_asked_at` is from an earlier Israel day, both `arrival_confirmed_at` and `arrival_cant_at` are empty, and the window is later that day. No new column and no new data about the buyer.

> **MEH-3962 — the business's payment log on an order: deposit, then the balance (09/12/2026; idea from Cake it):** new table `product_order_payments` (id, `order_id` FK → `product_orders` CASCADE + index, `amount_agorot` 1..10,000,000, `method` one of `bit` / `paybox` / `bank_transfer` / `cash` / `credit_card` (the methods of "איך משלמים לעסק?", `schemas.PAYMENT_METHODS`), `paid_on` date, `created_at`, `updated_at`, `created_by` FK → `users` SET NULL + index), migration `a6b6d4689a56`, expand-only. `POST /producers/me/product-orders/{order_id}/payments` `{amount_agorot, method, paid_on?}` (owner or order staff, 240/hour, `visible_orders`, another business's order → 404, `no-store`; `paid_on` defaults to today in Israel, a later day → 422 `order_payment_future_day`; only `confirmed` / `ready` / `handed` / `no_show` → else 409 `order_paid_mark_not_payable`; at most 20 per order → 409 `order_payments_too_many`). `DELETE /producers/me/product-orders/{order_id}/payments/{payment_id}` deletes one (a payment of another order → 404). The sum decides the mark: when it reaches the price (final total, else the estimate, plus delivery) `paid_at` is set; a delete that leaves less clears it. The business view carries `payments` (oldest first) and `paid_agorot`; the list reads every page's logs in one query (`services/product_order_payments.py::payments_by_order`). The buyer view carries neither. The site moves no money (ADR-042 §5).

> **MEH-3933 — a weekly repeat of an order (Fischgrund bakery, 27/11/2026):** table `product_order_repeats` (above) and `product_orders.repeat_id` (uuid FK → `product_order_repeats.id` SET NULL, nullable), migration `a4c8e2f6b0d1`, expand-only; **`EXPECTED_TABLES` +1** (`docs/ci/meh-3933-expected-tables-71.patch.md`). `POST /product-orders` takes `repeat_weekly` (bool, default false): the order is written as before, and in the same transaction a repeat copies its lines, name, phone, way, address and note, with `last_slot_start` = its slot. Only a logged-in buyer can start one (a guest → 409 "כדי שההזמנה תחזור כל שבוע צריך להתחבר לחשבון…", since the skip and stop notices go to her account email), and not for an order with alcohol (→ 409 "על הזמנה עם אלכוהול אי אפשר לחזור כל שבוע…": the age declaration is per order). Caps: 3 active repeats per phone per business → 409 "אפשר להחזיק עד 3 הזמנות קבועות אצל אותו בית עסק…", 300 per business (`limits.CAPS["order_repeats"]`) → 409 "בית העסק הזה לא מקבל כרגע הזמנות קבועות חדשות…"; a refused repeat writes no order either. **The job** (`services/product_order_repeat_job.py`, every hour 09:00–20:00 Asia/Jerusalem, behind `PRODUCT_ORDERS_ENABLED`, Sentry heartbeat `order-repeats-hourly`): for each active repeat whose `last_slot_start` has passed, it makes next week's order — the same Israel weekday and wall-clock time, so a clock change keeps the hour — through `create_order` with `repeat_id`: no phone code (proved when she asked), every other check as for a buyer (slot still offered, products orderable, made that day, daily stock, lead days, minimum, delivery, the business's open-order limit; the buyer's 3-open-orders limit does not count a repeat's orders, which the repeat caps already bound), the idempotency key `uuid5(repeat id, slot)`, so a second run finds the order instead of making another. The order is born `pending` like any order (or auto-confirmed), recorded with actor `system`, and the business gets the usual new-order message; the buyer hears from it once the business answers. A week that is refused moves `last_slot_start` on, adds one to `skipped_in_row` and emails the business and, when she has an account email, the buyer the reason (`order_repeat_skipped_*`); a made week resets it, unless last week's order was declined or expired, which counts as a skipped week too; the third in a row stops the repeat, before a fourth order is made (`stopped_by=system`, `order_repeat_stopped_*`). An observant business's Shabbat or festival waits for the next run and counts nothing. Weeks whose slot passed while the job did not run (ordering off, an outage) are passed over, not counted and not mailed: the next order is for the first week still ahead. Stopping clears the repeat's address and note. The repeat row is locked before it moves on, so two runs at once count one skip. **Stop:** `POST /product-orders/status/repeat/stop` `{token}` or `{order_id}` (the buyer, 30/hour) · `POST /producers/me/product-orders/{order_id}/repeat/stop` (the business or its staff, 240/hour; another business's order → 404); no repeat → 409 "ההזמנה הזאת לא חוזרת כל שבוע"; stopping a stopped one changes nothing; the orders already made stay. Both order views carry `repeat`: `active` · `stopped` · null. Deleting the buyer's account deletes her repeats (`services/product_order_privacy.py`).

> **MEH-3617 — sizes and flavours of a product ("אפשרויות", 21/11/2026):** new table `product_variants` (above) and two columns on `product_order_items` (`variant_id` SET NULL, `variant_name` the copy). Migration `c5f7a9b1d3e4`, expand-only; **`EXPECTED_TABLES` +1** (66 after MEH-3535; 67 with MEH-3592 in release train 3). Cap: 10 a product (`MAX_VARIANTS_PER_PRODUCT` in `app/limits.py`, 409 + Hebrew). Route: `PUT /products/{product_id}/variants` 👤 60/hour (`app/routers/product_variants.py`) replaces the whole list in its order; the owner of the product or an admin, anyone else (and an imported draft for the owner) → 404; a list over 20 → 422, over 10 → 409, two rows with the same name → 422; ids that belong to another product are ignored, so a row is created. Not behind `PRODUCT_ORDERS_ENABLED`: the names show on the business page for every business. Every product read carries `variants` (`ProductOut`); `GET /producers/{id}/order-menu` carries them per product with `price_agorot` resolved (the variant's, or the product's top price) and a product is in stock when it is and at least one variant is. Ordering (`services/product_variants.py::choose`, used by create and quote): 0 variants → as before, and a `variant_id` → 409; 1 variant → applied when none is sent; 2+ → a missing `variant_id` → 422 "צריך לבחור אפשרות למוצר", another product's or a sold-out one → 409. The price stored is always the server's; the request has no price field (`extra=forbid`, so a sent price → 422). One cart may hold two lines of one product with different variants (twins are keyed on product + variant). The business's order view, the buyer's order page and the prep list print "{product} · {variant}". The order emails and WhatsApp messages name no line, so they are unchanged.

> **Sale price "במקום" (26/12/2026, Sapir's Shopify item 3; card pending):** migration `f6a2c8e4b1d7`, expand-only. `products` gains `sale_price_agorot`, `sale_started_at`, `sale_ends_at` and `price_changed_at` (nullable). Routes: `PUT /producers/me/products/{product_id}/sale` 👤 60/hour, body `{price_agorot, ends_at}` (no prior price: the server takes the product's own `price_min`), and `DELETE /producers/me/products/{product_id}/sale` 👤 60/hour; both answer `OwnerProductOut` and refuse another business's product with 404 (`app/routers/product_sale.py`). 409 + Hebrew when `services/product_sale.py` refuses: not one fixed price, not lower, more than 30 days, or less than 30 days at the regular price (or since the last sale ended). A change of the regular price or of a size's own price stamps `price_changed_at` and ends a running sale (model listeners in `app/models/catalog.py`). While a sale runs, `ProductOut.sale`, the order menu's `sale`, search cards and the MCP outputs carry it, and quote and order charge it.

> **A new price for several products at once (30/12/2026, Sapir; MEH-4467):** no migration. `POST /producers/me/product-prices/preview` 👤 and `PUT /producers/me/product-prices` 👤, body `{product_ids[], direction: up|down, amount_agorot | percent}` (one of the two; `app/schemas/product_bulk_price.py`). The preview saves nothing and answers a row per product: every price today and after (the product's own range and each option with its own price), `problem` (`no_price`, `out_of_range`, `same`) for a product that stays as it is, whether a sale ends, the quantity discount that applies after the save (`multi_buy` or `qty_discounts`) and whether it appears again (`shows_deal`) or stops showing (`hides_deal`), and `seen`. The save sends `seen` back; a price or a quantity discount that changed since → 409 and nothing is saved. When a save has no clear answer (none, 5xx, 409) the page reads `GET /producers/me/products` and takes it as saved if the new prices are there, so the change is never computed on top of itself. A percent is rounded to 10 agorot. A product of another business or a draft → 404 (`app/services/product_bulk_price.py`).

> **Percent sale on options with their own prices (27/12/2026, Sapir; MEH-4896):** migration `a5d7f9b1c3e6`, expand-only: `products.sale_percent` (1–90, never together with `sale_price_agorot`, CHECK). The same `PUT /producers/me/products/{product_id}/sale` takes `{percent, ends_at}` instead of `{price_agorot, ends_at}` (both or neither → 422), only when every option has an exact price and they are the options' own; else 409 + Hebrew. Each option costs its price less the percent, down to a whole 10 agorot (`services/product_sale.py::after_percent`), on the page, in the menu, the quote and the order. The same 30 days before and 30 days at most; adding an option, or repricing or removing one with a price of its own, ends it. `ProductSaleOut` gains `percent` and `sizes` (id, price, regular price); the order menu's options gain `regular_agorot`; the MCP outputs carry both prices per option. `PUT /products/{id}/variants` also answers `sale`, `sale_opens_at`, `multi_buy` and `qty_discounts` as they stand after the save.

> **Quantity price "3 ב-100" (27/12/2026, Sapir's Shopify item 4; card pending):** migration `d8b2f4a6c0e3`, expand-only. `products` gains `multi_buy_qty` (2–20) and `multi_buy_price_agorot` (both or neither, CHECK); `product_order_items` gains `discount_agorot` (NOT NULL, default 0, CHECK ≥ 0). Routes: `PUT /producers/me/products/{product_id}/multi-buy` 👤 60/hour, body `{qty, price_agorot}`, and `DELETE /producers/me/products/{product_id}/multi-buy` 👤 60/hour; both answer `OwnerProductOut`, another business's product → 404 (`app/routers/product_sale.py`). 409 + Hebrew when `services/product_multi_buy.py` refuses: not one fixed price per unit (sizes priced on their own, or sold by weight), or a set price not below qty × unit price. Quote and create count the product over every line of the cart, charge each full set the set price and store the saving on the lines (`discount_agorot`); every order sum goes through `product_multi_buy.line_total_agorot`. Paused while a sale runs. `ProductOut.multi_buy`, the order menu's `multi_buy`, `OrderQuoteOut.deal_saving_agorot` and the MCP outputs (`deal`, `deal_saving_agorot`) carry it.

> **Quantity discount in percent, in steps (27/12/2026, Sapir; MEH-4896):** migration `e4c6a8d0b2f5`, expand-only: `products.qty_discounts` (JSONB, NULL = none), `[{min_qty, percent}]`, one to three steps, both rising, `min_qty` 2–99, `percent` 1–90. Routes: `PUT /producers/me/products/{product_id}/quantity-discounts` 👤 60/hour, body `{steps}` (422 when they do not rise), and `DELETE /producers/me/products/{product_id}/quantity-discounts` 👤 60/hour; `OwnerProductOut`, another business's product → 404, a product sold by weight, or without an exact price (its own, or one for every option), → 409 + Hebrew. The highest step the product's total quantity reaches, counted over all its options, takes its percent off every unit at that unit's own option price (add-ons excluded, rounded down to an agora) and is stored in `product_order_items.discount_agorot`, as "3 ב-100" is. A product has steps or a set, never both (CHECK): setting one clears the other. Paused while a sale runs. `ProductOut.qty_discounts` and the order menu carry what applies now, `OwnerProductOut.set_qty_discounts` what she stored, the MCP outputs `quantity_discounts`.

> **MEH-4572 — dish options (add-ons and removals, 10/12/2026, `a4c6e8f0b2d1`):** a business's add-on groups live in `product_option_groups` (per business, capped at `MAX_OPTION_GROUPS_PER_BUSINESS` = 60): `name`, `min_select` 0..20, `max_select` 1..20 (picks in the group, repeats counted), `max_per_option` (how many of one option, "פעמיים גבינה"), `options` JSONB `[{id, name, price_agorot, in_stock, is_default, size_prices: {size name: agorot}}]`. `product_option_links (product_id, group_id, position)` = which dishes use a group, in order (at most 8 per dish, and their summed `min_select` at most 40, the most ids one order line carries; a dish whose required group cannot be filled from what is in stock, in-stock options × `max_per_option` below `min_select`, shows `in_stock: false` on the order menu; MEH-4467). Owner routes (`require_producer`): `GET/POST /producers/me/option-groups`, `PUT/DELETE /producers/me/option-groups/{group_id}`, `PUT /producers/me/option-groups/{group_id}/options/{option_id}/stock` ("אזל" in every dish at once), `PUT /producers/me/option-groups/{group_id}/products` (link from the group's side; a dish that is now a draft is left out of `product_ids` and keeps its link, and an id of one already linked is not refused, MEH-4467); `PUT /products/{product_id}/option-groups` (owner or admin, from the dish's side). Ids the group already had are kept, any other id is replaced (`services/product_options.py::stored_options`). Public on `ProductOut.option_groups` and the order menu. An order line sends `option_ids` (max 40, an id may repeat up to `max_per_option`); the server checks each group (422 missing / too many, 409 foreign or out of stock), prices an option by the line's size name when `size_prices` has it (else `price_agorot`; since MEH-4467 renaming a size through `PUT /products/{id}/variants` carries its `size_prices` to the new name, and keeps the old key while another dish of the group still has a size of that name), and copies the picks to `product_order_items.options` `[{group, name, price_agorot, qty}]`; `unit_price_agorot` includes them. Twin lines compare product + variant + the sorted option ids. Expand-only. Since chunk C: `GET /producers/me/orders/prep` lines carry `add_ons: [{group, name, confirmed, waiting}]` (units of each add-on over the line's orders; not `options`, which on an order line means per unit), and the MCP `get_order_menu` lists a dish's `option_groups` while `quote_order` takes `option_ids` per line. Since chunk E: the copy also keeps each option's `id` (older lines have none); `POST /producers/me/product-orders/{order_id}/decline` takes optional `sold_out_product_ids` (≤ `PRODUCT_ORDER_MAX_LINES`) and `sold_out_option_ids` (≤ that × 40) and, for the owner only, sets `products.in_stock = false` and the option's `in_stock = false` for those of them this order holds; any other id is ignored. `BusinessOrderOut.can_mark_sold_out` says whether the viewer may (owner yes, staff no).

> **MEH-4572 chunk D — serving hours of a menu group (11/12/2026):** no migration. Each entry of `producers.product_groups` may carry `hours: {start, end}` (`HH:MM`, Israel clock, start < end). `PUT /producers/me/product-groups` (and the admin twin) takes `hours` per group: omitted = keep, `null` = clear, a bad pair → 422 "שעות ההגשה צריכות להיות בפורמט 07:30, ושעת הסיום אחרי שעת ההתחלה". `GET` returns it. Each product of `GET /producers/{id}/order-menu` carries `serve_hours` (its group's hours, or null; always null when `time_mode` is `day`). `POST /product-orders` answers **409** "'{dish}' מוגש רק בין {start} ל-{end}. צריך לבחור מועד אחר או להסיר אותו מההזמנה" when the slot starts outside a line's hours (start included, end not), except for a `day` business (`app/services/product_group_hours.py`). A time the business proposes herself is not checked. Test: `tests/test_meh4572_group_hours.py`.

> **MEH-3055 — an icon per product group (28/12/2026):** no migration. Each entry of `producers.product_groups` may carry `icon`. `PUT /producers/me/product-groups` (and the admin twin) takes it per group: omitted = keep, `null` = the site matches one by the name, `"none"` = no icon, else an id (`[a-z-]`, 2–30 characters). The ids and the Hebrew words that match them are in `frontend/lib/product-group-icons.js`; an id the page does not know is read as `null`. The public `product_groups` carries it.

> **MEH-4034 — "מה הלקוחות מקבלים" (29/11/2026):** `GET /producers/me/product-orders/customer-messages` (the owner only, like `/customers`; 30/min, `Cache-Control: no-store`; a business account with no business → 404) → `{messages:[{kind, channel, text}]}`: the kinds since MEH-4345: the buyer WhatsApps (`received` since MEH-4467, `confirmed`, `day_before`, `day_of`, `ready`, `change_proposed`, `closed`) and the emails to a buyer with an account (`received`, `review_request`); `ready_email` and `closed_email` are a WhatsApp fallback since MEH-4345 and are not listed, each rendered from the body the sender uses (`whatsapp_template_bodies.META_BODIES`, `product_order_outbox.REVIEW_REQUEST_BODY`) for a sample order of this business (pickup tomorrow 10:00–12:00, 120 ₪; since MEH-4337 at her pickup address, read from her primary location the way the sender reads it). The review link is shown without its `rt` token, which would let the reader post a review (`services/product_order_customer_messages.py`). Read-only; no schema change; sends nothing.

> **MEH-3262 — on-site ordering, stage 2a (14/11/2026):** what a business offers, still behind `PRODUCT_ORDERS_ENABLED`. New table `producer_order_windows` (id, producer_id FK CASCADE, `weekday` **0 = Sunday … 6 = Saturday**, the convention of `producers.order_window`, `start_time`, `end_time`, `fulfilment` pickup · delivery; CHECK end > start, so a window ends by 23:59): the weekly windows in which the business **hands orders over**. This is not `producers.order_window`, which is when the owner *answers* orders and has no pickup/delivery split; the two are different facts with different owners. They share the calendar above them: a date closed in `producers.special_hours` (`ranges: []`) and the owner's vacation (`availability_state = on_vacation`, through `vacation_until`, or every day when no return date is set) offer no slot. Written only as a whole list, capped at 28 rows a business. `producer_order_settings` gains `slot_minutes` (30 · 60 · 120, default 60) and `lead_time_hours` (0..168, default 24); both are required fields of `PUT /producers/me/order-settings`. `services/product_order_slots.py` cuts the windows into slots for the next 14 Israel days (pure function, no clock read): a slot must start at least `lead_time_hours` from now; on the two clock-change nights a slot is offered only when it really lasts its length (the skipped hour and the two-hour repeated hour are dropped); a slot touching 23:00–07:00 is marked `alcohol_ok=false`; for a `shabbat_observant` business a slot touching Friday 14:00 – Saturday 21:00 is dropped (a fixed wide margin; since MEH-3296 the same 14:00-eve to 21:00-day margin also covers every festival, computed from the Hebrew calendar). Migration `e6b9d4f1a2c7`; **`EXPECTED_TABLES` +1**. Routes (all 404 while the flag is off): `GET` / `PUT /producers/me/order-windows` 👤 (PUT replaces the whole week under a row lock on the business; overlapping windows of the same kind on one day → 422; since MEH-3970 both also return `delivery_priced`, false when no city can be priced for a delivery — delivery switched off, no city served, or no fee for the business and none on any city — and the order menu then offers no delivery slot, while the business proposing a time still sees them) · `PUT /producers/me/products/{product_id}/ordering` 👤 (`is_orderable`, `in_stock`, `price_unit`, `contains_alcohol`; every field omitted = keep and null refused since MEH-4467, so a row read before a "נגמר" elsewhere does not put the product back; a person's `in_stock` change on a synced product is recorded in `owner_edited_fields`; another business's product, or an imported draft (`is_draft`, MEH-2312) → 404; orderable without `price_min` → 422) · `GET /producers/{producer_id}/order-menu` (public: minimum, cutoff, lead time, the orderable priced products (never an unapproved imported draft) with prices in agorot and `price_is_estimate`, and the slots; a product with alcohol appears only when the business is `alcohol_licensed`; one 404 for unknown / not approved / test row / ordering off). **Deleting a business:** both hard-delete paths (`DELETE /auth/me` via `services/user_deletion.py`, `DELETE /admin/producers/{id}`) answer 409 while the business has an order in pending · change_proposed · confirmed · ready (`services/product_order_guards.py`); closed orders go with the business (CASCADE), because they hold a buyer's name, phone and address.

> **MEH-4000 follow-up — "לעדכן אותי", one email when a sold-out product is back (29/11/2026):** table `product_restock_requests` (revision `c7e1a3f5b9d2`: `user_id` FK users CASCADE, `product_id` FK products CASCADE, `created_at`, UNIQUE (user_id, product_id)). A row means "still waiting"; it is deleted when its email is sent. All three routes 404 while `PRODUCT_ORDERS_ENABLED` is off.
> - `GET /producers/{producer_id}/restock-requests/mine` 👤 any signed-in user, 120/minute → `{"product_ids": [...]}`: the products of that business the caller waits for (the button's "נשלח לכם מייל כשיחזור" state).
> - `PUT /products/{product_id}/restock-request` 👤 verified email only (`require_verified_email`, 403 otherwise: the site emails that address), 30/hour → 204, idempotent. 404 when the product is not on an open order menu (`product_restock.on_open_menu`: ordering on, `menu_product_clause`); 409 when it is in stock (`product_variants.has_stock`; daily stock sold out keeps `in_stock` true, so no request) or the caller already waits for 50 (`MAX_OPEN_RESTOCK_REQUESTS`).
> - `DELETE /products/{product_id}/restock-request` 👤, 30/hour → 204, the caller's own row only.
> - The send (`services/product_restock.take_due`, decided by state): after `PUT /producers/me/products/{product_id}/ordering`, `PUT /products/{product_id}/variants`, `PUT /producers/me/order-settings` (every waited product of the business) and a buyer's own PUT, a product that is in stock and on an open menu has its requests deleted (`DELETE … RETURNING`, so two racing saves take each row once) and one `email_outbox` row per verified buyer is owed in the same transaction (kind `back_in_stock`, sent and retried by the outbox drain). Ordering off: no email, the requests stay until ordering reopens.
> - `GET /producers/me/products/ordering` items gain `restock_waiting` (int, buyers waiting for that product).

> **MEH-3746 — the owner's preview of her order menu (24/11/2026):** `GET /producers/me/order-menu/preview` 👤 producer, 60/minute, 404 while `PRODUCT_ORDERS_ENABLED` is off. The same body as `GET /producers/{producer_id}/order-menu` plus her own `business_id_number`, which the public menu sends as `""` (one builder, `menu_body` in `app/services/product_order_menu_view.py`, shared with the MCP tool `get_order_menu` since 04/12), for the caller's own business only (no id in the request), **without** the `takes_orders()` gate: ordering may be off and the business number missing (then `business_id_number` is `""`). A business that never saved settings gets the defaults of `product_orders._defaults`, unsaved (nothing is written). Read only; the dashboard page `/producer/dashboard/orders/preview` reads it.

> **MEH-4882 — "הזמנת ניסיון", the owner's practice order (26/12/2026):** `POST /producers/me/product-orders/practice` 👤 producer (her own business only, else 404; not order staff), 120/hour, body `{order: <the buyer's order body>, steps: [≤ 3 of confirm / decline / ready / handed, each with what its button sends]}`, answer `{business, buyer}` (both order views), `Cache-Control: no-store`. `POST /producers/me/product-orders/practice/quote` 👤 producer, 120/minute, the buyer's quote. Both 404 while `PRODUCT_ORDERS_ENABLED` is off, and both work before the business opens ordering. Nothing is stored: `services/product_order_practice.py` runs the real create and business moves in a transaction it always rolls back, so every step sends the order and all steps again, and no order, outbox or billing row remains. No phone code. No schema change.

> **MEH-3216 stage 5b — the business page learns whether it takes orders (19/11/2026):** `GET /producers/{producer_id}` and `GET /producers/by-slug/{slug}` carry `takes_site_orders` (bool, default false), set by `services/product_order_menu.py::attach_takes_site_orders`: false while `PRODUCT_ORDERS_ENABLED` is off (no query runs), otherwise the same answer as the order menu (`takes_orders`: a public business, not a test row, ordering switched on) and, since 29/11, at least one product the menu lists (`menu_product_clause`). The page reads `GET /producers/{producer_id}/order-menu` only when it is true, so a business that takes no orders costs no extra read.

> **MEH-3216 gaps (18/11/2026):** `GET /producers/me/products/ordering` 👤 lists the caller's own products (`id`, `name`, `has_price`, `is_orderable`, `in_stock`, `price_unit`, `contains_alcohol`; bounded by the products cap; 404 while the flag is off) for the two switches in the orders tab. **`producer_order_settings.auto_confirm_slot_cap` is now the business's one cap per slot**, whether she confirms by hand or automatically: a slot holding that many open orders (pending · change_proposed · confirmed · ready) is not offered on the menu, so the order route answers `SLOT_GONE_DETAIL`. Auto-confirm still needs the cap. The business proposing a new time may go past her own cap. No schema change; the column keeps its stage-1 name.

> **MEH-4467 (26/12/2026) — when ordering stops, and a product priced by its sizes:** no schema change. `POST /product-orders`, `POST /product-orders/quote` and `POST /product-orders/phone-code` keep their 404 when `takes_orders()` says no, but for a business shown on the site (it switched ordering off, opens soon, or billing stopped new orders) the detail is the coded `orders_not_taking` (`services/product_order_menu.py::not_taking_detail`), and the order sheet re-reads the menu on it. Unknown, not approved and test businesses still answer the plain "לא נמצא". **A product with no `price_min` and a price on every variant counts as priced** (`services/product_variants.py::is_priced`, SQL twin `priced_clause()`): it is on the order menu (`price_min_agorot`/`price_max_agorot` are its cheapest and dearest size, `base_range()`), can be ordered, opened by the owner (`has_price` true; the per-row and bulk ordering routes accept it) and by the admin's order setup. One variant with no price keeps such a product closed, as before.

> **MEH-4344 — many products at once (06/12/2026):** `PATCH /producers/me/products/ordering` 👤 (owner, 60/hour) `{product_ids: [uuid, 1..MAX_PRODUCTS], is_orderable?, in_stock?, lead_days? (1..30)}`: at least one field, `is_orderable`/`in_stock` not null; 422 otherwise. Every id must be the caller's own non-draft product, or the call answers **404** and writes nothing. A product with no price is not opened and comes back in `needs_price`. Answers `{products: [...as the GET], needs_price: [uuid]}`; turning a product back in stock sends its "לעדכן אותי" emails as the per-row PUT does (`product_restock.take_due`). No schema change. The orders tab's "בחירת כמה" bar calls it (`frontend/components/dashboard/orders/ProductsBulkBar.jsx`).

> **MEH-4518 stage B (09/12/2026) — a line that is not on the menu:** `POST /producers/me/product-orders/manual` and `…/manual/quote` take `OwnerOrderCreateIn` / `OwnerOrderQuoteIn` (`schemas/product_order_owner_add.py`): the buyer's body plus `free_items` (`name` 2+ letters, ≤ 80, spaces collapsed; `qty` 1–99; `unit_price_agorot` ≥ 0), and `items` may be empty; together 1–30 lines (422 + Hebrew otherwise). A free line is stored as a `product_order_items` row with `product_id` NULL, the owner's name and price, `price_unit` `unit`, never an estimate or alcohol (`services/product_order_free_lines.py`). The product checks (day, lead days, daily stock) run on the menu lines only; the free lines count in the subtotal and its cap. The buyer's routes still forbid the field (`extra=forbid`). `product_daily_stock.refuse_over_limit` skips a line with no product (a free line, or one whose product was deleted), which a slot change used to turn into a 500. No migration.

> **MEH-4207 (03/12/2026) — a delivery only at hours that reach the city:** `POST /product-orders` with `fulfilment=delivery` takes only a slot that reaches `delivery_city` (`services/order_delivery_days.py`): a city whose `delivery_areas` row names a zone that has delivery windows of its own gets only that zone's slots; any other city gets the business-wide delivery slots on the weekdays its row's `delivery_days` names (every day when it names none or the city has no row), Israel clock. A slot offered to the business but not to that city → **409** `{code: "order_slot_not_for_city", message, params}` (MEH-1943 shape; a weekly repeat's skip notice prints its `message`). With no `delivery_zone_name` in the body, the order stores the zone of the slot that fits. The business adding an order herself (`POST /producers/me/product-orders/manual`) may pick any delivery slot. `GET /producers/{id}/order-menu` is unchanged; the order sheet applies the same rule (`frontend/lib/order-delivery-days.js`). No migration.

> **MEH-4233 (09/12/2026) — the orders tab in three requests, and zone hours from the dashboard:** `GET /producers/me/product-orders` takes `status` more than once (`?status=pending&status=confirmed`, any of the nine values; one value works as before) and `newest=true` (latest slot first). The owner's tab read its open orders in one paged request and its 50 latest closed ones in one more (`frontend/lib/product-orders.js` `loadOrders`), where it had sent a page per open status and a count plus a page per closed status (~15 requests on every load, against 120 a minute per IP). Since MEH-4518 `loadOrders` makes one call, `GET /producers/me/product-orders/board`; the repeatable `status` and `newest` stay on the list route. `GET` / `PUT /producers/me/order-windows` also return `delivery_zones` (the business's zone names, sorted), so the hours card offers "שעות אחרות לאזור הזה" and writes windows with `zone_name`, which until now only the API could. No migration.

> **MEH-3680 (21/11/2026):** `POST /product-orders` — `code` is now optional for a logged-in buyer whose account phone is verified (`users.phone_verified`) and equals the order's `phone` in canonical form (`utils/phone.py::canonical_il_msisdn`); no code row is read or consumed for her. Everyone else still gets 422 without a valid code, except a guest whose device proved the phone (MEH-3684 below). From her 4th order to one phone within an hour a code is asked again, the old 3-codes-an-hour bound. A verified buyer's `code`, when sent, is ignored. `services/user_phone_verify.py::account_phone_verified`.

> **A phone proved by an order code stays on the account (09/12/2026):** when a logged-in buyer's order or custom request is accepted with a WhatsApp code, the account keeps that number verified: an empty `users.phone` is filled (local form, `0501234567`) and `phone_verified_at` is stamped; the same number, not yet verified, is stamped. Another number on the account is never replaced, and `whatsapp_consent_at` is never set by an order. Her next order fills the phone and asks no code (MEH-3680), and earlier guest orders to that phone join "ההזמנות שלי" (MEH-4070), as after `POST /users/me/verify-phone/confirm`. **The same since 30/12/2026** for the account that types the code sent to its business's number: `POST /producers/me/verify-phone/confirm`, and `POST /producer-claim` with a `/v/` code. A business verified before that date is not back-filled: nobody recorded which account typed the code. **One number, one account (30/12/2026):** the account that typed the last code for a number is the one verified; `phone_verified_at` of any other account with that number becomes NULL then (rows that already share a number are not changed until the next code). `services/user_phone_verify.py::keep_proved_phone`, called from `product_order_create.py::spend_code`, `producer_me_review.py::confirm_phone_otp` and `producer_claim.py::_require_phone_code`.

> **MEH-4008 (29/11/2026):** the buyer view (`POST /product-orders/status` and its siblings) gains `seller_id_number`: the business number from `producer_order_settings`, or null. Read by `/order/[id]` behind "פרטי המוכר". Confirming an order owes an account buyer a `confirmed` email too (seller name and number in the body); a guest is owed the WhatsApp only.

> **MEH-4467 (26/12/2026) — who sells, outside product orders:** `GET /events/{id}/seller`, `GET /experiences/{id}/seller`, `GET /group-buys/{id}/seller`, `GET /rescue/offers/{id}/seller` 🌐 (20/min) → `SellerDetailsOut` {name, number: null when none is saved, city: null, address: null}. Each answers only while the item is public, paid and can still be bought (the same closing rule as its join, sign-up or reserve route; also 404 when `capabilities.orders_stopped`). The number may be the owner's ID number, so it is in no public payload of an event, a workshop, a group buy or a bag; the pages ask for it only when "פרטי המוכר" is opened. **Since 28/12/2026 orders work the same way:** `GET /producers/{id}/seller` 🌐 (20/min) answers while the business takes orders; the public `order-menu` and the AI tool `get_order_menu` no longer carry the number (`business_id_number` stays in the menu, for pages opened before the change, as the words "יופיע אחרי רענון הדף", and holds the number only in the owner's own preview). The confirmation emails of these three, and of an order, carry the same line with the town (`services/seller_details.py`). **Since 31/12/2026 the owner may add an address for this only** (`producer_order_settings.seller_address`, "כתובת לפרטי המוכר" beside the business number; additive migration `c8d2f5a9e1b4`): empty until typed, checked by the text AI like a pickup point, shown in "פרטי המוכר", on the order page and in those emails, and cleared when the owner changes. `producers.address` and a location's address are never read here: owners were told those stay private. `OwnerAttentionOut.seller_number_missing`: something is on sale and no number is saved. No migration.

> **MEH-3976 (27/11/2026):** the buyer view (`POST /product-orders/status` and its two siblings) gains `business_note`: for a `declined` or `cancelled` order, the note on the event that made that move when the actor was the business or an admin acting for it (the decline reason, the cancel note); null for a buyer or system close, a blank note and any other status. Read by `/order/[id]` under the headline.
>
> **MEH-4467 (24/12/2026):** the buyer view also gains `lapsed_proposal`: true when an `expired` order lapsed while waiting for the buyer to answer a change the business proposed (the closing event moved it from `change_proposed`). `/order/[id]` then does not say the business failed to answer.

> **MEH-3620 (21/11/2026):** the buyer view (`POST /product-orders/status` and its two siblings) gains `review_url`: null unless the order is `handed` and the business is `approved`, then the same verified-review URL as `GET /producers/me/review-link` (one builder, `services/review_invite.py`). Read by `/order/[id]` for "כתבו ביקורת".

> **MEH-4390 (07/12/2026) — custom requests ("בקשה להזמנה אישית"):** migration `d2f6a8c4e1b7`, expand-only, no new table. `product_orders` gains `is_custom` (bool, default false), `guests` (SMALLINT; CHECK: 1..500 on a custom request, NULL on any other order) and `inspiration_image_url` (VARCHAR 500, nullable); `producer_order_settings` gains `custom_requests` (bool, default false) and `custom_lead_days` (SMALLINT 1..30, default 3). `PUT /producers/me/order-settings` takes both as optional fields (omitted = keep, as `time_mode`); the GET and PUT return them. New `POST /product-orders/custom` (20/hour, 404 while `PRODUCT_ORDERS_ENABLED` is off or the business has not switched `custom_requests` on, 403 for the business's own owner): `{producer_id, day, guests, text, image_url?, fulfilment, customer_name, phone, code?, delivery_city?, delivery_address?, idempotency_key}`. The same phone proof, open-order caps and idempotency as `POST /product-orders` (`services/product_order_custom.py` reuses `product_order_create`'s helpers). The day must be at least `custom_lead_days` and at most 180 Israel days ahead, not a closed date or vacation, not Shabbat or a festival for an observant business (409 + Hebrew). A photo only from a logged-in buyer, her own upload (`image_ownership.is_own_upload`, else 422). Writes an order with no lines, `estimated_total_agorot` 0, `time_coordinated` true over the day span, expiring in 48 hours; returns the buyer view and `status_token` (no-store). The business answers only with `propose-change` carrying `total_agorot` (422 without it); `confirm` on a pending custom request → 409. The buyer view and the business view carry `is_custom`, `guests`, `inspiration_image_url`. The business hears by email, in request words; since 8/12/2026 both the first message (`product_order_custom_v1`) and the 4-hour reminder (`product_order_waiting_v1`) also go by WhatsApp, both approved by Meta; the buyer gets "הבקשה נשלחה" (by email to a verified address, else by WhatsApp since MEH-4467). `GET /producers/{id}` gains `custom_request_lead_days` (int, or null when the business takes none). Deleting the buyer's account clears the photo. Test: `tests/test_meh4390_custom_requests.py`.

> **Weekly orders approved by themselves (25/12/2026, Refs MEH-4467):** migration `b7e4c2a9d6f1`, expand-only: `producer_order_settings.auto_confirm_repeats` (bool, default false), in `GET` / `PUT /producers/me/order-settings` (left out of a PUT = kept) and in the owner's MCP settings tools. With `auto_confirm` off, a week of a weekly order is approved on creation when the business's own last answer to it was a yes (a week it declined or cancelled makes the next one wait), its price is unchanged, nothing is sold by weight, `time_mode` is not `day`, and a cap it set has room (`product_order_repeat.confirms_repeat`). The menu's `auto_confirm` stays false. Test: `tests/test_auto_confirm_repeats.py`.
> **Auto-confirm told before sending (15/12/2026):** no migration. `GET /producers/{id}/order-menu` (and the owner preview) carries `auto_confirm` (bool): true when `auto_confirm` is on with a per-slot cap and `time_mode` is not `day` (`product_order_menu.auto_confirms`, the same rule `POST /product-orders` confirms by). The order sheet shows the buyer that the business confirms automatically, except for an order with a weighed line, which still waits. The MCP `get_order_menu` carries `auto_confirm` and an `approval` sentence that says the same. Test: `tests/test_auto_confirm_told_before_send.py`.

> **MEH-4073 (01/12/2026) — a note on one dish:** new nullable column `product_order_items.note` VARCHAR(140) (migration `b6d1e4f8a2c7`, expand-only, no new table). `POST /product-orders` takes an optional `note` on each line (`OrderLineIn`, max 140 → 422, trimmed, blank → null); the buyer view and the business view return it on each line (`OrderLineOut.note`). A weekly repeat keeps each line's note in its `items` JSON. Deleting the buyer's account clears it (`release_buyer_orders`). The order emails and WhatsApp messages name no line, so they are unchanged. Test: `tests/test_meh4073_line_note.py`.

> **MEH-3764 (23/11/2026):** every order line in the buyer view and the business view (`OrderLineOut`, `app/schemas/product_order_buy.py`) gains `product_id` and `variant_id` (UUID, nullable). They are the stored columns of `product_order_items`, so a product or variant deleted since reads null and the line keeps its copied name. No new column, no migration. Read by `/order/[id]` for "להזמין שוב", which puts the lines back in the cart on the business page (`frontend/lib/order-again.js`).

> **MEH-4518 (09/12/2026):** every order line in the buyer view and the business view (`OrderLineOut`) gains `image_url` (string, nullable): the product's photo as it is now (`products.image_url`, https only), null for a free line, a deleted product or a product with no photo. Read live through `product_order_items.product_id`, not copied: no new column, no migration. `GET /producers/me/product-orders` loads the lines and their products with `selectinload`. Shown as the 40px photo on the owner's order card. Test: `tests/test_meh4518_order_line_photo.py`.

> **MEH-4866 (26/12/2026):** `OrderLineOut` gains `storage_info` (string, nullable): on the buyer view of a `handed` order only, the product's "אחסון ותוקף" as the owner wrote it today (`products.storage_info`, trimmed; blank is null). Null before the handover, for a free line or a deleted product, and on every business view. Read live, like `image_url`: no new column, no migration. Test: `tests/test_meh4866_order_line_storage.py`.

> **MEH-4423 — an approximate point publishes an area, not a door (08/12/2026):** the public `ProducerLocationOut` rounds `lat`/`lng` of a point whose `location_precision` is not `exact` to 2 decimals (about 1 km, `utils/pii.py` `round_coord`, the helper that already rounds a visitor, MEH-3219), so `ProducerListOut.lat/lng`, derived from the primary row, are rounded too. "Near me" distances are measured to that rounded point as well (`services/producer_queries.py` `_public_coord` for the producer list, `services/rescue_reads.py` for bags), or three distances from known spots would find the door. The owner `ProducerLocationOwnerOut` keeps the exact values. Before this, only the street and the pickup note were withheld and the exact pin still went out.

> **MEH-3216 stage 5a (18/11/2026):** the buyer's view (`POST /product-orders/status`, `/status/cancel`, `/status/accept-change`) gains `pickup_address`: for a confirmed or ready pickup only, the business's primary location as public as she made it (`address, city` when `location_precision = exact`, the city alone when approximate, null otherwise). Read by the new page `/order/[id]`.

> **MEH-4157 stage B, part 1 (2026-12-02) — an ordering window per pickup point or delivery zone:** revision `2d84223616e6` (on `c4f2a8d6e1b9`; expand-only, nullable columns, no table, `EXPECTED_TABLES` unchanged) adds `producer_order_windows.location_id` (FK `producer_locations` CASCADE, indexed) and `zone_name` (varchar(40)), and on `product_orders` and `product_order_repeats` `pickup_location_id` (FK SET NULL) and `delivery_zone_name` (varchar(40)); a CHECK on each table allows a point only on pickup and a zone only on delivery. `GET`/`PUT /producers/me/order-windows` (and the admin on-behalf route, which shares `replace_week`) read and write `location_id` / `zone_name` per window: a point must be the business's own `kind=pickup` row and a zone one of its `delivery_zones` names, else 422 (Hebrew); two points may share an hour, one point may not hold two overlapping windows. Both NULL = the business as a whole, as before. Deleting a pickup point deletes its ordering windows with it (CASCADE); an order keeps its row and loses only the point (SET NULL). Until slots carry their point, two points at one hour give the public menu that slot once (`compute_slots` dedupes on start and fulfilment). Not yet: the slots and the order form by point or zone, and the order recording it (part 2).

> **MEH-4180 stage 2b-2a (2026-12-02) — a slot and an order carry their place:** revision `5b7e9a1c3d2f` (on `2d84223616e6`; expand-only, one nullable column) adds `product_orders.place_label` (varchar(255)): the place as it read at ordering — "label, address, city" of the point (the street only for an `exact` point) or the zone's name — kept when the point is removed. `compute_slots` gives one slot per hour, kind and place (`Slot.location_id` / `zone_name`), so two points at one hour are two slots. `GET /producers/{id}/order-menu` (and the owner's preview) carries `location_id` and `zone_name` on each slot and `pickup_points: [{id, label, city, address}]` for the points those slots use. `POST /product-orders` takes optional `pickup_location_id` / `delivery_zone_name`: when sent, the slot must be offered at that place, else 409 "slot gone"; when omitted (a form from before), the slot is matched by time and kind, and the place is stored only when every slot at that time has the same one (`services/order_places.py`). The order stores the place and `place_label`; a weekly repeat copies the place and each week's order asks for it. Both order views carry `place_label`; the buyer's `pickup_address` for a confirmed pickup is the order's point (its kept text when the point is gone), the primary location only for an order without one. The per-slot cap counts per place since MEH-4196 (below).

> **MEH-3080 orders lane (2026-12-15) — a route only to a street that is still published:** no schema change. `BuyerOrderOut.pickup_navigation_address` (every buyer read) is "address, city" for a confirmed or ready pickup of a published business, at its order point (`kind` in `order_places.ORDER_POINT_KINDS`, the order's own business) or, for an order without a point and without kept text, the primary location; only when that row is `exact` and has a street and a city (`services/product_order_views.py` `pickup_navigation_address`). Otherwise null: an approximate place, a point that is gone (the kept `place_label` is display text, never a route), an unpublished business, any other status. The order page builds its navigation links from this field only, never from `pickup_address`.

> **MEH-4186 pilot (2026-12-10):** the buyer's `pickup_address` for an order at a point is the point's full text, "label, address, city" (`order_places.point_text`, the street only for an `exact` point), not its address alone: an approximate point read "חיפה" and the buyer could not tell where to collect. The WhatsApp and email messages read the same field.

> **MEH-4467 (25/12/2026) — who cancelled, and "לא מסתדר לי" on the buyer's page:** no schema change. `BuyerOrderOut` (`POST /product-orders/status` and the other buyer reads) gains `cancelled_by_business` (true only for a cancelled order whose last cancel event is the business's, or an admin's for it) and `cant_come` (she answered the arrival reminder with "לא מסתדר לי"; from `arrival_cant_at`). Both default to `false`. The page then says "בית העסק ביטל את ההזמנה", and that the business will call her instead of "אפשר להגיע".

> **MEH-4467 — an order keeps how it is paid (2026-12-24, revision `f3b6d9a2c8e5`, expand only):** `product_orders.prepay_timing` VARCHAR(10) NULL, CHECK `'advance' | 'deposit' | 'counter'`, the same values as `rescue_orders` and `group_buy_commits` (MEH-3897). Written once, by `product_order_state` when the order becomes `confirmed`, from the business's payment settings that day; NULL = not confirmed, or confirmed before the column (no backfill: the reader then uses today's settings). Read only for the refund line after a cancel. On all three tables the value now follows the timing the business chose, also when it gave no payment link (before: `counter`). The column is in no API answer: `BuyerOrderOut.prepay_timing` has the same name and reads today's settings.

> **MEH-4467 — whom to ask about the money after a cancel (2026-12-24):** no schema change. `BuyerOrderOut.refund_note` is true on a cancelled order the business had confirmed when it marked or logged a payment, or asked for the money ahead when it confirmed the order (`product_orders.prepay_timing`, above) or asks for it today, with a link or without (`product_order_paid.cancelled_after_paying`). `GroupBuyDetail.refund_note` is the same for the caller's own place in a cancelled group that was funded. `RescueMyOrderOut.may_have_paid` (`GET /rescue/orders/mine`) covers a bag. The site never knows who paid: the text starts with "אם כבר שילמתם".

> **MEH-4467 (2026-12-29) — what a friend who collects the order pays:** no schema change. `BuyerOrderOut.due_at_pickup_agorot` is the sum in the message "שיתוף פרטי האיסוף", on a confirmed or ready pickup only; null when the order is marked paid, a payment was logged, the business asks for money ahead, or the price is not final (`product_order_paid.due_at_pickup`).

> **MEH-4199 stage 3a (2026-12-03) — the business's own payment link on an unpaid order:** no schema change. `BuyerOrderOut.prepay_link` (`GET /product-orders/status` and the other buyer reads) carries the business's stored prepay link (`schemas/payment_link.prepay_link` of `payment_info`) only while the order is owed (`product_order_paid.is_owed`: taken on and not marked paid), the business's `payment_info.timing` is `advance`/`deposit`, and the total is exact (no estimate line, or `final_total_agorot` set); otherwise null; `prepay_timing` carries `advance`/`deposit` with it. Both read the business's current `payment_info`, not terms stored on the order. The order page shows it as the same "מעבר לתשלום" button as the shop page, with the pickup code. The owner's payment reminder (WhatsApp text) puts the link on its own line when the total is exact.

> **MEH-4205 (2026-12-03) — the owner's view names a place only when it tells orders apart:** no schema change. `business_view` (the owner's `GET /producers/me/product-orders` and every owner action that returns an order) now returns `place_label` as null when it equals the business's only place of that kind (one `kind=pickup` point → its text; one delivery zone → its name; `order_places.only_places`, read once per list). Two or more places, or an order whose place is gone (its kept text differs from the place left), keep it. The buyer's view is unchanged. The owner's order card shows the line "נקודת איסוף / אזור משלוח: …" under the slot.

> **MEH-4186 (2026-12-03) — a delivery at the shared hours names its city's zone:** no schema change. The owner's hours card writes only shared delivery hours (`zone_name` null), so such a delivery used to be stored with `place_label` null. `order_places.order_place` now takes the zone of the buyer's city (`order_delivery_days.city_days(...).zone`, via `_city_zone` in `services/product_order_create.py`) and writes it to `place_label` only. `delivery_zone_name` stays the slot's (null for shared hours), because the per-slot cap, a change of time and a weekly repeat match orders to slots by it. Pickup orders and cities in no zone are unchanged (null). When an owner adds a delivery at a shared hour for a city whose zone has hours of its own (MEH-4207 lets her pick any hour), the label is that zone while the slot stays shared.

> **MEH-4197 stage 2b-3b (2026-12-03) — a renamed or deleted delivery zone:** no schema change. `DeliveryZoneIn` takes optional `previous_name` (not stored), which the owner's zone editor sends only for a zone whose name changed. `services/delivery_zones.py` `sync`, when the body sends `delivery_zones`: a rename (`previous_name` was a zone and is not one now) moves `producer_order_windows.zone_name`, `product_order_repeats.delivery_zone_name` and open future `product_orders.delivery_zone_name` to the new name (`place_label` keeps the name as placed); a zone that is gone (or delivery turned off) sets the windows' and repeats' zone to NULL, business-wide; orders keep it. A rename without `previous_name` reads as delete and add. `product_order_menu.windows` (the owner's `GET /producers/me/order-windows`, the admin on-behalf week and the public menu) reads a window whose zone is gone as business-wide, so rows written before this never offer a dead zone or fail the next save with 422.

> **MEH-4187 stage 2b-2b (2026-12-02) — one week for every pickup point, own hours by choice:** no migration. A pickup window with no point (`location_id` NULL) now applies to every `kind=pickup` point of the business that has no windows of its own (`order_places.expand_to_points`, called by the order menu); a point with its own windows uses only those. A window at a point that is gone or no longer `kind=pickup` offers nothing. `GET`/`PUT /producers/me/order-windows` return `pickup_points: [{id, label, city}]` (the business's `kind=pickup` rows, oldest first); `PUT` now drops a window at the business's own non-pickup location instead of answering 422 (a point turned branch keeps the save working); another business's or an unknown id is still 422. The dashboard card lists the points, with "שעות אחרות לנקודה הזו", when there are 2+ points or a point still holds hours of its own. `services/order_date_filter.py` (the listing's "open on this date") reads the same expanded week. **A business with exactly one pickup point** now gets that point on every pickup slot and on each pickup order (`place_label`), where before the slot had no place. Delivery and zone windows are unchanged. Since MEH-4206, "pickup point" in this note also covers `kind=market_stand`. **Not reconciled yet:** `producer_locations.pickup_days` (read by `services/next_handover.py` and `services/chat_business_context.py`) is a second per-point schedule; for orders the windows win.
>
> **MEH-4206 (2026-12-03) — a market stall is an order pickup place:** no schema change. `order_places.ORDER_POINT_KINDS` (`pickup`, `market_stand`) is the one list of location kinds where a customer collects an order. Every reader that meant "pickup point" for orders reads it: the order menu and `pickup_points` (`order_places.pickup_points`, `expand_to_points`), `GET`/`PUT /producers/me/order-windows` (a stall is listed, can hold its own hours, and is not dropped on save), the listing's date filter (`order_date_filter`), the days from the order hours on `GET /producers/{id}` and in the business chat, and "האיסוף הבא" (`next_handover`). A branch is still never a pickup place. This reverses the MEH-4198 line below that kept a market stand's own days.

> **MEH-4198 stage 3a (2026-12-03) — one schedule per pickup point:** no migration, no new field. When the business takes site orders (`takes_site_orders`), `GET /producers/{id}` replaces each `kind=pickup` point's `pickup_days` with the weekdays of its pickup windows (its own, else the shared week, via `order_places.point_days` → `expand_to_points`), Sunday first, before `upcoming` is computed, so "איסוף ביום…", "האיסוף הבא" and the order form name the same days. The business chat (`chat_business_context.facts`, `point_days`) reads the same. A point with no pickup windows keeps its stored `pickup_days`; a WhatsApp-only business and the list endpoint are unchanged (a market stand was too, until MEH-4206). The owner's location editor shows a link to "מתי מוסרים הזמנות" instead of the day picker for such a point (the cutoff picker stays).

> **MEH-4191 stage 2b-2c (2026-12-02) — the buyer picks the pickup point:** no API change. When the pickup slots of the order menu are at two points or more, the order sheet asks "מאיפה לאסוף?" first, shows only that point's slots, and sends `pickup_location_id` with `POST /product-orders`, so two points open at one hour are no longer one ambiguous time.

> **MEH-4196 stage 2b-3a (2026-12-03) — the cap per slot counts per place:** no migration. `auto_confirm_slot_cap` ("עד כמה הזמנות בכל מועד") now counts open orders per start, kind **and** place (`order_places.SlotLoad`): a slot at a pickup point or delivery zone is full when that place's orders plus the orders of the same kind with no place at that hour reach the cap (a delivery with no zone never fills a pickup point). A slot with no place still counts every order of its hour, so a business without points is unchanged. The order menu, the listing's "open on this date" filter and auto-confirm all use it.
>
> **Full slots shown (2026-12-15, MEH-3216 follow-up):** no migration. `GET /producers/{producer_id}/order-menu` (and the owner preview) gains `full_slots: list[OrderMenuSlotOut]` (default `[]`): the slots the business's cap per slot has filled, counted as the menu always counted them (`product_order_menu.open_and_full_slots`, per place since MEH-4196). Empty when she set no cap. `slots` is unchanged and stays the only orderable list; `POST /product-orders` on a full slot still answers 409. The MCP `get_order_menu` reads `slots` only.

> **"לעדכן אותי במייל אם יתפנה" on a full time (2026-12-15, MEH-3216 follow-up):** table `product_order_slot_alerts` (revision `e4b8c1d7a2f6`: `user_id` FK users CASCADE, `producer_id` FK producers CASCADE, `slot_start` / `slot_end` naive UTC, `fulfilment`, `location_key` (the pickup point's id or ""), `zone_name` (or ""), `created_at`; UNIQUE (user_id, producer_id, slot_start, fulfilment, location_key, zone_name); index on `producer_id`). A row means "still waiting"; it is deleted when its email is owed or its time begins. All three routes 404 while `PRODUCT_ORDERS_ENABLED` is off.
> - `GET /producers/{producer_id}/slot-alerts/mine` 👤 any signed-in user, 120/minute → `{"alerts": [{start, end, fulfilment, location_id, zone_name}]}`: the times of that business the caller waits for.
> - `PUT /producers/{producer_id}/slot-alert` 👤 verified email only (403 otherwise), 30/hour, body `{start, fulfilment, location_id?, zone_name?}` → 204, idempotent. 404 `slot_alert_not_on_menu` when the business takes no orders or the time is not on its menu; 409 `slot_alert_slot_open` when the time is open (order it); 409 `slot_alert_cap` at 10 waiting times per account (`MAX_OPEN_SLOT_ALERTS`).
> - `DELETE /producers/{producer_id}/slot-alert?start&fulfilment&location_id&zone_name` 👤, 30/hour → 204, the caller's own row only.
> - The send (`services/product_order_slot_alerts.notify_freed`, decided by state, on the 2-minute order tick after expiry, `scheduled_job("product-orders-slot-alerts")`): rows whose time has begun are dropped; a row whose time is open again (an order cancelled, declined or expired, the cap raised) is deleted (`DELETE … RETURNING`) and one `email_outbox` row per verified buyer is owed in the same transaction (kind `slot_freed`). The email says the place is not held. Ordering off: no email, the rows stay.
> - `services/product_order_slot_alerts.waiting_count(db, producer_id)`: buyers waiting for a full time of that business. `GET` and `PUT /producers/me/order-settings` return it as `slot_alerts_waiting` (int, default 0), shown in the orders tab's advanced settings when above 0.

> **MEH-3684 — a guest's device is remembered (23/12/2026):** `POST /product-orders/phone-known` `{phone}` → `{known}` (60/min, `no-store`, 404 while the flag is off): may this browser order to this phone without a code. `POST /product-orders` and `POST /product-orders/custom` set the HttpOnly cookie `__Secure-order_phone` when a guest's code was spent, and accept a missing `code` when that cookie proves the same phone within 30 days. No schema change. Rules and risks: [SECURITY.md](./SECURITY.md) §21.
>
> **MEH-3263 — on-site ordering, stage 2b (14/11/2026):** the order itself, still behind `PRODUCT_ORDERS_ENABLED` (every route 404 while off). Revision `f7c1a5e9b3d2`: table `product_order_phone_codes`; seven nullable columns on `product_orders` (above); three partial UNIQUE indexes — `(producer_id, pickup_code) WHERE status IN ('confirmed','ready')`, `idempotency_key`, `status_token_hash`. **Buyer routes** (`routers/product_order_buyer.py`): `POST /product-orders/phone-code` `{producer_id, phone}` sends a six-digit WhatsApp code (template `producer_otp_v1`) only for a business that takes orders now; 3 codes an hour and 8 a day per phone (MEH-4900) and 500 a day site-wide, both counted in the table; 503 when WhatsApp is not configured (no code, no order). Only `HMAC-SHA256(server secret, phone:code)` is stored; 10 minutes, 5 wrong tries (each committed before the 422), single use. `POST /product-orders` `{producer_id, items[{product_id, qty}] (≤30, qty 1..99), fulfilment, slot_start, customer_name, phone, code, delivery_city?, delivery_address?, note?, age_declared, idempotency_key (UUID)}` → 201 with the buyer view plus `status_token` (shown once). A guest and a logged-in buyer take the same path; both prove the phone (since MEH-3680, except a logged-in buyer ordering to her own verified phone). **The request carries no price**: every line is priced from `products` (a range is stored at its high end and marked an estimate; a weighed product is always an estimate), `estimated_total_agorot` is goods only, and `delivery_fee_agorot` comes from the business's existing delivery facts (`delivery_areas.delivery_fee` for the city, else `producers.delivery_fee`, zeroed at `free_delivery_above`; whole shekels → agorot). Refusals: 404 business not taking orders · 422 wrong/expired/used code, alcohol without the age declaration · 403 two no-shows on the phone in 90 days · 409 three open orders on the phone, 200 open orders on the business, slot no longer offered, a product no longer orderable, below the minimum, alcohol in a night slot, city not served / no published fee, an idempotency key that belongs to another request. A retry with the same key, phone and business within 10 minutes returns the same order and the same token. Auto-confirm (business setting + per-slot cap + no estimated line) moves the order to `confirmed` as `system` and assigns a pickup code. `POST /product-orders/status`, `POST /product-orders/status/cancel`, `POST /product-orders/status/accept-change` take `{token}` or — logged in — `{order_id}` in the **body** (never the URL) and answer with `Cache-Control: no-store`; the buyer view masks the phone, omits the street address, shows `pickup_code` only while the order is `confirmed`/`ready`, and stops answering 30 days after the order closed. A buyer cancels freely while `pending`/`change_proposed`, and a `confirmed` order until `cancel_cutoff_hours` before the slot. `GET /users/me/product-orders` lists the logged-in buyer's orders (50, newest first). **Business routes** (`routers/product_order_business.py`, own business only, another's order is 404): `GET /producers/me/product-orders?status=&limit=&offset=` and `POST /producers/me/product-orders/{order_id}/confirm` `{final_total_agorot?}` (required when a line is an estimate) · `POST /producers/me/product-orders/{order_id}/decline` `{note?}` · `POST /producers/me/product-orders/{order_id}/propose-change` `{slot_start?, total_agorot?, note}` (the slot must be one of the business's own windows) · `POST /producers/me/product-orders/{order_id}/ready` · `POST /producers/me/product-orders/{order_id}/handed` `{pickup_code?}` (a wrong code is 409) · `POST /producers/me/product-orders/{order_id}/no-show` (only after the slot ended) · `POST /producers/me/product-orders/{order_id}/cancel` `{note?}` · `GET /producers/me/product-orders/customers` (MEH-3561, 30/min, `no-store`) → `{customers:[{name, phone, order_count, last_order_at}]}`: one row per phone, the newest order's name, newest buyer first, at most 2,000; declined / expired / cancelled orders and orders whose phone was erased with a deleted account do not count. The business view carries the full phone and address and never the pickup code. Every move goes through `services/product_order_state.py`; the system may now also cancel an open order, used only when a buyer deletes her account (`services/product_order_privacy.py`: open orders cancelled, name / phone / address / note / token removed from all of them, rows kept). Order creation locks the phone (advisory lock) and then the business row; the delete guard of MEH-3262 now locks the same row. Not in this stage: any message to the business or the buyer about an order, the 24-hour expiry timer, the purge of closed guest orders (moved to stage 6), any screen. **Review fixes (same PR):** `confirm` and `accept-change` answer 409 once the (proposed) slot has started, so an order can never be confirmed late and then reported as a no-show. `final_total_agorot` on confirm is accepted **only** when a line is an estimate and only up to `estimated_total_agorot` (the figure the buyer saw); a higher total, or any change to a fixed price, goes through propose-change and the buyer's acceptance (422 otherwise). `expires_at` is stored but not yet enforced: the timer that moves a stale `pending` / `change_proposed` to `expired` is stage 3. A goods total above 100,000 ₪ → 409. The proposal columns are cleared on every move out of `change_proposed`. A buyer cancelling a packed (`ready`) order gets the same 409 as past the cutoff. `POST /product-orders/phone-code` is 5/hour per IP. `GET /users/me/product-orders` deliberately has no 30-day stop: it is the account's own history; the stop applies to the guest link. **Known gaps, accepted for now:** deleting an account erases the phone from its orders, so its no-show count restarts (a keyed phone hash on no-show rows is listed for stage 6); a town in no list is asked for again from the list (MEH-4467), except in an order the business writes itself and in a week of a repeat order, where a nationwide business accepts it as written (the list holds ~110 cities, not every moshav; the business reads the city and can decline; the customer UI of stage 5 sends the city from the picker).

> **MEH-3216 stage 5c — the price before sending:** `POST /product-orders/quote` `{producer_id, items[{product_id, qty}] (≤30), fulfilment, delivery_city? (required for a delivery)}` → `{subtotal_agorot, delivery_fee_agorot, total_agorot, has_estimate}`. The same pricing as `POST /product-orders` (`services/product_order_create.py::order_lines`, a range at its high end; the fee from `services/product_order_delivery.py::quote`) and the same Hebrew refusals for what a quote can know: 404 business not taking orders, 409 a product no longer orderable, below the minimum, above 100,000 ₪, city not served / no published fee (since MEH-4231 a city not served answers `{code: "city_not_served", message, params}`, so the sheet can list the served cities and offer pickup; `POST /product-orders` still answers the plain sentence). Since MEH-4467 `POST /product-orders` and `POST /product-orders/custom` can also answer 429 when many buyer orders reach one business within a few minutes (`product_order_create._check_business_burst`); the quote does not know it. Writes nothing; no phone, slot or age check. 60/minute per IP, `Cache-Control: no-store`, 404 while `PRODUCT_ORDERS_ENABLED` is off. Since MEH-4857 (26/12/2026) the answer also carries `free_above_agorot`: the subtotal from which delivery or shipping is free (the city's own threshold when it has one, else the business's), or null for pickup, a free fee or no threshold. The order sheet shows "עוד X ₪ למשלוח חינם" from it.

> **MEH-3296 — on-site ordering, stage 3: messages and timers (15/11/2026):** still dark behind `PRODUCT_ORDERS_ENABLED`. Revision `a8d2c6f4e1b7` on `f7c1a5e9b3d2`, additive: table `product_order_notifications` (an **outbox**: one row per message an order owes, UNIQUE per order × kind × channel, so a retry or a double move never writes a second). Every status move writes its rows **in the same transaction** through `services/product_order_outbox.py::on_status`, called from `product_order_state.py` (`apply_transition` and `record_created`). What is owed: new order → WhatsApp + email to the business, and a reminder after 4 active hours if still pending; confirmed → WhatsApp to the buyer, plus "מחר" 24 h before the slot when the slot is at least 26 h away; change proposed, declined / expired / cancelled by the business → WhatsApp to the buyer; cancelled by the buyer → email to the business. An account deletion sends nothing to the buyer. **Dispatcher** (`dispatch_due`, at least once): picks due `pending` rows with `SKIP LOCKED`, sends, marks, commits per row; a 5xx / network failure retries after 5 min doubling, up to 5 tries; a 4xx (e.g. a template Meta has not approved) is final `failed`; a row more than 6 h late is `skipped`, and a reminder whose order moved on is `skipped`. Test businesses and test buyers are never messaged (`is_test`). The buyer link is `/he/order/{id}#t={token}`: the token sits in the fragment, never sent to a server. **Shabbat and chagim** are computed from the Hebrew calendar (`services/hebrew_calendar.py`, arithmetic, no library, Israel one-day festivals): rest runs 14:00 on the eve to 21:00 on the day, adjacent days merged. The 24-hour answer window and the 4-hour reminder count only hours outside rest (`product_order_clock.active_deadline`), and the answer window never runs past the slot's start (`answer_deadline`, MEH-3956; for a proposed change, the proposed slot's start); no hand-over slot is offered inside rest; a Shabbat-observant business gets no message during rest (postponed to its end) and takes no new order then (409 "ההזמנות נפתחות שוב במוצאי שבת"). **Timer** (`services/product_order_sweeper.py::expire_due`): moves `pending` / `change_proposed` past `expires_at` to `expired` as `system`. Both run every 2 minutes in the app scheduler, each step guarded on its own, and the job is registered **only while the flag is on**. An order the business auto-confirms tells the business by email only ("הזמנה חדשה התקבלה ואושרה"; the WhatsApp template asks for approval, so it is not sent). The business WhatsApp goes to `producers.phone` in international form; a landline gets email only. The account-deletion case is recognised only when the system cancels with its own note. The six WhatsApp templates (`ProductOrder*V1` in `whatsapp_templates.py`; WhatsApp Manager shows five as UTILITY and `product_order_change_v1` as MARKETING, MEH-3596; since 08/12/2026 a proposed change is sent on `product_order_change_v2`, approved as UTILITY, MEH-4157) must be approved by Meta before buyers get messages; until then those rows end `failed` and the business still gets its email. Not in this stage: the purge of closed guest orders (stage 6), any screen.

> **MEH-4424 — order destinations, schema only (08/12/2026):** revision `4adbd83a87df` on `e8a4c2f6b1d9`, expand-only: two new tables. `producer_order_destinations` = extra places a business's new orders go besides its own route (a staff member's phone or email, a branch tied to one pickup point, a backup at step 2). `product_order_destination_deliveries` = one message per (order, kind, destination), the same outbox shape as `product_order_notifications` in its own table, because swapping that table's unique index would break the running code's `ON CONFLICT` during a deploy. The engine (`services/order_destination_outbox.py`) and four admin routes (removed 26/12/2026, MEH-4856) came in the next PR: `_owe_born` in `product_order_outbox.py` also owes each live destination (step 1 now, step 2 at the owner's 4-hour reminder, a pickup point's destination only for that point's orders, a revoked staff member's never); a buyer's cancel is owed to the email destinations that were sent the order; the order tick runs `dispatch_due` of both lanes. Three address failures pause a destination (`pause_reason="failures"`; the owner removes it and adds it again), an opt-out pauses it at once (`"opted_out"`, final). Design and edge cases: [ADR-045](./decisions/ADR-045-order-delivery-routes.md).

> **MEH-4467 — the language of an account (27/12/2026):** `users.locale` (varchar 2, **NULL**able, no default, no backfill, CHECK on the shape `^[a-z]{2}$`), migration `a8d4f2c6e913`, expand-only. The language of the site the account last used while signed in, for emails that come later with no page to read it from: a product is back, an order time freed up, a cart, what a block cancelled. `PUT /users/me/locale?locale=he|en` writes it (204); a missing or unknown value changes nothing. The page sends it only when `GET /auth/me` answers another one (`frontend/lib/account-locale.js`). NULL reads as Hebrew. It goes with the account when she deletes it.

> **MEH-4467 — sign-ups in the language of the site (27/12/2026):** `registrations.buyer_locale` and `delivery_waitlist.buyer_locale` (varchar 2, **NULL**able, no default, no backfill, CHECK on the shape `^[a-z]{2}$`), migration `c5b9e3a7f2d8`, expand-only. Neither needs an account, so `users.locale` can't answer for them. `POST /events/{id}/registrations`, `POST /experiences/{id}/registrations` and `POST /producers/{id}/delivery-waitlist` take `?locale=he|en`; an unknown value is dropped (NULL), and NULL reads as Hebrew. The emails follow the site she used last: a repeated sign-up or delivery request changes it, also when nothing else is written. A sign-up through an AI app keeps the language of her earlier sign-up for the same event or workshop, and otherwise stores NULL. It goes with its row (30 or 180 days for a sign-up). The business's own emails stay in Hebrew.

> **MEH-4467 — order emails in the language of the site (27/12/2026):** `product_orders.buyer_locale` (varchar 2, **NULL**able, no default, no backfill, CHECK on the shape `^[a-z]{2}$`, so a new language needs no migration), migration `f1a6c3d8e2b5`, expand-only. `POST /product-orders` and `POST /product-orders/custom` take the query parameter `?locale=he|en`; an unknown value is dropped (stored NULL), never a 422, and NULL reads as Hebrew. It is a query parameter and not a body field so that a page newer than the server still sends orders: the body refuses unknown fields. An order the business typed in stores NULL; a week made from a weekly order copies the first order's value. It decides the language of the emails and the WhatsApp messages to the buyer, and the `/en` of the link in them; while Meta refuses an English template the Hebrew one goes out. The business and the admin stay in Hebrew.

> **MEH-4066 — the buyer's order emails (30/11/2026):** revision `b3e7f1a9c5d2` on `253d84bdd6cf` widens the `kind` CHECK of `product_order_notifications` with `received` and `closed_email` (expand-only; downgrade deletes those rows first). A buyer **with an account** is now owed, by **email** only: `received` at birth (subject "ההזמנה נשלחה ל{business}", what she ordered, slot, total, the order link; `skipped` as `not_relevant` once the order is no longer `pending`), and `closed_email` on `declined`, `cancelled` by the business or `expired` (subject per status, the business's note when there is one, the order link; not on her own cancel, which stays `buyer_cancelled`; since 31/12/2026 an email of this kind is written for her own cancel too, on since 1/1/2027, `BUYER_CANCEL_EMAIL_OPEN` in `product_order_outbox.py`). The `confirmed` email (MEH-4008) now lists the items ("מה הזמנתם:", `qty × name · variant`). Both new kinds need a **verified** email (`no_address` otherwise); a guest gets none of them by email (since 28/12/2026, MEH-4467, a buyer with no proven address is owed `received` by WhatsApp instead). Two kinds and not an email channel on `closed`: during the deploy overlap the older dispatcher would send a (`closed`, `email`) row as a second WhatsApp; on an unknown kind it raises, so the row ends `failed` and nothing wrong is sent. `GET /producers/me/product-orders/customer-messages` returns both new rows (`received` first, `closed_email` after `closed`).

> **MEH-4113 — "ההזמנה מוכנה" (01/12/2026):** revision `c4f2a8d6e1b9` on `b3e7f1a9c5d2` widens the `kind` CHECK of `product_order_notifications` with `ready_email` and `ready` (expand-only; downgrade deletes those rows first). A move to `ready` owes **every** buyer the WhatsApp `ready` (template `product_order_ready_v1`, UTILITY, approved 01/12: business, pickup or delivery, day, window, the order link), and a buyer **with an account** also one email `ready_email` (subject "ההזמנה מ{business} מוכנה", pickup or delivery wording, slot, items, the order link, and "לתשלום" unless `paid_at` is set; `no_address` without a verified email). Both are `skipped` as `not_relevant` once the order is no longer `ready` or its `slot_end` has passed. `GET /producers/me/product-orders/customer-messages` returns `ready` after `day_before`, then `ready_email`.

> **MEH-4296 — several orders at once (16/12/2026):** no schema change. 👤 `POST /producers/me/product-orders/bulk` `{action: "confirm"|"ready", order_ids: [UUID, 1..50]}` (owner or order staff, the action rate limit) → `{orders: [BusinessOrderOut], skipped: n}`. Each id runs the same move as its own button (`business_confirm`, `business_simple_move` to `ready`) inside a savepoint, with the same messages; an order of another business, one the move is not open to, or a day order with no agreed hour is left as it was and counted in `skipped`. A repeated id counts once. More than 50 ids → 422 in Hebrew (`BULK_ORDERS_DETAIL`). `Cache-Control: no-store`. Tests: `tests/test_meh4296_bulk_orders.py`.

> **MEH-4858 — "בית העסק ראה את הבקשה" (26/12/2026):** `product_orders.seen_at` (timestamptz, nullable, no backfill), migration `b581d5ac8774`, expand-only. 👤 `POST /producers/me/product-orders/seen` `{order_ids: [UUID, 1..50]}` (owner or order staff via `require_order_access`, so an admin gets 403 and her look never counts; 60/minute; `no-store`) → `{seen: n}`: stamps `seen_at` on the ids that are this caller's visible orders, still `pending` and not seen before; the first time is kept. The dashboard's order card, and a closed row in "מחכות לטיפול", send it once half of it is on screen (`frontend/lib/use-order-seen.js`, cards seen together in one request). The buyer's view carries only `seen_by_business` (bool), never the time; the order page shows it under "נשלחה" while the order waits. Tests: `tests/test_meh4858_order_seen.py`, `frontend/__tests__/OrderSeen.test.jsx`.
> **MEH-4467 — what became of an order the business waits on (24/12/2026):** revision `b3f7c9e2a4d6` on `a6d2f8b4c1e7` widens the `kind` CHECK of `product_order_notifications` (`change_accepted`, `expired`, `change_unanswered`, `change_email`) and of `product_order_destination_deliveries` (the first three); expand-only, downgrade deletes those rows first. The business, and every extra email address that got the order, is now owed one email when the buyer accepts its change or price, when an order expires unanswered, and when it expires with the business's change unanswered. A buyer **with an account** gets `change_email` when the `change_proposed` WhatsApp cannot reach her (same rule as `ready_email`); a guest has no address on file. Texts: `ORDER_NEWS`, `CHANGE_EMAIL` in `backend/app/services/product_order_copy.py`. Tests: `tests/test_order_answer_emails.py`.
> **MEH-4345 — "מוכנה" / "בוטלה" by WhatsApp only (06/12/2026):** a move to `ready`, and a close (declined, cancelled by the business, expired), owe the buyer only the WhatsApp (`ready`, `closed`). `ready_email` / `closed_email` are owed by `_fall_back_to_email` in `backend/app/services/product_order_outbox.py` when that WhatsApp row ends without reaching a buyer with an account (`opted_out`, `unconfigured`, or `failed` for good); a retry that is still pending owes nothing yet. No schema change: both kinds stay in the CHECK. `GET /producers/me/product-orders/customer-messages` no longer lists those two emails.

> **MEH-4467 — a reminder of a change nobody answered (31/12/2026):** revision `f3a8c1e6d4b9` on `c5e8a2f7d1b4` widens `product_order_notifications_kind_check` with `change_waiting` (expand-only; no row changes; downgrade keeps the rows of the kind and brings the narrower CHECK back NOT VALID). A move to `change_proposed` owes the buyer one WhatsApp about four active hours later, never at night, dropped once she answered or with less than half an hour left. Owed only while `ORDER_BUTTONS_LIVE` is on (`backend/app/services/product_order_whatsapp_buttons.py`): the template has no version without a button.

> **MEH-4467 — the buyer is told what ran out (27/12/2026):** `product_orders.removed_items` (jsonb, nullable, no backfill), migration `c7d2e9f4a1b6`, expand-only; it also widens `product_order_notifications_kind_check` with `items_removed`. "נגמר" for a day writes `[{name, variant_name, qty, price_unit}]` on every order that only lost a line (pending, confirmed, ready). The buyer's view carries it as `removed_items` ([] = nothing) and the order page lists it. A confirmed or ready order of an account with a verified address also owes one `items_removed` email, five minutes later, listing all that came off so far; a product removed after it was sent owes it again. A guest, and an order the business added itself, get no email. The `sold-out` answer gains `emailed` (how many buyers the site emails). Downgrade keeps the rows of the new kind (the narrower CHECK comes back NOT VALID). Tests: `tests/test_meh4296_sold_out_day.py`, `frontend/__tests__/PrepSoldOut.test.jsx`, `frontend/__tests__/OrderStatusPage.test.jsx`.

> **Order edit — the business changes a confirmed or ready order's lines (26/12/2026, Refs MEH-3962):** no schema change. 👤 `PUT /producers/me/product-orders/{order_id}/lines` `{seen: [{line_id, qty}], keep: [{line_id, qty}], items: [OrderLineIn], free_items: [FreeLineIn], final_total_agorot?}` (owner or order staff, 120/hour; another business's order → 404) → `BusinessOrderOut`. `seen` is the order the form was opened on: any difference → 409 `order_edit_line_gone`, so a change made meanwhile is never undone. A line not in `keep` comes off; a kept line keeps the price it was ordered at; an added menu line is priced from the product. Totals move by the change; `final_total_agorot` is required (409 `order_edit_needs_final_total`) when a final price was set and the change touches an estimate. `paid_at` is settled again (`settle_after_edit`). Refused with 409: a pending, closed, `change_proposed` or custom order, no line left, a stale line id, the day's stock limit (only for a product the edit takes more of), alcohol with no age declaration, over 20 edits. One `product_order_events` row (same status, the change in `note`), returned as `edit_note` by `GET …/{order_id}/history`. The buyer gets no message. `OrderLineOut` gained `id`. Tests: `tests/test_order_edit_lines.py`.
>
> **The edited order's delivery (01/01/2027, Refs MEH-4821):** no schema change. 👤 `GET /producers/me/product-orders/{order_id}/free-delivery` (the business or its order staff, 120/hour, `no-store`; another business's order → 404) → `{free_above_agorot: int|null}`: the products' sum from which this order stops paying delivery, null when it pays none or nothing makes it free. The edit form shows the coming total with it.

> **MEH-4035 — "מתעכבים?", a later hour (27/12/2026):** migration `c4a9e7d2b6f3`, expand-only: `product_orders.late_from_start` (nullable), the first agreed hour. 👤 `POST /producers/me/product-orders/{order_id}/late` `{starts: "HH:MM"}` (owner or order staff, 120/hour; another business's order → 404) → `BusinessOrderOut`. The new hour goes to `handover_start/end`, the window keeps its length and `slot_*` does not move. Refused with 409: not `confirmed` (`order_late_closed`), a parcel or a day order with no agreed hour (`order_late_no_hour`), over 20 edits; with 422: not later (`order_late_not_later`), past midnight (`order_late_other_day`), a rest hour. `BusinessOrderOut` and the buyer's order carry `late_from {start, end}`; `GET …/{order_id}/history` marks the row `late`. The buyer's time to cancel runs from the new hour, so a delay can open it again: the hour she agreed to changed. A buyer with an account gets `late_email`. Tests: `tests/test_order_late.py`.

> **MEH-4467 — an order that changed, and a parcel on its way (02/01/2027):** migration `a7c4e1b9d5f3` on `d4b8e2a6c9f1`, expand-only: `product_orders.tracking_number` (varchar 60, nullable), and `product_order_notifications_kind_check` gains `shipped`, `late`, `edited`, `edited_email`. "Handed" on a parcel is the day it left: `POST …/{order_id}/handed` also takes `tracking_number`, and 👤 `PUT /producers/me/product-orders/{order_id}/tracking` `{tracking_number}` (owner or order staff, 120/hour; another business's order → 404) adds, corrects or takes it off afterwards. 409 `order_tracking_not_sent` when it is not a parcel that left; 422 `order_tracking_invalid` (letters, digits, `/`, `-`, spaces, 4 to 60). `BusinessOrderOut` and the buyer's order carry `tracking_number`; it is erased with the delivery details. "איך היה?" about a parcel goes a day after the business's transit days (5 business days when not given), and `review_url` is null on the day it leaves. **Three switches, all off, decide the new messages:** `ORDER_UPDATES_LIVE` (`services/product_order_update_message.py`): a delay, a sold-out product and an edit of a confirmed or ready order each owe the buyer one WhatsApp (`product_order_updated_v1`), and an email only when it cannot reach her; off, a delay and a sold-out product owe the email they owed before, and an edit owes nothing. `SHIPPED_MESSAGES_LIVE` (`services/product_order_handed_message.py`): the buyer of a parcel gets `shipped` by WhatsApp, and by email to a verified address. `REVIEW_WHATSAPP_LIVE` (same file): a guest is asked "איך היה?" by WhatsApp (`product_order_review_v1`), once per business. An order the business added itself owes none of them. A row owed while a switch was on and due after it went off is `skipped` (`switched_off`). The screens read the same switches from `frontend/lib/server-constants.json`. Tests: `tests/test_order_after_hand_over.py`, `tests/test_order_message_matrix.py`.

> **MEH-4467 — a buyer asks to move a confirmed order (02/01/2027):** migration `c3f8a2d7e6b1` on `a7c4e1b9d5f3`, expand-only. **Switched off:** while `MOVE_REQUESTS_LIVE` (`services/product_order_moved.py`) is `False`, `can_ask_change` is false, both buyer routes answer 409 `order_ask_not_possible`, and none of the three kinds is owed or sent (`switched_off`). Adds six columns on `product_orders` (`asked_slot_start`, `asked_slot_end`, `asked_address`, `change_asked_at`, `change_answer`, `change_asks`), and the outbox kinds `change_asked`, `change_answered`, `answered_email` (`change_asked` also for the business's extra destinations). `POST /product-orders/status/change-options` `{token | order_id}` → `{slots: [{start, end}], address: bool}`: the times on offer now that suit the order's place and products, and whether another address may be asked for. `POST /product-orders/status/ask-change` adds `{slot_start?, delivery_address?}` (30/hour, three requests to an order): same way of handing over and same city, so the price does not move. The order stays as it is; the business gets a WhatsApp and an email (the address in the email only). 409 `order_ask_not_possible` when it is not `confirmed`, a request waits, the time passed or three were asked; 409 `order_slot_gone`; 422 `order_ask_nothing`. 👤 `POST /producers/me/product-orders/{order_id}/change-request/answer` `{accept, asked_at}` (owner or order staff, 120/hour; another business's order → 404): `asked_at` is the request's own, so an old card gets 409 `order_request_gone`; a yes checks the day's stock again (409), moves `slot_*` or `delivery_address`, clears a delay and the arrival answer, and owes the reminders of the new time. She gets one WhatsApp either way, an email only when it cannot reach her. An order moved on to `ready`/`handed` with a request open counts as a no. `GET /producers/me/product-orders?to_answer=true`: what waits for the business, `pending` orders and open requests (the board's once-a-minute check). Both views carry `change_request`; the buyer's also `can_ask_change`, and never the address she typed. Not for a custom request's day, a parcel's day, or an order the business added (`services/product_order_move_request.py`).

> **MEH-4296 — "נגמר" for a day (16/12/2026):** no schema change. 👤 `POST /producers/me/product-orders/sold-out` `{product_id, day, order_id?}` (owner or order staff, the action rate limit; a day before today or more than 90 days ahead in Israel → 422 `sold_out_day_out_of_range`; another business's product → 404) → `{changed: [BusinessOrderOut], closed: [BusinessOrderOut], asked: [BusinessOrderOut], skipped: n, marked: bool}`. Every `pending` / `confirmed` / `ready` order of this business whose slot falls on that Israel day loses its lines of the product (`product_order_items` rows deleted) and `estimated_total_agorot` (and `final_total_agorot` when set) goes down by what they cost; an order that held only that product is declined (pending) or cancelled (confirmed, ready) with the note "אזל המלאי של …" and the usual closed message. Skipped: `change_proposed` orders, an order with a payment marked or logged, an order whose total is a sum the buyer agreed to (MEH-4467: it may already leave the product out), and an order whose weighed line has a final price already (unless that line is all it holds: then it is closed). The delivery fee is not recomputed. The owner's call also sets `products.in_stock = false`; a staff member's does not. Each order in its own savepoint (`backend/app/services/product_order_sold_out.py`). No buyer message for a line taken off: the owner's screen offers a WhatsApp text.

> **MEH-3624 — "איך היה?" email (21/11/2026):** revision `e0436e1e20e3` on `d6a8c0e2f4b5` widens the `kind` CHECK of `product_order_notifications` with `review_request` (expand-only; downgrade deletes those rows first). A move to `handed` owes an **email** to a buyer **with an account**, 24 h later (`REVIEW_REQUEST_AFTER`): subject "איך היה אצל {business}?", body with the verified-review link from `services/review_invite.py` (`?rt=`, MEH-3620). At most **one per buyer per business, ever** (a second order from the same place is `asked_before`). At send time it is `skipped` when the order is not `handed` or the business is not `approved` (`not_live`), the buyer has no **verified** email (`no_address`), she is blocked or owns the business (`not_eligible`), or she already has a review of that business (`already_reviewed`). Rolling the backend back past this revision without the downgrade: close the owed rows first (`docs/release/ROLLBACK.md` §2b step 6). A guest gets no email; her order page shows "כתבו ביקורת". No WhatsApp: that needs a new Meta template.

> **MEH-2903 — `alembic_lineage` (11/11/2026):** boot bookkeeping, not app data. `alembic_version` stores only the current head, so an older image booting on a newer database (a backend rollback) cannot tell its own head is an ancestor of the database's revision. `backend/scripts/migrate_on_boot.py` (the only writer) records the image's whole revision chain here after every successful `upgrade head`; an image whose database is ahead of it takes rollback mode only if its own head is listed here, and otherwise fails the boot naming both revisions. Nothing in `app/` reads or writes it. Migration `19ac967d78fb`; **`EXPECTED_TABLES` 49 → 50**.

> **MEH-2528 — `retired_slugs` (28/10/2026):** tombstones for public business URLs. A business delete is a hard delete, so its UNIQUE `producers.slug` used to be free at once and the next business with the same name inherited every `/p/<slug>` link. Now admin delete, owner account delete and an admin slug change/clear write a row (`services/retired_slugs.py`, the only writer), and `_ensure_unique_slug` (`routers/admin.py`) treats a retired slug as taken (`-2`…). A business may take back a slug it retired itself (the row is then removed). Drafts are not retired — never public. `producer_id` = owner of a renamed slug (for a future redirect), NULL for a deleted business. Migration `c3d8e2f1a9b4`; **`EXPECTED_TABLES` 41 → 42**. A deleted business's URL answers **410** and renders the "בית העסק הזה כבר לא במהמקור" page (MEH-2534). Not yet: a 301 from a renamed slug.

> **MEH-2556 — `saved_items` (29/10/2026):** the recipes, events and experiences a user saved to "המועדפים שלי" (parent MEH-2555). Businesses keep `favorites` (FavoriteAlert hangs off it). `item_id` has no FK — it points at a different table per `item_type`; the read path serves only items that still exist and are public, so a deleted/hidden item drops out on its own. One save per item (UNIQUE), three types only (DB CHECK, mirrored by `SAVED_ITEM_TYPES` in models.py — `tests/test_meh2556_saved_items_table.py` fails if the two disagree), account delete cascades. Migration `9c534d477f2b`; **`EXPECTED_TABLES` 42 → 43**. API (MEH-2557): `GET /users/me/saved` → `{recipes, events, experiences}`, newest save first, public items only (recipe published+approved by a live business; event owner approved, past/cancelled kept and labelled by the page; experience `visible_experiences_query`) · `GET /users/me/saved/ids` → `[{item_type, item_id}]` for the hearts' cache · `POST /users/me/saved/{type}/{id}` → 201, idempotent, **404 unless public** · `DELETE` → 200, own rows only, works after the item was hidden; answers `{detail, undo: {saved_at} | null}`, which the POST takes back as an optional `undo` body to restore the place in the list (MEH-3135). All 🔑 (401 for a guest).

> **MEH-2644 — rescue bags, chunk 1 (03/11/2026):** the four tables behind "סלי הצלה" (parent MEH-2643), all dormant until `RESCUE_BAGS_ENABLED`. An offer hangs off a **location**, not a business — a bag is collected at a place, and chunk 2 refuses a location whose `location_precision` is not `exact`. `qty_left` is the counter chunk 2 decrements under `with_for_update` (the group_buys MEH-773 pattern); the `0<=qty_left<=qty_total` CHECK is what makes a lost oversell race a failed transaction instead of negative stock. `pickup_code` is unique **per offer**, not globally — two businesses may both issue 0431 on the same evening, and a global 4-digit code exhausts after 10k rows. Money is integer agorot. **The pilot has no payment** (03/11 ruling): there is no `amount_agorot`, no `paid_at`, and `paid` is not a status — buyers pay at the counter, and re-adding payment later is an expand-phase CHECK widening (ADR-007). Same revision adds `users.rescue_no_show_count` (int NOT NULL DEFAULT 0, server_default so no backfill pass): the second `no_show` inside 30 days blocks new reservations with a 422, and `rescue_orders.status` over the window stays the authority — this column is the cheap counter the gate reads first. Status vocabularies live once in `RESCUE_OFFER_STATUSES` / `RESCUE_ORDER_STATUSES` (models.py) and `tests/test_rescue_migration.py` reds if the revision's literal CHECK drifts from them. Migration `a1c9f3e8d204`; **`EXPECTED_TABLES` 43 → 47**. No endpoints yet (chunk 2), no UI (chunk 4).

> **MEH-2646 — rescue bags, chunk 2: the API (04/11/2026):** eight routes, all **404 while `RESCUE_BAGS_ENABLED` is off**, which is its default — 404 rather than 403 so the feature is not advertised before launch. **No payment endpoint and no amount field exist**: the buyer pays at the counter. `POST /rescue/offers` ✅👤 (approved business, pickup point must be `location_precision='exact'` per MEH-829, `qty_total` 1–20, one active bag per point per day else 409) · `GET /rescue/offers?city=&lat=&lng=` 🌐 (today's active bags with stock with at least 15 minutes of pickup window left — MEH-2713/MEH-2726, the same `RESERVE_CLOSES_BEFORE_END` the reserve guard uses, so reserve refuses the rest with 409 "זמן האיסוף חלף", producer summary, `typical_items`, and `distance_km` to **that pickup point** — deliberately not `haversine_min_km`, which answers "nearest of all the business's locations" and would quote a walk to a branch holding no bag) · `POST /rescue/offers/{id}/cancel` 👤 (cancels every open reservation with it; buyers are **not** messaged yet — a business-initiated WhatsApp needs a Meta-approved template and none exists for rescue) · `POST /rescue/orders` 🔑 (`qty` 1–2 **per buyer per offer**, summed not per-request; `SELECT … FOR UPDATE` on the offer per MEH-773; returns the 4-digit `pickup_code`, unique per offer) · `POST /rescue/orders/{id}/handed` 👤 (second call 409 naming `handed_at`, never a silent 200 — at a counter a repeated tap means the first was not seen) · `POST /rescue/orders/{id}/no_show` 👤 (only after `pickup_end`; now `/no-show`, MEH-3709) · `POST /rescue/orders/{id}/cancel` 🔑 (own order, only before `cancel_until`, returns stock under the same lock) · `POST /rescue/orders/{id}/review` 🔑 (own order, after `handed`, once — `uq_rescue_reviews_order`; MEH-4242: the stars and the comment also become her review of the business through the one writer in `routers/reviews.py`, source="order", moderated, counted in the rating — skipped where the review form would refuse her or where she already reviewed the business; 20/day like the form, comment max 500; since 26/12/2026 the form sends `public`, what its note told her: `false` keeps the rating, the words and the photo with the bag only; bag ratings written before this change are not copied into `producer_reviews`, by decision: their comments were never moderated) · `POST /admin/rescue/users/{id}/clear-block` 🛡️. Adds `users.rescue_block_cleared_at` (migration `b2e6d4a17c93`, no table, `EXPECTED_TABLES` unchanged). **The 422 block counts no-shows from `rescue_orders` inside 30 days and after that stamp — `rescue_no_show_count` is a lifetime display/metrics counter and is NOT the gate**, because it has no window.

> **MEH-3225 — rescue bags: verified email first (14/11/2026):** `POST /rescue/orders` now depends on `require_verified_email`: an account with an unverified email gets **403** `{code: "email_unverified", message: "יש לאמת את כתובת המייל תחילה"}` (the same body every verified-only route returns) and no order is created. The pickup code and the no-show mails go to that address. The business page shows the resend notice in place ("יש לאמת את כתובת המייל תחילה.", `rescue.errors.unverified`). No schema change.

> **MEH-4467 — orders: the no-show count when an order loses its buyer's details (27/12/2026):** new table `product_order_no_show_tombstones` (migration `c3a7e1f9d5b2`, expand-only): `id`, `phone_hash` (hex HMAC-SHA256 of the canonical phone, keyed with the app secret), `closed_at` (00:00 Israel of the day the order closed), `created_at` and `updated_at` (the same value). No phone, name, business, order or exact time. `services/product_order_no_show.py` is the one authority of the rule (2 in 90 days): `phone_no_shows` counts the orders and these rows, `keep_no_shows` writes one row per no-show that counts at that moment. `services/retention_purge.py` deletes a row 90 days after its `closed_at` (`PurgeResult.order_tombstones_deleted`).
>
> **MEH-3225 — rescue bags: the no-show block survives account deletion (14/11/2026):** new table `rescue_no_show_tombstones` (migration `f6c2a8d4e1b7`, expand-only, `EXPECTED_TABLES` 57 after this train): `id`, `email_hash` (hex HMAC-SHA256 of the lower-cased, trimmed email, keyed with the app secret — `services/rescue_no_show.py::email_hash`), `pickup_end`, `created_at`. No email, name, business or order. `services/user_deletion.py` writes one row per no-show still counting (inside 30 days and after `rescue_block_cleared_at`) before the account is deleted, on both doors (`DELETE /auth/me`, admin delete). `active_no_show_counts` — the reserve gate and `/admin/users` — adds the rows matching the user's email hash, under the same window and the same admin release. `services/retention_purge.py` deletes a row 30 days after its `pickup_end` (`PurgeResult.tombstones_deleted`). The privacy policy's retention section names the exception.

> **MEH-2715 — rescue bags: confirmation email (06/11/2026):** `POST /rescue/orders` now queues one email to the buyer after the commit (`app/services/rescue_emails.py`, a FastAPI BackgroundTask fed plain values, never the Session). It carries the pickup code, the total paid at the counter (`price_agorot × qty`), the pickup window and the free-cancel cutoff in Israel time, the pickup address, and a "ביטול השריון" link to `/producer/{id}` (MEH-4337: a quiet line after "אפשר לבטל בחינם עד …", no button and no "לא תוכלו להגיע?" invitation). A refused reservation sends nothing. `send_email` stays fail-open, so a failed send never undoes a reservation. No schema or response change.

> **MEH-3313 — rescue bags: the business is told (15/11/2026):** the same `POST /rescue/orders` also queues one email (text body, plus the branded HTML part that `send_email` builds, MEH-3587) to every owner login of the business (`app/services/rescue_business_emails.py`, recipients from `booking_cancellations.owner_emails`): quantity, pickup code, total paid at the counter, the window, and a link to `/producer/dashboard/rescue`. Subject "נשמר סל הפתעה ב{name}" ("נשמרו שני סלי הפתעה ב…" כשיש יותר מאחד). No buyer name or contact in it. A refused reservation sends nothing; fail-open. No schema change.

> **MEH-2680 — rescue bags: the buyer's own orders (05/11/2026):** `GET /rescue/orders/mine` 🔑 — the caller's `reserved`/`handed` orders on **today's** offers (Israel date; since 24/12/2026 also `no_show`, so the page says the reservation is closed), same fields as the `POST /rescue/orders` response plus `reviewed` (a review exists), `review_goes_public` (since 26/12/2026: rating this bag writes her public review of the business; false once she has one, or when guards 1–2b refuse her) and `producer_id`. The business page reads it on mount and on window focus, so a reload no longer loses the pickup code and the review appears once the counter marks the bag handed. It matches on `producer_id`, not `offer_id`, because `GET /rescue/offers` drops a sold-out offer. Guests are never asked (their 401 would end in the session-expired toast). Behind the same flag.

> **MEH-2716 — "מצילים מזון" badge (06/11/2026):** `ProducerListOut.rescued_recently` (bool, computed, no column) — True when the business, in the last 30 days, handed a surprise bag over (`rescue_orders.status='handed'`, `handed_at` in window) or reported bags given away free (`rescue_offers.qty_donated>0`, `pickup_end` in window). Set by `attach_rescue_saving()` (`services/producer_queries.py`) on `GET /producers`, `/producers/{id}`, `/producers/by-slug/{slug}` and the favorites list — two queries per page, none and always False while `RESCUE_BAGS_ENABLED` is off. Drives the `rescue_saving` badge (evidence `system`); never ranking.

> **MEH-4159 — certificate badges and "בעונה" (02/12/2026):** `kashrut_badge_requests.expires_on` (`DATE` NULLable, migration `d8a3f6c2b1e4`, approved by Sapir 02/12) holds the expiry printed on an approved **certificate** badge: `organic-certified`, `olive-oil-lab`, `olive-oil-board` (`CERT_BADGE_CODES` in `services/trust_tier.py`). They use the kashrut request/approve/grant/revoke routes unchanged, but never enter `producers.kashrut_badges` or move `kashrut_expires_at`, and the kashrut cert proxy (`servable_kashrut_certs`) serves kashrut codes only. `ProducerListOut.cert_badges` (list of codes, computed) is set by `attach_cert_badges()` (`services/cert_badges.py`) on `GET /producers`, `/producers/{id}`, `/producers/by-slug/{slug}`: approved, `expires_on >= israel_today()`, one per subject (the lab test wins over the Olive Board mark). `ProducerListOut.in_season` (category slug or null, computed) is set by `attach_in_season()` from `SEASON_MONTHS` (oil: Nov–Jan, honey: Aug–Sep). **MEH-4406:** `?in_season=true` and `GET /recipes/in-season` use one rule, `in_season_now_clause()`: the unexpired editor mark OR a category in its calendar season (oil only with "זית" in the business's own words) OR a fruit or vegetable business that names an in-season crop in a public, in-stock product name or in its description (`produce_in_season_clause`, `services/produce_season.py`: a crop stem counts only at the start of a word). Approving a certificate sends no owner email yet (the kashrut mail names kashrut). **Chunk B (22/12/2026), no migration:** `KashrutRequestOut` gains `expires_on` (date or null; certificate badges only), so the owner card and the admin queue show it; `POST /producers/me/kashrut-request` for a certificate code needs `cert_url` (400 `badge_request_photo_required`) and no longer clears `kashrut_none_declared_at`; `organic-kosher` left `VALID_BADGE_CODES`.

> **MEH-3824 — the bag today on the map (25/11/2026):** `ProducerListOut.rescue_today` (object or null, computed, no column) — the business's earliest bag TODAY from the set `GET /rescue/offers` would list (active, `qty_left>0`, still reservable, approved non-test business, pickup point in a pilot town): `offer_id`, `location_id`, `price_agorot`, `value_min_agorot`, `pickup_start`, `pickup_end`, `qty_left`. Set by `attach_rescue_today()` (`services/producer_queries.py`) on `GET /producers` only, one query per page, none and always null while `RESCUE_BAGS_ENABLED` is off or `RESCUE_BAGS_CITIES` is empty. The list is edge-cached 30 s (+30 s stale), so a bag can show up to a minute after it sold out; the bag page and the reserve guard are the truth. Read by the map's `MapRescueRow`.

> **MEH-3824 — the map's offer switches (25/11/2026):** four boolean query params on `GET /producers` — `rescue_today`, `group_buy`, `event`, `experience` — keep the businesses that have ANY of the asked kinds (OR between them, AND with every other filter; `X-Total-Count` agrees). `ProducerListOut` gains three computed flags, no column: `has_open_group_buy`, `has_upcoming_event`, `has_listed_experience` (the bag already rides `rescue_today`). Each kind reads the ONE query its own public list runs (`services/offer_supply.py`): group buys `group_buy_tab_query(db, "open", None)`, experiences `listed_experiences_query(db)`, events `public_event_feed_query(db)` (the feed with no filter), bags `rescue_today_query` (shared with `attach_rescue_today`). So a flag is true exactly when that list would show the business something; `tests/test_meh3824_offer_filters.py` pins each flag against its list. Set by `attach_offer_flags()` on `GET /producers`, one query per kind per page. While the bag pilot is off, `?rescue_today=true` matches no business. The map's "סינון" shows a switch only when at least one business in its mount snapshot has the flag (`gate: "count"`, `gateMin: 1` in `lib/filter-taxonomy.js`).

> **MEH-2756 — rescue bags: the pickup_start codes digest (06/11/2026):** `rescue_offers.codes_sent_at` (`timestamptz` **NULL**able, no default, no backfill; migration `a3f7c21e9b05`, no table, `EXPECTED_TABLES` unchanged) is when the day's pickup codes for that offer were sent to the **business** over WhatsApp, and it is the whole duplicate-send guarantee. **No endpoint reads or writes it** — the only writer is the scheduler job `services/rescue_digest.py::send_rescue_digests`, registered on the existing `followup_scheduler` at a 5-minute interval (`startup.py`), because `pickup_start` is per-offer and no daily hour is the start of every business's window. Due = active · `codes_sent_at IS NULL` · `pickup_start` passed · `pickup_end` **not** passed · town in `RESCUE_BAGS_CITIES` · ≥1 `reserved` order. **An offer whose window closes undigested stays `NULL` forever** — `pickup_end > now` drops it from the candidate set, so NULL means "not digested" and the filter, not the column, separates "not yet" from "never". Gated by a second flag, `RESCUE_DIGEST_ENABLED` (default **False**), because the send needs the Meta-approved template `rescue_codes_digest_v1` — before approval every send answers 132001 and `send_template` returns False without raising. Each send appends one `alert_log` row on channel **`whatsapp_digest`**, deliberately NOT the consumer `whatsapp` channel: the cap key is `(user_id, producer_id, channel, sent_at)` and excludes `alert_type`, so a shared channel would make a business digest and a consumer favourite-alert share one 24h budget. **Note the mixed timezone on this table** — `codes_sent_at` is `timestamptz` while `pickup_start`/`pickup_end`/`created_at` are naive-UTC; that is intentional, matching `producers.email_pending_nudge_sent_at`, since a send-stamp is compared against `utc_now()` and never rendered on the Israel clock.

> **MEH-3703 — rescue bags: a weekly routine per pickup point (24/11/2026):** `producer_locations.rescue_schedule` (`JSONB` **NULL**able, no default, no backfill; migration `b7d9f1a3c5e8`, approved by Sapir 24/11; a column, not a table, so `EXPECTED_TABLES` is unchanged; CHECK: NULL or a JSON object). Its shape is `RescueScheduleStored` in `schemas/rescue_schedule.py`: `weekdays` (bitmask, Sunday = 1 … Saturday = 64, as `products.available_weekdays`), `pickup_start` / `pickup_end` (`HH:MM` on the Israel clock, same day), `cancel_minutes` (0–720 before the start), `qty` (1–20), `price_agorot`, `value_min_agorot`, `value_max_agorot` (each 0–1,000,000, ₪10,000), `paused`, `day_hours` (09/12: up to 7 rows `{weekday, pickup_start, pickup_end, qty}`, `weekday` one mask bit, each day once, a row whose day is not in `weekdays` dropped on save; `plan_for(day)` gives a date its row's window and bags or the routine's line, and `publish_due` and the Shabbat check read it; price and worth stay one for all days), `skip_dates` (Israel dates, past ones dropped on every write; a single skip reaches two weeks ahead, a holiday range up to 120 days). Routes, all 👤 owner only and behind the rescue flag; a save and an unskip also need a verified email and the paid tool open (`capabilities.bags_open`, as a hand publish). Each row carries `publishing` (false when the routine cannot publish now): `GET /producers/me/rescue/schedules` (every pickup point of the business, with its routine or `null`) · `PUT /producers/me/rescue/locations/{id}/schedule` (set or change; **404** for another business's point, **422** for a point whose address is not exact, **403** outside the pilot towns; publishes the days already in reach at once) · `DELETE /producers/me/rescue/locations/{id}/schedule` (stops the routine; bags already up stay) · `PUT`/`DELETE /producers/me/rescue/locations/{id}/schedule/skips/{day}` (skip one day or take the skip back; **422** "אין לוח קבוע בנקודה הזאת" without a routine, "אפשר לדלג רק על יום בשבועיים הקרובים" outside the two weeks). `PUT /producers/me/rescue/schedules/skip-range` (07/12, body `RescueSkipRangeIn` `{start, end, skip}`; 30/minute): skips, or with `skip: false` brings back, the routine weekdays from `start` to `end` at **every** point of the business that has a routine, under each point's row lock, and returns every point's row; a point without a routine is untouched. **422** when `start` is before the day after tomorrow (tomorrow stays the strip's, because its skip can cancel a live bag) or `end` is more than 120 days ahead or before `start`. So `skip_dates` may reach 120 days ahead (`HOLIDAY_DAYS_AHEAD`), not only two weeks. An account with no business gets `[]`. An hourly job at :05 Israel (`services/rescue_schedule.py` `publish_due`, registered only with `RESCUE_BAGS_ENABLED`) inserts an ordinary `rescue_offers` row for each scheduled, unskipped day in `reserve_days` (today, tomorrow) whose window is still ahead, at a point that could host a bag by hand (approved business, exact address, pilot town, paid tool open). Each point runs in its own savepoint and re-reads its routine under the point's row lock (so a skip that lands mid-run counts), so a point that fails is logged and skipped and the other businesses still publish; a window a clock change folds to nothing, or whose reserve cut-off passed, is not published. A hand publish takes the same advisory lock, so the two never put up two bags. **A day that has any offer, cancelled included, is left alone**, so a rerun publishes nothing twice and a day the business cancelled by hand does not come back. A skip of a routine day whose bag is already up cancels that bag (a hand bag on a day off the routine is left alone) in the same transaction through `cancel_whole_offer`, emailing its buyers as a hand cancel does; when the bag has reservations the first call answers **409** "יש הזמנות לסל של היום הזה" and the dashboard asks, then sends `?cancel_reserved=true`. The new-bag follower alert (MEH-3117) is not sent for a routine bag.

> **MEH-4461 / MEH-4464 — past bags and the orders board (08/12/2026):** `GET /producers/me/rescue/history` (60/minute, `require_rescue_enabled`, **403** with no linked business) returns the business's bags of the last 30 Israel days before today, newest first, capped at 300 (`business_offer_history` in `services/rescue_reads.py`, `RescueOwnerHistoryOut`): `reserved` counts the reservations not cancelled, `handed` / `no_show` the ones the business marked, plus `donated`; no buyer identity. The orders tab reads it with `GET /producers/me/group-buys` and `GET /producers/me/rescue/offers` to put the business's group buys and bags on "היום" and "הסתיימו" (`frontend/lib/owner-tool-items.js`); order staff do not call them. No schema change.

> **MEH-4421 — single items in "התפנה היום" (08/12/2026):** a rescue offer with `item_name` set is ONE item (a cake from a cancelled order, a tray left over), not a surprise bag; there is no kind column. Migration `e8a4c2f6b1d9` (Expand only, `lock_timeout` 5s, no backfill, no new table, `EXPECTED_TABLES` unchanged). `POST /producers/me/rescue/offers` takes `product_id` (one of the business's own products, else **404** "המוצר לא נמצא") or a free-typed `item_name` (≥3 letters), plus `item_description` (≤200), `item_image_url` and `reason`. **For an item, `value_min/max_agorot` are the product's regular price, copied by the server and never taken from the request** (the struck price must be the regular price; a free-typed item, a range, a per-kg price or a product with sizes gets none). One active bag per point per day as before (**409**), plus up to `RESCUE_MAX_ITEMS_PER_POINT_DAY` = 10 items (**409**). The public reads add `item_name`, `item_description` / `item_image_url` (falling back to the product's) and `reason`; allergens are the product's for a listed item and `null` (not declared) for a free-typed one. The weekly routine (MEH-3703) stays bags-only.

> **Rescue bags: several pickup points (04/12/2026):** each `RescueOwnerOfferOut` row (`GET /producers/me/rescue/offers`, and the `PUT …/donated` answer) now carries **`producer_location_id`**, so the dashboard names the point of each bag when the business has more than one. Copying a routine to the other points is the existing `PUT /producers/me/rescue/locations/{id}/schedule`, once per point, from the dashboard; no new route. No schema change.

> **MEH-3702 — rescue bags: today and tomorrow (24/11/2026):** a bag can be published and reserved for **today or tomorrow** on the Israel clock (`reserve_days` in `services/rescue_reads.py`, `RESCUE_MAX_DAYS_AHEAD = 1`). `POST /rescue/offers` with a later `date` is **422** "אפשר לפרסם סל רק להיום או למחר"; `POST /rescue/orders` on a bag outside the window is **409** "אפשר לשריין רק סלים של היום ושל מחר". `GET /rescue/offers`, `GET /rescue/offers/{id}`, `GET /rescue/orders/mine`, `GET /producers/me/rescue/orders` and `GET /producers/me/rescue/offers` now cover both days, and each row carries the bag's **`date`** (new field on `RescueOrderCreatedOut`, `RescueMyOrderOut`, `RescueOwnerOrderOut`, `RescueOwnerOfferOut`); the business's orders come today first. The confirmation email says "איסוף מחר" (and "מחר ב-" for the cutoff) for tomorrow's bag. A new daily job (08:00 Asia/Jerusalem, `services/rescue_reminders.py`, registered only when `RESCUE_BAGS_ENABLED`) queues one `rescue_reminder` row in `email_outbox` for every `reserved` order on today's active bag whose window has not ended and that was **created before 00:00 Israel today**. Nothing stamps an order as reminded; instead the run takes a Postgres advisory lock and skips the whole day when a `rescue_reminder` outbox row was already created since 00:00 Israel (a second replica or a manual re-run sends nothing). MEH-3805: a bag whose window ends at or before 08:00 Israel is reminded the evening before instead, by a 20:00 job (`queue_evening_reminders`, kind `rescue_reminder_eve`, subject "מחר אוספים את הסל ב…", the same once-a-day lock); the morning run takes only windows that end after 08:00, so no order gets both. `POST /rescue/orders/{id}/handed` on a bag dated after today is **409** "אפשר למסור את הסל רק ביום האיסוף" (a past day stays allowed). Publish also refuses (422) a window already over ("שעת סיום האיסוף כבר עברה") and a bag whose pickup starts on an Israel day before its `date` ("שעות האיסוף צריכות להיות ביום של הסל"); the dashboard builds the hours on the Israel clock, not the device's. The follower alert (MEH-3117) still fires only for a bag dated today. No schema change.

> **MEH-3704 — rescue bags: sort and send the code (24/11/2026):** each `GET /rescue/offers` row's `producer` now carries the business's public **`avg_rating`** (optional; null when there are no reviews yet, never 0), so the /rescue list can sort by rating; the field moved from `RescueProducerDetail` to `RescueProducerSummary`, so `GET /rescue/offers/{id}` is unchanged. The sort itself (time / closest / cheapest / rating) and "send the code to whoever collects" are client-side; no route, no schema change.

> **Rescue list filters and card rating (04–09/12/2026):** each `GET /rescue/offers` row's `producer` now also carries **`reviews_count`** (int, 0 when none; moved from `RescueProducerDetail` to `RescueProducerSummary`, so `GET /rescue/offers/{id}` is unchanged), **`kosher_verified`** (bool: a verified kashrut certificate that has not expired, never the free-text `kosher` column), **`vegan_all`** (bool: `vegan_scope == "all"`) and **`category_slug`** (the primary category's slug, or null). The /rescue "סינון" panel filters and counts on them client-side; no route, no migration.

> **MEH-3586 — rescue bags: one bag's own page (21/11/2026):** `GET /rescue/offers/{id}` 🌐 (120/min, same flag — 404 while off) → `RescueOfferDetailOut`: the `GET /rescue/offers` row plus **`state`** (`available` · `sold_out` · `cancelled` · `ended`, decided in that order of precedence: cancelled, then the reserve window closed — the same `RESERVE_CLOSES_BEFORE_END` — then `qty_left = 0`), the pickup point's **`lat`/`lng`** (exact precision by construction), and the business's public **`avg_rating`/`reviews_count`** and own **`short_description`** (trimmed; null when empty) on `producer`. Unlike the list it still returns a bag that cannot be reserved, so a shared link says why; another day's bag, an unapproved or test business, or a town outside the pilot is **404 "הסל הזה לא נמצא"**, the set the list never shows. Read by `/rescue/[offerId]`. No schema change.

> **MEH-2921 — rescue bags: the pilot town, before the form (19/11/2026):** `GET /producers/me/rescue/pilot-locations` 👤 (`routers/rescue_pilot.py`, 60/min, same flag — 404 while off) → `{location_ids: UUID[]}`: the caller's own `producer_locations` whose town passes `city_in_pilot` (`RESCUE_BAGS_CITIES`, canonicalised). Read-only; the town list itself is not sent, and `POST /rescue/offers` keeps its own gate. The rescue tab uses it to say "עדיין לא פתוחים ביישוב הזה" before the form instead of after "לפרסם". No schema change.

> **MEH-4467 — a private pickup address (02/01/2027, Sapir's card):** `producer_locations.private_pickup_address` (`text` **NULL**able, no default, no backfill; migration `f3a8c6e1d2b9`, expand-only). Written by the owner with the point (`POST /producers/me/locations`, `PUT /producers/me/locations/{id}`, `SanitizedAddressField`, empty = `NULL`), read back on `ProducerLocationOwnerOut` only. It reaches a buyer only as `pickup_private_address` in her own order view (`product_order_views.private_address`): a pickup order in `confirmed`/`ready`, at a point of this business that is still `approximate`, that a person confirmed (an event into an accepted status by `business` or `admin`; an order confirmed automatically, actor `system`, does not get it). It is shown with the point's town after it (`address_line`). The same address takes the town's place in the pickup line of her order emails (`product_order_facts.pickup_facts`). Never on `ProducerLocationOut`, the menu, the owner preview, WhatsApp, the customer MCP view or any agent tool; not sent to the AI text check (`content_checks.PRIVATE_PICKUP`).

> **MEH-3593 — "הוראות איסוף" on the pickup point (21/11/2026):** `producer_locations.pickup_note` (`text` **NULL**able, no default, no backfill; migration `f2b4d6e8a0c3`, expand-only). On the address, not on a bag, so a surprise bag, a product order and a group-buy pickup at the same point read one text. Written with the point in the locations editor (`POST /producers/me/locations`, `PUT /producers/me/locations/{id}` and the admin twins, field `pickup_note`, ≤ 200 chars, ≥ 3 letters per MEH-555, whitespace folded to one line; empty or whitespace = cleared to `NULL`; a PUT without the field leaves it unchanged, `exclude_unset`). Read on `ProducerLocationOwnerOut`, the public `ProducerLocationOut`, the bag page's `GET /rescue/offers/{id}` (`pickup_note` of the bag's own point, `null` when none) and as a "הוראות איסוף:" line in the buyer's reservation email (HTML-escaped), and since 27/12 in the "אושרה" and "מוכנה" emails of a product order, under "כתובת לאיסוף", for an exact place only and with links removed (`product_order_outbox.pickup_facts`), and as `BuyerOrderOut.pickup_note` on the buyer's order page from "אושרה", under the same conditions, as plain text (`order_status.pickup_note`). Not on the public list `GET /rescue/offers`. **MEH-4195 (03/12):** the public `ProducerLocationOut` also carries `pickup_group_url`, computed (no column): the first `https://chat.whatsapp.com/<code>` or `https://whatsapp.com/channel/<id>` in the note (`schemas/catalog.py` `pickup_group_url`), else `null`. Sent for an approximate point too, whose note is withheld, since an invite names no street. The business page and the phone map show it as "קבוצת וואטסאפ" beside the point (`components/PickupGroupLink.jsx`); every other URL in a note stays text.

> **MEH-2752 — rescue bags: per-business allergens (06/11/2026):** `rescue_typical_items.allergens` (`text[]` **NULL**able, no server default, no backfill; migration `e4c71b9a2f68`, no table, `EXPECTED_TABLES` unchanged) is the business's own allergen declaration for the bag, replacing a fixed sentence every bag showed whatever the business sold. **`NULL` and `[]` are different claims and only one of them is storable:** `NULL` = not filled, `[]` would read as "contains no allergens" — a statement about food nobody made. `normalize_allergens` (`app/allergens.py:29`) collapses both `[]` and `None` to `None`, de-dupes, returns the codes (14, then 15 with `fava_beans` "פול" since MEH-3439 — the rescue form shows it too) in canonical order and raises on an unknown one, so `RescueTypicalItemsIn` delegates to it and an unknown code is **422 with nothing written**. Carried on `GET`/`PUT /producers/me/rescue/typical-items` 👤 and on the public bag in `GET /rescue/offers` (`allergens`, `null` when undeclared — never `[]`). Same code list and Hebrew labels as `products.allergens` (MEH-2662); one owner, no second list.

> **MEH-2703 — rescue bags: what was not collected (06/11/2026):** `rescue_offers.qty_donated` (int NOT NULL, `server_default 0`, CHECK `0..qty_total`; migration `b7d2e4f1a903`, no table, `EXPECTED_TABLES` unchanged) is the business's own report of uncollected bags it gave away free. `GET /producers/me/rescue/offers` 👤 — today's bags for this business (Israel clock) with `leftover` = `qty_left` + bags on `no_show` orders; **0 before `pickup_end`** (a bag may still be reserved or collected) and **0 for a cancelled offer**; a `reserved` order not yet marked "לא הגיע" does not count. `PUT /producers/me/rescue/offers/{id}/donated` 👤 `{qty}` — owner or admin, a **set** not an increment (a repeated tap is a no-op, a mistake is corrected by sending the right number), 409 before `pickup_end` or on a cancelled bag, **422 above `leftover`** — the CHECK only bounds `qty_total`, because the no-show half lives on `rescue_orders`. `GET /admin/rescue/metrics` gains `bags_donated`. Behind the same flag.

> **MEH-2649 — rescue bags, chunk 5: the counter tool and the pilot controls (04/11/2026):** three routes, all behind the same flag. `GET /producers/me/rescue/orders` 👤 — today's reservations across the business's pickup points, Israel-clock today only; it returns **no buyer identity** (handing a bag over needs four digits, and a list of today's customers on a dashboard screen is more personal data than the job requires), and it carries the offer's `pickup_end` so the dashboard can decide whether "לא הגיע" is legal without a second request · `GET`/`PUT /producers/me/rescue/typical-items` 👤 — the "בדרך כלל" list, one row per business (`uq_rescue_typical_items_producer`), upserted in place, bounded at 12 so the line stays one line on a phone · `GET /admin/rescue/metrics?days=` 🛡️ — offers/day, sell-through, no-show rate and repeat buyers; **the two rates are `null`, never `0`, when their denominator is zero**, because in week one "nothing published" and "nothing sold" must not read the same. **Per-town gate:** `RESCUE_BAGS_CITIES` (comma separated) — **empty means NO town, not every town**, which is what a missing env var produces; the explicit value `*` opens **every** town (MEH-4160, `rescue_reads.ALL_TOWNS`, 02/12/2026); names are canonicalised (`תל אביב` matches `תל אביב-יפו`); and it is enforced on the **read** as well as the write, so a town removed from the list stops serving offers published while it was in. No schema change in this chunk.

> **MEH-4461 — order staff hand over bags and group-buy codes (09/12/2026):** an active order-staff member (MEH-3526, `producer_staff`) of the business may now `POST /rescue/orders/{id}/handed` and `POST /group-buys/{id}/commits/{commit_id}/handed`, and read what the counter needs: `GET /producers/me/rescue/orders`, `GET /producers/me/group-buys` and `GET /producers/me/group-buys/{id}/pickups` (`services/order_access.py`: `may_hand_over`, `require_hand_over_access`). Nothing else widens: "לא הגיע" on both tools, `/paid`, offer cancel and every setting stay owner / admin (403 to staff). The reads carry no buyer identity, as for the owner (MEH-1651). A producer account with no business keeps its 403 on these reads. `POST /rescue/orders/{id}/handed` now answers `RescueHandedOut` (the same fields minus `user_id`, for the owner too; the dashboard never read it). Sapir's choice, "נמסר" only. No schema change.

> **MEH-3897 — rescue bags: the business marks a prepay received (26/11/2026):** `rescue_orders.paid_at` (timestamp **NULL**able, no default, no backfill; migration `b4d6f8a0c2e3`, no table, `EXPECTED_TABLES` unchanged). `POST /rescue/orders/{id}/paid` 👤 body `{"paid": bool}` — owner of the offer or admin, else 403; only a `reserved` or `handed` order, else 409 "אפשר לסמן תשלום רק על שריון פעיל או על סל שנמסר"; `true` stamps `paid_at` once (idempotent) and needs a prepay link today, else 409 "אפשר לסמן תשלום רק כשבית העסק מקבל תשלום מראש בקישור"; `false` clears it, link or not; the offer is locked and the status re-read before the write (MEH-2865 pattern); 60/minute; returns `RescueHandedOut` (no `user_id`, MEH-4900). A cancelled order that was marked paid sends the owners' refund email even without a link, worded firmly ("סימנת שהתשלום מראש התקבל"), and a whole-offer cancel (`POST /rescue/offers/{id}/cancel`, a skipped routine day) sends it for each paid reservation it cancelled. `GET /rescue/orders/mine` rows carry `paid_at`; `GET /producers/me/rescue/orders` rows carry `paid_at` and `prepay` (bool: the business has a prepay link today, so the dashboard offers the mark). We never see the money: this is the business's own word, as in a shop's manual payment.

> **MEH-3897 — the payment terms are kept on each reservation (27/11/2026):** `rescue_orders.prepay_timing` and `group_buy_commits.prepay_timing` (varchar(10) **NULL**able, CHECK `advance|deposit|counter`; migration `c5e7a9b1d3f4`, no table, `EXPECTED_TABLES` unchanged, no backfill). `issue_order` and the group-buy join write it from `producers.payment_info` (`payment_link.reservation_timing`: `counter` when it is paid at the pickup). The business refund notes (a buyer's bag cancel, a whole-offer cancel, a group leave or cancel) read it through `payment_link.refund_timing`, so a business that removes its link after a buyer paid still gets told what to return. A note goes out when the stored terms are advance/deposit **or** the business shows a link today (the buyer's page and reminders read the live link, so a counter reservation may still have been paid ahead); only `counter` with no link today sends nothing. NULL rows behave the same way (today's settings). Same pattern as Shopify's per-order `PaymentTerms`.
>
> **MEH-4467 — a paid deposit keeps its balance (24/12/2026):** no schema change. `prepay_timing` (`"advance"` / `"deposit"` / null) is now also on each row of `GET /rescue/orders/mine` 🔑 and of the business's list of today's reservations 👤: the reservation's stored terms, or, on a row from before they were stored, what the business asks for today (`order_timing` in `services/rescue_reads.py`).

> **MEH-3709 — the no-show route is spelled with a hyphen (22/11/2026):** `POST /rescue/orders/{id}/no-show` 👤 replaces `/no_show`, the one API path that used an underscore (`/producers/me/product-orders/{id}/no-show` already used the hyphen). The old spelling stayed as a hidden alias through the release and is gone since 29/12/2026 (MEH-3711). The status value `no_show` is unchanged.

> **MEH-3226 — no-show mail, the block link, the admin release (14/11/2026):** `POST /rescue/orders/{id}/no_show` now mails the buyer each time (`services/rescue_no_show.py`, BackgroundTask, fail-open): subject "הסל ב{name} לא נאסף"; the first mail explains that two no-shows in 30 days block reservations, the one that reaches the block says it is on now; both end "אם זו טעות, כתבו לנו ונבדוק:" + /contact. The 422 detail is now "השריונים חסומים אחרי שתי אי-הגעות. כתבו לנו", and the page renders "כתבו לנו" as a link to /contact. `GET /admin/users` rows gain `rescue_active_no_shows` (int) and `rescue_blocked` (bool) from the same windowed count the gate reads (`active_no_show_counts`, one grouped query — the rule's constants moved to that service); /admin/users shows a badge "חסומה לסלים ({n} אי-הגעות)" and a row-menu item "שחרור חסימת סלים" that calls `clear-block`. No schema change.
>
> **MEH-2737 — rescue bags: the buyer's cancel (06/11/2026):** `POST /rescue/orders/{id}/cancel` now locks the offer **and then the order** (`FOR UPDATE`, the order reserving takes them in) and re-reads the order's status under the lock — before this, two cancels of one order (double tap, or page + email) both passed the unlocked status check and returned its bags to `qty_left` twice. A successful cancel emails the buyer (`send_cancel_email`, fail-open, no code in it). The reservation email drops the cancel line and button when the bag was reserved after `cancel_until`. `GET /admin/rescue/metrics`: **`no_show_rate` is now out of the reservations that were not cancelled**, `repeat_buyers`/`buyers_total` ignore cancelled reservations, `bags_offered`/`bags_reserved`/`sell_through` exclude bags the business cancelled, and two new counts `orders_cancelled` / `offers_cancelled`. No schema change.

> **MEH-2738 — rescue bags: the business cancels the bag (06/11/2026):** `POST /rescue/offers/{id}/cancel` is now refused once `pickup_end` passed (409 "זמן האיסוף חלף"); a bag already handed stays handed (unchanged: only `reserved` orders are cancelled); after the commit each buyer whose reservation went with it gets **one** email (`send_business_cancel_email`, fail-open, links to `/rescue`). `GET /rescue/orders/mine` also returns the caller's reservations **the business cancelled**, with a new required bool **`cancelled_by_business`** (False on every other row). There is no column saying who cancelled: a buyer's cancel returns its bags to `qty_left` and the business cancel does not, so the business-cancelled bags are `(qty_total − qty_left) − bags on orders never cancelled`, stamped with the offer's latest `cancelled_at`. That also handles the case where the buyer cancelled first and nobody else held a bag. No schema change.

> **MEH-3698 — rescue bags: the buyer's history for "ההזמנות שלי" (22/11/2026):** `GET /rescue/orders/history` 🔑 — every reservation of the caller's, **any day**, newest first (offer date, then reservation time), at most `HISTORY_MAX_ROWS` = 50 (`services/rescue_reads.py`). Fields: `id`, `offer_id`, `qty`, `status` (all four, a buyer's own cancel included), `created_at`, `date`, `pickup_start`, `pickup_end`, `producer_id`, **`producer_name`**, `cancelled_by_business` (same arithmetic as MEH-2738). **No `pickup_code`** — the list row links to the bag's page, which shows it on the day. `/rescue/orders/mine` is unchanged. Behind the same flag (404 while it is off). No schema change.

> **MEH-4066 — a photo per "ההזמנות שלי" row (30/11/2026):** `GET /users/me/product-orders` (every buyer view, `BuyerOrderOut`), `GET /users/me/group-buys` and `GET /rescue/orders/history` each add **`producer_image_url`** — the business's first photo (`services/producer_images.first_image`, the same pick as the group-buy card), null when it has none. Read only, no schema change.

> **MEH-3698 — "ההזמנות שלי" has anything? (22/11/2026):** `GET /users/me/orders/any` 🔑 → `{any: bool}` (`routers/my_orders_any.py`, 60/min, `Cache-Control: private, no-store`). True when the caller has a product order still listed by `GET /users/me/product-orders` (same 30-day window after close, and only while `product_orders_enabled()`), a group buy listed by `GET /users/me/group-buys` (through `public_group_buys_query`), or a surprise bag (only while `rescue_bags_enabled()`). Three EXISTS queries, no rows returned. The account menus read it to show the "ההזמנות שלי" row; one request instead of three per page load, because every CI request comes from one IP (testing.md, MEH-2972).

> **MEH-4070 — a guest order on her verified phone is hers (01/12/2026):** no new route and no schema change. `services/product_order_buyer_scope.py` `own_orders_clause(user)` is the one definition of "her orders" for the signed-in buyer reads: `user_id = her id`, **or** `user_id IS NULL AND customer_phone = canonical_il_msisdn(her phone) AND created_at <= phone_verified_at` while `user_phone_verify.is_verified(user)` holds (a phone change clears the stamp, so the match stops; an order placed after she verified may be a later holder's of the number, so it is not hers). Account deletion (`services/product_order_privacy.py` `release_buyer_orders`) releases the same set. It feeds `GET /users/me/product-orders`, the `{order_id}` form of `POST /product-orders/status`, `/status/cancel`, `/status/accept-change`, `/status/repeat/stop`, and the product-order EXISTS of `GET /users/me/orders/any`. An order another account placed on the same phone stays that account's. The guest order is not re-assigned (its `user_id` stays NULL), so the 30-day window after close (`BUYER_VIEW_AFTER_CLOSE`) still applies. Screen: "ההזמנות שלי" offers the WhatsApp code to an account whose phone is not verified (`frontend/app/[locale]/my-orders/GuestOrdersByPhone.jsx`).

> **MEH-4122 — an account keeps its own order history (01/12/2026):** no new route and no schema change. `GET /users/me/product-orders`, `POST /product-orders/status` by `order_id`, and `GET /users/me/orders/any` no longer drop an order the account itself placed (`user_id` = hers) 30 days after it closed (`BUYER_VIEW_AFTER_CLOSE`); `listed_clause` and `visible_after_close` in `services/product_order_buyer_scope.py`. Unchanged: a read by token, and a guest order matched to her verified phone, still answer 404 / are left out once the window passed. The list cap (`MAX_OWN_ORDERS` = 50) stays.

---

### Admin, messaging, outreach — tables that had no schema line (added MEH-3604, 21/11/2026, from the models)

Generated once from `Base.metadata`; the model file is the authority. Read it for types and indexes.

```sql
admin_audit_log                (id PK, actor_id, action, target_type nullable, target_id nullable, details nullable, ip nullable, created_at)  -- models/admin_ops.py
admin_checklist_items          (id PK, position, label, hint nullable, active, updated_at)  -- models/admin_ops.py
admin_passkeys                 (id PK, user_id FK→users CASCADE, credential_id, public_key, sign_count, aaguid nullable, backup_eligible, backup_state, transports nullable, name nullable, created_at, last_used_at nullable)  -- models/admin_passkeys.py
admin_recovery_codes           (id PK, user_id FK→users CASCADE, code_hash, used_at nullable, created_at)  -- models/admin_passkeys.py
group_buy_commits              (id PK, group_buy_id FK→group_buys CASCADE, user_id FK→users CASCADE, quantity, phone nullable, created_at, pickup_code char4 nullable UNIQUE per group, handed_at, no_show_at — at most one; MEH-3735)  -- models/events.py
group_buy_waitlist             (id PK, group_buy_id FK→group_buys CASCADE, user_id FK→users CASCADE, quantity, offered_at nullable, created_at; UNIQUE(group_buy_id, user_id))  -- models/events.py (MEH-3592)
inbound_messages               (id PK, from_phone, body, received_at, meta_message_id nullable, bot_replied, bot_replied_at nullable, bot_template_sent nullable, human_replied)  -- models/admin_ops.py
outbound_messages              (id PK, to_phone, kind, meta_message_id nullable, status, error_code nullable, error_message nullable, alert_log_id nullable (the alert this message was), created_at, updated_at nullable)  -- models/admin_ops.py
outreach_leads                 (id PK, name, phone nullable, instagram nullable, website nullable, city nullable, category nullable, notes nullable, source nullable, status nullable, prefill_token nullable, prefill_token_expires_at nullable, suggested_by_name nullable, suggested_by_email nullable, suggester_wants_update, suggestion_reason nullable, suggester_thanked_at nullable, status_changed_at nullable, created_at nullable, updated_at nullable)  -- models/admin_ops.py
producer_name_change_requests  (id PK, producer_id FK→producers CASCADE, current_name, requested_name, reason nullable, status, admin_notes nullable, created_at, reviewed_at nullable)  -- models/admin_ops.py
producer_review_checks         (id PK, producer_id FK→producers CASCADE, item_id FK→admin_checklist_items RESTRICT, label_snapshot, checked_by FK→users SET NULL nullable, checked_at)  -- models/admin_ops.py
marketing_whatsapp_days        (phone_hash char(64) + day PK, kind, created_at, updated_at nullable)  -- models/alert_waiting.py
waiting_alerts                 (id PK, user_id FK→users CASCADE, producer_id FK→producers CASCADE, post_id FK→producer_posts CASCADE nullable, alert_type, content jsonb, created_at, updated_at nullable; UNIQUE (user_id, producer_id))  -- models/alert_waiting.py
```

## API Endpoints

All endpoints served from `backend/app/main.py`. Auth via JWT in the
`Authorization: Bearer …` header unless marked "public". Rate limiting
via `slowapi` — see `backend/app/rate_limit.py` and
[SECURITY.md](./SECURITY.md) §2.

> **MEH-2109 — headers on every response** (`apply_rate_limit_headers` in
> `backend/app/rate_limit.py`, called from `backend/app/middleware.py`). Every
> response carries `API-Version: 1`. A rate-limited route also states its policy
> (`X-RateLimit-Limit`, `RateLimit-Policy: "default";q=<n>;w=<seconds>`). Only a
> response without a public `Cache-Control` adds the caller's own window
> (`X-RateLimit-Remaining`, `X-RateLimit-Reset`, `RateLimit`), because an edge
> cache would serve one caller's count to everyone after them. A 429 from the
> limiter adds `Retry-After`; a 429 a handler raises keeps its own answer. The public OpenAPI (`/openapi.json`) documents an optional
> `API-Version` header (only `1`) and the deprecation policy in
> `info.x-api-lifecycle`.
> **MEH-2109 — ETag and 304 on anonymous reads** (`backend/app/etag.py`).
> Every `GET` answered 200 without an `Authorization` header carries a
> weak `ETag` (hash of the uncompressed body). Send it back in
> `If-None-Match` and an unchanged answer is `304` with no body and the same
> `Cache-Control`. A signed-in read, an answer that sets a cookie or says
> `no-store`/`private`, an error, an event stream and a body past 2 MB get no tag. The handler still runs: it saves bytes, not server work.

> **MEH-2955 · MEH-3297 — answers any endpoint can give before the route
> runs** (`backend/app/db_bulkhead.py`). **503** "האתר עמוס כרגע…" +
> `Retry-After: 2` when the server is full for 10 s, or when buffered request
> bodies exceed 64 MB (only bytes past the first 64 KB of a body count, so
> small JSON POSTs are never refused this way). The request body is read
> before the request may run: **408** "הבקשה הגיעה לאט מדי…" after 15 s with
> no new bytes or 300 s in total; **413** "הבקשה גדולה מדי." above 10 MB
> (declared or received). 408 / 413 close the connection. A client that hangs
> up before its body arrived is logged as **499** (nobody receives it). MCP and
> the visitors' AI chat (`POST /chat`, MEH-4900) also have a few places of their
> own; when those are full the same **503** comes back.

> **MEH-2109 — RFC 9457 problem documents, on request**
> (`backend/app/problem_details.py`). A client that sends
> `Accept: application/problem+json` gets every 4xx that a handler answers
> (an `HTTPException`, a 422 validation error, a slowapi 429) as
> `{"type":"about:blank","title","status","detail"}` with that content type.
> An `api_error_detail` answer keeps `code` and `params` as extension members
> and its Hebrew `message` becomes `detail`; a 422 keeps its list under
> `errors`. Headers (`Retry-After`, rate-limit headers) are kept. Without that
> header the answer is the usual `{"detail": ...}`, unchanged. A 500 and the
> answers above that run before the route (503 / 408 / 413) are not converted.

> **MEH-3022 — per-business caps.** Creates answer **409** with a Hebrew
> `detail` once a business holds the maximum: products 100 (MEH-2312: drafts count), recipes 50,
> locations 60, upcoming events 30, upcoming/recurring experiences 30, open or
> funded group buys 30. `PUT /producers/me` refuses more than 20 `images` or
> 300 delivery cities/areas with a Hebrew 422. All numbers live in
> `backend/app/limits.py`. The same ticket added rate limits to 17 write
> routes that had none (`POST /producers` (deleted, MEH-4139), events, experiences PUT/DELETE,
> group buys + commit, favorites, alert prefs, review reply/delete, and the
> product/recipe/location DELETEs).

> **MEH-4184 (2026-12-02) — AI text check on events and group buys:** no migration. For an APPROVED business, owner `POST /events` / `PUT /events/{id}` (title, description, location, city) and `POST /group-buys` (title, description, product_name, unit, city, fulfillment / pickup / delivery notes) run the MEH-3261 check on changed text before anything is written: REJECTED → 422 "הטקסט אינו עומד בהנחיות הקהילה שלנו. אפשר לנסח מחדש ולשמור שוב.", FLAGGED → saved + a morning-digest line, fail-open → saved. Admin on-behalf routes are not checked.

> **MEH-1164 F5 (Chunk 2A) — verified-email gate on content creates.** The
> producer create endpoints `POST /events`, `POST /producers/me/recipes`, and
> `POST /group-buys` depend on `require_verified_producer` (`app/auth.py`) =
> `require_producer` (role first → "Producer access required") **then** the
> email-verified check (unverified → 403), matching the verification banner's
> promise. `POST /experiences` used `require_verified_email` at the time and
> was left unchanged; **MEH-2246 (04/09/2026, PR #3357) moved it to the same
> `require_verified_producer` gate** — since the read gate (approved business
> only) a consumer's submission could only ever sit in the admin queue
> unpublished. Non-create producer routes (PUT/update, list/delete) stay on
> `require_producer`. No schema change — uses the existing
> `users.email_verified`. (`POST /group-buys` has no dedicated block below;
> noted here.)
>
> **MEH-2436 — the business changes its own group buy's status.**
> `PATCH /group-buys/{id}/status`, body `{"status": "open"|"funded"|"cancelled"|"fulfilled"}`
> (anything else → 422). Non-admin callers pass the same gate as
> `POST /group-buys` (`require_producer` → `require_verified_producer`), then
> the IDOR check: `gb.producer_id == current_user.producer_id`, else 403.
> The owner gets exactly `open → cancelled` (before or after the deadline),
> `funded → fulfilled` and `funded → cancelled` (`OWNER_TRANSITIONS`); any other
> pair → 409, so cancelled and fulfilled are final for her. The route is
> owner-only: an admin (not a producer) gets 403 here and uses
> `PATCH /admin/group-buys/{id}/status`, which since MEH-2866 has no override:
> the same table (`services/group_buy_state.py` `OWNER_TRANSITIONS`), the same row lock,
> an optional `expected_status` (409 on mismatch), and the same cancel email to
> every participant except the admin herself. A status outside the four → 400 `{code:"invalid_group_buy_status", params:{allowed}}` (MEH-1943). The check and the write run under a row lock
> (`with_for_update`, like `/commit`). 30/minute. No schema change.
>
> **MEH-2489 — `expected_status` (optional).** Same body plus
> `"expected_status": "open"|"funded"|"cancelled"|"fulfilled"`: the status the
> dashboard showed. Checked under the row lock, after the IDOR check; a mismatch
> → 409 with the same detail as a refused transition, nothing written, no email.
> Omitted → the behaviour above, unchanged. The owner dashboard always sends it,
> so a cancel opened on an open group that funded meanwhile is refused instead
> of landing on a funded group whose double confirm she never saw.
>
> **MEH-2435 chunk 4 — cancel email.** When that owner route writes
> `cancelled` (cancel before the deadline, close after it, or cancel a funded
> group), every participant gets "מהמקור: הקבוצה '{title}' בוטלה", naming the
> business, no link, no contact details
> (`services/group_buy_notifications.py:notify_participant_cancelled`).
> Recipients are read under the row lock before the commit; the send runs as a
> background task and a failed send never fails the 200. Once by construction:
> cancelled is final in `OWNER_TRANSITIONS`, so a repeat is a 409 and sends
> nothing. No latch column. An admin cancel (admin route) sends nothing.
>
> **MEH-3287 — deadline passed below the minimum.** A daily job
> (`startup._run_group_buy_expiry_job`, 06:00 UTC = 08:00/09:00 Israel,
> `GROUP_BUY_EXPIRY_CRON`) moves every `open` group whose `deadline` has
> passed to `cancelled` (row lock, SKIP LOCKED) and mails each participant
> "מהמקור: הקבוצה '{title}' לא הגיעה ליעד"
> (`services/group_buy_expiry.py`, `notify_participant_expired`). `funded`
> groups are not touched. The status change is the only stamp: a second run
> selects nothing. The business gets one email too (`group_buy_closed_business`,
> MEH-4467), unless it got the refund note of MEH-3897 for the same close.
>
> **MEH-2621 (MEH-2615 split, chunk 1) — pickup and delivery as two answers.**
> Two new nullable `Text` columns on `group_buys`: `pickup_note`,
> `delivery_note` (Expand-only, no backfill; `fulfillment_note` unchanged).
> `POST /group-buys` accepts both (stripped, ≤1000, ≥3 letters when given);
> **at least one of `pickup_note` / `delivery_note` / `fulfillment_note` is
> required** — none → 422 "יש למלא איסוף או משלוח"
> (`GroupBuyCreate._require_pickup_or_delivery`). Blank / whitespace / `null`
> count as not given. `fulfillment_note` is now optional on write (kept for the
> pre-split form) and keeps its own wordless-text message. `GET /group-buys`
> and `GET /group-buys/{id}` return `pickup_note` and `delivery_note`
> (`null` on older rows). This supersedes the "required" rule in the MEH-2453
> note below.
> MEH-4467 (27/12/2026): `max_participants` or `max_units` below
> `min_participants` → **422** on create (`GroupBuyCreate._goal_within_the_caps`):
> such a group could only fail at its deadline. `PATCH /group-buys/{id}/settings`
> refuses the same for either cap (400, `group_buy_max_below_target` /
> `group_buy_max_units_below_target`).
>
> **MEH-2453 (MEH-2435 chunk 5) — how a participant from another city gets the
> product.** `POST /group-buys`: `fulfillment_note` is now **required** — a
> string, stripped, ≤1000 chars, at least 3 letters (the MEH-555 floor, so "."
> or "כן" is refused too); missing / `null` → 422, too few letters → 422 with
> "יש לכתוב מתי ואיך מקבלים את המוצרים" (`GroupBuyCreate._require_fulfillment_note`).
> The column stays nullable (no migration): rows created before this keep NULL
> and the public page keeps hiding an empty note. The funded email to each
> participant gains "לדף העסק: {frontend_url}/producer/{producer_id}" above the
> group link — a link, never contact details (privacy contract unchanged). The
> public group page reads `GET /producers/{producer_id}` once (not on its
> 30-second refresh), validates the delivery slice with
> `GroupBuyProducerDeliverySchema`, and pins the business on the page's map (the
> "מאת {name}" link is MEH-2472's). If that fetch fails (e.g. a business that is
> not public → 404), no business map shows. No new route. Until 22/12/2026 the page
> also mounted the business page's `DeliveryChecker`; removed (MEH-3080) because it
> answered from the business's regular areas, not from the group.
>
> **MEH-2437 — the business's own group buys.** `GET /producers/me/group-buys`
> (`require_producer`; a producer user with no business → 403 `לא נמצא עסק
> מקושר`, like `/producers/me/recipes`). Returns `list[GroupBuyOut]` — the same
> shape as `GET /group-buys` — filtered to `producer_id == current_user.producer_id`,
> **all four statuses**, newest `created_at` first. 120/minute. Replaces the
> owner dashboard's four site-wide `GET /group-buys?status=…` calls that were
> filtered by `producer_id` in the browser. No schema change.
>
> **MEH-2484 — only an approved business's group buys are public.** `GET
> /group-buys` (and through it the sitemap) lists a group buy only while its
> business passes `producer_listing.is_business()` (approved, `kind='producer'`).
> `GET /group-buys/{id}` answers a stranger the same `404 קבוצת הרכש לא נמצאה`
> when it does not — the owner and admin still get `200` from the API (the
> public page is server-rendered without auth, so it 404s for them as well).
> `DELETE …/commit` (leaving) is deliberately not gated. `POST
> /group-buys/{id}/commit` is `404` for a non-public group buy too, so a held
> link cannot join it. One helper, `public_group_buys_query`. The owner's
> list above and the admin list are unchanged. No schema change.
>
> MEH-3691: `POST /group-buys/{id}/commit` (and `…/waitlist`) answers `403 אי אפשר להצטרף לקבוצת
> הרכישה של בית עסק בבעלות החשבון הזה` when the caller's `producer_id` is the group's, and
> `POST /product-orders` answers `403 אי אפשר להזמין מבית עסק בבעלות החשבון הזה` when the
> logged-in buyer's `producer_id` is the order's business (checked before the
> phone code). A business buys from other businesses like any customer.
>
> MEH-3691 (04/12): `POST /rescue/orders` answers the same `403 אי אפשר להזמין מבית עסק בבעלות
> החשבון הזה` for the business's own bag, and no stock moves. All three checks go through
> `services/own_business.refuse_own_business`; `BUYER_ROUTES` there lists every non-admin
> write route that names a business, and `tests/test_meh3691_own_business_routes.py` fails on
> one it does not list. Emails to the business about an order open their subject with
> its name ("{name}: הזמנה חדשה מחכה לאישור"). No schema change.
>
> **MEH-2498 — taking a business off the site cancels its live group buys.**
> When an admin moves a business out of `approved` — `POST
> /admin/producers/{id}/toggle-status` (approved→inactive), `POST
> /admin/producers/{id}/reject` (approved→rejected) — every group buy of it in
> `open` / `funded` becomes `cancelled` in the same commit
> (`services/group_buy_delist.cancel_live_group_buys`), and each participant
> except the business's own users gets the **delisted-cancel email**
> (`notify_participant_cancelled_delisted`: "…בוטלה כי בית העסק {name} כבר לא
> מופיע במהמקור", no link, no contact details). `fulfilled` / `cancelled` are
> untouched; re-activation un-cancels nothing; a failing email never fails the
> admin action. No schema change.
>
> **MEH-3227 — the same four paths cancel bags and sign-ups too.** Suspend,
> reject-while-live, admin delete and the owner's `DELETE /auth/me` all call
> `services/booking_cancellations.delist_business`, which runs the MEH-2498
> group-buy cancel and then: every `active` rescue offer of the business whose
> pickup has not ended → `cancelled`, its `reserved` orders → `cancelled`, one
> email per buyer ("הסל ב{name} בוטל" / "…כבר לא מופיע במהמקור, ולכן השריון
> שלכם לסל בוטל"); every `registered` sign-up to its events from today on and to
> experiences its owner hosts (today on) → `cancelled`, one email
> each ("ההרשמה ל-'{title}' בוטלה"). Suspend and admin delete also mail the
> owner ("הדף של {name} הוסתר מהאתר" / "…הוסר", with a /contact link); reject
> already sends its own email, and the account deletion is her own act. Past
> or ended bookings and other businesses are untouched. Rows are read before
> the delete cascade. No schema change.
>
> **MEH-3768 — and its on-site orders it never accepted.** The same call moves
> the business's `pending` and `change_proposed` product orders to `cancelled`
> as the system (`product_order_actions.release_unaccepted_orders`, note "בית
> העסק הוסר מהאתר"); each buyer is owed the "closed" WhatsApp, and a "new
> order" message still owed to the business is skipped. `confirmed` / `ready`
> stay open, and the owner's email says so. The two delete paths refuse a
> business with open orders before this runs (MEH-3262).
>
> **MEH-3227 — the business changes one event or experience.**
> `PUT /events/{id}` / `PUT /experiences/{id}` with `is_active` true→false, and
> `DELETE` on either, cancel the item's `registered` sign-ups and mail each
> registrant ("'{title}' בוטל"); a PUT that changes `event_date` or
> `event_time` of an active item keeps the sign-ups and mails the new time
> with the cancel link ("המועד של '{title}' השתנה"). A change to the place
> line the email prints (`location` or `address`, and `city`; spacing and a
> trailing comma do not count) mails too ("המקום של '{title}' השתנה", or
> "המועד והמקום …" for both, one email per edit), including sign-ups for a
> booked date of a recurring workshop. A past item sends nothing. A date moved
> to later than tomorrow clears `reminder_sent_at`, so the new date gets its
> own reminder. All mail is a BackgroundTask (fail-open, `test_cause` for a
> test business).
>
> **MEH-3312 — the evening-before reminder (2026-11-15).** Migration
> `b8e4f2a6c9d1` adds `registrations.reminder_sent_at` (TIMESTAMP NULL, naive
> UTC). A daily job at 17:00 Israel (noon on the eve of Shabbat or a festival, 21:00
> when it is over, MEH-4467; `REGISTRATION_REMINDER_CRON`, Sentry
> heartbeat `registration-reminder-daily`) mails every `registered` sign-up to
> an active event, or an approved, active, non-recurring experience, dated
> tomorrow on the Israel clock: "תזכורת: '{title}' מחר", with time, place and
> the cancel link. Rows are stamped and committed before sending, so a rerun
> sends nothing. A recurring workshop with listed dates reminds the sign-ups
> of tomorrow's date (MEH-3441); one without dates is still skipped. Service: `app/services/registration_reminders.py`.
> MEH-4467 (27/12/2026): the stamp counts only for the day it was written. A
> reminder goes out the day before, so an item put off after its reminder is
> reminded again on the evening before the new date.
> MEH-4467 (29/12/2026): the same job then asks for a review. Migration
> `e4b7c1f9a5d2` adds `registrations.review_requested_at` (nullable). A
> `registered` sign-up not marked `no_show` gets "איך היה ב'{title}'?" on the
> evening after the item's last day (a course: its last meeting; a recurring
> workshop: the date she booked), caught up for 3 days, with a review link. One
> per person per business while her sign-up is kept (30 days after the date);
> not to who already wrote, was or is about to be asked after an order
> (`services/review_asked.py`, read by both jobs), is blocked, or owns or works at
> the business, and only for an approved business (never an organizer).
>
> **MEH-3314 — the waitlist (2026-11-18).** Migration `c9f5a3b7d2e8` adds
> `registrations.waitlist_offered_at` and `'waitlisted'` to
> `ck_registrations_status`. A full item still answers a plain sign-up 409
> `registration_full`; the same body with `waitlist: true` stores a
> `waitlisted` row (201 `{status: "waitlisted"}`, max 50 per item, else 409
> `waitlist_full`), emails the visitor her cancel link, and sends no owner
> email and writes no ledger row. A cancel on an upcoming item emails the
> first waitlisted visitor not yet offered, once, with the item link; the spot
> is not held. Re-submitting the form promotes her row (who may: MEH-4821 below); when
> nothing changes (she is already on that list) the screen answers the same and the
> address itself gets an email with what stands (`registration_repeat.py`, one a day).
> MEH-4821: a waiting row moves to a free place only with the phone it was made
> with, or through the personal link in her waitlist email (`#t=` + `cancel_token`,
> sent back as `link_token`). Otherwise the row stays and the address is mailed
> the link (`waitlist_personal_link`).
> MEH-4801: a workshop also offers what an edit opened (a lower off-site
> number, a higher cap), per date, once its page is up (`offer_open_places`).
> MEH-4467: a place offered about a day ago that nobody took goes to the next
> in line who was never offered one, once an evening, with the reminders
> (`pass_on_missed_offers`).
> Service: `app/services/registration_waitlist.py`.
>
> **MEH-4423 — "מחיר בפנייה" on workshops and events (2026-12-08, business-types
> audit item 4).** Migration `2bfca0f512a7` adds `experiences.price_on_request`
> and `events.price_on_request` (BOOLEAN NOT NULL DEFAULT false) and a CHECK on
> each: the flag implies no price (`price_per_person` NULL/0, `price` NULL/0).
> Expand-only, no backfill, `EXPECTED_TABLES` unchanged. `EventCreate` /
> `ExperienceCreate` take `price_on_request` (default false); with it the API
> stores no price (event 0, workshop NULL). `EventUpdate` / `ExperienceUpdate`
> take it nullable (null = unchanged): true clears the price; a non-zero price
> sent without the flag turns it off (`services/price_on_request.py`). A
> negative `price` / `price_per_person` is a 422 "מחיר לא יכול להיות שלילי" on
> create and update. `ExperienceValidateRequest` (`POST /experiences/validate`,
> the form's live check) takes `price_on_request` too, so the model reads
> "מחיר בפנייה", not "חינם".
> `EventOut` and `ExperienceListOut` / `ExperienceDetailOut` (owner, admin and
> public) carry it. A sign-up for such an item is counted like a free one:
> `billing_ledger.record_event_registration` /
> `record_experience_registration` (unchanged, in the mutation set) write its
> row with amount 0 and fee 0. The paid-sign-up gate (`capabilities.require_paid_signup`)
> reads its price as 0, as for a free item. The MCP `search_events` row gives
> `price_ils: null` and `price_on_request`; `search_experiences` gives
> `price_on_request`. On a workshop the flag is a content field (re-moderation),
> like the price.
>
> **MEH-4019 — a workshop "בתיאום מראש" (2026-11-29, parent MEH-4018).**
> Migration `d7e1a3c5b9f2` adds `experiences.by_arrangement` (BOOLEAN NOT NULL
> DEFAULT false), `registrations.interest_notified_at` (TIMESTAMP NULL) and
> `'interested'` to `ck_registrations_status`; expand-only, no backfill,
> `EXPECTED_TABLES` unchanged. `POST /experiences` takes `by_arrangement` and
> then needs no `event_date`: the API stores today (Israel) as a placeholder,
> `is_recurring=true`, no dates, no course. `PUT` keeps it whole (a date sent
> with it is ignored, and the keys it sets by itself are not content, so no
> re-moderation; it cannot be made one-off or a course; turning it off needs
> an `event_date` or `sessions` in the same edit, else 422 "בחרו תאריך
> עתידי."); `by_arrangement` is not a content field. `ExperienceListOut` gains
> `by_arrangement`; `GET /experiences` sorts these after the dated ones. They
> still count in the host's cap of 30 upcoming/recurring experiences.
> `POST /experiences/{id}/registrations` on one with no upcoming date answers
> `{"status": "interested"}`: the row holds no place, writes no ledger row,
> at most 50 still waiting per workshop (409 `interest_full` "אין יותר
> מקומות"; rows already mailed don't count), a repeat address is a silent
> success, and the host gets `owner_new_interest` "מתעניין חדש ב…". After
> every owner/admin edit and on admin approval, a workshop that is public
> (approved, active, live business) and has an upcoming date stamps
> `interest_notified_at` and queues `interest_date_opened` "נפתח מועד ל…" for
> each interested row not yet stamped: once ever, also after a second date or
> a remove-and-re-add, and a date opened while the page was pending or
> cancelled is sent when it is public again. Its
> "הסרה" link is the cancel token (`POST /registrations/{token}/cancel`:
> interested → cancelled). Service: `app/services/experience_interest.py`.
>
> **MEH-3440 — a recurring workshop's dates (2026-11-19, stage 1 of MEH-3264).**
> Migration `f2c8a4d6e9b1` adds `experiences.sessions` (JSONB, a list of
> `{date, time, participants_count}`), `registrations.session_date` +
> `session_time`, and the index `ix_registrations_experience_session`. All
> nullable, no backfill, nothing reads them yet: a workshop with no dates keeps
> one pool of places. Columns, not a table, because `EXPECTED_TABLES` lives in
> a workflow file CC cannot write; the 12-date cap and one-row-per-date are
> enforced by the API (stage 2).
>
> **MEH-3315 — party size and attendance (2026-11-18).** Migration
> `d4a6b8c0e2f1` adds `registrations.party_size` (1–10, default 1) and
> `registrations.attendance` (NULL / `attended` / `no_show`). Places are the
> SUM of `party_size` over registered rows (`services/registrations.py`
> `registered_counts`), so `spots_left`, the cap check and "נשארו N מקומות"
> count people. A party that no longer fits gets 409 `registration_not_enough`
> "נשארו רק N מקומות" (or the waitlist, with `waitlist: true`). The owner or an
> admin marks attendance; nothing reads it to block a visitor. A cancel offers
> the freed places, in list order, to every waiting party that fits
> (`registration_waitlist.offer_places`): a party too big for what is free is
> skipped, not spent. The owner's "הרשמה חדשה" email and the
> visitor's confirmation, waitlist, offer and reminder emails add "כמה אנשים"
> above 1, and also at 1 when the number was just changed (MEH-4821).
>
> **MEH-3310 — the same two PUTs, for places and the sign-up method.** A
> `max_participants` below the item's active on-site sign-ups → **422**
> "כבר נרשמו N, ולכן אי אפשר להגדיר פחות מקומות מזה." (MEH-2871,
> `services/registrations.refuse_too_few_places`), nothing written. Not checked
> when the value equals the stored one, or when the same PUT cancels the item:
> those sign-ups are cancelled with it, so nobody is left holding a place. Switching
> `registration_method` away from `site_form` on an active item keeps every
> sign-up and mails each registrant once ("עדכון על ההרשמה ל'{title}'", with the
> cancel link). A PUT that also moves the date sends only the "moved" email. Both dashboards keep showing the list while `registered_count`
> > 0. No schema change.
> MEH-4467 (27/12/2026): on a workshop the owner's off-site number counts too,
> per date when there are dates, while her list shows it (approved, active, a cap
> already set), the edit that opens the dates included; otherwise the new cap
> trims the number to the places the site's sign-ups left.
>
> **MEH-2502 — the admin edit cannot change status.** `PUT
> /admin/producers/{id}` with `status` in the body → **422** "לא ניתן לשנות
> סטטוס בעריכה — יש להשתמש באישור, בדחייה או בהשעיה.", nothing written. Status
> moves only through approve / reject / toggle-status, which carry the approval
> gate, the MEH-509 hooks and the MEH-2498 cancel. `ProducerAdminUpdate` still
> declares the inherited field; the route refuses it. No schema change.
>
> **MEH-2503 — deleting a business or an account with group buys.** `DELETE
> /admin/producers/{id}` and the owner's `POST /auth/me/delete` first run the same
> cancel + delisted email on the business's `open` / `funded` group buys, then
> the DB cascade removes them. A participant's `POST /auth/me/delete` removes her
> commits (DB cascade) and reverts any `funded` group that drops below
> `min_participants` to `open`, as leaving does
> (`group_buy_delist.withdraw_user_commits`). Before this all three deletes
> 500'd: `Producer.group_buys`, `Producer.name_change_requests` and
> **MEH-3735 — "לא הגיע" in group buys.** `GET /producers/me/group-buys/{id}/pickups` (owner or admin) → `{can_mark, mark_state, pickup_ended_at, pickups: [{id, pickup_code, quantity, handed_at, no_show_at}]}` (`mark_state`: open · not_funded · delivery · no_window · wait · closed) — codes, never a person. `POST /group-buys/{id}/commits/{commit_id}/handed` and `POST /group-buys/{id}/commits/{commit_id}/no-show` (owner or admin; group funded or fulfilled, not delivery-only, with a pickup window that ended within the last 14 days; once — else 409; 60/min). `PATCH /group-buys/{id}/settings` refuses a new pickup end that already passed (400). A no-show mails the participant. Two no-shows inside 30 days, in groups not later cancelled, → `POST /group-buys/{id}/commit` answers `403 כרגע אי אפשר להצטרף…`. `POST /admin/group-buys/users/{user_id}/clear-block` writes `users.group_buy_block_cleared_at`. `GET /group-buys/{id}` returns `user_commit.pickup_code` to the participant; `GET /admin/users` adds `group_buy_active_no_shows` / `group_buy_blocked`. Separate from the rescue count.
>
> `User.group_buy_commits` lacked `passive_deletes` on a NOT NULL FK. A mapper
> scan in `tests/test_meh2503_delete_with_group_buys.py` guards the class. No
> schema change.
>
> **MEH-2544 — a group buy carries its business's first photo.** `GroupBuyOut`
> gains read-only `producer_image_url` (`producers.images[0]`, or `null`). The
> public list card, the group page hero and its og:image use it; a group buy
> has no photo of its own. No schema change.
>
> **MEH-1943 — the error contract for new errors.** A new error a person reads is
> `detail = {code, message, params}`, built by `api_error_detail()` in
> `backend/app/api_errors.py`. Its copy is `error.api.<code>` in
> `frontend/messages/he.json` and `en.json`. The site resolves known keys with valid parameters through
> `detailToMessage()` / `errorMessage()` (`frontend/lib/errors.js`, resolver
> registered site-wide by `frontend/components/ApiErrorCopyBridge.jsx`, 16/12).
> `message` is a plain fallback for the MCP servers, API clients and server code:
> if website localization cannot format a key, it uses this fallback too. The
> fallback need not equal he.json, and holds only `{name}` placeholders from `params`. `scripts/checks/backend-error-copy-guard.sh` holds it. Codes
> today: badge_request_pending, distance_sort_needs_location,
> email_change_needs_password, email_change_not_allowed, email_taken,
> verify_link_expired, order_no_show_too_early,
> order_paid_mark_not_payable, orders_on_behalf_needs_business_id, city_not_served,
> product_price_max_below_min, product_price_max_needs_min,
> rejection_other_needs_reason, rescue_no_show_too_early,
> rescue_paid_mark_needs_prepay, rescue_paid_mark_wrong_status,
> role_producer_by_hand_refused. Each was a plain Hebrew string before.
> A Pydantic validator's `ValueError` is a separate surface (the 422 array, whose
> `msg` the site prints): it names no internal value. `not_in_list(allowed)` and
> `invalid_value(reason)` in `backend/app/validation_messages.py` answer a plain
> Hebrew sentence and put the keys or the reason in `ctx` (`type: not_in_list` /
> `invalid_value`), which the owner MCP tools append for the assistant
> (`client_hint`). The same guard checks it (E4), and that every "label" an error
> quotes still exists on the site (E5, 22/12).
>
> **MEH-1164 sub-chunk B — structured 403 detail.** The unverified-email 403
> `detail` is now an **object** `{"code": "email_unverified", "message": "יש
> לאמת את כתובת המייל תחילה"}` (all four gated creates — the three above plus
> `POST /experiences`). `code` is the stable, locale-neutral field the frontend
> matches on (`lib/errors.js:isUnverifiedEmailError`) to render the inline
> resend-verification CTA; `message` keeps the original Hebrew constant for
> transition safety. The role-first 403 (`"Producer access required"`) stays a
> plain string. Additive — no schema change.

> **MEH-3254 (grill retro D7, 2026-11-14):** `GroupBuyOut.units_total: int | null` — the sum of `group_buy_commits.quantity`. Filled **only** on `GET /producers/me/group-buys` (the owner's own list), `null` on every public reader. A count, never a roster (MEH-1651). No schema change.

> **MEH-3289 — joining continues after the minimum (2026-11-15):** `POST /group-buys/{id}/commit` accepts status `open` **or** `funded` (was `open` only), still refused past the deadline (400) and at `max_participants` (400 "קבוצת הרכישה מלאה"). A join into a `funded` group leaves it `funded` and emails **only the joiner** the funded email (`send_funded_notifications(..., late_joiner=True)`: no business email, no re-send to earlier participants). Before this, `max_participants` could never be reached, because the first commit at the minimum closed joining. `DELETE /group-buys/{id}/commit` already allowed `funded`. No schema change.

> **MEH-3591 — the joiner hears back (2026-11-21):** a `POST /group-buys/{id}/commit` that leaves the group below `min_participants` emails the joiner "מהמקור: ההצטרפות לקבוצה '{title}'": her quantity, "N מתוך min", the deadline as an Israel date and the group link. Counts only, no contact details (MEH-1651). A join that funds the group, or joins a funded one, gets the funded email instead, never both. No schema change.

> **slk item 2 — group-buy price tiers (2026-12-08).** Migration `46f93af4b4ae` adds two nullable columns to `group_buys`: `price_tiers` (JSONB array, up to 3 `{min_units, price}`; CHECK: NULL or an array) and `final_price_per_unit` (NUMERIC(10,2), CHECK > 0; the price frozen once at the deadline, never recomputed). Both NULL on every existing row. Every money read of a group buy's unit price goes through `app/services/group_buy_pricing.py` `group_buy_unit_price`: the frozen price when set, else `price_per_unit_group` lowered by the highest tier the committed units reached. Readers: `billing_ledger.record_group_buy_fulfilled`, `prepay_refunds` refund amounts, the MCP activities row and the chat's business extras. **Stage B (MEH-4416):** `POST /group-buys` takes optional `price_tiers` (`[{min_units ≥ 2, price > 0}]`, at most 3; units strictly rising, each price below the group price and the tier before it, no tier above `max_units`; 422 in Hebrew), set on create only, so tiers never move after a join. Every group-buy read (`GroupBuyOut`) adds `price_tiers`, `final_price_per_unit`, `current_unit_price`, `next_tier` (`{units_needed, price}` or null) and `payment_open` (funded, and with tiers only once the price is frozen). The daily group-buy job (`group_buy_expiry.freeze_tier_prices`, same 06:00 UTC run) stamps `final_price_per_unit` on every funded group with tiers whose deadline passed, once, and emails each participant the final price.

> **slk item 2b — big-buyer price (MEH-4439, 2026-12-08).** Migration `b3d5f7a9c1e4` adds `group_buys.bulk_min_units` (INTEGER NULL) and `group_buys.bulk_price_per_unit` (NUMERIC(10,2) NULL), CHECK `group_buys_bulk_price_check`: both NULL, or both set with min ≥ 2, price > 0 and below `price_per_unit_group`. `POST /group-buys` takes both optional fields (both or neither; min ≤ 100 and ≤ `max_units`; price below the group price; Hebrew 422). `GET /group-buys` and `/group-buys/{id}` return them (None when the unit cap was lowered below the minimum). `GET /producers/me/group-buys/{id}/pickups` gains `unit_price` per row. A participant whose own order reaches the minimum pays the lower of the group price and the bulk price (`group_buy_pricing.participant_unit_price`), read by the ledger, the refunds, the final-price email and the pickups list. A group with a bulk price is priced at close like tiers: the payment link opens only after the deadline stamp.

> **MEH-3311 — a funded group buy that drops below its goal (2026-11-15).** Migration `a7d3e9c1b5f2` adds two nullable naive-UTC columns to `group_buys`: `below_goal_notified_at`, `refunded_notified_at`. When `DELETE /group-buys/{id}/commit` reverts `funded → open` on a group whose funded email went out (`funded_notified_at` set), everyone who stayed gets one email "מהמקור: הקבוצה '{title}' ירדה מתחת ליעד" and `below_goal_notified_at` is stamped. When a later join re-crosses the minimum, every participant gets the funded email again and `refunded_notified_at` is stamped. Each stamp is set once, so a flapping group mails a participant at most three times in all; `funded_notified_at` stays one-way (MEH-1651). Since MEH-4467 (24/12/2026) the business hears of every drop and every return, with the count (`group_buy_below_goal_business`, `group_buy_back_at_goal_business`), and the account-deletion revert (`group_buy_delist.withdraw_user_commits`) sends the same emails as a leave, except the refund note of MEH-3897; after the deadline it leaves the group funded and sends nothing. Service: `app/services/group_buy_goal_flap.py`.

> **MEH-3592 — caps, a stop switch, quantity edits, the last 24 hours and a waitlist (2026-11-21).** Migration `2189efe602b9` (Expand-only, Sapir approved 21/11) adds `group_buys.max_units` (int, null = no cap in units), `group_buys.joins_closed_at` (naive UTC, null = joins open) and the table `group_buy_waitlist` (`group_buy_id`, `user_id`, `quantity`, `offered_at`, `created_at`; unique per group buy + user; cascades with both). `GroupBuyOut` adds `max_units`, `joins_closed: bool`, `units_left: int | null` (null without a cap); `GroupBuyDetail` adds `user_waitlisted: bool`; `GroupBuyCreate` accepts `max_units`. Logic: `app/services/group_buy_capacity.py`; routes: `app/routers/group_buy_capacity.py`.
> - `POST /group-buys/{id}/commit` also refuses (400) when the business stopped joins ("בית העסק עצר את ההצטרפות לקבוצה הזאת") or the quantity passes `max_units` ("נשארו רק N יחידות…" / "קבוצת הרכישה מלאה"); a join removes her waitlist row; a join into a `funded` group also emails the business a count and a unit total (no names, MEH-1651 privacy contract).
> - `DELETE /group-buys/{id}/commit` — in the last 24 h before the deadline, a leave that would take a `funded` group below `min_participants` is 400 "אי אפשר לבטל עכשיו: נשארו פחות מ-24 שעות, ובלעדיכם הקבוצה תרד מתחת ליעד" (Kickstarter's rule). A leave offers the freed place to the waitlist.
> - `PATCH /group-buys/{id}/commit` `{quantity: 1–100}` — her quantity, until the deadline, within `max_units`; a smaller quantity offers the freed units to the waitlist. 20/min.
> - `POST /group-buys/{id}/waitlist` `{quantity}` — only when the group is full (people or units); 409 when there is room or the list holds 50. `DELETE /group-buys/{id}/waitlist` — leave it (404 when not on it). 20/min. A freed place emails the first row not yet offered whose quantity fits; the place is not held; each row is offered once (same rule as the events waitlist, MEH-3314). MEH-4467: a place nobody took goes to the next in line about a day later (`pass_on_missed_places`, with the evening pickup reminder).
> - `PATCH /group-buys/{id}/settings` `{max_participants?, max_units?, outside_participants?, outside_units?, joins_open?, pickup_starts_at?, pickup_ends_at?}` — the owning business or an admin (403 otherwise); a field left out is unchanged, an explicit null clears a cap; a cap below what already joined is 400; raising a cap or reopening offers the waitlist. 30/min.
>
> **MEH-4802 — people who joined off the site (2026-12-24).** Migration `d4f7b1c9e6a2` (Expand-only) adds `group_buys.outside_participants` and `group_buys.outside_units` (INTEGER NOT NULL DEFAULT 0, CHECK `ck_group_buys_outside` both ≥ 0). The owner types them (`PATCH /group-buys/{id}/settings`, 0–10,000 and 0–100,000; null = unchanged; a number above the free places is lowered to them; the response carries the stored numbers and `status`). They share both caps with the site's joins and count toward `min_participants` (Sapir 24/12), so a new number can move `open` ↔ `funded` with the same one-time emails as a join or a leave; in the last 24 h one that would drop a funded group is 400 `group_buy_last_call_outside_refused`. They do not enter price tiers or the big-buyer price. `GroupBuyOut.outside_participants` is public (the group page says how many are off-site); `outside_units` is filled only on the owner's list. `commits_count` stays the site's own joins.
>
> **MEH-3597 — the pickup window (2026-11-21).** Migration `40e9fd2c1b3a` (Expand-only, Sapir approved 21/11, decision card) adds `group_buys.pickup_starts_at` and `group_buys.pickup_ends_at` (naive UTC, both null = no window; the free-text `pickup_note` stays). `GroupBuyOut` returns both; `GroupBuyCreate` and `PATCH /group-buys/{id}/settings` accept them, both or neither (422 "יש למלא גם את תחילת האיסוף וגם את סופו"), the end after the start, at most 7 days long, and not starting before the group's `deadline` (422 on create, 400 in settings, "האיסוף צריך להתחיל אחרי המועד האחרון להצטרפות"). Settings change it from "הגדרות הצטרפות" on the owner's card while the group is open/funded, also after the deadline when only the two pickup fields are sent (everything else in settings still needs a running group). A real change on a group with participants emails each of them (`send_pickup_changed`: "קבע" / "שינה" / "הסיר"); an unchanged save, a cap-only save, and a delivery-only group mail nobody. Members get "הוספה ליומן" (an .ics built in the browser, `lib/event-ics.js`). The "reached its goal" email to participants carries the pickup time and the pickup / delivery notes (`app/services/group_buy_pickup_text.py`). A delivery-only group (a delivery note and no pickup note) shows no pickup time even if one was saved, on the page, the card and in the emails (`is_delivery_only`). The card and the page print them in Israel time (`frontend/lib/group-buy-pickup.js`).

> **MEH-3609 — "הקבוצות שלי" (2026-11-21).** `GET /users/me/group-buys` (signed in, 60/min, `Cache-Control: private, no-store`, `routers/group_buy_mine.py`) → `{group_buys:[{id, title, producer_name, status, quantity, unit, deadline, pickup_starts_at, pickup_ends_at, joined_at, joins_closed, full}]}` (the last two, MEH-4467: the business stopped joins · no place or unit left): the caller's own commits only, at most 50, running groups (`funded`, or `open` before its deadline) first by nearest deadline, then the rest by newest deadline. A delivery-only group returns null pickup times (MEH-3597's rule, `is_delivery_only`). A group whose business is no longer public is left out, because its page answers her 404 (`public_group_buys_query`, MEH-2484). No schema change.

> **MEH-3610 — group buys get what bags have (2026-11-21).** Migration `7c3e5a9b1d2f` (Expand-only, Sapir approved 21/11, decision card "כן, שתיהן") adds three nullable `group_buys` columns: `allergens` (text[]; null = not declared, the same codes and rule as `rescue_typical_items.allergens`), `pickup_location_id` (uuid FK → `producer_locations.id`, ON DELETE SET NULL, indexed: the branch to pick up from) and `pickup_reminder_sent_at` (naive UTC; set once). `GroupBuyOut` adds `allergens` and `pickup_location {id, label, city, address, lat, lng}` (address and coordinates null when the branch is approximate, `services/group_buy_pickup_place.py`). `GroupBuyCreate` and `PATCH /group-buys/{id}/settings` accept `allergens` (max `MAX_TAG_LIST`, unknown codes 422) and `pickup_location_id` (404 "נקודת האיסוף לא נמצאה" unless the branch is the business's own); settings may change both while the group runs; a real allergen change emails everyone who joined ("מהמקור — האלרגנים של '{title}' עודכנו"). A delivery-only group returns `pickup_location: null` and its emails name no branch. The "reached its goal" email names the branch. A daily job at 17:00 Israel (`services/group_buy_pickup_reminder.py`, heartbeat `group-buy-pickup-reminder-daily`) emails each participant of a `funded` group of a public business whose pickup starts before the end of tomorrow "מהמקור — תזכורת לאיסוף", once per pickup time (stamped before sending; moving the pickup time in settings clears the stamp; a delivery-only group is stamped and mails nobody; someone who joins after the reminder gets none, her join email already carries the time).

> **MEH-4281 — how many customers a new product reaches (2026-12-04).** No migration. 👤 `GET /producers/me/alert-reach` (120/minute) → `{new_product: n}`: the customers `fire_alerts` would send a new-product alert to right now (alert on, live business, push or WhatsApp to a verified phone with consent; the 24h cap and the city filter are not applied). One query and one channel predicate (`opted_in_alerts`, `_whatsapp_reachable` in `routers/alerts.py`) serve both the count and the send. Shown in the add-product form (`frontend/components/producer/AlertReachLine.jsx`). **MEH-4467 (2026-12-30):** the answer adds `new_post` (the same count for an update of the business) and `new_post_now` (of them, whoever is not held back by the 24h cap or by the weekly cap on updates; `alert_reach_now`), shown above "פרסום העדכון".

### Auth (`app/routers/auth.py`; `/auth/register/producer` and `/auth/register/producer/oauth` live in `app/routers/auth_register_producer.py` since MEH-3293)

```
POST   /auth/register            public  — consumer signup → RegisterAck {detail} (MEH-328 OWASP anti-enum; no auto-login; verify via email)
> **Refs MEH-4259 — one address, any letter case (09/12/2026):** `users.email` is stored trimmed and lowercased on every write (`User._canonical_email`, `@validates`). Signup (both routes), login, password reset, the Google / Apple email fallback and the email-change duplicate check find the account with `signup_race.user_by_email`: an exact match first, then any letter case (business account first, then oldest). Old rows keep their case; no schema change, no index yet (a unique `lower(email)` index needs the existing case pairs merged first, Sapir's call). A case-only change of one's own address is no change. `is_super_admin` stays an exact match (MEH-2890).
POST   /auth/register/producer   public  — producer multi-step; non-upgrade → RegisterAck {detail}; upgrade (auth) → Token + whatsapp_sent (MEH-328 Chunk B; MEH-306 sub-A out of scope). MEH-971 chunk 2: optional body field license_pending:bool=False — when true, skips the register-time license 422 so a license-required producer can submit with NULL license into the pending queue (transient input, not persisted; downstream approval guard + status gate still enforce licensed-only). MEH-3026 F11: optional prefill_token (≤128) — when it names an unexpired outreach lead, that lead's status becomes "registered" and its prefill_token/expiry are cleared (single-use, MEH-4105) in the same commit; unknown/expired is a silent no-op (services/outreach_lead_registration.py)
POST   /auth/login               public  — email+password → JWT (no policy validation; verifies hash only per OWASP). Limits: 5/minute per IP + 10 FAILED attempts per address in 15 minutes (429, no lockout; a successful login is not counted — MEH-3372)
GET    /auth/me                  auth    — current user; producer_kind (MEH-2460) beside producer_status; `is_super_admin` + `can_manage_admins` (only the SUPER_ADMIN_EMAIL account may change who is an admin). PATCH /users/me answers with the same object (`me_out`)
POST   /auth/google              public  — Google OAuth ID token exchange; MEH-3813: a token whose `email_verified` is not exactly true → 401 "אסימון Google לא תקין" (checked in verify_google_token, so every Google consumer refuses it). MEH-4227: a first login that loses a same-email race (a password signup, or a second tab, committed first) never answers 500: the same Google id signs in as that account, anything else is the usual 409, whose code names how the account opens: `oauth_email_has_password` / `_has_google` / `_has_apple` / `_other_identity` (services/signup_race.py commit_new_oauth_user; the same for /auth/apple and /auth/register/producer/oauth)
POST   /auth/google/code         public  — MEH-3690: {code} (≤2048) from our own Google button (GIS code client, popup) → {id_token}. Swaps the code at oauth2.googleapis.com/token with GOOGLE_CLIENT_SECRET (redirect_uri "postmessage"), then verify_google_token (aud = our client id) and email_verified must be True. Signs nobody in: the browser posts the id_token to the route it already used. 401 refused · 502 Google unreachable · 503 client id or secret unset; 10/minute (services/google_code_exchange.py)
POST   /auth/apple               public  — Apple Sign In ID token (App Store); a token whose `email_verified` is false (Work & School) → 401. MEH-4227: a lost same-email race on the first login → same Apple id signs in, else 409, never 500
POST   /auth/me/delete           auth    — account deletion (App Store). MEH-3248: 403 for admins / super-admin (account_guards.assert_deletable); body {password} or, for an account without one, {id_token} — a Google/Apple token for THIS account, issued ≤5 min ago, and optional `reason` (MEH-4467, ≤500: "למה אתם עוזבים?", one line in the admin's morning email with no name, `admin_digest.defer_reason_for_leaving`) (either linked provider when both are; fails closed when the provider's client id is not configured); 5/hour, and 5 wrong passwords an hour per account → 429 (MEH-4900). Replaces the bodyless DELETE /auth/me (removed) services/user_deletion.py; MEH-3252: also erases the email/phone-keyed rows (newsletter incl. Resend Contacts, contact_messages, delivery_waitlist, WhatsApp inbound/outbound incl. her business phone) and clears outreach_leads suggester fields. Rows matched only by the address go only when it is verified: an unverified one may be someone else's
POST   /auth/check-password      public  — MEH-306 stateless policy preview (30/min/IP), no DB write
```

### Admin passkeys (`app/routers/admin_passkey.py`, MEH-3305)

Off where `WEBAUTHN_RP_ID` / `WEBAUTHN_ORIGIN` are unset (local, vercel.app previews): the routes answer 404 and every sign-in works as before. On, an **admin account with ≥1 passkey** gets `PasskeyRequired {passkey_required: true, ticket, options}` from `/auth/login`, `/auth/google` and `/auth/apple` instead of a token — no session cookie is set until the second step. `ticket` = a 5-minute single-use JWT (scope `passkey_ticket`, bound to its purpose, the account and its `token_version`).

```
GET    /auth/passkey                    admin   — {enabled, passkeys[{id,name,synced,created_at,last_used_at}], recovery_codes_left, has_password}
POST   /auth/passkey/step-up/options    admin   — {ticket, options} for a device check before a change (10/min)
POST   /auth/passkey/register/options   admin   — body StepUp → {ticket, options}. Proof: a passkey (ticket+credential) or a recovery code once one exists, else the password, else (Google/Apple account) the session. 409 at 10 passkeys (10/min)
POST   /auth/passkey/register/verify    admin   — {ticket, credential, name?} → {passkey, recovery_codes, access_token} — 10 codes on the FIRST passkey only, shown once. Bumps token_version (every older session ends) and returns this device's new session: access_token + refresh and fingerprint cookies (10/min)
POST   /auth/passkey/{id}/delete        admin   — body StepUp → 204. Own passkeys only (another admin's = 404). The last one takes the recovery codes with it (10/min)
POST   /auth/passkey/recovery-codes     admin   — body StepUp → {recovery_codes}: replaces all 10 (5/min)
POST   /auth/passkey/login/verify       public  — {ticket, credential} → Token + the same cookies as /auth/login (10/min)
POST   /auth/passkey/login/recovery     public  — {ticket, code} → Token; a code works once; wrong codes count toward the MEH-3372 per-address failure ceiling (5/min)

Owner passkeys (`app/routers/owner_passkey.py`, MEH-4467) — a business owner signs in with the passkey alone. Off (404, except list and delete) while `OWNER_PASSKEYS_ON` is False in `services/owner_passkey.py` or `WEBAUTHN_*` is unset.
GET    /auth/owner-passkey                    owner   — {enabled, passkeys[], proofs}: `proofs` is ["password"], or the linked "google" / "apple" when there is no password
POST   /auth/owner-passkey/register/options   owner   — {password | id_token} → {ticket, options}. A session alone is 403; 5 wrong passwords an hour per account → 429 (the MEH-3425 budget); 409 at 10 (10/min)
POST   /auth/owner-passkey/register/verify    owner   — {ticket, credential, name?} → passkey; mails the account; other devices stay signed in (10/min)
POST   /auth/owner-passkey/{id}/delete        owner   — {password | id_token} → Token. Bumps token_version (other devices signed out), gives this one a new session, mails the account (10/min)
POST   /auth/owner-passkey/login/options      public  — {ticket, options}: a random challenge, the same for everyone (30/min)
POST   /auth/owner-passkey/login/verify       public  — {ticket, credential} → Token + cookies. Refuses anyone who is not an unblocked `producer`, admins included. 401 `owner_passkey_unknown` when the key was removed (10/min)

POST   /auth/forgot-password     public  — MEH-306: 10/15min IP + 5/15min email — the row keeps sha256(token) only; reset-password and verify-email hash the token from the link before the lookup (services/one_time_secret, f2a8c4e6b9d1)
POST   /auth/reset-password/check public — 20/15min IP, read-only: 404 unknown or used, 410 expired, else {ok}
POST   /auth/reset-password      public  — MEH-306: 10/15min IP, full policy + reuse check, stamps password_changed_at; MEH-3591: emails "הסיסמה בחשבון שונתה" to the account; since 30/12/2026 also sets `email_verified` (the link proved the inbox), unless the address changed while the request ran
PATCH  /users/me/password        auth    — MEH-306: full policy + reuse, stamps password_changed_at, returns 204; 5 wrong current passwords an hour per account → 429 (MEH-4900); MEH-3591: emails "הסיסמה בחשבון שונתה" to the account
GET    /users/me/email-status    auth    — Refs MEH-4259: {undeliverable, email, can_change} (60/min). undeliverable = the newest bounce/complaint/failure in email_events of the last 30 days (any account with the same address, case ignored) has no delivery after it (services/email_failure_digest.py `email_undeliverable`). can_change is false for Google/Apple and the super admin. Feeds the owner dashboard banner "מיילים מאיתנו לא מגיעים אליכם" (also on /settings). The same rule in one grouped read (`undeliverable_addresses`) gives `GET /admin/users` rows `email_undeliverable` (bool), shown as the badge "מיילים לא מגיעים"; /settings offers the self-serve change (`EmailChangeForm`, PATCH /users/me {email, current_password}). No schema change.
PATCH  /users/me                 auth    — MEH-4856: `avatar_url` accepts only null, which removes the photo and destroys the stored file (a new one comes through POST /upload/avatar); the Google picture is taken only when the account is created, so a later sign-in does not bring it back. a changed email waits (`pending_email` in the answer and in GET /auth/me) and a link is mailed to the NEW address; the current address sent again drops a change that waits; a Google/Apple account and the SUPER_ADMIN_EMAIL account cannot change their email (400 EMAIL_CHANGE_UNSUPPORTED); MEH-3104: it needs `current_password` (403 "הסיסמה הנוכחית שגויה"); MEH-3425: 5 wrong passwords an hour per account → 429, an account with no password → its own 403. The link lands on POST /auth/verify-email, which moves the account: verified, pending verify and reset links cleared, `token_version` bumped (every device signed out; a browser signed in to this account gets a fresh session), 409 when the address was taken meanwhile; then the OLD address gets a notice (no name in the greeting; new address shown as `n***@d***.tld`; link to /contact)
```

### Owner-claim link (`app/routers/producer_claim.py`) — MEH-2322 (MEH-2321 chunk A)

An admin prepares an ownerless DRAFT (`POST /admin/producers` with `as_draft: true`) and sends its owner a signed link. She proves an email with a code on the page and takes it over, with a password she sets there or with the account she is signed in to (MEH-4821: the same page and accept routes as the owner invite below). No password is created or sent by Mehamakor.

The page she lands on (MEH-2324) is `frontend/app/[locale]/claim/`. On first load it moves the token into the tab's sessionStorage (`lib/claim-token.js`) and replaces the address with `/claim`, so login/register redirects and analytics never carry it; Sentry and Speed Insights scrub `/claim/<x>`, and Clarity does not load there. The bare link has dots (a JWT), so `middleware.js` lists `/claim/:path*` in its matcher. Without that entry the catch-all skips it and the link 404s.

```
POST   /admin/producers/{id}/claim-link   admin  — 30/hour. Draft-only (409 otherwise), no owner yet (409 "העמוד הזה כבר שויך לחשבון."), 404 if missing.
                                                     → {url: {frontend_url}/c/<code>, expires_at}. MEH-3896: a 12-character random code, a share_links row
                                                     (scope "producer_claim", 14 days, sha256 stored, services/share_links.py). Before MEH-3896 the link was
                                                     /claim/<HS256 JWT {producer_id, scope:"producer_claim"}>; every read route below still accepts that JWT until its exp.
                                                     MEH-4106: minting expires the draft's earlier producer_claim codes (rows kept, expires_at → now), so only the newest /c/ link works.
POST   /producer-claim/preview {token}     public — 30/min. MEH-4370: `token` may also be a live short `/v/` preview code (`draft_preview` scope); it hands over an ownerless draft only (never the consent-published exception), same checks on `POST /producer-claim`, no mint, no revoke of the `/c/` codes; a detach expires both scopes. Token in the BODY, never a query string (it is a 14-day bearer credential; a URL reaches access logs + Sentry). → {name, city, short_description, image, category_names, is_live, phone_code_required, phone_hint} ONLY (MEH-4370: `phone_code_required` is true for a `/v/` code; `phone_hint` = the last 3 digits of the draft's phone, never the number) (no phone/email/address/license; category names drive the grower declaration, as in registration; `is_live` — MEH-3947 — is true for a page published with consent while its link was out, and swaps the "העמוד עוד לא באתר" line).
                                                     Any unusable link (bad signature, expired, wrong scope, deleted draft) → the same 404; claimed or not a draft → 409.
POST   /producer-claim/new-link-request {token}  public — 5/hour (MEH-3122). For a link that is no longer active: accepts a correctly signed claim token up to 90 days past `exp` (`decode_lapsed_producer_claim_token`), and for an ownerless page (a draft; since MEH-3947 a page published with the business's consent, whose notice points at the owner invite; since MEH-4821 also such a page after it was hidden, and a lapsed owner-invite token) tells the admin (email only since MEH-3589, one notice per page per day) so she can send a new link. Mints nothing, sends nothing to the owner. → always `{ok: true}`, whatever the token (no probing).
POST   /producer-claim/phone-code {token}  auth + verified email — 3/10min (MEH-4370). Only for a live `/v/` preview code on an ownerless draft (a `/c/` code → 409, unknown → 404, no phone on the draft → 422). Sends a 6-digit WhatsApp code to the draft's phone (phone_otp_tokens, 10 min, 5 tries; services/claim_phone_code.py). A signed-in caller whose own verified phone is the draft's needs none: `/preview` answers `phone_code_required: false` and the claim passes without `phone_code` (30/12/2026). At most 5 codes per draft in 24 h, across all accounts (409 `claim_phone_code_daily_cap`). → {sent: "true"}.
POST   /producer-claim                     auth + verified email (MEH-4106: `require_verified_email`, 403 {code:"email_unverified"} before the token is read) — 10/hour. Body {token, declaration_accepted, terms_accepted, phone_code?} (MEH-4370: `phone_code` required, 6 digits, when `token` is a `/v/` code; wrong / expired / sent to an older phone → 422; a match sets producers.phone_verified). Refuses admin (403) and a user who already has a business (409);
                                                     both boxes required (422). Locks the producer row FOR UPDATE, re-checks ownerless + (draft, or MEH-3945: approved through publish-with-consent — owner_invite_consent_note + claim_link_sent_at set) (409; same rule on /preview), then sets
                                                     user.producer_id / role="producer" / is_producer, stamps producers.declared_at + declaration_version and
                                                     users.terms_accepted_at + terms_version. A draft STAYS "draft" — she completes the page and submits via
                                                     POST /producers/me/submit-for-review, so the manual approval gate is unchanged; a consent-published page stays "approved" (MEH-3945). Background for a draft: WhatsApp welcome,
                                                     producer welcome email, risk score (same three as a self-registered draft); for a live page: the approved email + risk score, owner_invite_accepted_at stamped, any outstanding owner invite and claim_link_sent_at cleared (the link dies; hide and reject clear it too); and MEH-3410 the admin's "הטיוטה של … נקלטה" alert (email + WhatsApp: business, owner name + email, city; none for is_test, none on 4xx). → {producer_id, status}.
POST   /admin/producers/{id}/products      admin  — 60/hour. MEH-2326 (chunk D). ProductCreate → ProductOut, 201. ONLY while no account owns the page and it is
                                                     a draft OR (MEH-4286) approved or inactive — `_admin_products_editable`, producer row locked FOR UPDATE; otherwise 409 (pending,
                                                     rejected, or any page with an owner). Products cap (MEH-3022, `enforce_cap`). No new-product alert. The six diet flags (is_*) are DROPPED — they are the owner's self-declaration, set from her dashboard after the claim (Sapir, 26/10).
PATCH  /admin/producers/{id}/products/{product_id}  admin — 60/hour. MEH-4286. AdminProductRenameIn {name, description?} → ProductOut. Same 409 rule as POST;
                                                     a product of another business → 404. Only name (and description when sent; null clears) move: photo, price, order stay.
DELETE /admin/producers/{id}/products/{product_id}  admin — 60/hour. Same 409 rule; a product of another business → 404. Image destroyed after commit. 204.
POST   /admin/producers/{draft_id}/merge-owner  admin — 30/hour. MEH-3865. Body {target_producer_id}: a business its owner registered herself (draft or pending, exactly one
                                                     owner). The admin list offers the pairs `services/draft_twins.py` matched; the route itself does not re-run the match (an admin
                                                     action). Every refusal before any write (409, Hebrew): not an ownerless draft · target approved/rejected/inactive · different kind
                                                     or is_test · no owner · two owners · open orders · > MAX_PRODUCTS after the merge · same row. Both producers locked in id order.
                                                     What survives, column by column and child table by child table: `services/draft_merge_policy.py` (her name, contacts, images,
                                                     declarations and history win; the admin's prose stays; her delivery / pickup setup replaces the draft's whole). Her row is
                                                     deleted through admin_delete_producer in the same transaction. Pending stays pending only if the merged page passes submission_missing_items.
                                                     Background: the owner's email (send_owner_draft_merged). → {producer_id, status, products_moved}.
                                                     Once she owns the page the products are hers, edited from /producers/me/products only.
GET    /admin/producers/{producer_id}/identity-matches  admin — 120/minute. MEH-3885. Every business that shares a strong signal (phone, email,
                                                     Instagram, website, Facebook — `services/business_identity.py` matches_for_producer) with this one, any status,
                                                     with an owner or without → {matches: [{producer_id, name, status, owner_email (full, admin only), reasons,
                                                     can_merge, merge_blocked}]}. `can_merge` / `merge_blocked` come from the same refusal list as the merge below.
POST   /admin/producers/{keep_id}/merge-owned  admin — 30/hour. MEH-3885. Body {other_producer_id}: another page of the same business, BOTH with an owner.
                                                     Every refusal before any write (409, `api_error_detail` code `merge_*`): same row · the other page was ever
                                                     public (status not draft/pending; or a rejection / resubmission on record; or any review, favourite or order) ·
                                                     different kind or is_test · either side without an owner · an admin account linked to the other page · the other
                                                     has open orders · caps after the merge · the other page is not in matches_for_producer(keep) (no shared signal).
                                                     The kept page wins (`services/owned_merge_policy.py`): while it is draft / pending the other fills only blanks
                                                     (contacts, text, place as one group, logo / photo, gallery within the cap), adds products (same name → the kept
                                                     one's wins), delivery areas / pickup points when the kept page has none of its own (their settings columns only when the kept page's own switches are also off), events / group buys / recipes / kashrut
                                                     and category requests. A reviewed kept page takes NOTHING (no unreviewed content or contact route goes live).
                                                     Staff, order settings, offers and billing never move. The kept page's status does not change. The other page's
                                                     accounts are unlinked (→ consumer) BEFORE its row is deleted through admin_delete_producer (no "deleted" email);
                                                     other shops' products sourced from it point at the kept page. Background: an email to each account on each side
                                                     (send_other_owner_merged / send_keep_owner_merged). → {producer_id, status, products_moved, accounts_unlinked, content_moved}.
```

### Draft preview link + publish with recorded consent (`app/routers/producer_draft_preview.py`) — MEH-3377

For a business that has not registered: an admin builds its page as an ownerless DRAFT, shows it to the business before anything is public, and publishes it once the business has agreed in writing. The preview token is read-only and is a different scope from the claim token, so a forwarded preview link cannot take the page over, and a claim link cannot be used to read it here.

The public page is `frontend/app/[locale]/draft-preview/[token]/` (noindex, `referrer: no-referrer`, rendered per request: it answers `private, no-store`). It renders the regular business page under `PreviewModeProvider` with a banner that says the page is not on the site yet. `middleware.js` lists `/draft-preview/:path*` because the token has dots. MEH-4376: its `generateMetadata` (`draft-preview-metadata.js`, shared with `/v/<code>`) makes one uncached server GET of `/producer-preview/{token}` (3 s, no retry) so the link card names the business and shows its first Cloudinary photo; any failure, a 429 from the shared Vercel egress included, falls back to the generic card.

```
POST   /admin/producers/{id}/review-link           admin  — MEH-4026: the business's "request a review" URL, the same one GET /producers/me/review-link gives the owner (services/review_invite.py) → {url, expires_at}. Approved only (else 409 "קישור לבקשת ביקורת זמין רק לעסק מאושר"), 404 if missing, 30/hour, no DB write; logs ids only.
POST   /admin/producers/{id}/preview-link          admin  — 30/hour. Ownerless draft only (409 "אפשר רק לטיוטה שעוד אין לה בעלים"), 404 if missing.
                                                     → {url: {frontend_url}/v/<code>, expires_at}. MEH-3896: a 12-character random code, a share_links row
                                                     (scope "draft_preview", 14 days, sha256 stored). The old /draft-preview/<HS256 JWT scope:"producer_draft_preview">
                                                     links no longer open (MEH-4072, decoder removed once the last one expired 11/12). A code stops working the moment the draft is claimed, published, rejected or deleted.
GET    /producer-preview/{token}                   public — 60/min. {token} = a short code (an old JWT gets the 404 below, MEH-4072). → ProducerDetailOut of the draft, hydrated like GET /producers/{id}.
                                                     Unknown or bad code, bad signature, expired, wrong scope, no longer an ownerless draft → the same 404 "הקישור לא תקף או שפג תוקפו".
GET    /producer-preview/{token}/events            public — 60/min. MEH-4181: the draft's events for the preview — active, today (Israel) onward, soonest first → list[EventOut].
                                                     Same 404 as above for a dead link. GET /events keeps leaving a draft's events out (approved businesses only).
POST   /admin/producers/{id}/publish-with-consent  admin  — 30/hour. Body {consent_confirmed: true, consent_note (1–500, non-blank), consent_screenshot_url? (a URL from POST /upload/person-photo/consent, MEH-4839, else 422)}. Optional ?slug= and the 422 slug_required gate, as on approve (MEH-3914).
                                                     Ownerless draft only (409). Row FOR UPDATE. Runs the same gates as an approval (`_assert_approvable`:
                                                     photo; a missing licence is logged, not blocked, and the business gets no verified badge — MEH-3026), with the
                                                     phone-verified gate overridden — there is no owner to verify it yet. Sets status "approved", stores the
                                                     note in producers.owner_invite_consent_note and the optional screenshot URL in producers.consent_screenshot_url
                                                     (migration `c3e7a1f9d5b2`, VARCHAR(500) NULL, Expand-only; on ProducerAdminOut only), pings IndexNow. Sends NOTHING to the business.
                                                     → {producer_id, status, slug}. The owner gets her account afterwards through the owner invite (below).
```

`POST /admin/producers/{id}/approve` still answers 409 on a draft (MEH-2121). This route is the one exit from `draft` that skips `pending`, and it exists only for an ownerless draft with a recorded consent.

### Owner invite (`app/routers/producer_owner_invite.py`) — MEH-2974

The mirror image of the owner-claim link above, and **not** a duplicate of it. There, an admin prepares a DRAFT and its owner takes it over. Since MEH-4821 both links open the same page with the same steps, for a new account or one she already has. Here, the admin builds and APPROVES the whole page — after written consent from the owner — and then hands over a live page to someone who has no account at all. The link is what creates one.

That difference is what the token shape follows from: handing over a LIVE page needs a credential that can be revoked, so this one is a random secret whose **sha256** lives on the producer row (single-use, 7 days, killed by a resend, a cancel or an acceptance), where the claim credential was a stateless JWT that could not be revoked before its `exp` (since MEH-3896 it is a stored `/c/` code, which MEH-4106 expires on a re-mint or a detach, but never on the claim itself). Merging the two would mean giving one flow the other's token, and both directions are worse. **There is no `users` row until acceptance** — that is what keeps the onboarding sequence, the welcome mail and forgot-password from reaching an invitee who has signed nothing.

The page she lands on is `frontend/app/[locale]/owner-invite/`, built on the `/claim` token flow (MEH-2324): first load moves the token into the tab's sessionStorage (`lib/claim-token.js`, extended for this path) and replaces the address with `/owner-invite`; the page is `noindex` + `Referrer-Policy: no-referrer`; Sentry and Speed Insights scrub `/owner-invite/<x>`. No `middleware.js` entry is needed — the token is `token_urlsafe` and carries no dot, so the catch-all matcher already covers it (unlike the JWT the claim link uses). `owner-invite` IS in `lib/static-routes.json`.

```
POST   /admin/producers/{id}/owner-invite          admin — 10/hour. Body {name, consent_confirmed, consent_note, email?}. v3: the email is OPTIONAL — with none, nothing is
                                                     mailed and the admin copies the link into WhatsApp or Instagram herself.
                                                     consent_confirmed != true, or a blank/whitespace note → 422 (schema-level: a statement about the body, so it leaks nothing).
                                                     Status neither "approved" nor "inactive" → 409 · already has an owner → 409 · the email, if given, already belongs to a user → 409 (v1 does NOT link an existing account).
                                                     MEH-3246: no photo → 422 Hebrew (services/invite_gate.py), because acceptance publishes the page. MEH-3026: a missing licence number no longer blocks the invite (the page goes live without "מאומת").
                                                     404 if missing. A second call REPLACES the invite, token and all. → {invite_url, email, name, sent_at, expires_at} — the ONE response
                                                     that carries the raw token. There is no GET that re-reads it; the DB holds only the hash.
POST   /admin/producers/{id}/owner-invite/resend   admin — 10/hour. No body: resending to a DIFFERENT address is a different consent and goes through create.
                                                     New token, previous one dead. 404 when there is no invite, 409 once accepted, 422 when the page lost its photo (MEH-3246). Same response shape.
DELETE /admin/producers/{id}/owner-invite          admin — 30/hour. Withdraws an unaccepted invite and clears the invitee's email + name with the token (PII of a
                                                     non-user, MEH-2208's תיקון 13 class). Keeps owner_invite_created_by + the consent note — the record that an invite WAS sent.
                                                     404 when there is nothing to cancel, 409 once accepted. v3: a resend and a cancel each clear the three code columns too.
POST   /admin/producers/{id}/detach-owner          admin — 10/hour (MEH-3256 D9, "ניתוק בעלים"). Body {confirm_name, expected_owner_user_id}. The owner's account stays:
                                                     role → consumer, producer_id → NULL, is_producer → false, token_version += 1 (every session retired). The business keeps
                                                     its data and status; `owner_invite_accepted_at` → NULL, so the row is invitable again. MEH-4467: her staff, pending staff invites, order copy addresses and catalog connections end, ordering goes off (`producer_order_settings.enabled` → false, `business_id_number` and `seller_address` → NULL) and `payment_info` loses `link` and `note` (`services/business_owner.py`). MEH-4106: the page's live producer_claim codes expire too, so a /c/ link sent before the claim cannot hand the page to someone else. 404 no business / no owner,
                                                     409 the owner is not `expected_owner_user_id` (changed since the page loaded), 409 two accounts are linked to the business,
                                                     409 the owner hosts a live experience (`experiences.host_user_id`, active, not rejected, dated today or later or
                                                     recurring: the experience belongs to her account, not the business, so it must be cancelled or end first),
                                                     422 the typed name differs (spaces around it ignored), 403 the owner is an admin or the SUPER_ADMIN_EMAIL account. Mails the former owner (`services/owner_detach.send_owner_detached_email`). → {ok: true}.
GET    /auth/owner-invite/{token}                  public — 30/hour. → {producer_name, email, requires_farmer_declaration, will_publish, preview} and nothing else.
                                                     v3: `email` is null when the invite carries none (the page renders an empty, editable field); `will_publish` is true while the
                                                     business is hidden, which is what the submit button's copy branches on; `preview` is the claim preview fields the claim
                                                     page shows (ProducerClaimPreviewOut), built HERE rather than by pointing the page at /producers/* — a hidden business must not
                                                     become reachable through a public endpoint before its owner accepts, and holding the link is the only way to see it.
                                                     Every unusable link —
                                                     never minted, mistyped, expired, accepted, replaced, cancelled — answers ONE 404 with byte-identical bodies.
                                                     ⚠ The token is in the PATH, as the card specifies, so it reaches HTTP access logs and Sentry's request context.
                                                     `producer_claim.py` made the opposite call for its weaker token (PR #3579); `admin_outreach.get_prefill` is a live
                                                     precedent the other way. Pinned as a known exposure by a test, with a POST-with-body follow-up recommended.
POST   /auth/owner-invite/open                     public — 30/min. MEH-4821. Body {token}: an invite token or the /c/ code of a draft (or a /claim JWT sent before MEH-3896). → the same shape as
                                                     the GET plus `state` ("draft" waits for the admin's approval, "hidden" is published by accepting, "live" only changes
                                                     hands). `email` is null for a /c/ link. The same single 404. The page uses this one; the GET stays for older tabs and
                                                     opens invites only. Every route below takes either link too (`services/owner_link.py`): on a draft an accept leaves the
                                                     status "draft", sends the welcome of a registered draft and not the approved mail, and takes `social_consent` (optional).
POST   /auth/owner-invite/email-code               public — 5/hour. v3. Body {token, email}. Records the address (lower+trim) on owner_invite_email, mints a 6-digit code
                                                     (secrets.randbelow), stores ONLY its sha256, sets a 10-minute expiry, zeroes the attempts counter and mails the code.
                                                     THE ANSWER IS BYTE-IDENTICAL whatever happens — free address, address that already has an account, failed send — because the
                                                     endpoint takes an arbitrary address from whoever holds the link, so a different answer would be an account-existence oracle.
                                                     What differs is invisible: a taken address is not mailed and no code is stored, so the acceptance it would lead to dies at the
                                                     409 it was always going to die at. An invalid link still 404s — that is a fact about the LINK, which the caller already holds.
POST   /auth/owner-invite/email-code-existing      signed in + verified email (require_verified_email) — 5/hour. MEH-3256 (grill retro D8). Body {token}.
                                                     UI: /owner-invite renders OwnerInviteExistingAccount.jsx for a signed-in reader (no address, no password field); a signed-out reader gets "כבר יש לכם חשבון" → loginHrefBackHere(), shown only once the token has left the address bar.
                                                     Mails a code to the SIGNED-IN account's own address (no address input, so no oracle), records it on owner_invite_email.
                                                     403 for an admin / super-admin account, 409 for an account that already has a business (producer_id or is_producer)
                                                     or any role other than consumer (allow-list).
POST   /auth/owner-invite/accept-existing          signed in + verified email — 10/15 min. MEH-3256. Body {token, code? | google_id_token?, terms_accepted, declaration_accepted, farmer_declaration_accepted?}. MEH-3675: `google_id_token` (a Google ID token minted ≤ 5 min ago, `email_verified`, `sub` = the account's linked `google_id`) replaces `code`; any failure, or neither field, → the same 422 "צריך לבקש קוד". A grower-category page needs the grower line (MEH-3137) exactly as on /accept: 422 before the code is spent.
                                                     Same refusals, then the user row is locked FOR UPDATE (MEH-4821: user, then producer) and re-read: the refusals again, plus blocked (403),
                                                     unverified (403) and a token_version changed since auth (401), then the code (422, one attempt; its UPDATE takes the PRODUCER row lock), then _has_owner (409), then the SAME conditional UPDATE as /accept (`_claim_invite`, one owner).
                                                     The account becomes the owner (role="producer", producer_id, is_producer, terms stamp), token_version += 1 so every
                                                     older (consumer) session dies, and a fresh session is issued like login. No users row is created, no password touched.
POST   /auth/owner-invite/accept                   public — 10/15 min. Body {token, email, code, password, terms_accepted, declaration_accepted}; both consents required (422),
                                                     full password policy (422). v3: the address must equal owner_invite_email and the code must verify against
                                                     owner_invite_code_hash (compare_digest) inside its 10-minute window and under 5 attempts. A wrong code or a mismatched
                                                     address → 422 and the attempts counter +1, which is the ONLY write a failed accept makes; at the cap the code is dead even
                                                     for the correct value and a new one must be requested. One transaction: a CONDITIONAL UPDATE claims the token (MEH-1820 — the affected-row count IS
                                                     the lock, so two in-flight accepts yield exactly one user), clears the hash, stamps producers.declared_at +
                                                     declaration_version + owner_invite_accepted_at, and INSERTs the user (role="producer", producer_id, is_producer,
                                                     email_verified=true, password_changed_at, terms_accepted_at + terms_version). The email being taken in between is
                                                     caught by the unique index and rolls the claim back with it → 409, zero writes, link still live.
                                                     v3, in the same UPDATE: the three code columns are cleared, and a hidden page is set to "approved" — the publish.
                                                     MEH-3268: a hidden page that lost its photo after the invite went out (MEH-3026: the licence is no longer a gap)
                                                     (services/invite_gate.py content_gaps) is HELD — the owner is linked, status stays "inactive", no 422 (she cannot
                                                     fix it from this page). An already-approved page gets no status write. IndexNow is pinged only when the page was
                                                     published. After the commit the admin is notified
                                                     (notify_admin_owner_invite_accepted — email only since MEH-3589, no new env var), with `published`
                                                     distinguishing the outcomes and `missing` naming what a held page lacks.
                                                     Issues the same access token + refresh/fingerprint cookies as /auth/login. Background: the EXISTING
                                                     business-approved email (the two builders in services/admin_producer_emails.py, by import) — no welcome mail, no WhatsApp template;
                                                     not sent for a held page (that email says the page is visible). /accept-existing follows the same rule.
```
### Order staff (`app/routers/producer_staff.py`) — MEH-3526

Table `producer_staff` (migration `c6e8a0b2d4f5`, expand-only, a new table: `EXPECTED_TABLES` +1): `id` · `producer_id` (FK CASCADE) · `user_id` (FK CASCADE, NULL until accepted) · `invited_email` · `role` (`'orders'`, CHECK) · `token_hash` (sha256 hex, NULL after accept) · `expires_at` (7 days) · `invited_by` (FK SET NULL) · `status` (`pending · active · revoked`, CHECK) · `created_at` · `accepted_at` · `revoked_at`. One active membership per user (partial unique on `user_id WHERE status='active'`); one live row per (business, lower(email)). Cap 5 per business in `limits.py` (`staff`), pending invites included until they expire. The permission is read from this table on every request (`services/order_access.py` `require_order_access`), never from the JWT; it applies to the eight routes of `product_order_business.py` that list and move orders, and to nothing else. Staff see open orders and those closed in the last 7 days, of the kind the owner chose for them (`orders_scope`, MEH-4467). `/auth/me` carries `staff_of: {producer_id, name} | null`. A pending invite the owner withdraws is deleted; removing an active member, the member leaving, or the account becoming a business owner (claim, owner invite, business registration: `services/staff_membership.py`) marks the row `revoked`; the same step deletes pending invites sent to that account's address once the address is proved (a business registration on an unverified address does it at `/auth/verify-email`; an owner invite that creates the account does it too; MEH-4138), and the registration upgrade banner names the team she leaves before submit.

```
GET    /producers/me/staff                       owner — the list + max_staff
POST   /producers/me/staff                       owner — 10/hour. {email}. Same answer whether the address has an account or not; 409 Hebrew at the cap,
                                                 for the owner's own address, or an address already on the team. An expired invite is minted again.
PATCH  /producers/me/staff/{id}                  owner — {orders_scope: all|point|deliveries, pickup_location_id?} (MEH-4467): which orders this
                                                 person sees, is alerted about and may act on. POST takes the same two fields; left out on a
                                                 resend, the choice stays. 404 for another business's row or point.
DELETE /producers/me/staff/{id}                  owner — revokes (pending or active). 404 for another business's row.
POST   /staff-invites/preview                    no sign-in — 30/hour. {token}. Reads only (MEH-4137): {business_name, invited_email} with the address
                                                 masked (`mask_email`, o***@domain); 404 Hebrew for a used, withdrawn, expired or unknown link. The
                                                 full address is never sent, so a forwarded link does not leak it.
POST   /staff-invites/accept                     signed in, verified email equal to the invited one — 10/hour. {token}. One conditional UPDATE, rowcount
                                                 checked; 403 names the masked invited address (MEH-4137); 409 for an owner, staff elsewhere, or a
                                                 business with no owner. Answers {producer_id, name}.
DELETE /users/me/staff-membership                the staff member leaves.
```

The invite page is `frontend/app/[locale]/staff-invite/`, on the `/claim` token flow. It reads the preview before its text renders and names the business and the masked address (MEH-4137); first load moves the token into the tab's sessionStorage and replaces the address with `/staff-invite`; `noindex`, `no-referrer`; Sentry, Speed Insights and Clarity scrub or skip `/staff-invite/<x>`.

### Producers (`app/routers/producers.py`, `producer_me.py` + `producer_me_analytics.py`, `producer_me_review.py`, `producer_me_locations.py`)

```
GET    /producers                                 public — filters: lat+lng+radius_km, require_physical, category, delivery_city,
                                               has_delivery, verified, kosher, city (producer city), availability_state, grass_fed,
                                               near_city (MEH-2602 — the map's city filter: own city OR a location row in it OR
                                               delivers there; located ones ordered first, non-geo mode only)
                                               MEH-3219 (B17): lat/lng are rounded to 2 decimals (~1 km) on entry, here and in
                                               GET /rescue/offers, before any distance math; the client rounds before storing too
                                               sort: daily (default) | newest | rating (MEH-1483). "daily"/absent → an order
                                               that changes each Israel day, same all day and across pages, so no business
                                               stays last (Sapir 23/12/2026); a `created_before` cursor keeps the day it began.
                                               "newest" → created_at DESC. "rating" → unreviewed (NULL avg or reviews_count<1) LAST, then
                                               MEH-2617 Bayesian score (avg*n + 4.0*5)/(n + 5) DESC, tiebreak
                                               reviews_count DESC, then created_at DESC. Any other value → 422 "ערך מיון לא חוקי".
                                               Non-geo only (geo results always order by distance). Drives the /producers sort select.
                                               MEH-1829: sort=distance (needs lat+lng, NO radius_km) → ORDER BY the MEH-1402
                                               nearest-location Haversine ASC, NULL-coords rows LAST (sorted, never hidden — no
                                               radius filter, no has_physical_location filter), tiebreak created_at DESC. Attaches
                                               distance_km per row (null for a coordinate-less producer). X-Total-Count is the same
                                               number as under any other sort with the same filters (count_q untouched).
                                               sort=distance without lat or lng → 422 {code: "distance_sort_needs_location", message: "כדי למיין לפי מרחק צריך לשתף את המיקום"} (MEH-1943).
                                               With radius_km the request is geo mode and the sort axis is ignored, as before.
                                               MEH-2109: ?cursor (opaque, ≤200 chars; wins over ?offset). A page with more rows after it
                                               carries X-Next-Cursor and Link: <https://<site>/api/producers?…&cursor=…>; rel="next".
                                               The cursor holds the next offset and the moment page 1 was read; every later page
                                               leaves out businesses created after it, so a walk never repeats a row when one joins.
                                               A broken cursor, or an offset above 100,000, → 422 Hebrew. Code: services/list_cursor.py.
                                               Pinned is only who EXISTS (created_at, to the microsecond): a business removed or hidden
                                               mid-walk, or a rating/distance change under those sorts, can still move a row across pages.
                                               MEH-2109: ?updated_since=<ISO 8601, no zone = UTC> → only businesses whose row was saved at or
                                               after it (updated_at), or never edited and created at or after it (the sitemap <lastmod> reads
                                               the same updated_at, for edited rows only). A change saved only on a product or a branch, or a
                                               business that left, is not seen; a save nobody sees (risk score) counts. Send updated_since
                                               again with every cursor page: the cursor does not carry it.
                                               Code: services/list_changes.py.
                                               MEH-1465: ?category is REPEATABLE (list[int]) — ?category=1&category=2 ORs over the
                                               ids (a producer in any selected category matches). A single ?category=5 still works
                                               (parses to [5]). Filtered via EXISTS on producer_categories (Producer.categories.any),
                                               so a producer in two selected categories appears once; X-Total-Count stays consistent.
                                               15/12: with ?q=, rows that came from the meaning or Haiku fallback (no word matched)
                                               carry the response header X-Search-Related: 1 (SearchResult.related); the page says "no match" first.
                                               MEH-4074: ?free_delivery=true → a delivery can cost nothing: a fee of 0, or free from an
                                               order total the business states. With delivery_city / delivery_cities / near_city the
                                               terms must hold for that city (its own row first, then the business's). AND with the rest;
                                               only `true` filters. Code: services/listing_extra_filters.py free_delivery_condition.
                                               Not read: a parcel's own free total (shipping_free_above_agorot). A total stated with no
                                               fee under it counts; a day with no city may be another city's row than the free terms.
                                               MEH-4239: ?facets=true adds X-Facet-Counts, compact JSON: for each filter option, the
                                               total the same list returns with that option on too (keys: a boolean param's name, or
                                               kosher_level:mehadrin / kashrut_dairy:<kind> / cuisine:<code>). Counted by the list's own
                                               query. Absent when the rows came from the meaning-based or AI fallback. With ?q an option that
                                               counts 0 is left out (the list would try those fallbacks, so 0 is not known). Send limit=1 when
                                               only the numbers are needed. Absent too with ?cursor, and past 40 a minute (the list still
                                               comes, MEH-4900). Code: services/search_service.py facet_counts.
                                               MEH-1282: ?require_physical (geo-only, default false). Geo results include
                                               delivery-only producers (has_physical_location=false) by default so the home
                                               "קרוב אליי" flow surfaces every nearby business; require_physical=true keeps
                                               MEH-213's has_physical_location filter (map-pin semantics). No effect outside geo mode.
                                               MEH-986 ch3b (P0 legal — חוק איסור הונאה בכשרות): ?kosher is VERIFIED-ONLY.
                                               kosher=true → kashrut_verified_at IS NOT NULL (admin-stamped, admin_kashrut.py:75);
                                               kosher=false → kashrut_verified_at IS NULL. NEVER keys off the free-text
                                               Producer.kosher column (which no longer serializes on public ProducerListOut/
                                               DetailOut — kept only on ProducerAdminOut/OwnerOut).
                                               MEH-4372 (MEH-4367): ?kosher_level=mehadrin ("מהדרין ומעלה") and ?kashrut_dairy=dairy|meat|parve
                                               MEH-4476: ?no_kashrut_certificate=true ("בלי תעודת כשרות") = kashrut_none_declared_at set AND no current certificate (services/kashrut_status.py). Only true filters.
                                               MEH-2572: every row carries has_current_kashrut (derived, no column) = the ?kosher=true answer for that business; the site counts the "כשרות מאומתת" switch from it.
                                               narrow VERIFIED, unexpired kashrut only: the level reads admin-granted kashrut_badges ∩
                                               trust_tier.MEHADRIN_AND_ABOVE {mehadrin, badatz}; the dairy mark is the owner's own
                                               producers.kashrut_dairy. Any other value → 422.
                                               MEH-4379 (MEH-4367 chunk B): the owner PUT /producers/me takes kashrut_dairy
                                               (dairy|meat|parve|null, else 422). Public ProducerListOut/DetailOut emit it only
                                               beside verified, unexpired kashrut (null otherwise); Owner/Admin outputs always do.
                                               MEH-4368: repeatable ?cuisine=mizrahi&cuisine=asian ("סגנון מטבח") keeps a business whose
                                               producers.cuisine_styles overlaps the asked codes (OR within the axis, AND with the rest;
                                               services/cuisine_filter.py). Codes: app/cuisine_styles.py. Unknown code → 422.
                                               MEH-4467: repeatable ?supervisor=sup-landa ("מי משגיח", codes in app/kashrut_supervisors.py, OR within
                                               the axis): a live, admin-checked supervising body. It is NOT a kosher filter: it also returns a
                                               business with no rabbinate certificate. Unknown code, sup-other included → 422. Every row and the
                                               detail carry kashrut_supervision {bodies:[{code,name}], kosher_shown} or null.
                                               MEH-1259 (P0 legal — חוק תוצרת אורגנית 2005): ?organic REMOVED — it matched the
                                               self-declared organic_certified boolean (unverified). Re-add only behind an
                                               admin-verified flow. Column + owner toggle + admin checkbox kept.
GET    /producers/{producer_id}                   public
GET    /producers/{producer_id}/google-rating     public — MEH-1490: live Google-rating trust line. Read-only
                                               server-side proxy to Places API (New) (X-Goog-FieldMask:
                                               rating,userRatingCount,googleMapsUri). NEVER persists any value
                                               (ToS §3.2.3(b) No Caching). 200 → { rating, user_rating_count,
                                               google_maps_uri } only when a place_id is mapped AND count ≥ 10;
                                               204 (fail-quiet) on no place_id / count<10 / API error / no
                                               GOOGLE_PLACES_API_KEY / today's daily cap of 25 Google calls
                                               spent (MEH-4061, Israel day, in-memory); 404 only for an
                                               unknown producer. 60/min.
PUT    /admin/producers/{producer_id}/google-place-id  admin — MEH-2582: body { google_place_id: str|null }
                                               (blank/null clears; bare place_id only, a Maps URL → 422).
                                               Writes ONLY that column; skips the full admin PUT's
                                               effective-state gates (licence, delivery) on purpose — the
                                               approval row maps pending businesses that still fail them.
                                               404 for unknown id or an organizer. 30/min.
GET    /producers/me/google-profile           👤 MEH-3641: { available (server has a Places key), google_place_id }.
GET    /producers/me/google-profile/candidates 👤 MEH-3641: ?q= (≤120; empty → the business's name + city). Places
                                               Text Search, ≤ 3 { place_id, display_name, formatted_address }; [] when
                                               Google found none; 503 Hebrew with no key or a Google error. 10/hour.
PUT    /producers/me/google-profile           👤 MEH-3641: body { google_place_id: str|null } (same normalisation as
                                               the admin PUT). A link is accepted only when the Google name or phone
                                               (mobile or landline) matches the business, else 409 Hebrew; a place_id
                                               already linked to another business → 409 Hebrew; 503 when
                                               Google cannot be asked; null unlinks with no Google call. A change on an
                                               approved business sends the admin the sensitive-edit email
                                               ("הפרופיל בגוגל"). Organizer → 404. 10/hour.
GET    /producers/me/google-profile/check     👤 MEH-3641: live Place Details → rows [{ field: name|phone|website,
                                               ours, google, verdict: same|different|missing }] + hours_ours /
                                               hours_google (no verdict). Website "same" = any page on her own site,
                                               or her own page here (not another business's). Nothing from Google is stored (ToS §3.2.3(b)). 404 Hebrew
                                               when not linked, 404 "כבר לא קיים בגוגל" when Google answers 400/404
                                               for the linked place ID, 503 on no key / Google error. 10/hour.
GET    /producers/holiday-order-by                public (MEH-4870: ?holiday=YYYY-MM-DD&id=… up to 60 → {id: {open_until}}; null = closed, no entry = no line)
GET    /producers/by-slug/{slug}                  public
                                               MEH-2534: miss on a slug whose business was DELETED (ownerless
                                               retired_slugs row) → 410 "בית העסק כבר לא במהמקור"; never-existed
                                               or renamed-away slug → 404. Middleware rewrites (no status — a 410 rewrite shows Vercel's
                                               own GONE page) to /[locale]/business-gone → ProducerGone, 200 + noindex.
                                               Not via [slug]: its Data Cache keeps the last 200 after a delete (MEH-2576).
                                               MEH-3336: a slug RENAMED away from a business that is still public →
                                               404 {detail: {code: "slug_moved", message, slug: <current>}}; the
                                               middleware answers the browser 301 → /<current> (locale prefix kept,
                                               query kept, only a-z0-9- slugs followed). Every old slug points at the
                                               business, so renames chain. A renamed business that is no longer
                                               public → plain 404. Slugs are minted Latin (a-z0-9-, ≤40): Instagram
                                               handle, else the name transliterated (place names from
                                               `backend/app/data/place_names_en.json`, then common words, then letter
                                               rules with added vowels: "משק דביר כפר נטר" → meshek-dvir-kfar-netter,
                                               03/12/2026); collision → town appended
                                               (`-2` only as the last resort); a typed slug must be Latin (422
                                               `slug_not_latin`), checked only when the slug CHANGES so a legacy
                                               Hebrew slug stays editable. A name that transliterates to nothing
                                               (all-Arabic, no handle) → NULL slug, /producer/{id}.
GET    /producer-name-check?name=               public, 30/min — MEH-3086: the sign-up form's "already on the site?" hint. Returns `{matches:[{id,slug,name,city}]}` (max 3): live businesses (`is_business()`) whose name EQUALS `name` after lower-casing, dropping quote marks and collapsing spaces. Never a prefix match, never a draft/pending/rejected page, and nothing is written to `search_queries`. Names under 3 chars → empty list.
POST   /producer-identity-check            public (optional auth), 10/min + 60/h — MEH-3884: the sign-up form's "this business already has a page" warning. Body `{phone}`; a signed-in caller's own account email and phone are added server-side once verified, owners' account phones are never compared here, and an email in the body is never read (MEH-328). Compares phone(s)/email against every business in any status, owned or not (`services/business_identity.py`), test vs real kept apart. Returns `{match: null | {owner_email}}` — at most one, the owned one first, email masked (`o***@domain`), no name/id/status.
POST   /producer-access-request           public (optional auth), 3/h + 10/day — MEH-4096: "בקשת גישה" on that warning. Body `{phone, name, email}`. The page is found again from the phone by the same `business_identity.signup_match` (no business id in the body), and one email goes out. A page with no account (MEH-4590): the admin is told who asked and hands the page over herself, to the contact saved on the business. A page with an account: the owner is told the requester's name and address and where to add her to the team; nothing is granted. A signed-in caller's verified account email replaces the typed one. Per business: 3 emails per Israel day, the same address once in 7 days (`admin_settings` key `access_request:<producer id>`). Returns `{sent}` only: `true` for a repeat inside the week too, and `false` for every address once the day's cap is full. The name is letters only (no link can ride into the email).
POST   /producers/{id}/ownership-request     public (optional auth), 3/h + 10/day — MEH-4590: "העסק שלכם? לניהול החנות" at the end of "אודות" on the business page. Body `{name, email}`. 404 unless the business is public. The admin gets one email with who asked and the phone and email saved on the business, the only addresses the page may be handed to; nothing is granted. `{sent: false}` and no email when the page has an owner or no saved phone/email. The answer also carries `next`: `code` or `link` when `services/access_request.py start_handover` sent one to the saved phone or email (a test shop only, for an admin, until Sapir approves more), else null. `POST /producers/{id}/ownership-request/code` `{name, code}` (10/15 min) swaps that code for `{token}`, an owner invite. Same per-business cap and same row as the route above. `GET /producers/{id}` and `/by-slug/{slug}` carry `can_request_ownership` (bool, detail only, never on a list): whether the page offers the link (`services/access_request.py can_request_ownership`).
GET    /producers/random                          public — MEH-1288: one random APPROVED producer for the homepage
                                               "הפתיעו אותי" button. ORDER BY random() LIMIT 1; 404 when the catalog is
                                               empty (button is render-gated client-side on statsProducersCount > 0).
                                               Declared BEFORE /producers/{producer_id} (route-order guard).
                                               response_model=ProducerRandomOut → { "id": UUID, "slug": str|null }
GET    /categories                                public

# Follow / unfollow endpoints removed (MEH-2370). Interest is recorded as a
# favorite (/users/me/favorites); the producer_followers table was dropped in
# MEH-2392.

# Producer-self (role=producer)
GET    /producers/me                              producer
PUT    /producers/me                              producer — MEH-3026: no licence gate (the MEH-999 gate on newly-added license-required categories and on clearing the number is gone); without a number the business stays listed, without "מאומת". MEH-4229: `images` up to MAX_GALLERY_IMAGES (20) for every plan, 21+ → 422 Hebrew; the free-plan cap of 3 (MEH-3220) is gone. MEH-3245: a changed `phone` (compared as a normalised Israeli number) resets phone_verified=false and burns open codes; the owner re-verifies from the dashboard box.
                                                  MEH-4368: takes cuisine_styles (0–3 codes from app/cuisine_styles.py; null → [], a repeat counts
                                                  once; a 4th or unknown code → 422). A category_ids write with neither "מוצרים מוכנים" nor "בישול לפי הזמנה" clears them.
                                                  MEH-2073: notification-only admin ping when an ALREADY-APPROVED producer changes a
                                                  sensitive field — SENSITIVE_FIELDS = {phone, vegan_scope, vegetarian_scope,
                                                  gluten_free_facility, whatsapp_group (MEH-2626)} (producer_me.py; `city` left
                                                  under MEH-1938 5a and pings from the locations CRUD). Values are snapshotted before the setattr
                                                  loop and diffed post-commit, so a form resubmitting an unchanged value does NOT
                                                  ping; one BackgroundTask per PUT listing every changed field. Persistence,
                                                  status, requested_changes and the response shape are all untouched — this closes
                                                  the MEH-1508 hole where a business could pass the dietary cross-check at approval
                                                  and edit vegan_scope the next day unobserved. Fail-open at the task boundary
                                                  (_sensitive_edit_task), because the notifier's preamble sits outside its own
                                                  per-channel try blocks and a raising BackgroundTask would break the owner's 200.
                                                  MEH-3982: when vegan_scope / vegetarian_scope changes to 'all' on a business holding a
                                                  category that cannot be that (vegan: meat/fish/dairy/eggs/honey; vegetarian: meat/fish),
                                                  the same ping also lists `vegan_scope_animal_category` / `vegetarian_scope_animal_category`
                                                  (and `gluten_free_facility_bread_category` for 'dedicated' on the bread category)
                                                  (services/dietary_scope_conflict.py). Signal only — the save and the badge stand.
                                                  MEH-3261 (D11): for an APPROVED business, a changed description / short_description /
                                                  owner_bio (compared after strip) goes through the AI check first
                                                  (services/approved_edit_moderation.py) — REJECTED → 422 "הטקסט אינו עומד בהנחיות
                                                  הקהילה שלנו. אפשר לנסח מחדש ולשמור שוב." and nothing in the PUT is saved; fail-open
                                                  saves. Admin ping "📝 עסק מאושר עדכן תוכן … — טקסט סומן ע״י AI" only when the AI FLAGGED
                                                  the changed text (MEH-3995); an APPROVED verdict, an images change or a fail-open sends none.
                                                  Product POST/PUT of an approved business get the same check on name/description/
                                                  ingredients (422 on REJECTED; ping only when FLAGGED). AI call: 10 s timeout, 1 retry.
                                                  MEH-4242: the same check covers every owner-written public text — the page's secondary_phone_label,
                                                  top_product_name, price_range, new partner_stores / custom_questions entries, payment note,
                                                  special-hours notes, new delivery-zone names and the offer headline (PUT /producers/me);
                                                  location label/address/hours/pickup note (POST/PUT /producers/me/locations); new variant
                                                  names (PUT /products/{id}/variants); new product-group names (PUT /producers/me/product-groups,
                                                  menu import); "בדרך כלל" bag items (PUT /rescue/typical-items). Only NEW or changed text is
                                                  sent. Every non-admin text route is declared in backend/app/content_checks.py, held by
                                                  tests/test_meh4242_content_checks.py. Known exception: PUT /producers/me runs the AI under
                                                  the business's advisory lock (_lock_producer_updates must come first), so a slow AI call
                                                  delays a second save from the same business by up to the timeout.
POST   /users/me/verify-phone                    auth      — MEH-3302 (D14): send a WhatsApp code to the user's OWN phone (3/10min burst; 3 per user and 3 per canonical phone per rolling day across accounts → 429; after the 3-per-day caps, a number whose latest inbound message is "הסר"/stop → 503 with the generic "לא הצלחנו לשלוח" text, so the route does not reveal what a number replied; no phone → 400; already verified → 200). Token in user_phone_otp_tokens, 10 min, bound to the canonical phone
POST   /users/me/verify-phone/confirm            auth      — MEH-3302: { code: 6 digits } → stamps users.phone_verified_at + whatsapp_consent_at (5/min). Wrong guess increments attempts; the 5th kills the token. PATCH /users/me with a DIFFERENT canonical number clears phone_verified_at and kills unused codes; a reformatted same number keeps it. "הסר" clears whatsapp_consent_at. fire_alerts sends WhatsApp only when both stamps are set (the whatsapp_opt_in flag is kept, so verifying resumes alerts). GET /auth/me → phone_verified (bool) + whatsapp_ready (verified AND consent; false after "הסר", and then a new code restores consent). Caps run before the opt-out check, so a capped opted-out number answers 429 like any capped one
POST   /producers/me/answer                      producer  — MEH-4467: {place:"shop_opened", text ≤500}, her answer to "מה היה קשה או לא ברור?"; one line in the admin's morning email (an `email_outbox` row, no table of its own). 204, 5/hour
POST   /producers/me/verify-phone                producer  — send WhatsApp OTP (3/10min); MEH-2122 B: 503 "לא הצלחנו לשלוח את הקוד בוואטסאפ כרגע…" when WhatsApp is configured and the send failed (test rows and unconfigured envs stay 200); no code, and `verified: true`, when the caller's own account already carries this number verified (30/12/2026)
POST   /producers/me/verify-phone/confirm        producer  — confirm code, sets phone_verified (5/min). MEH-3245: the code must have been sent to the CURRENT number (a code for an earlier number → 400)
POST   /producers/me/kashrut-request             producer  — request a kashrut or certificate badge, or a supervising body (MEH-4467: badge_code sup-*, with supervisor_name for sup-other) (10/hr); needs cert_url (400 badge_request_photo_required)
POST   /producers/me/name-change-requests        producer  — MEH-1872 change the business name (5/hr). `status` in the answer:
                                               `approved` = the AI approved it and producers.name moved now, with one line in the
                                               admin's morning digest (Sapir 30/12/2026); `pending` = the public name did not move,
                                               an admin decides. Always `pending`: any other AI answer or a failed check, a page that
                                               is not approved, a business with "מאומת" or a live certificate, a name that claims
                                               kashrut, a name another business has or nearly has.
                                               409 at MAX_NAME_CHANGES requests (limits.py).
                                               400 if the requested name equals the current one; 409 if a PENDING request
                                               already exists (one open request per producer, so the admin never has to guess
                                               which change was wanted). `name` remains ABSENT from producer_me's
                                               _PRODUCER_WRITABLE_FIELDS — MEH-1851 removed it and this does not re-open it.
GET    /producers/me/name-change-requests        producer  — own request history, newest first (60/min)
GET    /producers/me/social-consent              producer  — MEH-3326: the owner's brand-post consent {on, source, at, queued_post} (60/min)
PUT    /producers/me/social-consent              producer  — MEH-3326: {on}. On stamps social_consent_at + source "dashboard" (an existing consent keeps its first date and source); off clears both and cancels this business's queued social_posts row; on, for a business already approved, queues its post (MEH-3327) (10/min)
PUT    /admin/producers/{producer_id}/social-consent admin — MEH-3326: {on}, a yes given on WhatsApp → source "whatsapp_admin"; same off rule; unknown business → 404 video_business_not_found (the shared "בית עסק לא נמצא" code) (60/min)
GET    /admin/social-posts?view=open|done         admin     — MEH-3327: posts for Mehamakor's Instagram/Facebook. open = queued, soonest first; done = published|failed|skipped|cancelled, newest first; at most 200. Each row carries the business's current name, slug, status (null after a delete), city and category names (60/min)
POST   /admin/social-posts/{post_id}/approve      admin     — MEH-3327 (Sapir 16/12): sets `approved_at` on a queued post (a second call keeps the first time); the site publishes it at its 12:00 slot through Meta (`services/social_publisher.py`). Not queued → 409 social_post_not_queued; unknown → 404 social_post_not_found. Optional body {story_image: base64 JPEG, ≤ 4,000,000 characters} (MEH-4467): the story shown beside the button, stored on Cloudinary and kept in `story_image_url`, ignored when the post has no `collaborator`; not a JPEG → 400 admin_image_data_invalid, upload failed → 500 admin_image_upload_failed, and in both the post stays unapproved. Returns the row, with `approved_at` and `publisher_on` (whether this environment can publish at all: production and `META_PUBLISH_TOKEN`; the list carries it too) (60/min)
POST   /admin/social-posts/{post_id}/outcome      admin     — MEH-3327: {status: published|failed|skipped, via (metricool|meta, required for published), post_url (https on instagram.com / facebook.com), error (required for failed)}. Only a queued post, or a cancelled one being marked published (it went out before the cancel; a day already taken → 409 social_post_day_taken); else 409 social_post_not_queued; unknown → 404 social_post_not_found. Blank strings are stored as null. published (not a late one) mails the business owner the post link (`notify_owner_brand_post`) (60/min)
GET    /producers/me/video                       producer  — MEH-339: the owner's video card {live, pending, pending_at, rejection_reason, status} (60/min)
PUT    /producers/me/video                       producer  — MEH-339: {url} a YouTube / Instagram / Facebook link to ONE video (services/producer_video.py, closed host list) → live at once (30/12/2026), a line in the admin's morning digest. Unsupported link → 422 code video_link_unsupported. The live link again → clears pending (10/min)
DELETE /producers/me/video                       producer  — MEH-339: removes the live and the pending video at once, no review (10/min)
GET    /admin/approvals                          admin     — MEH-2359: everything that waits for a decision, one list, the most urgent
                                               first: {total, items[]}. Each item: key, kind, why, urgent, waiting_since,
                                               business, history (earlier answers), reasons (ready ones), can_note, and one
                                               block for its kind. It only reads: a decision goes to the route its kind
                                               already has. Order and rules: services/approval_queue.py (60/min)
GET    /admin/videos/pending                     admin     — MEH-339: the review queue, oldest first, with the live video beside the new one (60/min)
POST   /admin/producers/{id}/video/approve       admin     — MEH-339: pending → live (video_verified_at, video_status=unchecked); owner mail. 409 video_nothing_pending (60/min)
POST   /admin/producers/{id}/video/reject        admin     — MEH-339: {reason 3–300} clears pending, stores video_rejection_reason; owner mail; the live video stays. 409 video_nothing_pending (60/min)
DELETE /admin/producers/{id}/video               admin     — MEH-339: removes the live and pending video (60/min)
GET    /admin/name-change-requests               admin     — the review queue; ?status=pending (default). Each row carries
                                               current_name + requested_name side by side, and taken_by
                                               [{id, name, status, same}]: the businesses that have that name
                                               (same: true) or one close to it (60/min)
PATCH  /admin/name-change-requests/{id}          admin     — {status: approved|rejected, reason_for_business?}. approved writes
                                               producers.name; rejected leaves it untouched. 409 on an already-reviewed
                                               request — re-approving would move the public name from a decision already
                                               taken. No "merged" status: unlike a category, a rename has no third outcome.
                                               MEH-4467: the owner is mailed either way; reason_for_business (≤300) is in
                                               the rejection email, and is stored in the row's admin_notes
GET    /producers/me/review-link                 producer  — MEH-1428 chunk 1: the owner's shareable "request a review" URL → {url}. Approved only (else 403 "קישור לבקשת ביקורת זמין רק לעסק מאושר"), 30/min, no DB write. URL = {frontend_url}/p/{slug}?rt=<token> (or /producer/{id} when the business has no slug). Token = HS256 JWT {producer_id, scope:"review_invite"}, 30-day TTL, NOT single-use (auth.py create_review_invite_token); a fresh call re-mints. Presenting it as `review_token` on POST /producers/{id}/reviews satisfies the contact-click gate for THAT producer only — invalid/expired/forged/other-producer → the same 403 as no contact; the row is stamped source="invite_link" (DB + admin payload only; the public ReviewOut never exposes it).
POST   /producers/me/request-review              producer  — MEH-1236 resubmit-for-review ping: pending → notification-only (admin WhatsApp+email via notify_admin_producer_resubmit, fail-open), requested_changes stays admin-owned; when it is set, changes_done_at=now() (MEH-4467), otherwise no DB write. MEH-2210: ALSO admits rejected → cap 3 (constants.MAX_PRODUCER_RESUBMISSIONS) else 409; then the MEH-2120 completeness gate (unverified phone → 422); then status=pending, resubmission_count+=1, resubmitted_at=now(), rejection_reason+code KEPT, admin ping "🔁 שליחה חוזרת #n", returns {detail,status,resubmission_count}. Every other status → 409. 3/hr
POST   /producers/me/submit-for-review           producer  — MEH-2100 draft→pending: DRAFT ONLY (else 409), 5/hr. Server-side completeness gate via services/submission_gate.submission_missing_items — image>=1 · product>=1 · category>=1 · location · receiving · phone_verified. On failure 422 with detail={code:"submit_gate_incomplete", message, params:{missing:[codes]}} (MEH-1943 shape, so detailToMessage renders `message` unchanged). On success: status="pending", submitted_for_review_at=now(tz-aware), admin ping via notify_admin_new_producer (post-commit BackgroundTask, fail-open). License is deliberately NOT gated (MEH-971 license_pending must still reach the queue); opening hours are one way to answer `receiving`, not required by themselves.
POST   /producers/me/availability-confirm          producer  — MEH-2697 "עדיין נכון": stamps producers.availability_confirmed_at = now (tz-aware UTC)
                                                              and changes nothing else. 20/hour. Returns { availability_confirmed_at }.
                                                              The same stamp is written by availability-state below; an ADMIN edit never
                                                              writes it. Public: ProducerListOut.availability_confirmed_at (null = never).
                                                              MEH-2697 decision 3 (3/12): a stamp given while on vacation is not shown
                                                              (public payload and GET /producers/me/dashboard `producer.availability_confirmed_at`
                                                              read null) once vacation_until has passed and no confirmation came after it —
                                                              services/availability_validation.confirmation_still_holds; the stored value is kept.
                                                              UI: dashboard "הזמינות עדיין נכונה?" after 14 days (components/dashboard/
                                                              AvailabilityStillRight.jsx); business page "אושר ע״י בית העסק · …" for 30 days.
POST   /producers/me/availability-state            producer  — MEH-291 enum write. MEH-2758: WRITES are pause-only
                                                              body: { state: "accepting_orders"|"on_vacation", vacation_until?: ISO date }
                                                              any other value → 400 (available_today / full_this_week removed, MEH-2782)
                                                              {code:"invalid_availability_state", params:{allowed:[...]}}. Both are the only values (MEH-2782).
                                                              a refused transition → 400 {code:"invalid_availability_transition",
                                                              params:{from, to}} (MEH-1943; unreachable while every state may move to both)
                                                              vacation_until optional: none = "סגור זמנית" (MEH-4571; was REQUIRED, 422)
                                                              producers.opening_date (MEH-4571, alembic a4d8f2c6e913, nullable Date): "נפתח בקרוב" until that Israel day;
                                                              written by PUT /producers/me, the admin PUT/POST; served on ProducerListOut; takes_orders() is false before it.
                                                              the ONLY availability write endpoint — the legacy POST /availability and
                                                              /availability-status are deleted (MEH-2758). PUT /admin/producers/{id} refuses
                                                              a CHANGE into a non-writable state (422, same code); an unchanged legacy value
                                                              resubmitted by ProducerForm still saves. PUT /producers/me never writes the field
                                                              GET /producers supports ?availability_state= filter (opt-in; default listing unchanged in Phase 2)
GET    /producers/me/locations                    producer  — MEH-1421 (MEH-1388 chunk 4a): owner's producer_locations
                                                              rows (ProducerLocationOwnerOut — full, incl. address/hours/phone),
                                                              ordered primary-first then created_at
POST   /producers/me/locations                    producer  — create a location (60/hr). ProducerLocationCreate.
                                                              First location forced is_primary; is_primary=true clears others.
                                                              same-city label rule → 422 with a STRUCTURED detail (MEH-1940,
                                                              same shape as auth.py's email_unverified / MEH-1164):
                                                                {"code": "location_same_city_needs_label",
                                                                 "message": <Hebrew, transition-safety only>,
                                                                 "params": {"city", "existing_kind", "existing_label",
                                                                            "existing_count"}}
                                                              The rendered copy lives in messages/he.json + en.json under
                                                              settings.locations.errors.same_city and is keyed on `code`;
                                                              `existing_kind` is the RAW enum, translated client-side.
PUT    /producers/me/locations/{id}               producer  — update (60/hr). Cross-owner id → 403 "אין הרשאה למיקום זה"
                                                              (missing id → 404). Demoting the sole primary → 422 "חובה מיקום ראשי אחד".
                                                              same-city check only when city/label in the patch.
                                                              MEH-3342: a PRIMARY row must stay `branch` — re-kinding it to
                                                              pickup/market_stand is 422, not only promoting a non-branch
                                                              (the resting state is checked, so both ways in are covered).
                                                              An explicit `null` for `kind` or `location_precision` is 422,
                                                              not the 500 the NOT NULL column used to raise; omitting a
                                                              field still means "leave it alone".
DELETE /producers/me/locations/{id}               producer  — delete. Cross-owner → 403. Deleting the PRIMARY while other
                                                              rows remain → 422 "חובה מיקום ראשי אחד": the owner promotes
                                                              another row first. It no longer promotes the oldest survivor
                                                              automatically — that had no kind filter, so deleting the primary
                                                              could make a pickup point the business's navigation target.
                                                              Deleting the last row is allowed.
GET    /producers/me/order-destinations   producer  — MEH-4432 (ADR-045 §2): the owner's own destinations.
POST   /producers/me/order-destinations   producer    Refuses the owner's own address, a duplicate, a 6th (409 cap) and another business's pickup point (404); verified_at stays NULL:
POST   /producers/me/order-destinations/{destination_id}/send-code  producer  WhatsApp → a 6-digit code + wa.me link
PATCH  /producers/me/order-destinations/{destination_id}  producer  {orders_scope?, pickup_location_id?, step?} (MEH-4467): which orders the address gets, and when (1 at once, 2 = backup, only what is still unanswered at the owner's 4-hour reminder); a field left out stays; no new confirmation
DELETE /producers/me/order-destinations/{destination_id}  producer  the person sends from that very number (the
       inbound webhook matches it, HMAC bound to the number, 48 h); email → a link, 7 days, one email per 10 min.
       send-code 409 once confirmed. The business comes from the token, never the path.
POST   /producers/me/order-destinations/{destination_id}/sample     producer  one sample order to a confirmed, unpaused address of active staff → {sent}; 409 otherwise; 1 per address per 10 min, 10/day per business (MEH-4432)
POST   /order-destinations/verify   public  — MEH-4432: the email link's «מאשרים» press (token = authorization;
       400 for a bad, used or expired token).
GET    /admin/producers/{producer_id}/locations   admin     — MEH-3333: the same CRUD for any business, mounted on
POST   /admin/producers/{producer_id}/locations   admin       the admin edit page (LocationsEditor basePath). Same
PUT    /admin/producers/{producer_id}/locations/{location_id}  admin  invariants, imported from producer_me_locations.py
DELETE /admin/producers/{producer_id}/locations/{location_id}  admin  (same-city label, branch-only primary — also on a
                                                              kind edit of the primary row —, single primary, city
                                                              sync). A location of ANOTHER business under the path →
                                                              404 (not 403); unknown business → 404. 120/hr on writes.
                                                              No admin "sensitive edit" ping — the actor is the admin.
                                                              A town changed here or on PUT /admin/producers/{id} (which
                                                              keeps the same-city label rule too): a point at the old
                                                              town's centre moves to the new one's, or is cleared when no
                                                              list can locate the town; a point set by address stays.
GET    /admin/producers/{producer_id}/events      admin     — MEH-3873: every event of the business (past and cancelled
POST   /admin/producers/{producer_id}/events      admin       too, newest first), and create/edit on its behalf. Body =
PUT    /admin/events/{event_id}                   admin       EventCreate / EventUpdate + `owner_consent: true` (missing or
POST   /admin/producers/{producer_id}/experiences admin       false → 422, nothing saved). Same rules as the owner path:
PUT    /admin/experiences/{experience_id}         admin       the handlers call events.create_event_for / update_event_row and
                                                              experiences.submit_experience_for / update_experience_row. An
                                                              experience is hosted by the business's owner account (oldest
                                                              users row with that producer_id); no owner account → 409. An
                                                              admin-written experience goes to the same pending queue and
                                                              moderation as the owner's. The consent is recorded on the admin
                                                              audit row (`details.after.owner_consent = true`). MEH-4181:
                                                              an EVENT on an ownerless draft (status draft, no owner
                                                              account) may leave `owner_consent` out — the business
                                                              approves page + event at publish-with-consent; the audit
                                                              row then says `draft_pending_consent = true`, no alert
                                                              fires, and the event stays out of every public read until
                                                              the page is approved. Left out anywhere else → 422
                                                              `owner_consent_required`. Unknown
                                                              business / event / experience → 404. 60–120/hr.
GET    /admin/producers/{producer_id}/experiences admin     — MEH-3876: every experience hosted by an account of the
                                                              business (any status, cancelled too, newest first,
                                                              ExperienceDetailOut); none when it has no account.
GET    /admin/test-businesses                     admin     — MEH-2952 chunk 4: {producer_ids: [uuid]} of the businesses hidden as test rows
PUT    /admin/test-businesses/{producer_id}       admin       ("עסק בדיקה, מוסתר מהאתר"). PUT body {hidden: bool} (extra keys 422) →
                                                              {producer_id, hidden}. Writes producers.is_test only; status untouched,
                                                              so turning it off restores the page as it was. IndexNow: hiding pings
                                                              the URL read BEFORE the flip, showing pings it after; a non-public row
                                                              (draft, pending) is never pinged; a no-op flip pings nothing. Unknown → 404.
GET    /producers/me/dashboard                    producer  — stable legacy: favorites_count + whatsapp_clicks_week + attention {unreplied_reviews, new_signups[{kind,title,count}] (7 days), funded_group_buys, pending_orders (on-site orders waiting for an answer; 0 while PRODUCT_ORDERS_ENABLED is off, MEH-3316), products (MEH-3430; -1 when the count failed), products_no_allergens (published products with neither allergens nor may_contain, MEH-3445), products_no_photo (products the public sees with no photo, MEH-4823), live_rescue_offers (MEH-3767: active rescue offers whose pickup has not ended), billing_notice {choose_until, waiting, stopped} (MEH-3180: null unless a billing notice runs, or paid orders stopped because one ended with no approval), page_checks [{kind: price|delivery_on|delivery_off|pickup, key, quote, product, price}] (MEH-4467: where the page contradicts itself, at most one of a kind, `services/page_contradictions.py`; `key` is the dismissed-hint key), kashrut_ends_on (the last day of a checked certificate, from 30 days before, else null)} (MEH-3108) + community_invite_url (27/11: the business WhatsApp community invite, only for an approved non-organizer business and only when WHATSAPP_COMMUNITY_INVITE_URL is set, else null — the dashboard "קבוצת העדכונים לבתי עסק" row)
GET    /producers/me/analytics                    producer  — feature/producer-analytics (April 2026)
                                                              profile_views / search_appearances / whatsapp_clicks
                                                              as {last_7d, last_30d, total}; follower_count +
                                                              new_followers_this_week (MEH-1364: counted from
                                                              favorites, the canonical interest record — decision A);
                                                              average_rating + total_reviews;
                                                              views_by_day (30-entry zero-filled
                                                              series); top_cities (top 5, excludes NULL city);
                                                              coverage_requests (MEH-1676: [{city, count}], top 5,
                                                              last 30 days, from producer_whatsapp_clicks rows whose
                                                              city IS NOT NULL — i.e. "לא מגיעים ל{עיר}?" clicks only);
                                                              pickup_hosts (MEH-2673: [{email, city}], this business's
                                                              delivery_waitlist rows with wants_to_host, newest first, max 50);
                                                              share_visits (MEH-3331: {last_7d, last_30d, total}, page
                                                              views with referrer='share' — links the owner shared from
                                                              the share kit — visitors per Israel day. No roll-up
                                                              column, so `total` is raw-only and shrinks once raw
                                                              page views are purged (MEH-2283 chunk C); read
                                                              last_7d / last_30d. The dashboard reads last_30d only);
                                                              group_buy_joins_30d ({people, units}: group_buy_commits of
                                                              this business's group buys created in the last 30 days;
                                                              a join that was left is deleted, so not counted);
                                                              previous_windows (MEH-4036: {profile_views,
                                                              search_appearances, whatsapp_clicks, contact_clicks} →
                                                              {last_7d, last_30d}, each over [now-2N, now-N) — same
                                                              length, just before the current rolling window, same
                                                              counting rules, raw rows only. weekly_trend reads
                                                              profile_views.last_7d from here)
GET    /producers/me/weekly-summary               producer  — { enabled, available } (MEH-3212); available = WEEKLY_OWNER_SUMMARY_ENABLED
PATCH  /producers/me/weekly-summary               producer  — { enabled } → producers.weekly_summary_opt_out = !enabled; own business only; 30/hour

# Producer detail — public (tracked, anonymous)
GET    /producers/{id}?from=search|map|...        public    — GET that also logs a producer_page_views row
                                                              (bot UAs filtered, IP SHA-256 hashed with a secret salt,
                                                              city copied from authed viewer.city when present, NULL
                                                              otherwise; referrer normalized to an allowlist)
POST   /producers/{id}/item-click                 public    — MEH-4623: a product sheet or gallery photo opened on the
                                                              business page, {kind: product|photo, item}; 20/min per IP.
                                                              Only the business's own items; bots, the owner and admins
                                                              count nothing. Adds to producer_item_clicks_daily.
POST   /producers/{id}/whatsapp-click             public    — anonymous, rate-limited 10/min per IP
                                                              appends a producer_whatsapp_clicks row;
                                                              frontend fires via navigator.sendBeacon.
                                                              MEH-1677: accepts an OPTIONAL JSON body
                                                              {city} — stored on the row. It MUST stay
                                                              optional: sendBeacon cannot set
                                                              Content-Type: application/json (it sends
                                                              text/plain -> 422), so a required body
                                                              would break every anonymous click. Only
                                                              the coverage CTA sends one, via
                                                              fetch(keepalive)
POST   /producers/{id}/delivery-waitlist          public    — MEH-2618 "תודיעו לי כשתגיעו ל{עיר}".
                                                              { email, city, wants_to_host? } → delivery_waitlist row.
                                                              wants_to_host (MEH-2673, default false) mails a
                                                              confirmation link (new or existing row); the flag
                                                              itself is set only by /delivery-waitlist/host-confirm.
                                                              201 {status:"added"} · 200 {status:"exists"}
                                                              (same email+city already waiting) · 422 bad
                                                              email or a city without letters (MEH-555) ·
                                                              404 unknown OR non-live business (is_business).
                                                              JWT optional (lenient): sets user_id and fills
                                                              an EMPTY users.city. Rate-limited 10/min per IP.
POST   /delivery-waitlist/host-confirm            public    — MEH-2673 { token } (signed, from the host confirmation
                                                              email) → wants_to_host = true · 200 {producer_name} ·
                                                              410 expired {detail, resent} — mails a fresh link under
                                                              the cooldown/cap, confirms nothing ·
                                                              400 bad token / entry gone · idempotent · 10/min per IP
POST   /delivery-waitlist/unsubscribe             public    — MEH-2618 { token } (signed, from the email)
                                                              → deletes the one entry. Idempotent 200;
                                                              400 on a token that does not verify.
POST   /producers/{id}/contact-click              public    — 10/min, body {method} ∈ phone | instagram | website |
                                                              email | whatsapp_group (MEH-2626: the WhatsApp updates
                                                              link — contact-card bell + delivery-checker pill) |
                                                              facebook | tiktok | external_order (MEH-2999); else
                                                              422. 204 + a producer_contact_clicks row (owner/admin
                                                              clicks not logged). A row with user_id satisfies the
                                                              first-review gate (reviews.py, MEH-2204).
```

### Favorites (`app/routers/favorites.py`)

```
GET    /favorites                  auth
POST   /favorites/{producer_id}    auth
DELETE /favorites/{producer_id}    auth — MEH-3222: also deletes her FavoriteAlert row for that business (alerts need a favorite); a plain re-favorite starts with alerts off. Answers {detail, undo: {saved_at, alerts | null}} (MEH-3135): the POST above takes the same `undo` as an optional body and puts back the date and the alerts
```

Sharing the list with a link (`app/routers/favorites_share.py`, MEH-4783):

```
GET    /users/me/favorites-share   auth, 60/min — {token | null}; null = not shared
POST   /users/me/favorites-share   auth, 20/hour — the caller's one link; a live one is returned as is
DELETE /users/me/favorites-share   auth, 20/hour, 204 — deletes the row, so the link is dead for good
GET    /shared-favorites/{token}   public, 300/min, no-store, noindex — {businesses: [ProducerListOut]}: the owner's
                                   live saved businesses, newest first; never who the owner is. Unknown, stopped,
                                   blocked owner: the same 404 favorites_share_not_found
```

### Home products — removed

The router (`app/routers/home_products.py`) was unmounted in MEH-1406 and deleted in MEH-3646 (MEH-796). No `/home-products` route exists; `TestHomeProductsKillSwitch` holds that every one answers 404. The three tables stay until their drop migration.

### Events (producer farm events — `app/routers/events.py`)

```
GET    /events                    public — filter: city, category, from_date, to_date; category repeats (?category=A&category=B → OR, AND with the other filters; each value checked against EVENT_CATEGORY_KEYS, an unknown one matches nothing — MEH-2847); approved producers only (MEH-1161; owner sees own via ?producer_id=, admin sees all); organizer-owned events included; EventOut.owner_kind + owner_slug (MEH-2459) + owner_image_url = owner's first photo or null, the list-row fallback (MEH-2546)
GET    /events/upcoming            public — limit=N next events; approved producers only (MEH-1161)
GET    /events/mine                producer — owner's own events, ALL states incl. inactive (MEH-1405; dashboard manage list). Declared before /events/{id} so "mine" isn't a UUID path.
GET    /events/{event_id}          public — pending producer's event → 404 for strangers (MEH-1161; owner/admin bypass)
POST   /events                     producer — require_verified_producer (MEH-1164 F5): producer role + verified email — unverified → 403 "יש לאמת את כתובת המייל תחילה"; non-producer → "Producer access required" (role checked first). A pending producer's event stays hidden until the business is approved — MEH-1161 · event_date before today (Israel) → 422 "התאריך כבר עבר. יש לבחור תאריך מהיום והלאה"; PUT /events/{id} and PUT /experiences/{id} refuse moving the date into the past, an unchanged past date still saves; POST /experiences the same (MEH-3224)
PUT    /events/{event_id}          producer — owner only (cross-owner → 404) · MEH-4184: for an APPROVED business the owner create/edit runs the MEH-3261 AI check on changed title / description / location (REJECTED → 422, nothing saved; FLAGGED → a morning-digest line); the admin on-behalf routes skip it
DELETE /events/{event_id}          auth    — owner or admin (stranger → 404)
```

**MEH-2763 — "איך נרשמים?".** `EventCreate/Update.registration_method`
(`site_form` default | `whatsapp` | `phone` | `external_url` | `none` — events only,
MEH-4080: "בלי הרשמה", no prerequisite, no on-site sign-ups; experiences keep the
first four). **MEH-4082:** `EventCreate.repeat_weekly_until` (date, create only) makes
one event per week from `event_date` to it, inclusive, in one commit: 422
`repeat_until_not_after_start` / `repeat_too_long` (> 26 weeks), 409 when the weeks
would pass the 30 upcoming events (none created). Followers get one new-event alert.
`POST /events` and the admin create answer `EventCreatedOut` (= `EventOut` +
`repeat_count`). Prerequisites →
422 `{code, message}`: whatsapp needs an Israeli **mobile** on the business
(`registration_whatsapp_needs_mobile`), phone needs a phone
(`registration_phone_needs_phone`), external_url needs `registration_url`
(`registration_external_needs_url`). On PUT they are checked only when the
edit touches the method or the URL. `EventOut` adds `registration_method`,
`registered_count` (active on-site sign-ups) and `spots_left`
(`max_participants − registered_count − participants_count`, null without a
cap; on an event the off-site number counts only with `site_form`). Same fields on
experiences (with dates: each date's own, in `sessions[].spots_left`), and a method change does not re-moderate.
**MEH-4800 (revision `c8e2a5d1f7b3`):** `participants_count` on an event is the
owner's own count of people who signed up off the site (WhatsApp, phone). `PUT
/events/{id}` takes it (0–10000, null = unchanged, trimmed to the places the site sign-ups left; not in
`EventCreate` (with dates: each date's own, in `sessions[].spots_left`), so a new, copied or weekly event starts at 0; "בלי הרשמה" clears
it). A lower number offers the freed places to the waitlist
(`registration_waitlist.offer_after_outside_drop`). A `max_participants` below
site sign-ups + this count is 422 while the owner's list shows the field.
**MEH-2768:** `EventOut.producer_phone` — the owning business's phone (the
number its public page already shows), for the event page's WhatsApp / phone
CTA and "או שאלה למארחת". Experiences already carry it as `host.producer_phone`.

### Registrations (on-site sign-ups — `app/routers/registrations.py`, MEH-2763)

```
POST   /events/{id}/registrations         public — 10/hour/IP. {name, phone, email} all required, `party_size` 1–10 (default 1, MEH-3315). 201 {status:"registered"} (no token, no PII back); on a full event `waitlist: true` → 201 {status:"waitlisted"} (MEH-3314). Plus a per-RECIPIENT ceiling shared with the experience route: 3/hour and 10/day per email address (429; MEH-3373). Every request counts, also a 404, a 409 and a silent duplicate, so three posts an hour with someone's address stop her own sign-ups for that hour (accepted cost of a limit with no account behind it). The counter is in-process: a deploy resets it. The confirmation mail carries nothing the person signing up typed (title, place and host name are the item owner's).
POST   /experiences/{id}/registrations    public — same. Item must be public + upcoming (not started: a start time today that has passed on the Israel clock closes it, MEH-3288; a recurring experience is not closed by its first date) + active + registration_method=site_form, else 404 (not public) / 409 registration_closed. Full → 409 registration_full (row lock on the item), unless the body carries `waitlist: true` → 201 {status:"waitlisted"} (MEH-3314). Same email twice → same 201, nothing stored or sent; MEH-4821: with the same phone and another `party_size` the number on her row changes and both sides get the confirmation again. Her own places are not counted against her; a bigger number with no room → 409 `registration_change_no_room`, and her first number stays (the waitlist flag does not change that). Fewer people → the freed places are offered to the waitlist. On a waitlisted row the number changes and she keeps her turn. The customer MCP tool still answers "already signed up". MEH-3441: a recurring workshop with dates needs `session_date` + `session_time` (422 registration_session_required "בחרו מועד."; a date not among its upcoming ones → 409 registration_closed). Places (the date's own owner tally + its sign-ups), the waitlist and the repeat-email check are per date, so one address may book two dates; the confirmation and the owner's email carry the date ("המועד").
GET    /events/{id}/registrations         auth — owner or admin; others 404 (MEH-1001). Rows incl. cancelled and waitlisted, oldest first.
GET    /experiences/{id}/registrations    auth — host or admin; others 404.
GET    /registrations/{token}             public — {kind, item_id, title, event_date, status} for the cancel page (status may be waitlisted; the same link leaves the waitlist). MEH-3441: for a sign-up to a listed date, `event_date` is that date.
PATCH  /registrations/{registration_id}/attendance  auth — the item's owner (event: her business; workshop: the host) or an admin, else 403; 404 unknown id; 409 unless the row is registered. Body {attendance: "attended"|"no_show"|null}. 60/minute. MEH-3315.
POST   /registrations/{token}/cancel      public — idempotent; first cancel emails the owner and, when the form would still take a sign-up (active, site_form, not started, below the cap), offers the place to the first waitlisted visitor not yet offered (MEH-3314). A waitlisted row leaves the list the same way.
```

Emails (`services/registration_emails.py`, fail-open, queued after commit):
visitor confirmation with the cancel link; owner "הרשמה חדשה" with name,
phone, email and "נשארו N מקומות"; owner "ביטול הרשמה"; visitor "תזכורת:
'…' מחר" the evening before (MEH-3312, daily job). A home experience's
full address goes only in the emails of a **registered** visitor
(confirmation, reminder, moved, course and method changed; MEH-4361). A waitlisted visitor's
emails and the public page give the city only (MEH-1417).

No per-event moderation. An **approved** producer publishes and it's live;
a **pending** producer's events exist but are invisible to the public until
the business is approved (MEH-1161, audit F1). Designed for the
"יום קטיף / יום פתוח בחווה" calendar on producer pages. Category enum:
`שוק | קטיף | טעימות | אחר`.

**MEH-1657 — the axis, and why the enum is 4 and not 6.** An **Event** is
something that happens **once, on a date**; an **Experience** is a guided
activity people **sign up for** (per-person price, repeatable). `סדנה` and
`סיור` name the Experience side exactly, so they were removed from the Event
enum — offering them here is what made owners guess which surface to publish
on. `Experience.category` is a **separate** set and still carries both words,
deliberately. A row created before this change may still hold a removed value:
the enum is enforced on **write** (`app/constants.py` `EVENT_CATEGORY_KEYS`, POST + PUT),
not by a DB constraint, and no backfill was run.

**MEH-1001 (existence-leak):** a cross-owner PUT/DELETE returns **404
"האירוע לא נמצא"**, not 403 — a foreign producer can't confirm an
event id exists (matches `producer_recipes.py:203-206`). DELETE keeps
its admin-override, so an admin still deletes (→ 200).

### Experiences (community workshops — `app/routers/experiences.py`)

```
POST   /experiences/validate           signed in (MEH-4467) — 30/hour, real-time Claude Haiku hint; 500/day share + site AI ceiling (MEH-4457)
GET    /experiences                    public  — filter: category, city. category repeats (?category=A&category=B → OR, AND with city; each value checked against EXPERIENCE_CATEGORIES, an unknown one matches nothing — MEH-2847). Only approved+upcoming+is_active (MEH-1419). Each row carries owner_image_url = the host business's first non-blank photo, or null for a host with no public business (MEH-3894; the row/card/page fallback for image_url, as events).
GET    /experiences/count              public  — {"count": N} for the SAME set GET /experiences returns (MEH-1918). Both go through listed_experiences_query, so the number can never disagree with the list. Declared BEFORE /{experience_id} or the catch-all eats it. Used to data-gate the "חוויות" nav link at >= 3. 120/min, the budget of the other nav reads (the nav reads it on every page load, and CI runs from one IP).
GET    /group-buys/counts               public  — {"open": N, "funded": N, "fulfilled": N} for ?city= (MEH-3128). Same `group_buy_tab_query` as GET /group-buys, so a tab's count and its list agree, up to the 200 rows a list returns (MEH-4900). Declared before /{group_buy_id}. 60/min. /group-buys hides a status tab whose count is 0 (the selected one stays; a failed count shows every tab).
GET    /experiences/mine               auth    — owner's submissions, any status (incl. is_active=False)
GET    /experiences/{id}               mixed   — approved=public; non-approved=owner+admin
                                         MEH-2476: `host` = {id, name, producer_id, producer_slug, producer_name, producer_phone} — the producer_* four only when the host's business is public (approved, kind=producer), else null. MEH-4467: with a public business `id` and `name` are the business's too; without one they are the host's own account. Same on every experience response.
POST   /experiences                    auth    — require_verified_producer (MEH-2246: producer role first → 403 "Producer access required", then email-verified → 403 {code: email_unverified}; was require_verified_email). 10/hour. REJECTED → 400. APPROVED (a real verdict) → approved at once, no admin or host email (MEH-4150). FLAGGED / fail-open APPROVED → pending. event_date before today (Israel) → 422 "התאריך כבר עבר. יש לבחור תאריך מהיום והלאה" (MEH-3224).
PUT    /experiences/{id}               auth    — owner only (cross-owner → 404). A CONTENT edit resets to status=pending + re-runs Claude; a pure is_active toggle (cancel/reactivate, MEH-1419) does NOT re-moderate. Moving event_date before today → 422; an unchanged past date still saves (MEH-3224). MEH-3441: `sessions` [{date, time, participants_count}] on a recurring workshop — a new date in the past → 422 "בחרו תאריך עתידי.", a date twice → 422 "המועד הזה כבר ברשימה.", more than 12 upcoming → 422 "אפשר להוסיף עד 12 מועדים קדימה."; stored dates that have passed drop off; each tally is clamped to the cap. Saving dates does not re-moderate. Removing dates that people signed up for (from the list, or with `is_recurring: false`) cancels and emails them, so the body says how many she was told in `cancels_people`; more people than that now → 409 `workshop_cancels_people` {count}, nothing is saved. MEH-4799: with upcoming dates (stored, or added in the same edit) a top-level `participants_count` above 0 → 422 `workshop_count_per_date`, because places are counted per date; 0 is accepted, and an old number already stored stays until the owner removes it. A stored date sent without `participants_count` keeps its own. MEH-4801: when the edit leaves the workshop with dates, its sign-ups and waitlist that have no date join the listed date that is the workshop's own day and hour (so does the off-site number of a workshop that had no dates until now); a one-off with such sign-ups whose own upcoming date is not listed → 422 `workshop_own_date_missing`; a recurring one keeps them undated and the owner's list names them so. A removed upcoming date cancels its sign-ups and waitlist, one cancel email each. MEH-3898: `course_meetings` [{date, time}] makes it a course (one sign-up for all meetings, on POST and PUT): 2..20 meetings, a new one in the past → 422 "בחרו תאריך עתידי.", one twice → 422 "המפגש הזה כבר ברשימה.", fewer than 2 → 422 "בקורס יש לפחות 2 מפגשים.", more than 20 → 422 "אפשר להוסיף עד 20 מפגשים לקורס.", with is_recurring → 422 "קורס לא יכול להיות גם חוויה חוזרת."; the server sets event_date/event_time to the first meeting (an event_date sent with an unchanged course is ignored), so sign-ups close when it starts; [] makes it a one-off again, null leaves it unchanged. A meeting that has started must stay in the list, unmoved → 422 "מפגש שכבר התקיים נשאר ברשימה ואי אפשר להזיז אותו." (dropping it would move the date and reopen sign-ups); for the same reason a running course cannot become a one-off. A UTC offset on a time is dropped (wall clock). People signed up are mailed: a moved first meeting by the usual "moved" email (after_item_edit), any other change by "המפגשים של … השתנו" with the new list (booking_cancellations.notify_course_changed); one email per edit. The meetings are content (re-moderation). Reads return `course_meetings` ([] = not a course). Reads return `sessions` (upcoming: date, time, participants_count, spots_left, registered — MEH-3447: the people a removal of that date would cancel, signed up or waiting, by party size; owner / admin reads only, null for everyone else — the owner's form asks before removing such a date and locks it against an in-place move) and `spots_left: null` when there are dates.
DELETE /experiences/{id}               auth    — owner or admin (stranger → 404)
```

**MEH-1001 (existence-leak):** a cross-owner PUT/DELETE returns **404
"החוויה לא נמצאה"**, not 403 — a stranger can't confirm an experience
id exists (matches `producer_recipes.py:203-206` + events). DELETE keeps
its admin-override (admin → 200).

**Moderation flow:**

```
POST /experiences
  ↓
Claude Haiku via experience_moderation.validate_experience()
  ├ REJECTED          → HTTP 400 { error: "experience_rejected", reason }
  └ APPROVED/FLAGGED  → persist status='pending', moderation_status=…
                         → email admin (best-effort)

admin → /admin/experiences/{id}/approve           → status='approved', email host (a real AI APPROVED on submit, or on an edit of an approved one, skips this step: MEH-4150)
admin → /admin/experiences/{id}/request-changes   → status='changes_requested', admin_feedback, email host
admin → /admin/experiences/{id}/reject            → status='rejected', rejection_reason, email host

host edits after non-approved verdict → status back to 'pending',
  admin_feedback + rejection_reason cleared, Claude re-runs, admin notified
```

**Privacy:** `experiences.address` is stored but never returned in
`ExperienceListOut`. The detail endpoint returns it only to the owner
or an admin — public detail views see `address: null`. Mirrors the
`home_products.street/zip_code` privacy model.

**Model:** the fast-tier Haiku, `AI_FAST_MODEL` in `app/config.py`
(`claude-haiku-5-5` since MEH-2335 — one constant shared by chat, review /
experience / recipe moderation, producer risk and the bio draft). Home products use `settings.anthropic_model`
(Opus) because their verdict triggers immediate publication with a
badge; experiences still require admin approval, so Haiku is enough.

### Admin — core (`app/routers/admin.py`, `admin_decisions.py`, `admin_extra.py`)

```
# Producer moderation
GET    /admin/producers                        admin — filter: status, search
POST   /admin/producers                        admin — create auto-approved; MEH-2322 `as_draft: true` → status "draft", no owner; MEH-3026: no licence guard on either path — for the owner-claim link; MEH-3883: a business that shares a phone (either), email, Instagram, website or Facebook with ANY existing business (any status, owned or not; owners' account phones and emails count; test businesses excluded) → 409 `{code: "DUPLICATE_BUSINESS", message, total, matches: [{id, name, status, owner_email, reasons}]}`; a transaction advisory lock serialises admin creates so two parallel ones cannot both pass (≤ 5, strongest first), nothing written; `allow_duplicate: true` creates anyway (not stored)
PUT    /admin/producers/{id}                   admin — MEH-3245: a changed `phone` resets phone_verified=false and burns open codes (services/phone_reverify.py)
                                               MEH-3475: also takes `delivery_areas` rows (city · delivery_day · min_order · delivery_fee,
                                               the owner DeliveryCard's shape, same whitelist → 422) plus order_window / payment_info.
                                               Rows win over the flat `delivery_area_cities` list; the flat list now KEEPS each
                                               remaining city's day / minimum / fee (it used to rewrite them blank)
                                               MEH-3484: also takes `delivery_zones` (same shape and 422s as PUT /producers/me); the flat
                                               list keeps each remaining city in its zone
POST   /admin/producers/{id}/toggle-status     admin — MEH-2945: inactive→approved runs the approval gates (photo, licence, verified WhatsApp) → 422; approved→inactive is never gated; optional `expected_status` (see "A decision from an old list")
DELETE /admin/producers/{id}                   admin
GET    /admin/producers/pending                admin
POST   /admin/producers/{id}/approve           admin — emails + WhatsApp. A license-required category with no producer_license_number is approved and logged, without the verified badge (MEH-3026, replacing the MEH-971 422 and its ?allow_without_license override; the param is ignored if sent). MEH-3914: a business with no slug, no Instagram handle and no Latin letter in its name answers 422 {code: "slug_required", message, suggested}; the admin confirms or edits the suggestion and sends ?slug= (Latin, normalised; a reserved or non-Latin one is 400 / 422 slug_not_latin; one another business holds is 409 {code: "slug_taken", message, suggested: the free variant}, never suffixed silently). Same gate and param on publish-with-consent
POST   /admin/producers/{id}/grant-verified    admin — MEH-762: stamp tier-1 verified_at + verification_doc_type (license|exemption|cosmetics)
POST   /admin/producers/{id}/revoke-verified   admin — MEH-762: clear verified_at + verification_doc_type (mistake correction)
GET    /admin/license-expiry-reminders         admin — MEH-2072: approved producers whose producers.license_expires_at falls in
                                               [israel_today(), +30d]. Read-only — nothing is sent, hidden or un-verified (v1 is
                                               capture + remind). Four filters, each excluding a real row: IS NOT NULL (NULL means
                                               "not captured yet", never "no expiry"), >= today (an already-lapsed licence is a
                                               different problem, not this queue), <= today+30d, status == approved. Rows carry
                                               days_remaining computed server-side, phone_masked (never the raw number) and
                                               producer_license_number; ordered soonest-first. Unlike the kashrut sibling it does
                                               NOT filter on phone — a business with no number still needs chasing. 60/minute.
GET    /admin/producers/{producer_id}          admin — MEH-2072: the FULL ProducerAdminOut for one producer. Added because the
                                               admin edit page was loading the PUBLIC serializer, so ProducerForm hydrated every
                                               admin-only field as "" and wrote the blanks back on save (measured:
                                               producer_license_number '1234567' -> '', address 'הרצל 1' -> None). Declared AFTER
                                               /producers/pending and /producers/rejection-presets — FastAPI matches in declaration
                                               order, so a {param} route placed first would swallow both literals.
GET    /admin/checklist-items                  admin — MEH-1399: the review checklist, ordered by position. ?include_inactive=true
                                               returns retired items too. Default is FALSE because the review flow is the
                                               high-traffic caller and must never offer a retired item to an admin working a
                                               business; the settings screen passes true, since editing a list you cannot fully see
                                               is not editing. 60/minute.
PUT    /admin/checklist-items                  admin — MEH-1399: replace the list — add, edit, reorder and retire in one request.
                                               Body {items: [{id?, label, hint?, active}]}. position is assigned from the ARRAY
                                               INDEX (index * 10), never from the payload. id=null creates. An item ABSENT from the
                                               payload is left alone, NOT removed — there is no delete (see the RESTRICT above). An
                                               id that does not exist is a 404, not an insert: a stale tab saving against items
                                               another admin retired is told, rather than having its old rows quietly resurrected
                                               under new ids. 30/minute.
GET    /admin/producers/{producer_id}/review-checks   admin — MEH-1399: the ticks recorded for one producer, each with
                                               label_snapshot, checked_by_name (null for a deleted admin — the row survives) and
                                               checked_at. 404s on an unknown producer rather than returning an empty list: "no
                                               ticks" and "no such business" are different facts. 60/minute.
PUT    /admin/producers/{producer_id}/review-checks   admin — MEH-1399: record the ticked SET. Body {item_ids: [...]}. Idempotent
                                               and set-semantic — ids present are ticked, ids absent have their rows deleted. Not a
                                               diff API, which would require the client to know what it previously sent, the exact
                                               assumption that breaks with two admin tabs open on one business. Writes
                                               label_snapshot at tick time; an already-ticked item is left untouched so the first
                                               attestation stands. Inactive items are still ACCEPTED (an admin may be mid-review
                                               when another retires one; rejecting her save would lose work over a race she cannot
                                               see). Both writes are set-based statements — INSERT ... ON CONFLICT DO NOTHING and
                                               one bulk DELETE ... WHERE — so a concurrent save resolves instead of 500ing on the
                                               unique constraint or raising StaleDataError on a row already gone. 60/minute.
GET    /admin/kashrut                          admin — list badge requests (?status=pending|approved|rejected|revoked)
POST   /admin/kashrut/{id}/approve             admin — body {expires_on: date} = the expiry printed on the certificate
                                               (MEH-2518; 422 unless after today and ≤ today+400d). Activates the badge in
                                               kashrut_badges[]; kashrut_expires_at = end of that day in Israel (naive UTC).
                                               The printed date is also kept on the request row (expires_on, MEH-4467), and
                                               the business's one date is the earliest of its badges' own dates; a badge
                                               whose own certificate ended is dropped. A row approved before MEH-4467 has
                                               no date: the business's date is then never moved later (fail-closed).
                                               400 badge_approval_needs_photo with no photo · 409 kashrut_needs_rabbinate:
                                               no kashrut badge without a live "rabanut" (the request stays pending).
POST   /admin/kashrut/read-cert                admin, 20/minute — MEH-4238: body {producer_id, cert_url}. The AI reads the
                                               certificate photo (Cloudinary only, as JPEG) and returns what is printed:
                                               is_certificate, issuer, level, business_name, expires_on, expiry_uncertain,
                                               name_match (match|mismatch|unclear), plus expired / expiry_in_range (the
                                               approve window). Advisory, stores nothing. 404 business · 422 image cannot
                                               be fetched · 503 no key / budget / refusal (the admin types the date). Counts on the
                                               "menu" AI budget tier (ai_budget.py, 200/day, shared with the menu reader).
POST   /admin/kashrut/{id}/revoke              admin — MEH-2518: body {notes?}. 409 unless approved. Marks every approved
                                               request for that badge code "revoked", drops the code from kashrut_badges[];
                                               no badge left → kashrut_verified_at/expires_at cleared. 409
                                               kashrut_revoke_others_first for "rabanut" while another badge has an
                                               approved request; a badge with none comes down together with it.
POST   /admin/kashrut/{id}/reject              admin — rejects request with optional notes
GET    /admin/holiday-campaigns                admin — MEH-4210: {recipients, upcoming, sent}: the next email of every holiday (nearest first, also before its row exists) with its state and real send time, and the last 12 sent
PUT    /admin/holiday-campaigns/{holiday_key}  admin — {holiday_day, subject (no prefix), body, send_at, seen}; stays approved. 422 campaign_send_at_past / _season / _rest / _late
                                               for a moved time; 409 campaign_season_changed (holiday_day, the date on the card, has passed; also on the two below), campaign_cancelled, edit_conflict, or campaign_already_sent once the job claimed it
POST   /admin/holiday-campaigns/{holiday_key}/cancel   admin — {holiday_day}: no email for this season; 409 campaign_already_sent
POST   /admin/holiday-campaigns/{holiday_key}/restore  admin — {holiday_day}: takes the cancel back; 422 campaign_send_at_past when no run is left within 48 h of send_at
POST   /newsletter/unsubscribe/one-click?token= public, 300/hour — MEH-4210: RFC 8058 target of the campaign's
                                               List-Unsubscribe header; deletes the subscriber, idempotent, 400 on a bad token
GET    /newsletter/unsubscribe/one-click?token= public, 60/hour — changes nothing, 303 to /newsletter/unsubscribe?token=
POST   /admin/producers/{producer_id}/kashrut  admin — MEH-3081: body {badge_code, cert_url, expires_on}. The admin
                                               attaches a certificate the business sent her (a business with no
                                               account cannot file /producers/me/kashrut-request). Stores an APPROVED
                                               kashrut_badge_requests row (reviewed_by = the admin, notes "צורף על ידי
                                               אדמין") and applies the approve rule (services/kashrut_grant.py).
                                               cert_url must be https://res.cloudinary.com/ (the proxy's only host) →
                                               422; expiry not after today → 422; unknown badge code → 400; unknown
                                               business → 404; organizer → 409 (the proxy never serves its cert,
                                               ADR-036). 201 + the row.
                                               409 kashrut_needs_rabbinate as in approve (MEH-4467).
                                               POST /upload/kashrut-cert accepts an admin with no business (her folder).
GET    /admin/requests?state=waiting|answered   admin — MEH-4467, screen "פניות": contact_messages with a source, and
                                               inbound_messages grouped by phone (taps, reactions and "הסר" left out; from
                                               29/12/2026): [{ids, source, name, email, phone, text, producer_id,
                                               producer_name, sent_at, answered_at}]. Waiting oldest first, ≤200 of each
                                               kind; answered ≤50. 60/minute. services/request_inbox.py.
POST   /admin/requests/answered                admin — {source, ids[1..500], answered}: sets answered_at / human_replied;
                                               answered=false takes it back. 204; none of the ids there → 404
                                               admin_request_gone. 120/minute.
GET    /admin/product-stamps                   admin — MEH-4254: product package stamps waiting for review
                                               (packaging_stamp_status='pending', drafts excluded, ≤200):
                                               [{product_id, product_name, producer_id, producer_name, supervisor,
                                               stamp_url, status}]. 60/minute. routers/admin_product_stamps.py.
POST   /admin/product-stamps/{id}/approve      admin — body {supervisor, stamp_url, product_name}: the name to show (the owner's or a
                                               correction, ≤120, bleached, the standalone word "כשר"/kosher → 422) and the
                                               photo and product name admin saw; the row is locked and a different stored one → 409
                                               product_stamp_changed. pending → approved; else 404 product_stamp_not_pending.
                                               A photo that is not a fixed upload of ours → 400 badge_approval_needs_photo.
                                               Never touches kashrut_badges / kashrut_verified_at (ADR-022). 120/hour.
POST   /admin/product-stamps/{id}/reject       admin — pending → rejected; else 404. 120/hour.
                                               Owner side: POST/PUT /producers/me/products take packaging_supervisor
                                               (≤120, no "כשר") + packaging_stamp_url (strict: only her own upload in our cloud, else 403); a change to either resets
                                               the status to pending (both set) or NULL (services/packaging_stamp.py);
                                               a new product name takes approved back to pending (MEH-4900).
                                               Owner routes answer OwnerProductOut (raw 3 fields); every public product
                                               read carries only packaging_stamp {supervisor, stamp_url}, set when
                                               approved — "כשרות: X", never "כשר".
GET    /admin/producers/rejection-presets      admin — MEH-226: the 5 canonical rejection reasons as [{key,label}].
                                               Backend is the single owner of the Hebrew labels; the admin reject
                                               modal renders this list rather than carrying its own copy, so the
                                               label shown, the label persisted and the label emailed cannot drift.
POST   /admin/producers/{id}/reject            admin — terminal → status=rejected. Body {preset_key?, reason?}
                                               (pre-MEH-226 bare {reason} still accepted). MEH-226: PERSISTS the
                                               composed text to producers.rejection_reason in the SAME commit as
                                               the status flip — previously the reason lived only in the email
                                               body and the column stayed NULL, so a rejected owner's dashboard
                                               banner showed "נדחה" with no reason. Composition: preset label,
                                               plus " — {reason}" when free text was typed; preset_key="other"
                                               yields the free text ALONE (its label describes the input box).
                                               400 on an unknown preset_key, and on "other" with no free text —
                                               validated BEFORE any mutation, so a bad body leaves the producer
                                               pending. Email fires post-commit only. Returns
                                               {detail, id, status, rejection_reason}. MEH-2210: the
                                               preset_key is ALSO persisted to producers.rejection_reason_code
                                               (NULL for a free-text-only body); approve clears both columns.
POST   /admin/producers/{id}/request-changes   admin — MEH-1011: feedback required (empty → 400); pending-only (409 if status != pending, MEH-769 precedent; MEH-2124 dropped the second status); NON-terminal (status stays pending), sets requested_changes + changes_requested_at (tz-aware), emails producer + WhatsApp admin; cleared on approve

# Users
GET    /admin/users                            admin — search · rows carry rescue_active_no_shows + rescue_blocked (MEH-3226), group_buy_active_no_shows + group_buy_blocked (MEH-3735)
PUT    /admin/users/{id}/role                  admin. role=consumer **or role=admin** on an account with a linked business (producer_id set) → 409 (MEH-3376): an owner is never an admin, and is not demoted while the business is linked; detach the owner first. Only the SUPER_ADMIN_EMAIL account may call it (403 `admin_owner_only`).
GET    /admin/audit-log                        admin — MEH-3306. ?limit (1–200, default 50) &before=<ISO created_at> [&before_id=<uuid>]. Newest first. With both, a keyset cursor on (created_at, id), so a tie on created_at at a page edge is not skipped.
                                               { items: [{ id, actor_id, actor_email, action, target_type, target_id, target_name, details, created_at }] }. actor_email is None when the account is gone. target_name is the business name when target_type is "producer" (MEH-3816), else None.
                                               The stored IP is not returned.
POST   /admin/users/{id}/block                 admin  (the SUPER_ADMIN_EMAIL account is never blocked → 403 `admin_super_admin_block_refused`; another admin is blocked or released by that account only → 403 `admin_owner_only`; toggle; blocking the only owner of a live business hides it → {is_blocked, business_hidden, cancelled} — MEH-2871; cancelled = customers' bookings cancelled (bags + sign-ups + group-buy participants, the business's own users excluded) — the same number GET block-impact showed, MEH-3375) ?cancel_orders=true also cancels what the account has open as a customer (blocked_customer_orders.py) → orders_cancelled; weekly repeats stop on every block (MEH-4467).
GET    /admin/users/{id}/block-impact          admin — MEH-3375, read only. { business_name, open_bookings, own_orders, own_repeats }: the business blocking would hide (same rule as /block; null for a consumer, a co-owned business or an already-blocked user) and its open bookings — reserved bags + registered/waitlisted sign-ups + live group-buy participants, the business's own users excluded (booking_cancellations.count_open_bookings, the same filters the cancel uses). own_orders / own_repeats = the account's own open orders and weekly repeats as a customer (MEH-4467).
DELETE /admin/users/{id}                       admin — hard delete + same cascade as POST /auth/me/delete, no email; 403 on admins/super-admin, 400 on self (MEH-2585)
GET    /admin/users/{id}/favorites             admin

# Content
GET    /admin/categories                       admin — rows include producer_count (query-time, MEH-1034)
POST   /admin/categories                       admin — body CategoryCreate: requires_license is required, no default (MEH-3255)
PUT    /admin/categories/{id}                  admin — 422 on a RENAME of an is_system row (MEH-1456 chunk 2b); {name} only, the stored emoji is never written (MEH-4856)
DELETE /admin/categories/{id}                  admin — 422 on an is_system row, before the MEH-1297 linked-producer 409

# Analytics + settings + dashboard
GET    /admin/analytics                        admin — MEH-4098: + search_misses [{query, count, last_at}], zero-result /producers?q= searches, 30 days, top 20. MEH-4821: + assistant_misses [{topic, asked}], what the site chat could not answer about the site, this month and the two before. Refs MEH-2109 (07/12): + agent_usage, from `agent_usage_daily`, last 30 Israel days. Since 12/12: {days, since (first counted day when inside the window, else null), questions, connections, active_days, assistants:[{name,count}], tools:[{name,count}], left_out:{ours, other}} — questions = tool calls by AI assistants (Claude, ChatGPT, Perplexity, Gemini, Cursor, Copilot); ours = any call to the admin server (the uptime monitor and our journey are not counted at all, MEH-4593) Refs MEH-2109 (20/12): + site_orders {days, total, businesses, handed, open, not_done, via_ai} — orders with source "site" created in the last 30 days, to any business but a seeded test one (a business paused since still counts), by current status (handed; pending/confirmed/change_proposed/ready; declined/cancelled/expired/no_show), via_ai = via_app set Refs MEH-4896 (27/12): + product_discounts {live_businesses, businesses, sale, set, percent} — how many live businesses (seeded test ones left out) show a discount on their page now, and by kind; one with two kinds counts in both
GET    /admin/analytics/liquidity              admin — MEH-4553: per live business {id, name, slug, city, has_owner, views, views_prev, contacts, contacts_prev} (last 7 days vs the 7 before; contacts = WhatsApp + other channels; same counting as producer_insights), fewest contacts first; + totals {businesses, views, contacts, contacts_prev, no_contacts, no_owner}
GET    /admin/settings                         admin
PUT    /admin/settings                         admin
GET    /admin/settings/vacation                admin — typed vacation-mode read (MEH-509 PR2a)
POST   /admin/settings/vacation                admin — typed vacation-mode write (MEH-509 PR2a)
POST   /admin/settings/test/{service}          admin — Twilio/Cloudinary test pings
GET    /admin/dashboard                        admin
GET    /admin/stats                            admin
GET    /admin/reports                          admin — producer reports inbox
```

### WhatsApp webhook receiver (`app/routers/whatsapp_webhook.py`) — MEH-509 PR2c

```
GET    /webhook/whatsapp     public — Meta subscription challenge, verify_token gate
POST   /webhook/whatsapp     public — Meta inbound events, HMAC-SHA256 signature gate
```

### Leads sheet sync (`app/routers/leads_sync.py`) — MEH-4310

```
GET    /internal/leads-sync  shared secret — header X-Leads-Sync-Token must equal
                             LEADS_SYNC_TOKEN (compare_digest). Unset or under 32
                             characters → 404 (off); missing/wrong → 401
                             "Unauthorized" (machine-facing); 10/minute; no-store.
                             Read only. Every non-test business: id, name, slug,
                             kind, status, phones (local digits), has_owner,
                             draft_missing, claim_link (owner|active|expired|none),
                             live_url, created_at, updated_at. No email, no owner
                             name. Pulled every 30 minutes by an Apps Script in the
                             leads Google Sheet (services/leads_sync.py).
                             claim_link "expired" also covers a revoked link and a
                             link the page no longer honours (hidden, rejected).
                             Timestamps are UTC with +00:00.
                             MEH-4536: also `leads` + `leads_count` — every
                             outreach_leads row, oldest first: id, name, city,
                             phones, instagram, website, source
                             (community|self_request|manual), status, reason
                             (suggestion_reason), notes, created_at, updated_at.
                             Never the suggester's name/email/opt-in, never the
                             prefill token. The script appends a "לידים" row
                             for a lead with no row (phone, name or note tag).
```

### Resend delivery events (`app/routers/resend_webhook.py`) — MEH-3839

```
POST   /webhook/resend       public — Resend (Svix) signed events, 300/minute.
                             503 "קליטת האירועים כבויה" until RESEND_WEBHOOK_SECRET
                             is set (Resend retries, nothing lost); 413 over 64 KB;
                             401 "החתימה לא תקינה" on a bad or >5-minute-old
                             signature (resend.Webhooks.verify); 200 otherwise —
                             an event type we don't keep is acknowledged and
                             dropped; a retry with the same svix-id is a no-op.
                             MEH-4259: a new bounced / complained / suppressed
                             event of a business owner also queues one line in
                             the admin morning digest (section CHECK), at most
                             one per business per 24 h (email_failure_digest).
```

### Admin — undelivered WhatsApp (`app/routers/admin_whatsapp.py`) — MEH-771 Chunk C

```
GET    /admin/whatsapp/failed     admin — undelivered outbound (status IN failed,
                                  window_expired, OR accepted more than a day
                                  ago with no delivery receipt — "stuck",
                                  MEH-2122 Chunk E) from the last 7 days,
                                  ordered created_at desc; list-only, no
                                  resend/retry. The admin-home count
                                  undelivered_whatsapp_7d uses the same
                                  predicate (services/whatsapp.py
                                  undelivered_predicate).
GET    /admin/emails             admin — MEH-3404: the emails sent in the last 30
                                 days, newest first: kind, recipient, business,
                                 status (delivered | sent | delayed | bounced |
                                 failed | complained | redirected, from email_events
                                 at read time), can_resend, resent_at. `q` = a full
                                 address or part of a business / account name;
                                 `status=problem` = failed, bounced, spam. Pages by
                                 `before` + `before_id`, `limit` up to 100. `stops`
                                 (first page of the whole list, else null; MEH-4069):
                                 sent / stopped / spam per email nobody waits for,
                                 counts only (services/email_stops.py).
POST   /admin/emails/{log_id}/resend  admin — send that email again to the same
                                 address (30/hour, 204). The words are read back from
                                 Resend. 404 gone · 409 a kind that may not be sent
                                 again, a spam complaint, a customer's details when
                                 the account no longer runs that business, sent
                                 under 10 minutes ago, or Resend did not give or
                                 take it.
GET    /admin/whatsapp/blocked    admin — MEH-3402 follow-up: messages the
                                  outbound guard dropped outside production
                                  (status = blocked_nonprod), last 7 days,
                                  newest first, max 200. error_message holds
                                  what the message would have said (text body,
                                  or "template_name: param | param"). Never
                                  written in production, so empty there; kept
                                  out of the undelivered list and count.
```

### Admin — experiences (`app/routers/admin_experiences.py`)

```
GET  /admin/experiences?status=…                       admin
POST /admin/experiences/{id}/approve                   admin — emails host "approved" (an auto-publish does not, MEH-4150)
POST /admin/experiences/{id}/request-changes           admin — feedback required
POST /admin/experiences/{id}/reject                    admin — feedback optional
```

### Producer recipes (`app/routers/producer_recipes.py`, `admin_recipes.py` — MEH-589)

```
# Producer self (require_producer; create = require_verified_producer)
POST   /producers/me/recipes                producer  — require_verified_producer (MEH-1164 F5: verified email; unverified → 403) — 10/hr — Claude pre-check, REJECTED→400; a real APPROVED publishes at once (MEH-4150), FLAGGED / fail-open → pending
GET    /producers/me/recipes                producer  — list all statuses
GET    /producers/me/recipes/{id}           producer  — 404 if not own
PATCH  /producers/me/recipes/{id}           producer  — 10/hr — content change re-moderates; a real APPROVED keeps an approved recipe published, anything else (and any edit of one the admin sent back or rejected) → pending (MEH-4150)
DELETE /producers/me/recipes/{id}           producer  — owner only

# Public (no auth — slug + published+approved filter)
GET    /producers/{slug}/recipes            public    — published+approved only
GET    /producers/{slug}/recipes/{id}       public    — 404 if not published+approved
                                                         MEH-3342: an old slug of a renamed business → 404
                                                         {detail: {code: "slug_moved", slug}} (both routes); middleware 301s
                                                         /<old>/recipes/<id> to /<new>/recipes/<id>. On the {id} route,
                                                         slug_moved only when that recipe is published+approved at the
                                                         new slug; else the plain 404 string
GET    /recipes/in-season                   public    — MEH-4447: newest 6 published+approved recipes of live businesses whose in_season_until ≥ Israel today, or (MEH-4406) whose category is in its SEASON_MONTHS season or whose products or description name an in-season crop (home "מתכונים מהעונה", /producers/season)
GET    /recipes/public                      public    — MEH-4467: id + producer_slug of every published+approved recipe of a live business. The sitemap's one read (it was one per business); no caller on a screen

# Admin (require_admin)
PUT    /admin/producers/{producer_id}/product-groups          admin — MEH-3472: same body and rules as the owner's PUT /producers/me/product-groups
PUT    /admin/producers/{producer_id}/product-groups/assign   admin — MEH-3477: same body and rules as PUT /producers/me/product-groups/assign, drafts included
POST   /admin/producers/{producer_id}/product-groups/suggest  admin — MEH-3478: same as POST /producers/me/product-groups/suggest, drafts included; 30/hour
GET    /admin/producers/{producer_id}/product-groups          admin — MEH-3472: the business's groups [{id, name}]
PUT    /admin/producers/{producer_id}/products/{product_id}/price  admin — MEH-3942: {price_min, price_max, price_unit?}; null clears the price
                                                               ("מחיר בפנייה", MEH-3973), any business incl. approved with no owner; 120/hour
PUT    /admin/producers/{producer_id}/products/{product_id}/hidden admin — MEH-3926: {hidden}; true sets products.hidden_by_admin_at (kept if already set),
                                                               false clears it. Any business, a page with an owner included; a draft → 404; 120/hour
PUT    /admin/producers/{producer_id}/products/{product_id}/source admin — MEH-3977: {source_producer_id}; "מבית", a live business other than this one; null clears
GET    /admin/producers/{producer_id}/product-source-suggestions admin — MEH-3977: "אולי מבית"; unlinked products (drafts too) whose name/description/ingredients name a live business by name, Instagram, website or phone → [{product_id, source_id, source_name, source_slug, reasons}]
PUT    /admin/producers/{producer_id}/product-order           admin — MEH-3472: `product_ids` = every product of the business, published AND
                                                               draft, each once (else 409). The owner's route stays published-only.
                                                               One `products.position` column serves both: an owner reorder numbers
                                                               published rows 0..n-1 and moves drafts after them (n..), in their order.
PUT    /admin/producers/{producer_id}/products/{product_id}/group  admin — MEH-3472: {group_id|null}; a draft or published product of THAT
                                                               business (another business's product → 404). All four share
                                                               services/product_organize.py with the owner routes; 60/120/120 per hour.
POST   /admin/producers/{producer_id}/product-import          admin — MEH-2312: rows [{name, description, price, unit, source_image_url, group?}] (≤100) →
                                                               MEH-3472: `group` (≤200 or 422, blank = none) puts the draft in a product group of
                                                               that name — matched to an existing group by strip+casefold, else created in
                                                               first-seen order; a name the owner could not type (>40) → `invalid[]`;
                                                               existing + new groups > 20 → 409, nothing written.
                                                               DRAFT products. Each row validated through ProductCreate (name, price 1..10000);
                                                               bad rows → `invalid[]`, an existing name (draft or published, case/space-folded)
                                                               or a repeat in the batch → `skipped_duplicates[]`. The cap counts drafts (409).
GET    /admin/producers/{producer_id}/catalog-platform        admin — MEH-4415: {website, platform, source_key, import_path} from the website link alone (services/catalog_platform.py, ADR-044 phase 1; nothing fetched)
GET    /producers/me/catalog-connections                     owner — ADR-044 phase 2: the business's live catalog sources (CatalogConnectionOut[])
POST   /producers/me/catalog-connections/sheet               owner — {url, consent} → read the Google Sheet once (services/catalog_sources.py: docs.google.com /
                                                               doc-…-sheets.googleusercontent.com only, 5 MB, 10 s per read / 20 s in all), then ingest_snapshot → CatalogRunOut {connection, outcome,
                                                               items_*, row_errors[]}. consent=false, a failed or empty first read → 400 Hebrew, nothing saved. Cap 3 live → 409. 20/hour.
                                                               After the answer (all three reading routes): new products the AI approves go live, publish_approved_drafts (30/12/2026)
POST   /producers/me/catalog-connections/csv                 owner — multipart {file ≤5 MB, consent, confirm_shrink?} → one CSV connection per business, each upload is its next snapshot. 20/hour
POST   /producers/me/catalog-connections/{id}/run            owner — read a sheet again now (paused/error → active; ?confirm_shrink=true accepts a list >30% shorter); a failed read is counted (record_failure) → 400. 30/hour
DELETE /producers/me/catalog-connections/{id}                owner — revoke; the primary moves to the oldest live connection. Another business's id → 404. 30/hour
GET    /admin/producers/{producer_id}/product-drafts          admin — the business's drafts (incl. source_image_url, admin-only; group_id, position — MEH-3472)
POST   /admin/producers/{producer_id}/product-drafts/approve  admin — {product_ids?} → publish those drafts, or all; filtered on producer_id (never a synced product its owner deleted, ADR-044 §7)
                                                               AND is_draft, so another business's ids match nothing. No "new product" alerts.
DELETE /admin/producers/{producer_id}/product-drafts/{product_id}  admin — a draft only (a published product → 404); a synced one is hidden instead, so the next read does not bring it back
GET    /admin/recipes?moderation_status=…   admin     — filter or all
GET    /admin/recipes/pending               admin     — queue (oldest first)
POST   /admin/recipes/{id}/approve          admin     — sets published=true, emails the owner (the auto-publish of MEH-4150 shares the path, without the email)
POST   /admin/recipes/{id}/request-changes  admin     — feedback required → needs_revision
POST   /admin/recipes/{id}/reject           admin     — feedback optional → rejected
```

### A decision from an old list — `expected_status` (`refuse_if_decided_since` in `app/api_errors.py`, MEH-4467)

Approve, reject and toggle-status of a business, and approve, request-changes and reject of a recipe or an experience, take the status the admin's screen showed: `?expected_status=` where the route has no body, a body field where it has one. A different status → 409 `admin_business_status_changed` / `admin_item_status_changed`, nothing written and nothing sent; the screen loads its list again. Left out → not checked. For a business this is a read, so two decisions within the same milliseconds are not told apart; for a recipe or an experience it is checked under the row lock, so the second one gets the 409. All three decisions on a recipe or an experience also take `seen_updated_at` (the `updated_at` the list showed; a query on approve, a body field on request-changes and reject): an edit saved since → the same 409 (MEH-4900, MEH-4467). `tests/test_admin_decision_from_old_list.py` fails on a new admin decision route that takes neither `expected_status` nor `seen` and has no reason in its list.

### Producer posts — "עדכונים מבית העסק" (`app/routers/producer_posts.py` — MEH-4569)

Tables `marketing_whatsapp_days` and `waiting_alerts` (`app/models/alert_waiting.py`, MEH-4467, migration `a9c3e5d7b1f4`): the first has one row per `(phone_hash, day)` (primary key; a keyed hash, not the number; `day` is an Israel date, `kind` is the alert type or another sender's name), and its key is the cap of one marketing WhatsApp a day to a phone. Purged after 2 days, and with an account of that phone. The second holds a follower's alert that found the day taken: `user_id`, `producer_id`, `post_id` (all CASCADE), `alert_type`, `content` (JSONB, an `AlertContent`), unique per `(user_id, producer_id)`. Deleted when sent, or 4 days after `created_at`.

Table `producer_posts` (`app/models/producer_posts.py`): `id`, `producer_id` → producers (CASCADE), `body` (1–300 chars, CHECK), `image_url`, `expires_at` (naive UTC; created_at + 7, 30 or 90 days), `created_at`, `updated_at`. Live = `expires_at > now`; at most `MAX_LIVE_POSTS` (10) live per business. Purged 90 days after `expires_at` (`services/retention_purge.py`). A new post on an approved business fires the follower alert type `new_post` (`favorite_alerts.notify_new_post`, NOT NULL default true: on for a new follower and for existing ones, except a row that had every other type off, which the migration set to false; no row = no alert; at most one a week per person and business, on top of the MEH-1338 24-hour cap over every type). `image_url` is in `services/image_refs.py` `SCALAR_URL_SOURCES`. The public page reads them as `posts` on `GET /producers/{id}` (live only, newest first).

```
GET    /producers/me/posts                       producer  — 120/min — the business's live posts, newest first; each with `alerted` (people its alert went to, from `alert_log`, null when unknown)
                                                             and `ordered_after` (how many of them ordered on the site in the week after; null until that week is over, and under 5; an order the weekly job made is not counted), `alert_at` while its alert waits for the morning. Never on the public payload (MEH-4467)
POST   /producers/me/posts                       producer  — require_verified_producer — 20/hr — body {body (1–300), image_url?, days (7|30|90)};
                                                             cap first (11th live → 409), image must be her own upload to our cloud (assert_own_upload, else 403),
                                                             AI check kind "post" for every business, approved or not (REJECTED → 422,
                                                             FLAGGED → saved + admin digest line, no follower alert); the cap is checked again
                                                             under a row lock on the business; alert only when approved and not FLAGGED
DELETE /producers/me/posts/{post_id}             producer  — own post only, else 404
GET    /admin/producers/{producer_id}/posts      admin     — the business's live posts (admin edit page)
DELETE /admin/producers/{producer_id}/posts/{post_id}  admin  — a post of another business under the path → 404
```

### Producer FAQs — "שאלות ותשובות" (`app/routers/producer_faqs.py` — MEH-3506)

Table `producer_faqs`: a question (1–120 chars) and the business's own answer (1–500 chars), at most `MAX_FAQS` (10) per business, oldest first, kept until the business or an admin deletes it. Read as `faqs` on `GET /producers/{id}` and `GET/PUT /producers/me`; the page shows them under "שאלות נפוצות", and the chat gets them as `questions_and_answers` inside the fenced business block (data, never instructions; `services/chat_business_context.py`).

```
POST   /producers/me/faqs                        producer  — require_verified_producer — 30/hr — body {question, answer, topic?}; 11th → 409;
                                                             `topic` (a key of the unanswered topics) clears its count when the answer is saved;
                                                             AI check kind "faq" on both texts for every business, approved or not
                                                             (REJECTED → 422; FLAGGED → saved, with an admin digest line;
                                                             AI down → saved);
                                                             the cap is checked again under a row lock; organizer → 403
PUT    /producers/me/faqs/{faq_id}               producer  — require_verified_producer — 60/hr — same body and check; unchanged → no write, no AI call; own only, else 404
DELETE /producers/me/faqs/{faq_id}               producer  — own only, else 404
POST   /producers/me/faqs/check                  producer  — require_verified_producer — 20/hr per IP, 30 a day per business — no body → [{id, subject}]:
                                                             saved answers that say the opposite of the page (delivery, pickup, hours,
                                                             ordering, payment, prices, ingredients, kashrut); one Haiku call for all of
                                                             them; AI down or no answers → []; nothing is stored (services/faq_page_check.py)
POST   /producers/me/faqs/{id}/confirm           producer  — require_verified_producer — 60/hr — "still right": moves the answer's
                                                             `updated_at`, not its text; 404 for a missing or another business's id. An
                                                             answer untouched for 180 days is listed in GET /producers/me `stale_faq_ids`
POST   /producers/me/faqs/from-site              producer  — require_verified_producer — 6/hr, 20/day — no body → {status, items}: the
                                                             questions on the business's own `website` (home page and one FAQ page, through
                                                             services/outside_fetch.py) that are not here yet; saves nothing
                                                             (services/faq_site_import.py)
GET    /admin/producers/{producer_id}/faqs       admin     — the business's questions (admin edit page)
DELETE /admin/producers/{producer_id}/faqs/{faq_id}  admin — a question of another business under the path → 404
```

### Reviews (`app/routers/reviews.py`)

```
GET    /producers/{id}/reviews   public (optional auth) — MEH-3221: items carry NO `user_id`; `user_name` is already shortened by the server ("שם פרטי + אות", `reviews.public_reviewer_name`), and null when the account name was only filled in from the start of her email (MEH-4467); `is_mine` = the caller wrote it (False anonymous). MEH-4127: `ordered_here` = the author has a `handed` product order or (MEH-4242) a handed rescue bag from this business (read-time, `services/review_ordered_here.py`, two queries per page; shown as "הזמנה דרך מהמקור"; also on POST/PUT review responses). Items do NOT carry `source` (admin-only on GET /admin/reviews via AdminReviewOut; dropped from the public payload on #3368 review — whether a reviewer was invited is moderation signal, not consumer data). MEH-1337: the page also carries `rating_counts` {"1".."5": int}, visible reviews per star over EVERY page (same visibility filter as `total`; always all five keys) — the business page draws its distribution bars from it at ≥5 reviews. MEH-4242: `can_write_first` (bool, page 1 only, always False signed out) = the POST below would accept a first review from this caller without a `review_token`: the same guards, so a handed rescue bag or product order, a sign-up to a past event or workshop, or a contact click from any device; the business page opens its form from it
POST   /producers/{id}/reviews   auth  — upsert (1 per user per producer), 20/day. Body {stars, body, review_token?, photo_urls?}. MEH-3034: `photo_urls` (≤3, each ≤500) = the review's visible photos in order; omitted = unchanged, [] = none. A new URL must be the author's own upload in her `reviews` sub-folder (POST /upload/review-photo), else 403 before the text is written; a photo the admin hid stays hidden and is never re-added by an edit. ReviewOut and AdminReviewOut carry `photos` (public: visible URLs only; admin: {id,url,is_hidden} for all). First review needs proof of contact: a WA/contact click row from the last 90 days (older WhatsApp rows are purged and older contact rows lose `user_id`, MEH-3244) OR (MEH-1428) a valid `review_token` for THIS producer (the `rt` of GET /producers/me/review-link) OR (MEH-4242) a handed order from THIS producer (product order or rescue bag, `services/review_ordered_here.py` `received_an_order`, source="order") OR (MEH-4467) a `registered` sign-up under her verified email to an event or workshop of THIS producer whose date passed (`review_ordered_here.py` `signed_up_and_took_place`, source="signup"; sign-ups are purged 30 days after the date, so the proof lasts that long) — any bad/other-producer token → the same 403 "אפשר לכתוב ביקורת עד 90 יום אחרי פנייה לבית העסק. צרו קשר דרך הכפתורים שבעמוד, ואז תוכלו לכתוב.". Response is the public ReviewOut — no `source` field (admin-only)
DELETE /reviews/{id}             auth  — owner or admin (stranger → 404; owner of an admin-hidden review → 404, MEH-2348)
PUT    /admin/review-photos/{photo_id}/hide    admin — MEH-3034: hide one photo (and the same asset on her other reviews); the review stays up. 404 "התמונה לא נמצאה"
PUT    /admin/review-photos/{photo_id}/unhide  admin — MEH-3034: show a hidden photo again; 409 review_photo_unhide_full when the review already shows 3
GET    /admin/reviews            admin — all reviews incl. hidden (AdminReviewOut; carries `source`, MEH-2349 `ai_moderation_status`, MEH-2381 `edited_after_hidden_at` ISO | null, MEH-3259 `reply` / `reply_at` / `reply_ai_moderation_status`, MEH-3258 `conflict` "owner" | "competitor" | null)
                                 MEH-3258: a review whose author NOW owns the business, or owns one sharing a category (the MEH-2076 intersection), is left out of both public GETs, `total`, `rating_counts` and the stored avg_rating/reviews_count. Computed per read (services/review_conflicts.py), never stored; is_hidden untouched. Rating recomputed on claim, registration upgrade, owner/admin category save, approval, and admin delete of the author's business (each fail-open, logged). Staff count like owners: the rating is recomputed when they join, leave or are removed (MEH-4900). Applies to any linked account, admin included, and to a business in any status (draft counts: the conflict is the ownership, not the listing). The owner's unreplied-reviews badge (services/owner_attention.py) uses the same filter
PUT    /admin/reviews/{id}/hide  admin — is_hidden=true, edited_after_hidden_at=NULL, recompute aggregates (on a hidden row = "keep hidden", MEH-2381; optional ?seen=<the ISO value the page showed> → 409 {code: "review_changed"} when a newer edit landed)
PUT    /admin/reviews/{id}/unhide admin — is_hidden=false, edited_after_hidden_at=NULL, recompute aggregates (MEH-2348); optional `seen`, as on hide: 409 review_changed when the author edited since (MEH-4467)
PUT    /admin/reviews/{id}/clear-reply admin — MEH-3259: reply, reply_at, reply_ai_moderation_status = NULL; the review itself is untouched; the business may reply again. No notification to the business (v1 gap)
```

Unknown id on hide/unhide/clear-reply → **404 `{code: "review_not_found", message: "ביקורת לא נמצאה"}`**
(MEH-2389). `/admin/reviews` reads `code` to drop a row deleted elsewhere.

**MEH-2348 (sticky hide):** only the admin endpoints write `is_hidden`, so a
hidden review is always admin-hidden. An author edit (POST upsert) keeps it
hidden, and the author cannot DELETE it (delete + repost would undo the hide).
Only `PUT /admin/reviews/{id}/unhide` brings it back.

**MEH-2381 (edited after hidden):** an author edit that changes body or stars
on a hidden row stamps `edited_after_hidden_at` (an unchanged re-save does
not). The upsert re-reads the row `FOR UPDATE` after the moderation call, so a
hide/unhide committed while Haiku answered is what it compares against.

**MEH-1001 (existence-leak):** a non-owner-non-admin DELETE returns **404
"ביקורת לא נמצאה"**, not 403 — review existence isn't leaked. Admin-override
preserved (admin → 200).

### Reports (`app/routers/reports.py`)

```
POST /producers/{id}/report                🌐 public (optional auth), 5/hour + 10/day — MEH-1266 (27/12/2026): body {reason(1..500), category?: food_safety|misleading|order|other, reporter_email? (admin email only, not stored)}. A guest passes the robot check, reaches only an approved business (else 404), and the same words again within 10 minutes, with no email, add nothing (201); her report never counts toward the 3+ flag or the public report_count. 3 signed-in reporters auto-flag for admin; 409 if already reported (MEH-773); every new report emails settings.admin_email (MEH-3223)
POST /reports/{kind}/{item_id}             auth, 5/hour — MEH-4182: kind = recipe | experience | event | group_buy. Body {reason, category?}: misleading | food_safety | other from the site (MEH-4821). Only an item a stranger can see (the kind's own public query) → else 404 "הפריט לא נמצא"; the business is derived from the item. One per visitor per item → 409 "כבר דיווחת על המתכון הזה" (per kind). Row: target_kind, <kind>_id, target_title. Admin email names the item. A review is NOT a kind: POST /reports/review (MEH-3260)
GET  /admin/reports                        admin — every producer with >=1 OPEN report; report_count (open rows) + auto_flagged (>=3 distinct open reporters since MEH-4182, so one visitor reporting many items cannot flag alone). Each report carries target_kind, target_title, target_path (the item's page; null for a business report or a deleted item). Closed excluded (MEH-1266)
POST /admin/reports/{report_id}/resolve    admin — status→resolved + resolved_at/by; 409 if already closed (MEH-1266)
POST /admin/reports/{report_id}/dismiss    admin — status→dismissed + resolved_at/by; 409 if already closed (MEH-1266)
```

### Info-report — "מצאתן טעות בפרטים?" (`app/routers/report_info.py`)

```
POST /reports/producer-info    🌐 public, rate-limited 5/day/IP — visitor reports wrong info on a producer page.
                               Body {producer_slug, message(1..1000), reporter_email?}. Resolves producer by slug
                               OR uuid id (else 404). Emails admin (RTL HTML, message escaped) and keeps a contact_messages row
                               (source wrong_info) without the reply address (MEH-4467). 204.
                               MEH-1443. Distinct from the DB-backed abuse reports above.
POST /reports/review           🌐 public (optional auth), rate-limited 5/day/IP — MEH-3260 "דיווח על ביקורת".
                               Body {producer_slug, review_id, reason: fake|abusive|personal|irrelevant|other,
                               details?(≤1000, required for other), reporter_email?}. 404 "ביקורת לא נמצאה" unless
                               the review is a visible review of that business. Emails admin: subject
                               "מהמקור - דיווח על ביקורת: {business}", reason, "מי דיווחה: אורחת / משתמשת רשומה /
                               בעלת העסק", the review text, the review id, a link to /admin/reviews. Same IP + same
                               review within 24 h → 204, no second email; the first report wins even if the reason
                               changed (in-memory, capped at 5,000 keys). A contact_messages row (source
                               review_report: reason, stars, day, details; no address, no review text), no
                               automatic action. 204.
```

### Marketing (`app/routers/marketing.py`)

```
GET  /stats                      public — { producers_count, categories_count, cities_count }
GET  /opportunities-tab          public — { shown }: whether "הזדמנויות" joined the phone's bottom bar. True from the first read that finds three businesses with something open (events, experiences, group buys, surprise bags); that read writes `admin_settings.opportunities_tab_since`, and it stays true (MEH-4467)
POST /newsletter                 public — { email } → MEH-3300 double opt-in: writes NOTHING; a new
                                 address gets a confirmation email (signed token, scope
                                 `newsletter_confirm`, exp 48 h); an address that already agreed to
                                 advertising gets no email, one with an older wording gets the
                                 confirmation (MEH-4467); same 201 answer (no enumeration)
                                 rate-limited 5/hour per IP + 3/hour per email, 25 a day
                                 site-wide (MEH-4900: 429, the same for every address)
                                 + existing rows only: background mirror to Resend Contacts
                                   (MEH-2611 back-fill; never clears an opt-out)
POST /newsletter/confirm         public — { token } → inserts newsletter_subscribers with consented_at + consent_version (MEH-4210; idempotent, a second click keeps the first; a row with a wording older than "פרסומת" takes the new one and keeps the older in `earlier_*`, MEH-4467),
                                 Resend sync, welcome email on the first confirm only; 400 on a
                                 bad/expired/wrong-scope token; 20/hour. The page
                                 /newsletter/confirm POSTs only from a button click
POST /newsletter/unsubscribe     public — { token } → deletes the row; its proven consent moves to newsletter_past_consents (7 years, MEH-4467)
                                 + deletes the Resend contact (MEH-2611); a Broadcast-footer opt-out stays sticky
POST /weekly-summary/unsubscribe public — { token } → producers.weekly_summary_opt_out = true (MEH-3079)
                                 rate-limited 20/hour per IP; token scope `weekly_summary_unsubscribe`,
                                 sub = producer id; 400 "הקישור אינו תקין או שפג תוקפו."; idempotent 200
POST /weekly-summary/unsubscribe/one-click?token=  public — RFC 8058 one-click target of the summary's
                                 List-Unsubscribe header (MEH-3212); same token and effect as above, 300/hour (shared mail-provider IPs).
GET  /weekly-summary/unsubscribe/one-click?token=  public — changes nothing; 303 to the /unsubscribe/weekly
                                 page with the same token (a client that opens the header URL); 60/hour
POST /owner-emails/unsubscribe   public — { token } → adds the token's category to producers.email_opt_outs
                                 (notifications audit 10/12); token scope `owner_email_unsubscribe`, claims sub + kind;
                                 400 "הקישור אינו תקין או שפג תוקפו."; idempotent 200; 20/hour
POST /owner-emails/unsubscribe/one-click?token=  public — RFC 8058 one-click target of the same emails, 300/hour
GET  /owner-emails/unsubscribe/one-click?token=  public — changes nothing; 303 to /unsubscribe/owner; 60/hour
POST /order-destinations/unsubscribe public — { token } → the destination paused as `opted_out` (MEH-4429)
                                 rate-limited 20/hour per IP; token scope `order_destination_unsubscribe`,
                                 sub = destination id; 400 `unsubscribe_link_invalid`; idempotent 200; an opt-out
                                 replaces a failure pause, and no route resumes it
POST /order-destinations/unsubscribe/one-click?token=  public — RFC 8058 target of the order copy email's
                                 List-Unsubscribe header; same token and effect, 300/hour
GET  /order-destinations/unsubscribe/one-click?token=  public — changes nothing; 303 to /unsubscribe/order-copies
PUT    /users/me/saved-carts/{producer_id}  auth — Refs MEH-4069: { picks: {line key: qty} } replaces her cart at
                                 this business (204); empty picks deletes it; kept only with a live consent (else 204, nothing stored);
                                 404 `saved_cart_business_closed` unless the business is public and takes site orders,
                                 409 `saved_carts_cap` at 30 carts; 240/hour
DELETE /users/me/saved-carts/{producer_id}  auth — 204, her cart there is gone (sent or emptied); 240/hour
GET    /users/me/cart-reminder   auth — { on }: did she ask for the cart reminder email; 120/min
PUT    /users/me/cart-reminder?wording=<key>   auth, verified email (403) — { on: true }, records the consent row with
                                 the wording the page showed; a key that is not current: 409 `consent_wording_changed`
                                 (re-consent clears withdrawn_at and drops carts kept under an old wording); 30/hour
DELETE /users/me/cart-reminder   auth — { on: false }, sets withdrawn_at and deletes her saved carts; 30/hour
POST /cart-reminders/unsubscribe public — { token } → consent withdrawn (withdrawn_at), saved carts deleted; token scope
                                 `cart_reminder_unsubscribe`, sub = user id; 400 `unsubscribe_link_invalid`;
                                 idempotent 200; 20/hour
POST /cart-reminders/unsubscribe/one-click?token=  public — RFC 8058 target of the reminder's List-Unsubscribe; 300/hour
GET  /cart-reminders/unsubscribe/one-click?token=  public — changes nothing; 303 to /unsubscribe/cart-reminders; 60/hour
POST /page-freshness/confirm     public — { token } → producers.last_confirmed_at = now (page freshness)
                                 rate-limited 20/hour per IP; token scope `page_freshness_confirm`,
                                 sub = producer id, exp 21 days; one 404 body for every dead link
                                 (expired, other scope, garbage, business no longer live, or the
                                 account the email went to is no longer its owner: claim owner_id,
                                 MEH-3256; a link without it, sent before 27/12/2026, lives to its exp)
POST /holiday-hours/confirm      public — { token, choice: as_usual|closed|stop } (MEH-4568): fills the
                                 open season's unset festival days in producers.special_hours, or turns
                                 the reminder off (holiday_hours_reminders.opted_out_at); 20/hour per IP;
                                 token scope `holiday_hours`, exp 30 days; one 404 body for every dead link,
                                 a link whose owner_id is no longer the business's owner included (MEH-3256)
GET  /producers/me/holiday-hours owner — the open season's unset festival days, or null (MEH-4568)
POST /producers/me/holiday-hours owner — { choice: as_usual|closed } → same write as above; 20/hour
POST /contact                    public — { name, email, message, topic? } → contact_messages row
                                 MEH-4467: with TURNSTILE_SECRET_KEY set, every "bots checked" route of
                                 docs/route-access-public.tsv needs a one-time token in the X-Human-Check
                                 header, else 403 {code: human_check_failed} (services/human_check.py)
                                 + 20 mails a day; past that the message goes into the admin's
                                 morning email (MEH-4900)
                                 + SMTP email to CONTACT_EMAIL (falls back to
                                 ADMIN_EMAIL). Fail-open: if SMTP is unconfigured
                                 or raises, the submission is still persisted.
                                 rate-limited 5/hour per IP
                                 topic (MEH-1113): optional, whitelist
                                 {business, general, correction, order, other}; invalid → 422 (order: MEH-4118)
                                 (Hebrew detail), missing/None → "general". No DB column —
                                 the Hebrew label is prepended to the stored message
                                 ("נושא: <label>") and to the email subject. Single source:
                                 CONTACT_TOPIC_LABELS in schemas/site.py.
GET  /cities                     public — canonical cities table (data.gov.il seed,
                                 MEH-1343) ∪ live producer/delivery cities; static
                                 list only as unseeded-env fallback (MEH-1349).
                                 MEH-2919: the QUERY is folded through
                                 CITY_ALIASES too, by prefix, so an everyday
                                 name reaches the official locality
                                 ("גבעת עדה" → "בנימינה-גבעת עדה"); the alias
                                 pattern tolerates the data.gov hyphen spacing,
                                 and an alias-derived hit is ranked after every
                                 direct prefix match. MEH-3867: a space or dash
                                 in the query matches any separator in the row
                                 ("תל-מונד" → "תל מונד"), and a city typed by its
                                 current name reaches a row stored under the old
                                 one ("נוף הגליל" → "נצרת עילית"). MEH-3637: a
                                 town typed in English ("Haif", from 3 letters)
                                 reaches its Hebrew row (`data/english_places.py`)
GET  /cities/center?name=        public, 60/min, read-only — MEH-2944.
                                 → { center: { lat, lng } | null }: the town's
                                 centre from `city_centroid`, the same point a
                                 location saved with no coordinates gets. null
                                 for an unknown town. The owner's location form
                                 opens its map there when the typed address was
                                 not found
POST /cities/match               public, 30/min, read-only — MEH-3867.
                                 { names: [str ≤100] ≤300 } → { matched, unmatched }.
                                 matched = known localities in the chip spelling
                                 (city_key after canonical_city, against the
                                 cities table, or the static list when unseeded),
                                 pasted order, deduped; unmatched = the rest as
                                 typed (trimmed). Backs the "paste a list" of
                                 CitiesAutocomplete (components/cities-paste.js)
GET  /partner-stores             public, 60/min, read-only — MEH-4272. → [str ≤50]:
                                 the seed (פארמרים, הענתיות, עלה הביתה) then every
                                 name in producers.partner_stores of a live
                                 business (is_business), most-used first, one
                                 entry per name case-insensitively. The one-tap
                                 suggestions of PartnerStoresField.
```

### Community business suggestions (`app/routers/business_suggestions.py` — MEH-2633)

```
POST /business-suggestions       public — { name, city, instagram|phone|website (≥1),
                                 reason?, suggester_name?, suggester_email?,
                                 wants_update?, company? } → an outreach_leads row
                                 with source="community". Nothing is published.
                                 rate-limited 5/hour per IP
                                 RESPONSE IS ALWAYS {"ok": true} — no id, no echo.
                                 A new suggestion, a duplicate and a honeypot hit
                                 are byte-identical from outside, so the endpoint
                                 cannot be used to probe whether a business is
                                 already in the outreach queue.
                                 company = honeypot: any value → 201, nothing
                                 stored, no admin ping.
                                 duplicate (lower(name), lower(city)) → the reason
                                 is appended to the existing lead's notes
                                 ("המלצה נוספת: …"); the first suggester is kept,
                                 except where the slot is empty (an admin-typed
                                 lead), which is filled so the person can still be
                                 thanked. `source` is never rewritten.
                                 MEH-2642: a typed suggester_email is accepted
                                 but IGNORED. The stored address is the signed-in
                                 account's, only if email_verified and only with
                                 wants_update; otherwise no address and
                                 wants_update=false.
                                 own_business=true (07/12/2026, /recommend?mine=1
                                 from the /join draft card): the business asks for
                                 a sample page of its own. phone is REQUIRED (422
                                 "צריך מספר וואטסאפ…"); the suggester fields are
                                 ignored; source="self_request". extra_links? (≤10
                                 non-blank lines, ≤1000 chars), contact_email?
                                 and facebook? (the dashboard's contact fields,
                                 components/ContactChannelFields.jsx) are stored
                                 in notes: the lead has no column for them.
                                 MEH-4399 (13/12): city may be left out (null)
                                 on own_business only; photo_urls? (≤3) must
                                 each come from POST /upload/request-photo
                                 (mehamakor/requests/, our cloud), else 422; kept
                                 in notes under "תמונות:", one URL per line.
                                 Ignored on a community suggestion.
                                 A duplicate lead moves to self_request (declined →
                                 new) and gets a contact it lacked; an existing
                                 phone is never overwritten (a different one goes
                                 into notes), since the dedupe key is public.
                                 Same {"ok": true} on every path.
```

`outreach_leads` gains five columns (revision `d7a511246b14`, no new table):
`suggested_by_name` VARCHAR(100) NULL · `suggested_by_email` VARCHAR(254) NULL ·
`suggester_wants_update` BOOLEAN NOT NULL DEFAULT false ·
`suggestion_reason` TEXT NULL · `suggester_thanked_at` TIMESTAMP NULL ·
`status_changed_at` TIMESTAMP NULL (MEH-2638: when `status` last moved; 180 days
after a move to `declined`/`registered` the retention job clears `suggested_by_name`,
`suggested_by_email` and `suggestion_reason`, `services/retention_purge.py`).
**`suggested_by_email` is admin-only** — the single reader is `OutreachLeadOut`,
behind `require_admin`; no public endpoint returns it and it is never logged
unmasked (`services/email.py:47` `_mask`). Retention (MEH-2638): name, email and reason are
cleared 180 days after the lead moves to `declined` or `registered`; a second
suggester's reason in `notes` ("המלצה נוספת: …", folded onto one line when written)
is cut to the bare "המלצה נוספת" line at the same time. Known gap: a reason
saved with line breaks before 10/12/2026 keeps its 2nd+ lines, which cannot be
told apart from the team's own lines.
MEH-2642 data revision `e4b8d2f6a913` (no schema change) clears
`suggested_by_email` and sets `suggester_wants_update=false` on `community`
rows unless the address belongs to a user with a verified email AND the
update was asked for: those addresses were typed before the opt-in and proof
existed. Ships with #4498. The name is kept; only the row count is logged.
Residual: a stranger who typed a verified member's address with the tick is
indistinguishable (no `user_id`) and kept. Downgrade is a no-op; the
pre-release DB backup is the way back.

```
GET  /admin/outreach?source=     admin — new optional filter, exact, validated
                                 against {manual, community, self_request} (400
                                 otherwise). COALESCEs a NULL source to "manual".
                                 Each row carries matching_draft {id, name,
                                 status, sendable} | null: an identity match
                                 (phone, Instagram, site — services/
                                 business_identity.identity_matches_many, one read
                                 for the whole page) among existing businesses,
                                 for open leads (new/contacted/replied) only.
                                 An ownerless business-page draft is preferred
                                 and is the only one with sendable=true (the
                                 rows a /v/ preview link can be minted for).
POST /admin/outreach/{id}/thank-suggester
                                 admin — emails the suggester that the business
                                 joined; stamps suggester_thanked_at, which is the
                                 idempotency key. Five distinct 409s: no
                                 suggester email · no opt-in · the address is
                                 not a verified account's (MEH-2642, so rows
                                 typed before it get no mail) · already
                                 thanked · status != "registered".
GET  /admin/outreach/metrics/summary
                                 admin — gains "community" (a SOURCE count, not a
                                 status); still ONE grouped SELECT (MEH-2553).
                                 Also "self_request" (07/12/2026), same query.
```

### Search (`app/routers/search.py` — MEH-99)

```
GET  /search            public — q (max 100 chars), limit (1–20, default 8),
                                 as_typed (bool, default false — skip the keyboard-layout re-read)
                                 offers (bool, default false — also fill `offers`)
                                 returns { producers, products, offers, cities, categories, corrected_query }
                                 rate-limited 60/minute per IP
POST /search/miss       public — body {q}: the words a search box found nothing for, sent once when it
                                 closes (30/12/2026). Writes one search_queries row with 0 results; words
                                 with a digit, "@" or "/", and bots, write nothing. 204, 20/minute per IP
GET  /search/card-products public — no parameters
                                 returns [CardProductsOut]: producer_id, products (at most 2: the photos
                                 a visitor swipes to on the large phone card, with name and price)
                                 rate-limited 60/minute per IP
GET  /search/products   public — q (max 200 chars), limit (1–8, default 8), as_typed (bool),
                                 sort (best_match | price_asc | price_desc), price_up_to (30 | 50)
                                 returns [ProductCardOut]: id, name, image_url, price_min, price_max,
                                 price_unit, producer_id, producer_name, producer_slug, producer_city, can_add
                                 rate-limited 60/minute per IP
```

**Offers in the general search (22/12/2026, `services/offer_search.py`).** With `offers=true`, `offers` is
`[OfferHit]`: `kind` (`event` | `experience` | `group_buy` | `rescue`), `id`, `title` (null for a
bag with no named item), `producer_name`, `city`, `date` (null when there is no one day to show). Each
kind starts from the query its own public list runs (bags only while the rescue pilot is on), so the
search never shows an offer that list hides; `tests/test_offer_search.py` pins it. Every word of the
query matches the title, the business or organizer name, the town or the category (the word forms of
`token_variants`), or names the kind itself ("סל הפתעה", `KIND_WORDS`). Up to 3 of a kind, taken in turns, `limit` in all. When they are asked for, a query that
finds only offers is not "nothing found": it runs no spelling correction and drops no word.

**Product cards on the results page (14/12/2026, `services/product_search.py`).**
`GET /search/products` reads the same product match as the `products` group of
`GET /search` (`matching_products`), keeps at most 2 products of one business and 8 in
all, and retries a miss the same way (other keyboard layout, spelling, one word less)
unless `as_typed`. Order (both endpoints): exact name, then a name that holds every word,
then a match in the description only. `sort` and `price_up_to` (30/12/2026) are applied to every
match, in the database, before the 2-per-business and the 8: the price is the lowest one the page shows (a running
sale, else the cheapest size in stock, else `price_min`), a price for 100 g counted for the kilo; no price goes last in
both directions and never passes `price_up_to` (`compare_agorot_sql` in `services/product_price_order.py`, twin of `frontend/lib/product-price-order.js`, one case file
`tests/fixtures/product_compare_price_cases.json`). Another `price_up_to` is 422. `can_add` is true only when the business takes site orders
(`attach_takes_site_orders_list`, the page's answer) and the product is orderable,
priced at one price (no "from" range), in stock, not alcohol, not weighed, and has no size and no option group: one
tap adds it to the business's saved cart in the browser (`addToSavedCart` in `lib/order-cart-saved.js`), which the header badge and `/cart` read.

**What a producer hit matches on (MEH-2478, MEH-4095).** Both endpoints match a
business the same way (`natural_search.search_condition`): every word on `name` ·
`description` · `short_description` · `city`, category names, product names +
descriptions and delivery-area cities (`producer_listing._token_search_filter`), with
the same per-token ilike patterns (`hebrew_search.token_patterns`, escaped; since
MEH-4095 also the other grammatical number, "ביצה" ↔ "ביצים"). Until MEH-4095
`GET /search` read only the first three columns.

**A query is read as words with a meaning (MEH-4095, `services/natural_search.py`).**
A city span ("אשדוד", "בתל אביב", "תל-אביב", "ת"א", `data/cities.py`) = located in
or delivering to it, nationwide included (the map's `_near_city_condition`); a region
word ("נגב", "הגליל", "השרון", "מרכז", `data/regions.py`, from which
`scripts/shared_constants.py` writes the site's copy) = any of its cities
the same way; "משלוח" / "עד הבית" = delivers (`_has_delivery_condition`); "איסוף
עצמי" = a pickup point, in the named place when there is one; filler words ("ליד",
"קרוב", "אליי", "איפה") are dropped; a short list of English words ("honey", "olive
oil") also reads as Hebrew, and so does a town or region typed in English ("Haifa",
"Petach Tikva", "the Sharon", `data/english_places.py`, MEH-3637). Each of those groups is OR-ed with its own text match, so
the reading only adds rows. `GET /search` product hits match the product words on the
product row and the place / delivery words on its business.

**Diet and allergen-free words (MEH-4342).** "טבעוני/ת", "צמחוני", "ללא / בלי / נטול
גלוטן" (and "צליאק"), "… לקטוז", "… (תוספת) סוכר", and "vegan", "gluten free" read as
the five tags of `diet_tags.py`, with the same condition as the chip
(`producer_listing.diet_axis_condition`). "ללא / בלי / נטול X" and "אלרגיה ל-X", X an
allergen of `allergens.py` (בוטנים, אגוזים, שומשום, ביצים, חלב…), = a business with a
published product whose owner filled the allergen info and declared X in neither
`allergens` nor `may_contain` (`natural_search.allergen_free_product`; NULL lists are
"לא ציין" and never count). A bare "ביצים" or "חלב" stays a product word.
`GET /search` reads them on the product row itself, so "טבעוני" alone still lists
products. Neither is ever dropped by a fallback below, the meaning-based and AI ones
included (`search_service._must_hold`). The text side (MEH-4467, `services/free_from_claim.py`):
"טבעוני" and "צמחוני" count wherever the word is; for the others one field has to say
"ללא / בלי / נטול X" together. "בלי מלח" on one product and "בוטנים" on another is not
"בלי בוטנים", and a denied claim ("המטבח אינו נטול גלוטן", "not gluten free"), a question
or a claim beside its opposite ("ללא בוטנים. עלול להכיל בוטנים") does not count. A product
whose owner declared X never counts by its text. Several things avoided at once need one
product free of all of them, or a business that says so about itself. "ללא X" for
an X with no mark ("ללא חיטה") is found only by such a claim, and "בלי גלוטן וחלב"
avoids both.

**Geresh and gershayim.** A search word holding any of `' ׳ ’ ‘` or `" ״ ” “` matches
any one character there (`hebrew_search.token_patterns`, LIKE `_`), and is also tried without
the mark when 3 letters remain, so "ג'חנון", "ג׳חנון" and "גחנון" find each other from the
marked side. Both product endpoints return `in_stock` per product (the order menu's rule,
`product_search.is_in_stock`); a sold-out one reads "אזל כרגע".

**Wrong keyboard layout, niqqud, final letters (MEH-3415).** The query is normalised
first (`hebrew_search.normalise`: niqqud dropped, nothing else; a trailing regular
letter also tries its final form; category names alone also try the other direction, `hebrew_search.regular_form`, so "שמן" reaches "שמנים" without matching "שמנת" in products). When the query as typed returns nothing, both
endpoints re-read it on the other SI 1452 layout (`hebrew_search.layout_alternative`:
`sca` → `דבש`, `נרקשג` → `bread`; ≥ 3 characters, no 1-character token, one script
only) and run once more. `GET /search` then sets `corrected_query` to the
word the results are for (`null` otherwise; `as_typed=true` skips the re-read — the hero
dropdown's "לחפש בכל זאת", `frontend/components/SearchCorrectionNote.jsx`); `GET /producers?q=` serves the corrected
results silently and logs the query as typed with the count served.

**Fewer words when nothing matches — the dropdown only (MEH-4095).** After the
layout re-read, `GET /search` tries the query with its last plain word dropped, one at
a time down to one, then without the delivery / pickup words (Algolia's
`removeWordsIfNoResults`, "lastWords"), at most 4 tries, and reports the query it
answered in `corrected_query`. A recognised place (a city or alias in `ISRAEL_CITIES`,
or a region word in `backend/app/data/regions.py`), or a diet / allergen phrase, is never dropped ("לחם קריית שמונה"
stays empty rather than answering from another city); an unknown spelling, a typo or an
English city name is read as a plain word and can be dropped. `GET /producers?q=` does not drop
words: it has no field to say so, and a silent swap would misreport the page.

**Spelling correction — the dropdown only (MEH-1665).** Between the layout re-read and
the word dropping, `GET /search` corrects each misspelt Hebrew word of 4+ letters that
matches nothing on its own to the closest word in a live business's product, business or
category name ("גבינע" → "גבינה", "עזים" → "עיזים"): pg_trgm shortlists names
(`word <% name`, threshold 0.2, GIN `ix_{products,producers,categories}_name_trgm`),
then edit distance decides (1, or 2 from 8 letters; ties to the more common word),
`backend/app/services/spelling.py`. The answer carries `corrected_query` like the other
fallbacks. Exact queries are untouched, and `GET /producers?q=` does not correct, for the
same reason it does not drop words.

**Meaning when no word matches (MEH-4369, `services/semantic_search.py`).** When a
text query still has 0 rows after the layout re-read, `search_service.search()`
(`GET /producers?q=` and the MCP `search_businesses` tool; not the dropdown) ranks
live businesses by cosine similarity between the query's Gemini embedding and each
business's stored one (`producers.search_embedding`), keeps those at or above
`MIN_SCORE` and stand out from the rest for that query (at least one standard
deviation above the mean score of all businesses, `_score_cutoff`; none when all score
the same). The stand-out score is centred (`_centred_scores`): each business's
similarity to a centre is taken off, so a business close to every query does not top
them all (hubness, staging 13/12). The centre (`_centre`) is the mean of the category
names embedded as queries, one Gemini call per category list per process; with fewer
than 5 categories or a failed call the raw score is used. The raw score must still
clear `MIN_SCORE`, and with a centre the centred score must also reach
`MIN_CENTRED_SCORE` (0.03): the relative cut alone always kept the top of the
catalog, so a keyboard mash showed 6–7 unrelated businesses (staging 15/12). It runs them through every other filter (`ids`), and shows the best 8.
This is not a query swap: the words asked are still the words searched, so the page
needs no "showing results for". The zero is still logged to `search_queries` as
typed (so the zero-result report still lists it). Off without `GEMINI_API_KEY`, on a
failed call or any error, past 1,000 Gemini requests per Israel day (refresh batches
and queries together), or when nothing is close enough — then the 0 stands.

**Haiku when neither words nor meaning match (MEH-4341, `services/llm_query_fallback.py`).**
The last step of the same chain, only when the meaning step also found nothing:
the fast model (Haiku) gets the visitor's text (lower case, at most 120 characters,
at least 3 letters) and writes up to three short Hebrew search phrases. Each phrase
goes through the same keyword match as `?q=` (`natural_search.search_condition`), up
to 100 businesses each, taken in turn from each phrase (at most 300), and those ids
run through every other filter, in phrase order. The model writes words; it never
picks a business. The phrases are not logged to `search_queries` (the typed text is
logged once, as 0). One answer per text per process is cached. Off without
`ANTHROPIC_API_KEY`, past 500 calls per Israel day (`ai_budget` tier `search`, which
also counts toward the shared `fast` tier), after 8 seconds, or on any error, and
then the 0 stands. Not on the hero dropdown.

### Public MCP server (`app/routers/mcp.py` — MEH-2109)

```
POST /mcp               public — one JSON-RPC 2.0 message (Model Context Protocol,
                                 Streamable HTTP answered as plain JSON, stateless).
                                 Methods: initialize · ping · tools/list · tools/call ·
                                 resources/list · resources/read (the MCP Apps
                                 card view, services/mcp_apps.py).
                                 Tools: search_businesses · get_business · list_categories ·
                                 search_events · search_experiences · search_group_buys ·
                                 search_rescue_bags · search_recipes ·
                                 get_order_menu · quote_order (04/12, read-only) ·
                                 get_site_info (01/01/2027, MEH-4821)
                                 (read-only, approved non-test businesses only).
                                 Answered by the official SDK (`mcp` 2.x,
                                 services/mcp_sdk.py): 2025 handshake era and
                                 2026-07-28 per-request era.
                                 Notification → 202, malformed JSON / batch → 400.
                                 Origin present and not ours / an AI app's /
                                 localhost → 403; MCP-Protocol-Version not one the
                                 SDK speaks (2024-11-05 … 2026-07-28) → 400 -32600
                                 with the list (same on /mcp/owner, before the
                                 token check). Body over 64 KB → 413. Arguments checked against
                                 the tool's inputSchema (null = absent); a crash →
                                 JSON-RPC -32603, never 500.
                                 rate-limited 60/minute per IP
GET  /mcp               public — 405, Allow: POST (no server-sent stream)
```

Public URL: `https://mehamakor.co.il/api/mcp` (the Next.js `/api` rewrite). The tools
compose the catalog's own readers (`search_service.search`, which wraps `build_producers_query` — MEH-4366; `producer_by_slug_or_raise`
+ `is_business_row`), so they show exactly what the site shows. The activity tools
(`services/mcp_activities.py`) start from each public list's own query (events feed,
experiences listing, open group-buy tab, `rescue_reads.public_offers`, published +
approved recipes of a live business). Details: `docs/MCP.md`.

**`/mcp` for agents (07/12/2026, ora score phase 1):** `frontend/middleware.js::isAgentMcpRequest` sends a request to the site's own `/mcp` to this route when it is not a page read (any POST, or a GET whose `Accept` asks for JSON or an event stream and not HTML); a browser still gets the docs page.

### Public OpenAPI (`app/routers/public_openapi.py` — MEH-2109)

```
GET /openapi-public.json   public — OpenAPI 3 of the public read-only catalog routes only
                           (an allowlist, PUBLIC_GET_PATHS), with the schemas they reach.
                           include_in_schema=False · 60/min per IP · Cache-Control 1 h
```

Served at `https://mehamakor.co.il/openapi.json` by `frontend/app/openapi.json/route.js`
(JSON 503 when the API does not answer). The full internal spec at `/api/openapi.json` is unchanged.
Since 09/12 every operation carries `security: []` (public), and `components.securitySchemes`
declares `mehamakorOAuth` (oauth2, authorization code + PKCE) with the four scopes the
authorization server enforces (`business:read/write` from `SCOPES`, `orders:read/write` from
`CUSTOMER_SCOPES` in `app/services/oauth_server.py`), for the owner and customer MCP servers.

### Owner MCP server + its OAuth 2.1 server (`app/routers/mcp_owner.py`, `app/routers/oauth.py`)

A business owner connects Claude or ChatGPT to her own page. Table: `oauth_grants`
(one row per owner × business × AI app; codes and tokens stored as SHA-256 only).

```
POST /mcp/owner                              bearer (OAuth access token) — the owner MCP server,
                                             same JSON-RPC protocol as /mcp. No/invalid token →
                                             401 + WWW-Authenticate: Bearer resource_metadata=…
                                             Tools: get_my_business, get_my_page,
                                             list_my_products, update_page_details,
                                             set_availability, update_product, create_product,
                                             get_my_profile, update_business_profile,
                                             delete_product, set_product_discount, remove_product_discount, get_product_settings, update_product_settings, set_product_sizes, list_addon_groups, save_addon_group, set_addon_stock, delete_addon_group, list_my_faqs, save_faq, delete_faq, list_my_updates, publish_update, delete_update, set_page_video, list_my_sections, save_sections, arrange_products, set_order_times, answer_holiday_hours, list_my_locations, save_location, delete_location, get_customer_numbers, list_my_customers, get_prep_list, get_month_summary, update_opening_hours, list_my_events, create_event, update_event, list_my_workshops, create_workshop, update_workshop, list_my_group_buys, create_group_buy, set_group_buy_status, list_my_rescue_bags, create_rescue_bag, cancel_rescue_bag, list_my_recipes, create_recipe, update_recipe, delete_recipe, list_my_reviews, reply_to_review, get_my_stats, get_order_settings, update_order_settings,
                                             list_orders, get_order, confirm_order,
                                             decline_order, propose_order_change,
                                             edit_order_items
                                             update_order_status, sold_out_for_day, record_payment, add_order
                                             (writes preview → confirm; page writes 60/hour
                                             per business). 120/minute per connection
GET  /mcp/owner                              405, Allow: POST
GET  /.well-known/oauth-protected-resource   RFC 9728 metadata (also at …/api/mcp/owner)
GET  /.well-known/oauth-protected-resource/api/mcp/owner
GET  /.well-known/oauth-authorization-server RFC 8414 metadata (S256 only, CIMD + DCR, public clients)
POST /oauth/register                         RFC 7591 dynamic registration; stateless signed
                                             client_id; redirect URIs only the published
                                             callbacks of Claude, ChatGPT, Perplexity,
                                             Antigravity and Gemini (Google's relay, 6 at once);
                                             the shown name comes from the callback.
                                             A refused app → one line in the 08:00
                                             admin digest (oauth_refusals). 300/hour per IP
POST /oauth/authorize/check                  public — the consent page's check: {ok, client_name,
                                             client_host, scopes, redirect_to?}. 60/minute
POST /oauth/authorize/approve                require_producer — creates the grant, returns
                                             {redirect_to} with code + state + iss. 20/hour
POST /oauth/authorize/deny                   public — {redirect_to} with error=access_denied
POST /oauth/token                            form — authorization_code (+PKCE S256) or
                                             refresh_token (rotates both tokens). 600/minute
                                             per IP (all owners share the vendor's IPs)
POST /oauth/revoke                           form — RFC 7009; ends the connection. 30/minute
GET /oauth/connections                       get_current_user — her live connections
                                             [{id, app_name, audience, business_name,
                                             created_at, last_used_at, customer_details}].
                                             60/minute (MEH-2109)
PATCH /oauth/connections/{grant_id}          get_current_user — {customer_details: bool}, the
                                             owner lets this app see customers' names and
                                             notes, or stops it; hers only, else 404.
                                             204. 30/minute (MEH-2109)
DELETE /oauth/connections/{grant_id}         get_current_user — disconnect her own (admin:
                                             any); 204, else 404. 30/minute (MEH-2109)
```

The site serves `/.well-known/oauth-*` through rewrites in `frontend/next.config.js`.
Details: `docs/MCP.md` "The owner server".

### Admin MCP server (`app/routers/mcp_admin.py`, admin MCP 10/12/2026, refs MEH-2109)

The admin connects Claude to her admin account, so threads read admin data
without her Chrome. Same authorization server and table; the `resource`
decides the audience (`oauth_grants.audience = 'admin'`, `producer_id` NULL).
Off unless env `MCP_ADMIN_ENABLED` is set: while off every route below answers
404, an admin `resource` is `invalid_target`, and every admin grant is deleted
(at boot and on any admin request).

```
POST /mcp/admin                              bearer (admin OAuth token). No/invalid token → 401 +
                                             WWW-Authenticate naming …/api/mcp/admin, scope
                                             "admin:read admin:write". Read tools:
                                             list_pending_businesses, admin_search_businesses,
                                             admin_get_business, search_leads, list_audit_log,
                                             get_admin_stats. Write tools (admin:write, chunk 3a,
                                             preview → confirm, outreach_leads and draft producers
                                             only, one admin_audit_log row each):
                                             admin_create_lead, admin_update_lead,
                                             admin_create_prefill_link, admin_create_draft_business,
                                             admin_update_draft_business; draft sections (3b-1, 16/12):
                                             admin_update_draft_order_settings,
                                             admin_add_draft_product, admin_update_draft_product,
                                             admin_remove_draft_product, admin_add_draft_event,
                                             admin_update_draft_event, admin_remove_draft_event,
                                             admin_set_draft_images, admin_create_draft_preview_link.
                                             Checks (admin:read): admin_prepare_*, admin_scan_website.
                                             120/minute per connection
GET  /mcp/admin                              405, Allow: POST
GET  /.well-known/oauth-protected-resource/api/mcp/admin   RFC 9728 metadata
POST /oauth/authorize/approve                admin resource: 403 oauth_not_admin unless role admin;
                                             403 oauth_admin_needs_passkey unless a passkey is
                                             enrolled; 403 oauth_admin_passkey_failed unless the
                                             body's passkey {ticket, credential} is a fresh
                                             assertion of hers for a ticket from
                                             /oauth/authorize/passkey-options; then a mail
POST /oauth/authorize/passkey-options        signed in → {ticket, options} (purpose oauth_admin);
                                             same two 403s as approve. 10/minute
```

### Customer MCP server (`app/routers/mcp_customer.py`, MEH-2109 step 2b)

A customer connects Claude or ChatGPT to her own account, to order from the
businesses inside the chat. Same authorization server and table as the owner's;
the `resource` the app names decides the audience (`oauth_grants.audience =
'customer'`, `producer_id` NULL). Off unless env `MCP_CUSTOMER_ENABLED` is set:
while off every route below answers 404 and a customer `resource` is
`invalid_target`.

```
POST /mcp/customer                           bearer (customer OAuth token) — same JSON-RPC
                                             protocol. No/invalid token → 401 + WWW-Authenticate
                                             naming …/api/mcp/customer, scope orders:read
                                             orders:write. An owner's token → 401. Tools today:
                                             the public catalog tools. 120/minute per connection
GET  /mcp/customer                           405, Allow: POST
GET  /.well-known/oauth-protected-resource/api/mcp/customer   RFC 9728 metadata
POST /oauth/authorize/check                  + audience ("owner" | "customer" | "admin")
POST /oauth/authorize/approve                owner resource → require_producer as before;
                                             customer resource → any signed-in account; one
                                             connection per (customer, app), at most 10
```

A customer connection ends when she revokes it, is blocked, changes her
password or signs out everywhere. Turning the switch off refuses every customer
token at once; a connection is deleted when its app next refreshes or exchanges
a code, and one untouched while off works again when the switch returns.

### Owner MCP server + its OAuth 2.1 server (`app/routers/mcp_owner.py`, `app/routers/oauth.py`)

A business owner connects Claude or ChatGPT to her own page. Table: `oauth_grants`
(one row per owner × business × AI app; codes and tokens stored as SHA-256 only).

```
POST /mcp/owner                              bearer (OAuth access token) — the owner MCP server,
                                             same JSON-RPC protocol as /mcp. No/invalid token →
                                             401 + WWW-Authenticate: Bearer resource_metadata=…
                                             Tools: get_my_business, get_my_page,
                                             list_my_products, update_page_details,
                                             set_availability, update_product, create_product,
                                             get_my_profile, update_business_profile,
                                             delete_product, set_product_discount, remove_product_discount, get_product_settings, update_product_settings, set_product_sizes, list_addon_groups, save_addon_group, set_addon_stock, delete_addon_group, list_my_faqs, save_faq, delete_faq, list_my_updates, publish_update, delete_update, set_page_video, list_my_sections, save_sections, arrange_products, set_order_times, answer_holiday_hours, list_my_locations, save_location, delete_location, get_customer_numbers, list_my_customers, get_prep_list, get_month_summary, update_opening_hours, list_my_events, create_event, update_event, list_my_workshops, create_workshop, update_workshop, list_my_group_buys, create_group_buy, set_group_buy_status, list_my_rescue_bags, create_rescue_bag, cancel_rescue_bag, list_my_recipes, create_recipe, update_recipe, delete_recipe, list_my_reviews, reply_to_review, get_my_stats, get_order_settings, update_order_settings,
                                             list_orders, get_order, confirm_order,
                                             decline_order, propose_order_change,
                                             edit_order_items
                                             update_order_status, sold_out_for_day, record_payment, add_order
                                             (writes preview → confirm; page writes 60/hour
                                             per business). 120/minute per connection
GET  /mcp/owner                              405, Allow: POST
GET  /.well-known/oauth-protected-resource   RFC 9728 metadata (also at …/api/mcp/owner)
GET  /.well-known/oauth-protected-resource/api/mcp/owner
GET  /.well-known/oauth-authorization-server RFC 8414 metadata (S256 only, CIMD + DCR, public clients)
POST /oauth/register                         RFC 7591 dynamic registration; stateless signed
                                             client_id; redirect URIs only the published
                                             callbacks of Claude, ChatGPT, Perplexity,
                                             Antigravity and Gemini (Google's relay, 6 at once);
                                             the shown name comes from the callback.
                                             A refused app → one line in the 08:00
                                             admin digest (oauth_refusals). 300/hour per IP
POST /oauth/authorize/check                  public — the consent page's check: {ok, client_name,
                                             client_host, scopes, redirect_to?}. 60/minute
POST /oauth/authorize/approve                require_producer — creates the grant, returns
                                             {redirect_to} with code + state + iss. 20/hour
POST /oauth/authorize/deny                   public — {redirect_to} with error=access_denied
POST /oauth/token                            form — authorization_code (+PKCE S256) or
                                             refresh_token (rotates both tokens). 600/minute
                                             per IP (all owners share the vendor's IPs)
POST /oauth/revoke                           form — RFC 7009; ends the connection. 30/minute
GET /oauth/connections                       get_current_user — her live connections
                                             [{id, app_name, audience, business_name,
                                             created_at, last_used_at, customer_details}].
                                             60/minute (MEH-2109)
PATCH /oauth/connections/{grant_id}          get_current_user — {customer_details: bool}, the
                                             owner lets this app see customers' names and
                                             notes, or stops it; hers only, else 404.
                                             204. 30/minute (MEH-2109)
DELETE /oauth/connections/{grant_id}         get_current_user — disconnect her own (admin:
                                             any); 204, else 404. 30/minute (MEH-2109)
```

The site serves `/.well-known/oauth-*` through rewrites in `frontend/next.config.js`.
Details: `docs/MCP.md` "The owner server".

### Chat widget (`app/routers/chat.py`)

```
POST /chat                       public — one-shot Claude Haiku Q&A about the platform
                                 MEH-586: hybrid — an intent router (Haiku, tool use) may run ONE
                                 read-only lookup and append the JSON to the system prompt;
                                 otherwise the fixed-knowledge flow. MEH-2109 (27/12/2026): the
                                 lookups are the public MCP server's read tools
                                 (services/chat_public_tools.py; NOT_IN_CHAT lists the ones left
                                 out and why) + get_site_stats. No contact details, 8 results.
                                 MEH-3528: the fixed knowledge = SYSTEM_PROMPT + the business
                                 tools (built from business-features.js → app/data/
                                 chat_business_features.json, services/chat_site_knowledge.py)
                                 + the page list (app/site_pages.py). The reply names a page by
                                 its path; the widget links only listed paths (lib/site-pages.js).
                                 MEH-3481: a question that names exactly ONE public business
                                 (whole-word name ≥ 3 letters in the last 3 user turns; a name
                                 inside a longer matching one gives way) also gets that
                                 business's facts in a <business_page> block:
                                 services/chat_business_context.py facts() — store hours
                                 (primary location, then the legacy column) + open_now (Israel
                                 clock; false on vacation/paused) + next_opening (MEH-3504, computed, never left to the model), special_hours, order_window,
                                 delivery areas (MEH-3510: every day, zone, min order, fee,
                                 free_above, next_delivery computed from the order cutoff and
                                 vacation), nationwide and excluded
                                 cities, delivers_to_asked_city (false when offers_delivery is
                                 off), pickup points (kind, label, city, hours), contact method
                                 (not the contact), site ordering, payment methods, whole-kitchen
                                 dietary scope, non-draft products up to limits.MAX_PRODUCTS
                                 (MEH-3505; price unit in Hebrew + product group, MEH-3510).
                                 MEH-3510: activities (public events, workshops/experiences,
                                 open group buys, 10 each), rating {average, count} and up to
                                 20 newest public reviews with text (stars, text, business
                                 reply; no reviewer name, hidden and conflict reviews out).
                                 Lookup failure → the block is left out, the chat still answers.
                                 MEH-3489: optional body field producer_id (UUID) = the business
                                 page the chat was opened from. Read only as a public business
                                 (is_business()); a business named in the question wins; with no
                                 name, the page. Unknown / non-public id → no block, same reply.
                                 MEH-3584: no path to the business page in the facts;
                                 on_its_page (true only when producer_id is that business),
                                 and how_to_order.contact_by is the channel the page's contact
                                 button resolves to (chat_business_extras.contact_channel, the
                                 port of lib/contact-method.js getResolvedMethod) — a name, never
                                 the number or link. MEH-4147: a website / order form whose host
                                 is Mehamakor is not a channel, and has_order_form is false for it.
POST /chat/owner                 👤 owner (require_producer) — MEH-3902, the dashboard
                                 assistant (routers/chat_owner.py). Body {messages, section,
                                 locale}: section = the dashboard path she is on, kept only
                                 when it is a screen in app/owner_sections.py (else null);
                                 locale he|en picks the answer language. The prompt lists every
                                 dashboard screen and edit card; a fenced <owner_business>
                                 block carries her status, what still blocks "שליחה לבדיקה"
                                 and where to fix it, and empty fields. Answer {reply, draft,
                                 products, action, unanswered}. Tools: fill_page_from_chat →
                                 draft (services/page_filler.read_page on HER messages only);
                                 products_from_chat → products (menu_reader.read_menu_text,
                                 her messages only; none found → action add_products);
                                 show_in_chat → action add_products | upload_photos |
                                 send_for_review (the last for a draft only); note_unanswered
                                 → unanswered = a screen key or "other", never her words.
                                 Saves nothing: the widget opens the dashboard's own card
                                 (PUT /producers/me, POST /producers/me/menu-import/publish,
                                 POST /upload/image, POST /producers/me/submit-for-review).
                                 Limits 20/min · 120/h per IP, 150/day per business, and
                                 20/day per business for a fill or a product read (each is a
                                 second, larger model call; over it → the heavy_limit line).
                                 MEH-2109 (20/12): the owner MCP tools (services/
                                 mcp_owner_tools.py) are offered too, through services/
                                 owner_assistant_tools.py, with no confirm field: up to 4
                                 rounds of reads (services/owner_assistant_turn.py), and a
                                 write tool only previews. The answer then carries change
                                 {tool, arguments, confirm_token}; nothing is saved.
POST /chat/owner/confirm         👤 owner (require_producer) — MEH-2109, her "אישור השינוי"
                                 button under a change. Body {tool, arguments, confirm_token,
                                 locale}. Runs the same owner tool with confirm=true; the
                                 token is signed for "dashboard:<user id>:<token_version>"
                                 (never valid on an MCP connection, or for another owner),
                                 binds the exact arguments and the page as previewed, lasts
                                 15 minutes and is spent on use. A read tool, a stale or
                                 changed preview → {ok:false, reply: change_stale line}; else
                                 {ok:true, reply: change_saved}. Limits 20/min · 120/h per IP.
POST /chat/owner/product-photo   👤 owner (require_producer) — MEH-4013, a product photo
                                 attached in the dashboard assistant
                                 (routers/chat_owner_photo.py). Multipart {file, locale he|en}.
                                 The file goes through upload.py's read_validated_image (size
                                 cap + magic bytes) and _upload_to_own_folder (her own folder,
                                 MEH-3247) before anything else. Then the fast model
                                 (services/product_photo_reader.py) suggests {kind
                                 product|menu|other, name, description} — never a price or
                                 allergens. Answer {image_url, status ok|failed|offline|limit,
                                 kind, name, description}; every status carries the stored
                                 image_url (a HEIC is stored, not read). Saves no product: the
                                 card posts to POST /producers/me/products after "הוספה".
                                 No business on the account → 404 before anything is stored.
                                 Limits: 20/hour per IP (UPLOAD_IMAGE_LIMIT); 40 photos/day per
                                 business (PHOTOS_PER_BUSINESS_DAY, 429 code owner_photo_daily,
                                 before the upload); the read itself spends the same 20/day per
                                 business count as a fill or a product read (over it → status
                                 limit, photo kept). The site-wide ai_budget "fast" is checked
                                 first, so a spent site budget (status offline) does not spend
                                 her count. The public site chat's anonymous cap does not apply.
                                 No key → status offline.
```

The business facts are read through the app's own session, **not** the `mcp_reader`
role below: the whitelist is the `facts()` dict itself, and `tests/test_meh3481_chat_business_context.py`
fails if phone, email, contact name, address or WhatsApp group reach the prompt.

`mcp_reader` role (revision `a29c7a4a41e7`, `app/services/chat_db_tools.py`):

| | |
|---|---|
| Login | none (`NOLOGIN`; assumed via `SET LOCAL ROLE` inside a READ ONLY transaction) |
| Members | the app's login role: the schema owner, or `app_runtime` once DEPLOYMENT.md §1.3 is applied (MEH-3307 grants `mcp_reader` to it) |
| SELECT (column-level) | `producers` (id, name, city, slug, status, kind) · `categories` (id, name, slug) · `producer_categories` (producer_id, category_id) · `producer_locations` (producer_id, kind, city) · `events` (producer_id, title, event_date, event_time, city, location, category, is_active) |
| Everything else | denied — including `producers.phone/contact_email/contact_name/address/whatsapp_group`, `users`, `home_products`, `reports` and all writes |
| statement_timeout | 5000 ms, per transaction |
| Tools | `get_site_stats()` only since 27/12/2026 (MEH-2109); the other lookups run as the app's role in a read-only session of their own (`chat_public_tools._reading`), same timeout |

### Upload (`app/routers/upload.py`)

```
POST /upload/review-photo        auth — MEH-3034, 15/hour per IP: same size cap + magic bytes as /upload/image; re-encoded to JPEG with no EXIF/GPS (Pillow; HEIC → 400 person_photo_format); a daily count per account shared with /upload/image and /upload/kashrut-cert (200, MEH-4900 → 429 `owner_photo_daily`); AI check before storing (REJECTED → 422 "אי אפשר לפרסם את התמונה הזו. אפשר לבחור תמונה אחרת.", nothing kept; no verdict → stored); stored in our R2 under people/reviews/<owner_key>/ (MEH-4837) → {url}
POST /upload/request-photo      public — MEH-4399, 10/hour per IP, 150 a day site-wide (MEH-4900): a photo for a sample-page request (/recommend?mine=1), before the request is sent. Same size cap + magic bytes + EXIF/GPS strip as /upload/review-photo; no AI check (only the admin sees it); fresh UUID in mehamakor/requests → {url}. Not freed by the orphan sweep (its depth filter skips the folder) nor when the lead is deleted.
POST /upload/image               auth — magic-byte validation; stored in our R2 under photos/<owner_key>/, re-encoded
                                 without metadata (MEH-4225); in Cloudinary when R2 is not set or failed
                                 (no gallery cap here: the gallery cap is MAX_GALLERY_IMAGES = 20 on
                                 PUT /producers/me `images`, the same for owner and admin — MEH-4229);
                                 200 a day per account, admins exempt (MEH-4900)
                                 40/hour per IP (MEH-4229, was 20); an admin is exempt from that bucket and has her own,
                                 200/hour per admin user (MEH-3906: admin threads share one browser IP)
POST /upload/owner-photo         auth+producer — MEH-1335 owner photo; no freemium gate, square crop,
                                 in our R2 under people/owners/<owner_key of the business>/ (MEH-4839),
                                 no metadata, HEIC → 400; writes producers.owner_photo_url atomically
                                 and deletes the photo it replaces
POST /upload/owner-photo/{producer_id}  admin — MEH-3338: the same upload for the business in the PATH
                                 (admin builds the page on the owner's behalf). Shared helper
                                 `_store_owner_photo`: same size cap, magic-byte sniff, the business's folder.
                                 Owner → 403 (she has the route above); unknown business → 404. 30/hr.
                                 `ProducerAdminCreate` also accepts `owner_bio` (sanitized, ≤300).
POST /upload/person-photo/orders   auth — MEH-4839, 30/hour per IP: the buyer's photo on a custom order.
                                 Same size cap + magic bytes; no metadata, HEIC → 400; our R2 under
                                 people/orders/<owner_key>/ → {url}. The order takes only the buyer's own.
POST /upload/person-photo/consent  admin — MEH-4839, 30/hour per IP: the screenshot of an owner's
                                 written consent, the same way, under people/consent/ → {url}
POST /upload/product-image/{product_id}  admin — MEH-3456: the admin uploads or replaces the photo
                                 of ANY business's product (live page or ownerless draft). Same
                                 `read_validated_image` (5MB cap + magic-byte sniff) as every upload
                                 route, stored like /upload/image (uploader's own folder, MEH-3247);
                                 writes products.image_url, destroys the old image after commit.
                                 Non-admin (owner included) → 403; unknown product → 404. 60/hr.
                                 Logged in admin_audit_log (target product). Returns {url}.
                                 Any product, an import draft included. The URL sits in the admin's
                                 folder: the owner keeps it on that product (grandfathered) but cannot
                                 reuse it on another product or her gallery (403, MEH-3247).
```

> **Destroying an old photo (MEH-3247).** Every post-commit cleanup
> (`cloudinary_utils.destroy_image` / `destroy_removed_images`) first asks
> `services/image_refs.py` whether ANY row still stores that public_id, and
> skips the destroy when one does (another business's photo, or the same photo
> still in a gallery). A failed check skips too (fail closed). The column list
> (`SCALAR_URL_SOURCES` / `ARRAY_URL_SOURCES`) is the same one the orphan sweep
> `backend/scripts/cleanup_cloudinary_orphans.py` uses.
>
> **Production only (MEH-4878).** Staging and production share one Cloudinary
> cloud and one R2 bucket, and that check reads only its own database. Outside
> production `destroy_image` deletes nothing and the sweep refuses `--apply`.
> Photos removed on staging therefore stay stored, account deletion included.
> Uploads with a fixed name (`user_<id>`, `owner_<id>`, `<id>/story-card`)
> overwrite: never give a staging row the id of a production row.
>
> **Only your own photos (MEH-3247 part 2).** `POST /upload/image` stores into
> `photos/<owner_key>/` in our R2 (MEH-4225; `mehamakor/u/<owner_key>/` in Cloudinary before it and as a fallback) and `POST /upload/kashrut-cert` into
> `mehamakor/kashrut/u/<owner_key>/` (`owner_key` = HMAC of the user id, so the
> id is not in the URL). Every non-admin write that stores an image URL
> (gallery + owner photo on PUT /producers/me, products, events, experiences,
> recipes, rescue review photo, kashrut request; also
> home products, whose router is not mounted today) calls `services/image_ownership.assert_own_new_images`: a NEW
> URL that mentions Cloudinary (host percent-decoded and Unicode-folded first)
> must be the canonical upload shape (no query, transformation segment or `..`;
> the id must equal what `extract_public_id` parses), and if its public_id is in `mehamakor/` it must be in the
> caller's own folder or her fixed avatar / owner-photo id → else **403**
> "אפשר להוסיף רק תמונה שהעליתם בעצמכם. העלו את התמונה מחדש.". URLs already
> on the row are not re-checked (old rows still save; an old flat-folder photo
> moved into a different field is refused). `tests/test_meh3247_own_uploads_only.py`
> fails on a route whose body carries an image field without the check.
> Limits: no scrub on account deletion (a non-admin write can no longer create
> a hot-link, and prod had no businesses before this); a photo from ANOTHER
> Cloudinary account outside `mehamakor/` is still accepted, and removing it
> asks our cloud to destroy that public_id (harmless: our assets all live
> under `mehamakor/`); a photo of a person (`img.<domain>/people/…`, MEH-4837) follows
> the same rule; Google sign-in avatars (`people/avatars/<random>`) are
> not in the caller's own set, so they re-save in place but cannot move to
> another field; photos a former owner uploaded stay
> on a business that changed owner (invite flow), by design. Never add a blind
> delete-by-folder on account deletion — `destroy_image(db=)` already skips an
> asset another row uses.

### Health (`app/routers/health.py`)

Three surfaces, one owner. All public, all unrate-limited. Undocumented since
MEH-483 shipped them; added in MEH-1598 alongside the MEH-1596 version block.

```
GET/HEAD /health/liveness        public — {"status":"alive"}. Always 200 while the worker is up.
                                 No DB call, no app.state read.

GET/HEAD /health/readiness       public — 200 {"status":"ready","migrations":<rev|"unknown">,
                                 "db_init":<state>} only when SELECT 1 succeeds AND db_init
                                 settled. Otherwise 503 {"status":"not_ready","reason":...}:
                                   db_unreachable:<ExcName>  SELECT 1 raised
                                   db_init_failed            db_init_status == "failed"
                                   db_init_pending           db_init_status == "initializing"
                                 A 503 here means the boot-time DB init (create_all + seed)
                                 failed or has not finished — NOT that the service is down.
                                 The process is serving; it is not ready. Railway's deploy
                                 healthcheck polls this path (`healthcheck` in
                                 `.railway/railway.ts`), so read the `reason` before
                                 concluding anything.
                                 `migrations` is "unknown" when the alembic_version table is
                                 absent (e.g. a create_all-bootstrapped DB) — informational,
                                 never a readiness failure.

GET /health/places               public, 10/min — is the Google Places key answering? (MEH-2482)
                                 Makes ONE real places:autocomplete call with the server key.
                                   200 {"status":"disabled"}   GOOGLE_PLACES_API_KEY unset
                                   200 {"status":"ok"}         Google answered 2xx
                                   503 {"status":"error","http":<code|null>,"code":<Google
                                        status word, e.g. PERMISSION_DENIED | exception name>}
                                 Never the key, never Google's body. A 503 also lands in Sentry
                                 (fingerprint places-health/<code>) and in the uptime
                                 workflow (every 30 minutes; `disabled` fails there too).
                                 Cause/remedy: DEPLOYMENT.md § D-quater.

GET /health/ai                   public, 10/min — is the Anthropic client buildable and answering, a paid call included? (MEH-3724, MEH-4467)
                                 Builds it like the product (make_anthropic_client), then ONE
                                 token-free call (models.list).
                                   200 {"status":"disabled"}   ANTHROPIC_API_KEY unset
                                   200 {"status":"ok"}         client built, API answered
                                   503 {"status":"error","stage":"init"|"call","code":<exception name>}
                                 A 503 also lands in Sentry (fingerprint ai-health/<stage>/<code>).

GET /health/whatsapp             public, 10/min — does Meta still accept the WhatsApp token? (MEH-4132)
                                 ONE read of our phone-number object (Graph GET /{phone_number_id}
                                 ?fields=id). Sends no message. Cached 10 min per process.
                                   200 {"status":"ok"}
                                   200 {"status":"ok","code":"version_moved","asked","served"}  Meta
                                        retired our API version and answers with another; also in Sentry
                                   200 {"status":"disabled"}   not configured, outside production
                                   503 {"status":"error","http":<code|null>,"code":"missing_config"
                                        (production only)|"token_invalid" (Graph 190)|"graph_<n>"|
                                        <exception name>}
                                 Never the token. A 503 also lands in Sentry (fingerprint
                                 credential-health/whatsapp/<code>) and in the uptime workflow.

GET /health/email                public, 10/min — does Resend still accept the API key? (MEH-4132)
                                 ONE read (GET api.resend.com/domains). Sends no email. Cached
                                 10 min. A sending-only key's 401 `restricted_api_key` counts as ok
                                 (the key authenticated). Same body shape as /health/whatsapp;
                                 codes: missing_config (production only) | token_invalid (401/403) |
                                 http_<status> | <exception name>.

GET/HEAD /health                 public — backwards-compat alias, the path Railway currently
                                 polls (.railway/railway.ts). ALWAYS 200; it never reports failure
                                 via status code, only via the db_init field.
                                 {"status":"ok","db_init":<state>,"version":{...}}
                                 `version` carries EXACTLY FOUR fields (MEH-1596):
                                   git_sha       GIT_SHA or RAILWAY_GIT_COMMIT_SHA
                                   git_branch    GIT_BRANCH or RAILWAY_GIT_BRANCH
                                   alembic_head  revision cached ONCE at startup, not per request
                                   booted_at     UTC ISO-8601 process start
                                 Any of the four may be the string "unknown" — that is a known
                                 state, not a bug. alembic_head is "unknown" whenever the
                                 alembic_version table is absent or was unreadable at startup;
                                 git_sha/git_branch are "unknown" when the env vars are unset
                                 or empty. Nothing here raises: a health endpoint that 500s is
                                 worse than one that says it does not know.
```

### Smaller routes: session, verification, category requests, alerts, admin utilities (MEH-3602)

These 22 routes were served but not named in this reference; they sat in
`scripts/checks/api-docs-baseline.txt` from the day the guard was created
(14/11/2026). Each line below was written from the handler and its schema on
21/11/2026. The complete route list, with who may call each route, is generated
from the code in [ROUTE_ACCESS.md](./ROUTE_ACCESS.md).

```
POST   /auth/refresh             public (the HttpOnly `__Secure-Refresh` cookie is the credential), 30/min.
                                 No body. 200 → Token (new access token) and a rotated refresh cookie,
                                 sliding 14 days but never past 180 days from the sign-in (MEH-4865), plus a
                                 new fingerprint cookie. 401 cookie absent /
                                 undecodable / user not found / token_version changed / password changed
                                 since the token was issued; 403 blocked user. (MEH-326)

POST   /auth/logout              public, 30/min. No body. 204, clears the refresh cookie. No auth on
                                 purpose: a holder of an expired access token must still be able to
                                 log out. Also clears the fingerprint cookie. (MEH-326) Ends this one
                                 session on the server: every token of it gets 401 from then on, other
                                 devices stay signed in. 403 when another site started the request.
                                 (MEH-4467)

POST   /auth/logout-all-devices  any logged-in user, 5/hour. Optional body {keep_endpoint} (this browser's
                                 push address). Increments token_version, so every other session gets 401 on
                                 its next request, and deletes her business_push_subscriptions rows except
                                 keep_endpoint, so the other devices hear no new orders (MEH-4650). 422 on an
                                 unknown field. 200 → Token for this session.

POST   /auth/verify-email        public, 10/min. {token}. 403 when another site started the request
                                 (app/middleware.py). Consumes the one-time token. 404 "קישור האימות לא תקין"
                                 unknown token; 410 "קישור האימות פג תוקף" expired (MEH-320). On success
                                 the response of `verify_email_session`, which may also sign the user in
                                 (MEH-3087). GET ?token= does the same until 28/02/2027, for pages
                                 loaded before the POST existed; 403 when opened as a page.

POST   /auth/resend-verify       any logged-in user. 3/hour per IP, plus 3/hour and 10/day per account
                                 (MEH-2906, `services/resend_verify_cap.py`). No body.
                                 200 {"detail":"אימייל אימות נשלח"}, or {"detail":"האימייל כבר מאומת"}
                                 when there is nothing to send.

POST   /upload/avatar            any logged-in user, 10/hour. multipart `file`. Same size cap and
                                 magic-byte check as /upload/image; HEIC → 400 person_photo_format.
                                 400 px square with no metadata, in our R2 under people/avatars/ (MEH-4837);
                                 the photo it replaces is deleted.
                                 Saves `users.avatar_url` itself, so no PATCH /users/me is needed.
                                 200 {"url": ...}.

POST   /producers/me/bio/generate   business, 5/hour per IP and 20/day per business.
                                 Body {sells (1-200), area?, special?, instagram?}. 200 {"bio": "<Hebrew,
                                 up to 400 chars>"}; {"bio": ""} when the AI is unavailable (fail-open).
                                 The model also gets the business's name, city, categories, up to 10
                                 published product names, founding year and tagline; `instagram` is
                                 accepted and not sent. A sentence naming kashrut or organic is
                                 dropped from the answer. (MEH-1173, MEH-4229, MEH-4235)

GET    /producers/me/kashrut-requests   business, 30/min. 200 → KashrutRequestOut[], the caller's own
                                 kashrut and certificate badge requests, newest first; `expires_on` on an
                                 approved certificate. (MEH-1167, MEH-4159)

GET    /users/me/favorites/{producer_id}/alerts   any logged-in user. 200 → AlertPrefsOut {enabled,
                                 notify_new_product, notify_new_event, notify_delivery_area,
                                 notify_new_recipe, notify_new_group_buy, notify_new_rescue,
                                 whatsapp_opt_in, has_push}. No alert row → 200 with everything false.

PUT    /users/me/favorites/{producer_id}/alerts   any logged-in user, 60/min. Body AlertPrefsIn: the
                                 six notify_* flags (default true), whatsapp_opt_in (default false),
                                 push_subscription? (object). 200 → AlertPrefsOut.
                                 400 "יש לשמור את בית העסק במועדפים תחילה" when the business is not in the
                                 caller's favorites; 422 "יש להזין מספר טלפון כדי להפעיל עדכונים בוואטסאפ"
                                 when whatsapp_opt_in is true and the user has no phone.
                                 422 when push_subscription.endpoint is not a browser push service
                                 (services/push_endpoint.py: https, FCM / Mozilla / Apple / WNS host
                                 only; SSRF guard, MEH-4650 follow-up). Nothing in the request is saved.

POST   /category-requests        public (a token is optional), 5/hour. Body {requested_name (1-100,
                                 3+ letters), examples? (≤300)}. A `producer_id` in the body is ignored:
                                 the business is taken from the caller's token, or left empty (MEH-386).
                                 201 → CategoryRequestOut. Pings the admin. A token that is sent but
                                 invalid gets 401; it is not treated as anonymous.

GET    /admin/category-requests  admin, 120/min. 200 → requests grouped by name (case-insensitive),
                                 most-requested first: [{requested_name, count, examples[], requests[
                                 {id, producer_id, producer_name, status, admin_notes, created_at, reviewed_at}]}]. producer_name: the
                                 business's name, None when there is none (MEH-3816).

PATCH  /admin/category-requests/{request_id}   admin, 60/min. Body {status: pending|approved|rejected|
                                 merged, admin_notes?}. 200 → CategoryRequestOut; 404 "בקשה לא נמצאה".

GET    /admin/group-buys?status= admin. 200 → GroupBuyDetail[], every group buy of every business;
                                 `status` filters. Not paginated.

PATCH  /admin/outreach/{lead_id} admin. Body OutreachLeadUpdate (any of name, phone, instagram, website,
                                 city, category, notes, status). 200 → OutreachLeadOut; 404 "ליד לא נמצא";
                                 400 "סטטוס לא תקין".

DELETE /admin/outreach/{lead_id} admin. 204; 404 "ליד לא נמצא".

POST   /admin/outreach/{lead_id}/prefill-token   admin. Creates or rotates the lead's prefill token.
                                 The token lives 30 days. 200 → OutreachLeadOut including `prefill_token`
                                 and `prefill_token_expires_at`; 404 "ליד לא נמצא".

GET    /register/producer/prefill/{token}   public (the token is the credential), 30/hour. 200 →
                                 {name, phone?, instagram?, website?, city?, category?}; the lead's
                                 notes and status are never returned. 404 "אסימון לא נמצא" unknown token;
                                 404 "תוקף האסימון פג" expired. (MEH-1724) A signup that used the token
                                 burns it, so the lookup then answers the unknown-token 404 (MEH-4105).

POST   /register/producer/import/scan   public, 6/hour + 20/day per IP (MEH-297 + MEH-3457). Body
                                 {url (3–500), owner_confirmed}. Reads the business's own site with
                                 `scan_site` (no Instagram, Wolt or Facebook) and, for a Shopify or
                                 WooCommerce store, its public product list (`services/store_products.py`,
                                 text and price only, ≤ 100 rows). 200 → {ok, reason, url, name, phone,
                                 city, address, description, instagram, facebook, opening_hours[], products[],
                                 store, whatsapp_link} (rows in the MenuImport shape; `store` is the store
                                 builder, shopify / woocommerce / quickfood, or null; `whatsapp_link` is true when the
                                 page links to a WhatsApp chat — both read by the /join/check prefill,
                                 MEH-4407). Nothing is saved. Also called from /join/check. owner_confirmed false →
                                 422 `signup_import_not_confirmed`; the tick is logged (kind + link, no IP).

POST   /register/producer/import/read   public, 8/hour + 12/day per IP (MEH-4590: one Wolt store is up to 4 reads), and 40 reads a day for the whole
                                 site (`ai_budget` share "signup-menu") → 503 `signup_import_unavailable`
                                 when spent. Multipart `files` (the MenuImport rules: 1–5, magic bytes,
                                 size caps → 413/415) + `owner_confirmed` + optional `source` ("wolt" only,
                                 else 422: screenshots of the owner's own store in an ordering app, Wolt first, MEH-4590). Also called from /join/check. 200 → MenuReadOut {rows}.
                                 Nothing is saved, the files are not kept. The rows wait in the browser
                                 (`mehamakor.signup_import`) for the owner's review on the dashboard.

GET    /admin/producers/{producer_id}/google-place-candidates?q=   admin, 30/min. Up to 3 Google Place
                                 candidates, searched by the business's name + city, or by `q` (≤120)
                                 when the admin typed one (MEH-2602). 200 {"candidates": [...]}.
                                 204 when there is no server key,
                                 no result, or Google errors; 404 unknown business. Display only: the
                                 admin picks one in the business form, nothing is saved here.

POST   /admin/producers/{producer_id}/story-card   admin. Body {image_data: base64 JPEG data URI}.
                                 Uploads to Cloudinary and saves the URL on the business.
                                 200 {url, saved: true}. With no Cloudinary configured: {url: placeholder,
                                 saved: false} and nothing is saved. 400 "נתוני תמונה לא תקינים";
                                 404 "בית עסק לא נמצא"; 500 "העלאת התמונה נכשלה".

POST   /admin/seed-cities        admin. No body. Fetches Israeli localities from data.gov.il and
                                 inserts the ones `cities` does not have yet (an existing city is not
                                 changed). Safe to run again. 200 {"seeded": <rows inserted>}.
                                 502 "לא הצלחנו להביא את רשימת היישובים מ-data.gov.il", and 502 when the
                                 records arrive without a locality-name column.

POST   /admin/kashrut/expiry-reminders?dry_run=   admin, 10/hour. `dry_run` defaults to true: the rows
                                 are returned and nothing is sent. With dry_run=false sends the WhatsApp
                                 reminder to approved businesses with an active badge, a phone, and a
                                 certificate that expires between now and 30 days from now (one that
                                 already expired is not selected; test businesses never are).
                                 200 → {dry_run, window_days, total, sent_count, failed_count, rows[]}.
                                 (MEH-1673)

GET    /push-vapid-key           public. 200 {"public_key": "<VAPID key, or empty>"} for the browser's
                                 push subscription.

GET    /holiday-mode             public, 60/min. 200 {enabled, key}, read from the admin settings
                                 `holiday_override_enabled` / `holiday_override_key`; feeds the holiday
                                 banner. (MEH-247)
GET    /friday-mode              public, 60/min. 200 {override}, read from the admin setting
                                 `friday_mode_override`; the home page's server shell reads it, so the
                                 admin's switch reaches every visitor. (MEH-3455)
```

---

## Notifications

Every email, WhatsApp message and push a user receives — its trigger, channel,
recipient and the code that sends it — is in
[NOTIFICATIONS.md](./NOTIFICATIONS.md), generated from the code (MEH-3594).
This file used to carry a hand-written table here; it had drifted (it still
named Twilio) and was removed under MEH-3604 so the fact has one home.

**"הסר" stops every WhatsApp template (MEH-3640).** `whatsapp.send_template` / `send_template_result` skip a recipient whose latest `inbound_messages` row is an opt-out word (`user_phone_verify.is_opted_out`), outcome `opted_out`, never retried. Exempt: `OtpCodeV1` (a code the person asked for) and `send_text` (only ever an in-window reply). Any later inbound message clears it.

All Resend + Twilio sends are **best-effort** — missing env vars or send
errors are logged but never raise. A broken notification must never
break the underlying flow.

Email is sent via `app/services/email.py` → Resend HTTP API (HTTPS/443).
Railway blocks SMTP ports (25/465/587); `smtplib` was removed in full.

### IndexNow — search-engine pings (MEH-2852)

`app/services/indexnow.py` POSTs changed public URLs (he + `/en`, the shapes
`frontend/app/sitemap.js` emits) to `https://api.indexnow.org/indexnow`, as a
BackgroundTask after the commit. **Production only** (`RAILWAY_ENVIRONMENT ==
"production"`); anywhere else it logs and returns. Timeout 5 s, never raises
(log + Sentry breadcrumb), ≤ 10,000 URLs per call, deduped. Key: the
`INDEXNOW_KEY` constant, served at `frontend/public/<key>.txt` (public by
design). No env var, no retry, no Google.

| Endpoint | Pings when |
|---|---|
| `POST /admin/producers` | created approved (not `as_draft`) |
| `PUT /admin/producers/{id}` | business is approved — old + new URL on a slug change |
| `POST /admin/producers/{id}/approve` | always (the page appeared) |
| `POST /admin/producers/{id}/toggle-status` | always (hidden / back on the site) |
| `POST /admin/producers/{id}/reject` | the business was approved |
| `DELETE /admin/producers/{id}` | the business was approved |
| `PUT /producers/me` | the business is approved |
| `POST /events` · `PUT /events/{id}` · `DELETE /events/{id}` | the business is approved |
| `POST /admin/experiences/{id}/approve` | the host's business is approved |
| `POST /admin/experiences/{id}/reject` · `/request-changes` | the experience was approved |
| `POST /group-buys` · `PATCH /group-buys/{id}/status` · `PATCH /admin/group-buys/{id}/status` | the business is approved |
| `POST /admin/recipes/{id}/approve` | the business is approved and has a slug |
| `POST /admin/recipes/{id}/reject` · `/request-changes` | the recipe was published |

---

## Env vars

Every env var the code reads, backend and frontend, is in
[ENVIRONMENT.md](./ENVIRONMENT.md), generated from the code (MEH-3598). The
hand-written list that was here (it still gave a 4.6-era model default) was
removed under MEH-3604 so the fact has one home. Which value is set in which
environment: [DEPLOYMENT.md](./DEPLOYMENT.md) §1.


---

## Apple App Store compliance

- `POST /auth/me/delete` (MEH-3248; was `DELETE /auth/me`) — after the password / provider re-check, deletes the user row + cascaded rows (favorites,
  home_products, home_product_ratings, producer_reviews, experiences,
  group_buy_commits — MEH-2503).
  Events hosted by the user's producer are NOT
  cascaded — they belong to the producer record.
- `POST /auth/apple` — identity token verification + user create/link.
- `apple_id` column on `users` (unique when set).

> **MEH-4463 (2026-12-08) — customer questions:** no migration. `ProducerOwnerOut` (`GET` / `PUT /producers/me`) gains `customer_questions_missing: list[str]`, the ids from `backend/app/services/customer_questions.py` (`kosher`, `allergens`, `prices`, `delivery_fee`, `payment`, `ingredients`, `storage`, order since 15/12) that the page does not answer yet, most important first, filtered by the business's categories (no kosher/allergen/storage question for non-food, none for an organizer, no product question without products). Read from existing columns only: `kashrut_verified_at` and pending `kashrut_badge_requests`, product prices / variants, `delivery_fee` / `free_delivery_above` / `delivery_zones`, `payment_info`, product `allergens` / `no_allergens` / `ingredients` / `storage_info`. Empty on every other serializer path.

> **MEH-4463 (2026-12-08) — dismissed dashboard tips:** migration `9b2bfd743731` adds `producers.dismissed_hints text[] NOT NULL DEFAULT '{}'` with CHECK `producers_dismissed_hints_cap` (`cardinality <= 40`). Keys: `question:<id>` for every id above, plus `checklist:hours` and `checklist:owner_photo` (`backend/app/services/dismissed_hints.py` `ALLOWED_HINTS`; required checklist items are never allowed). MEH-4467 adds `attention:menu` and `attention:allergens:<N>`, MEH-4823 `attention:photos:<N>` (N 1–99999, one count kept at a time; the row returns when more products are unmarked, or have no photo than N), checked by `is_allowed_hint`, and `community:joined` (the updates-group row, "כבר הצטרפתי", 23/12), and `attention:check:<kind>:<8 hex>` ("אין כאן טעות" on a page contradiction; one key per kind is kept, and the row returns when the words or numbers change); orders, reviews and other attention rows are never keys. `PUT /producers/me/dismissed-hints` `{key, dismissed}` (owner, 60/hour, 422 for an unknown key) returns `{dismissed_hints, customer_questions_missing, customer_questions_asked}` (the last since 15/12). A dismissed question is left out of `customer_questions_missing` and the monthly email.
>
> **MEH-4463 upgrades (2026-12-15):** no migration. `ProducerOwnerOut` and the dismiss answer gain `customer_questions_asked: list[str]`: every question asked of a business like this one, answered or not, minus the dismissed ones, same order (`kosher`, `allergens`, `prices`, `delivery_fee`, `payment`, `ingredients`, `storage`; the two filter questions now come first). `producers.kashrut_none_declared_at` (MEH-4476) now answers `kosher`. `ProducerOwnerOut` exposes `dismissed_hints`.

> **MEH-2572 (2026-12-27):** no migration. `ProducerOwnerOut` gains `kashrut_text_hidden: bool`, derived: a sentence the owner typed (description, short line, owner story) is held back from customers because no current kashrut certificate stands behind it. New dismissed-hint keys `about:<code>` (payment, pickup, delivery_days, delivery_fee, lead_time, cutoff, order_days, year, experience, price, promo, link): an offer under "תיאור העסק" the owner hid; there is no `about:kashrut`.
>
> **MEH-2572 (2027-01-01):** no migration, no new field. While a business has no current kashrut certificate, every customer read of a product (`products[]` and `top_product_name` of a business, `/search`, `/search/products`, `/search/card-products`, the order menu, the chat, rescue bags, recipes in the AI app), the new-product alert, order refusals, and an order line wherever the buyer reads it (order page, messages, hand-over list) carry its `name` and `description` without the words that claim kashrut. The stored text, the saved order line, and the owner and admin reads are unchanged. Not covered: group buys, a bag's `typical_items`, `ingredients`, `storage_info`, names of sizes and add-ons.
> **MEH-4463 vegan question (2026-12-20):** no migration. New question id `vegan` ("יש משהו טבעוני או צמחוני?"), after `allergens`: asked of a business with products and a food category other than `meat` / `fish`; answered by `producers.vegan_scope` or `vegetarian_scope` = `some` / `all`, or by one product with `is_vegan` / `is_vegetarian`. `question:vegan` joins the allowed dismissed keys (read from `QUESTION_IDS`).
> **MEH-4476 (2026-12-08) — "בלי תעודת כשרות":** `PUT /producers/me/kashrut-none` `{declared: StrictBool}` → `{no_kashrut_certificate}` (owner only, 30/hour). Writes `producers.kashrut_none_declared_at` (first date kept), not while a certificate is current. Cleared by a certificate approval (`kashrut_grant.apply_badge`), a new kashrut request, an owner detach, and a draft merge onto a certified page. Never a tag on the page. Public outputs carry only the derived `no_kashrut_certificate`; MCP `search_businesses` takes `no_kashrut_certificate` and returns `kashrut_certificate` yes / no / unknown, and `kosher_certificates` now lists current certificates only.
>
> **MEH-4074 (2026-12-22) — two more customer questions:** no migration, no new field. `customer_questions_missing` / `customer_questions_asked` can now hold `delivery_day` (asked of a business that delivers and lists cities; answered when every city has `delivery_days` / `delivery_day` or `delivery_days_max`, or the business has `delivery_days_max`) and `pickup_day` (asked of a business with a `pickup` location, unless `by_arrangement`; answered when every pickup point has `pickup_days`, `opening_hours`, or days from the order hours, `order_places.point_days`). `question:delivery_day` and `question:pickup_day` can be dismissed like the others.

> **MEH-3506 (2026-12-23) — the business's own answers count:** no migration, no new field. `payment`, `ingredients` and `storage` leave `customer_questions_missing` when a question in `producer_faqs` asks that (`_WRITTEN` in `customer_questions.py`, matched on the question's words). The rest still need their field, which filters, the cart or the kashrut badge read.

> **MEH-4293 stage 0 (14/12/2026) — "משלוח לכל הארץ", a parcel by post or courier:** migration `e5c1a7f3b9d4`, expand-only. `producer_order_settings` gains `shipping_enabled` (bool, default false), `shipping_fee_agorot` (nullable, >= 0, 0 = free), `shipping_free_above_agorot` (nullable, > 0) and `shipping_transit_days` (nullable, 1..14); `products` gains `ships` (bool, default false); the `product_orders.fulfilment` CHECK gains `shipping` (windows stay pickup · delivery, `WINDOW_FULFILMENTS`). `PUT /producers/me/order-settings` takes the four as optional fields (omitted = keep; `shipping_enabled` without a fee → 422 "כדי לשלוח לכל הארץ צריך לכתוב כמה עולה המשלוח. משלוח חינם הוא 0."); `PUT /producers/me/products/{id}/ordering` and `PATCH /producers/me/products/ordering` take `ships` (forced false on a product with alcohol). `GET /producers/{id}/order-menu` carries `shipping` (`{fee_agorot, free_above_agorot, transit_days}`, or null when the business does not ship), each product's `ships`, and dispatch-day slots with `fulfilment=shipping`: Sunday to Thursday, 08:00–20:00 Israel, under the business's lead time, horizon, closed dates, vacation and Shabbat rules, no alcohol (`services/product_order_shipping.py`). The buyer picks a day, not an hour. `POST /product-orders` and `/product-orders/quote` with `fulfilment=shipping` need a city and address (422), refuse weekly repeat (422 "משלוח לכל הארץ אי אפשר להזמין כל שבוע"), refuse a product not marked `ships` or with alcohol (409 "יש בהזמנה מוצר שבית העסק לא שולח בדואר או בשליח…") and a business that does not ship (409; a create whose slot list has no shipping day answers the slot-gone 409 first); the fee is `shipping_fee_agorot`, 0 from `shipping_free_above_agorot`, stored in `delivery_fee_agorot`. A parcel is never `time_coordinated`, has no "לא הגיעו" (409 `order_no_show_shipping`), its answer-by is the end of the dispatch day, it does not share the per-hour pickup cap, skips "מוכנה" (confirmed → handed, as a delivery) and gets no "מחר" reminder; messages say "משלוח לכל הארץ" and "(יום יציאת החבילה)". No courier API: the business sends it her own way. Test: `tests/test_meh4293_shipping.py`. Since 25/12/2026 (MEH-4467) the owner sets it in the shop editor's delivery card, through the same `PUT /producers/me/order-settings`. While the page delivers nationwide and the two prices were equal, a new `delivery_fee` / `free_delivery_above` on the page also moves `shipping_fee_agorot` / `shipping_free_above_agorot` (`product_order_shipping.price_follows_page`, owner and admin writes); two prices that differed stay as saved. Saving the order week, or switching ordering on (owner or admin), rewrites the days of each delivery zone that has order hours of its own; nothing happens while ordering is off (`delivery_zones.follow_order_hours`). Test: `tests/test_delivery_one_place.py`.

> **MEH-4467 — which orders a helper gets (26/12/2026, Sapir):** revision `f2d6b9e4a1c7` on `e4c8a1f7b3d9`, expand-only: `orders_scope` (`all · point · deliveries`, NOT NULL default `all`, CHECK) on `producer_staff` and `producer_order_destinations`, and `producer_staff.pickup_location_id` (FK SET NULL, indexed). Existing rows keep every order. One rule, `services/order_scope.py` (`OrderScope.covers` in Python, `.narrow` in SQL), decides what order staff see and may act on (`order_access.py`), which new-order alerts reach them and the number on their app icon (`business_push.py`), what "מה להכין" counts, whose surprise bags and group buys they hand over, and which copies an address gets (`order_destination_outbox.py`). "deliveries" is every order that is not collected, nationwide parcels included. A staff member whose point was deleted keeps the membership and gets no orders until the owner chooses again; an address of a deleted point is removed with it, as before. The owner is never narrowed. Orders collected at the business's own address carry no point, so they reach only "all". An order staff add by hand must be one they would see on their own list, else 403 (MEH-4900).

> **MEH-4467 (2026-12-30) — a request for changes has an answer and reminders:** revision `b7d2f9a4c6e1` on `d8f1a4c6e2b9`, expand-only: `producers.changes_done_at` and `producers.changes_reminder_sent_at`, both nullable `timestamptz`, no backfill. `POST /producers/me/request-review` on a pending business with `requested_changes` writes the first; `services/changes_reminder.py` (daily, 10:00 UTC) mails the owner on day 3 and day 10 while it is older than `changes_requested_at` or NULL, and writes the second. The admin digest names such a business in a line of its own until she answers. A draft also gets a last reminder at day 30 (`services/pending_nudge.py`, no new column).

> **MEH-4467 — a note to the business in three sign-ups (30/12/2026, Sapir):** revision `b7d3f1a8c5e2` on `f2a9d4c7b3e8`, expand-only: `registrations.note` and `group_buy_commits.note`, varchar(300) **NULL**able, no backfill. An event or workshop note goes with its row (30 or 180 days). Signing up again fills a missing note only when the phone matches, and never changes one. A delivery-only group asks for none: its owner has no code list. A group buy's note is set to NULL 30 days after the pickup, or after the deadline with no pickup, and the same night when the group was cancelled (`retention_messages._clear_commit_notes`); the join stays. Readers: the business's sign-up list, its CSV and its sign-up email, and its pickup-code list. No AI app gets it, and a sign-up sent through an AI app carries none.
