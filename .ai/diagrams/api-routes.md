# מהמקור — API routes

> Mermaid maps of all FastAPI routes, grouped by feature area. **Source
> of truth is `backend/app/routers/*.py`** (registered in
> `backend/app/main.py::include_router` calls). If routes drift,
> update this diagram in the same PR (workflow rule 11).
> **This is a map, not the inventory.** The complete path list is
> `docs/DATA.md`, which `scripts/checks/api-docs-route-guard.sh` checks
> against `backend/openapi.json` (MEH-3192).
>
> Legend for auth columns:
>   - 🌐 = public (no token)
>   - 🔑 = any authenticated user (`get_current_user`)
>   - 👤 = producer role (`require_producer`). Includes `GET /producers/me/group-buys` (MEH-2437: the business's own group buys, every status, newest first; no business linked → 403; MEH-4461: the business's order staff read it too, through `require_hand_over_access`).
>   - ✅👤 = verified producer (`require_verified_producer` — producer role + verified email; unverified → 403 `יש לאמת את כתובת האימייל תחילה`, MEH-1164 F5). Applies to the **create** endpoints `POST /events`, `POST /experiences` (MEH-2246), `POST /producers/me/recipes`, `POST /group-buys`. Also `PATCH /group-buys/{id}/status` (MEH-2436: owner of that business only; an admin uses `PATCH /admin/group-buys/{id}/status`).
>   - Paid-tool gate (MEH-3180, switched off: `app.pricing.BILLING_PHASE = "launch"`): once billing is on, a business in `page_only` / `unpaid` gets 403 from `services/capabilities.py` when it opens a NEW paid booking on `POST /events`, `PUT /events/{id}`, `POST /experiences`, `PUT /experiences/{id}` (priced + `site_form` only), `POST /group-buys`, and `POST /rescue/offers` (route dependency `capabilities.bags_open`, after `require_rescue_enabled`). No new route.
>   - Rescue bags (MEH-4503): `bags_open` also refuses a market organizer (403) on `POST /rescue/offers`, saving a weekly routine and un-skipping a day, and the hourly job publishes nothing for her (`rescue_schedule.can_host`).
>   - 🌐 group buys (MEH-2484): `GET /group-buys`, `GET /group-buys/{id}` and `POST /group-buys/{id}/commit` serve only a group buy whose business passes `is_business()` (approved, `kind='producer'`); otherwise 404 `קבוצת הרכש לא נמצאה`. The API still answers the owner and admin `200`; the public page itself is server-rendered without auth, so it 404s for them too. Leaving (`DELETE …/commit`) is not gated. MEH-3691: `POST …/commit` and `POST …/waitlist` answer 403 to the group's own business account. MEH-3735: `POST …/commit` also answers 403 after two group-buy no-shows in 30 days; the owner's pickup list and marks live in `routers/group_buy_pickup.py` (`GET /producers/me/group-buys/{id}/pickups`, `POST /group-buys/{id}/commits/{commit_id}/handed|no-show`, admin `POST /admin/group-buys/users/{user_id}/clear-block`). MEH-4461: the business's order staff may read the pickup list and `GET /producers/me/group-buys`, and mark `handed`, never `no-show`.
>   - 🛡️ = admin role (`require_admin`)
>   - MEH-3137: `PUT /producers/me`, claim, owner-invite accept (and `POST /producers` until MEH-4139 deleted it) take `farmer_declaration_accepted`; moving into ירקות/פירות with no recorded grower line and no flag → 422 Hebrew. Details: `docs/DATA.md` → MEH-3137.
>   - MEH-3261: owner `PUT /producers/me` and `POST`/`PUT /producers/me/products[/{id}]` of an APPROVED business run changed text through the AI check (REJECTED → 422, nothing saved) and email the admin only when the AI FLAGGED the text (MEH-3995) — no route or response shape change.
>   - MEH-4242: the same AI check now covers every owner-written public text (locations, variants, product groups, menu import, «בדרך כלל» bag items, and the rest of `PUT /producers/me`); every non-admin text route is declared in `backend/app/content_checks.py` — no route or response shape change.
>   - MEH-3660: `GET`/`PUT /producers/me` carry `owner_email_verified` (businesses), and the business submit gate (`POST /producers/me/submit-for-review`, `POST /producers/me/request-review`) adds `email_verified` to the 422 `missing` list when the owner has not confirmed her email. Details: `docs/DATA.md` → MEH-3660.
>   - MEH-2852: the write routes that make a public page appear, change or disappear (business approve / edit / hide / reject / delete, owner `PUT /producers/me`, events, group buys, admin experience + recipe moderation) queue an IndexNow ping after the commit — production only, no response change. Full list: `docs/DATA.md` → "IndexNow".
>   - MEH-4077: `POST /producers` (deleted, MEH-4139) and owner `PUT /producers/me` (contact fields only) email the admin when the business now looks like another one, same check as signup — no route or response change. Details: `docs/DATA.md` → MEH-4077.
>   - MEH-2716: `GET /producers`, `/producers/{id}`, `/producers/by-slug/{slug}` and `GET /users/me/favorites` carry computed `rescued_recently` («מצילים מזון» badge: a surprise bag handed or given away free in the last 30 days; always false while the rescue pilot is off).
>   - MEH-4239: `GET /producers?facets=true` adds the `X-Facet-Counts` header (totals per filter option); the body does not change. Details: `docs/DATA.md` → MEH-4239.
>   - MEH-3824: `GET /producers` takes `rescue_today` / `group_buy` / `event` / `experience` (OR between them) and returns `has_open_group_buy` / `has_upcoming_event` / `has_listed_experience`, each read from the query that kind's public list runs (`services/offer_supply.py`). Feeds the map's offer switches in «סינון».
>   - MEH-4366: `GET /producers`, `GET /search` (producer group) and the MCP `search_businesses` tool all search through `services/search_service.py` (`search()` + `SearchFilters`, `text_condition()`). No route or response change; it is the seam a future search engine replaces.
>   - MEH-4372: `GET /producers` takes `kosher_level=mehadrin` and `kashrut_dairy=dairy|meat|parve` (verified kashrut only); every producer output carries `kashrut_dairy`. MEH-4379: the owner `PUT /producers/me` writes it; public outputs show it only beside verified, unexpired kashrut.
>   - MEH-4368: `GET /producers` takes repeatable `cuisine=<code>` («סגנון מטבח», OR within the axis); every producer output carries `cuisine_styles`. Chunk B: the owner `PUT /producers/me` takes `cuisine_styles` (0–3 codes, repeats counted once, else 422).
>   - MEH-4467: `GET /producers` takes repeatable `supervisor=<code>` («מי משגיח»); every public producer output carries `kashrut_supervision`; the owner's `POST /producers/me/kashrut-request` and the admin's `POST /admin/producers/{id}/kashrut` take `supervisor_name`.
>   - MEH-1665: `GET /search` corrects a misspelt word to a catalog word when nothing matched (`services/spelling.py`, pg_trgm), answered with `corrected_query`; no new field.
>   - 14/12/2026: `GET /search/products` (public, 60/min) — up to 8 product cards for the results page, 2 per business, `can_add` when one tap can add the product to its business's saved cart (`services/product_search.py`). 30/12: `sort=price_asc|price_desc` and `price_up_to`, over every match before the cap.
>   - MEH-3080: `GET /search?offers=true` also returns `offers` — upcoming events, listed experiences, open group buys and surprise bags whose title, business, town or category match, each read from its own public list's query (`services/offer_search.py`). No new route.

## 1. Registered routers at a glance

```mermaid
graph LR
    App[FastAPI app] --> Auth[auth.router<br/>/auth/*]
    App --> Producers[producers.router<br/>/producers/*]
    App --> ProducerMe[producer_me.router + producer_me_analytics.router · producer_me_review.router · producer_me_locations.router<br/>/producers/me/* (one prefix, four files by area, MEH-3266)]
    App --> MenuImport[menu_import.router<br/>/producers/me/menu-import/read POST · /publish POST<br/>MEH-3430 read a menu with Claude, nothing saved; publish the reviewed rows; MEH-4590 source=wolt / whatsapp screenshots, existing products matched, delivery rows apart]
    App --> SignupImport[signup_import.router<br/>/register/producer/import/scan POST · /read POST<br/>MEH-297 read the owner's site or menu before signup, nothing saved; MEH-4590 source=wolt screenshots]
    App --> OwnerGoogleProfile[producer_google_profile.router<br/>/producers/me/google-profile (GET status · PUT link/unlink, name-or-phone match, 409)<br/>/candidates · /check — live Places, nothing stored, 10/hour (MEH-3641)]
    App --> ProductOrganize[product_organize.router<br/>/producers/me/product-groups<br/>/producers/me/product-groups/assign (MEH-3477) · /suggest (MEH-3478, AI; 10/day per business, MEH-3497)<br/>/producers/me/product-order<br/>/producers/me/products/:id/group]
    App --> Testimonials[testimonials.router<br/>/producers/me/testimonials (GET, POST upload, DELETE /:id) + admin_router /admin/testimonials (queue) + /admin/producers/:producer_id/testimonials/:id (approve/reject) — MEH-4271]
    App --> ProductDescribe[product_describe.router<br/>/producers/me/product-description/suggest POST · /admin/producers/:id/product-description/suggest POST<br/>MEH-3479 Claude suggests a product description, nothing saved]
    App --> PageFill[page_fill.router<br/>/producers/me/page-fill/read POST · /admin/producers/:id/page-fill/read POST<br/>MEH-3483 Claude drafts the page fields from the owner's text, nothing saved]
    App --> FormFill[form_fill.router<br/>/producers/me/ai-fill/:form POST<br/>MEH-3740 Claude drafts a dashboard form from the owner's text, one field map per form, nothing saved; MEH-4057 form=delivery checks cities against the cities table; 04/12 /admin/producers/:id/ai-fill/:form POST, event + experience only, for the admin's on-behalf forms; /producers/me/ai-fill-image + /admin/producers/:id/ai-fill-image POST, a post's photo to its text; MEH-4124 /pricing/ai-fill POST, public, the pricing calculator from free text, then questions and fixes on it; /pricing/ai-fill-image POST, public, a photo of the message to its text]
    App --> ReviewReplySuggest[review_reply_suggest.router<br/>/reviews/:id/reply/suggest POST<br/>MEH-3480 Claude drafts the owner's reply to a review, nothing saved]
    App --> Billing[billing.router<br/>/producers/me/billing/summary · /admin/billing/overview · /admin/billing/notices · /admin/billing/signals<br/>MEH-3181 read-only monthly count of bookings — nothing is charged]
    App --> BillingStatements[billing_statements.router<br/>/producers/me/billing/statements · /producers/me/billing/receipts · /admin/billing/statements · /admin/billing/reports/:id/answer<br/>MEH-3180 monthly summaries, reports and answers — nothing is charged]
    App --> BillingPayments[billing_payments.router<br/>/admin/billing/accounts · /admin/billing/accounts/:ref/payments · /admin/billing/payments/:id/reverse<br/>MEH-3180 what a business owes and paid, written by hand — switched off]
    App --> ProducerClaim[producer_claim.router<br/>/admin/producers/:id/claim-link · /producer-claim/preview · /producer-claim/new-link-request (MEH-3122: lapsed link, tells the admin only) · /producer-claim/phone-code (MEH-4370: WhatsApp code to the draft's phone, a /v/ code claims only with it, or by an account that proved the number) · /producer-claim<br/>MEH-2322 owner-claim link: 14-day scope=producer_claim (MEH-3896: short /c/&lt;code&gt;, a share_links row; old HS256 links still read), draft + ownerless only (MEH-3945: or approved via publish-with-consent, stays approved),<br/>claim stamps her declaration + terms, a draft stays draft; MEH-3410 alerts the admin]
    App --> DraftPreview[producer_draft_preview.router<br/>/admin/producers/:id/preview-link · /producer-preview/:token (+ /events, MEH-4181) · /admin/producers/:id/publish-with-consent<br/>MEH-3377: read-only 14-day scope=producer_draft_preview (MEH-4370: a short /v/ code also claims an ownerless draft via /producer-claim) (MEH-3896: short /v/&lt;code&gt;; MEH-4072: old HS256 links no longer read) for an ownerless draft;<br/>publish-with-consent = draft → approved with a recorded consent note, approval gates kept]
    App --> OwnerInvite[producer_owner_invite.router · .public_router<br/>/admin/producers/:id/owner-invite[/resend] · /auth/owner-invite/:token · …/email-code · …/accept<br/>MEH-2974 owner invite: APPROVED or INACTIVE + ownerless, sha256 of a token_urlsafe on the producer row,<br/>7 days, single-use, revoked by resend / cancel / suspension. NO users row until acceptance;<br/>v3 the address is optional on the invite and proved by a 6-digit code sha256 on the row 10 min 5 attempts;<br/>acceptance creates the user, stamps her declaration + terms, PUBLISHES a hidden page (MEH-3268: unless it lost its photo / required licence — then held hidden, owner still linked), and logs her in;<br/>MEH-3256 …/email-code-existing · …/accept-existing (producer_owner_invite_existing.router): a SIGNED-IN<br/>verified account accepts instead — code to her own address (MEH-3675: or a Google sign-in ≤ 5 min old of the same linked Google identity), no admin, one business per account, token_version bumped]
    App --> ProducerStaff[producer_staff.owner_router · .invite_router · .member_router<br/>GET·POST /producers/me/staff · PATCH (which orders, MEH-4467)·DELETE /producers/me/staff/:id · POST /staff-invites/preview · POST /staff-invites/accept · DELETE /users/me/staff-membership<br/>MEH-3526 orders-only staff: owner invites up to 5 by email (same answer with or without an account), sha256 of a token_urlsafe, 7 days, single-use conditional UPDATE;<br/>preview (no sign-in, MEH-4137) answers the business and the masked invited address; accept needs the invited address verified on a plain consumer account; staff reach only the routes of product_order_business.py via require_order_access]
    App --> Rescue[rescue.router · rescue.admin_router<br/>/rescue/* · /admin/rescue/*<br/>MEH-2646 rescue-bags pilot — EVERY route 404s while RESCUE_BAGS_ENABLED is off (its default).<br/>No payment anywhere: the buyer pays at the counter]
    App --> ProductOrders[product_orders.me_router · .admin_router<br/>/producers/me/order-settings GET·PUT · /admin/producers/:id/order-settings/alcohol · GET /admin/producers/:id/order-settings (MEH-3524, the edit page's alcohol switch)<br/>MEH-3218 on-site ordering, stage 1 — settings only, no order route yet.<br/>admin_order_on_behalf.router: GET·PUT /admin/producers/:id/orders-on-behalf (MEH-4022, admin switches orders on with the owner's consent)<br/>EVERY route 404s while PRODUCT_ORDERS_ENABLED is off (its default)]
    App --> ProductVariants[product_variants.router<br/>PUT /products/:id/variants 👤 owner or admin, 60/hour<br/>MEH-3617 sizes or flavours, whole list, max 10 (409). Not behind the ordering flag]
    App --> ProductOptions[product_options.router<br/>/producers/me/option-groups 👤 owner: list, create, edit, delete, stock, link dishes<br/>PUT /products/:id/option-groups 👤 owner or admin<br/>MEH-4572 a business's add-on groups, shared by its dishes]
    App --> ProductOrderOffer[product_order_offer.me_router · .public_router<br/>/producers/me/order-windows GET·PUT (MEH-3970: delivery_priced; no delivery slot on the menu when no city can be priced; MEH-4187: pickup_points, and a placeless pickup window applies to every point without its own; MEH-4233: delivery_zones, so the card writes zone windows) · /producers/me/products/ordering GET·PATCH (MEH-4344: many products at once, 60/hour) · /producers/me/products/:id/ordering PUT · /producers/:id/order-menu GET (MEH-4180: each slot carries location_id / zone_name, plus pickup_points) · /producers/me/order-menu/preview GET (MEH-3746, the owner's own menu before ordering is on) · /producers/me/orders/prep GET (daily stock 27/11: «מה להכין» for a week, owner or orders staff; daily_limit / variant_limits on the ordering PUT, stock rows on the menu; MEH-3932 lead_days on the ordering PUT and each menu product)<br/>MEH-3262 stage 2a — what a business offers: weekly windows, product ordering fields, the public menu with slots.<br/>Same flag, same 404 while off]
    App --> ProductOrderBuyer[product_order_buyer.router<br/>/product-orders/phone-code · /product-orders/phone-known (MEH-3684, reads the guest device cookie) · /product-orders/quote (MEH-3216 5c, writes nothing) · /product-orders POST · /product-orders/custom POST (MEH-4390, a custom request: no lines, priced by a proposal the buyer accepts) · /product-orders/status · …/status/cancel · …/status/accept-change · …/status/change-options · …/status/ask-change (MEH-4467, another time or address after the confirmation) · …/status/report (MEH-3180, what the buyer says happened; 404 while BUYER_REPORTS_OPEN is off) · …/status/thank (MEH-4867, a private thank-you, handed orders only) · …/status/repeat/stop (MEH-3933) · /users/me/product-orders<br/>MEH-3263 the buyer: phone proved by a WhatsApp code (MEH-3680: no code for a logged-in buyer's own verified phone); MEH-3691: 403 when the logged-in buyer's producer_id is the order's business, before the code, server-side prices, token in the POST body, no-store. MEH-4070: her orders include guest orders on her verified phone (services/product_order_buyer_scope.py). MEH-4122: her own account's orders stay listed and readable by id past the 30-day window; a token or a phone-matched guest order keeps it. 404 while the flag is off]
    App --> ProductOrderBusiness[product_order_business.router<br/>/producers/me/product-orders GET (MEH-4233: repeatable status, newest) · /board GET (MEH-4518, the whole tab in one read) · /bulk POST (MEH-4296, confirm or ready for up to 50 orders, each through its own move, the rest counted as skipped) · /sold-out POST (MEH-4296, a product off every open order of a day) · /seen POST (MEH-4858, up to 50 pending orders that were on the board; stamps seen_at once, the buyer sees only that it was seen) · …/:id/confirm · decline · propose-change · ready · handed · no-show · undo-no-show (MEH-4770) · cancel · repeat/stop (MEH-3933) · …/:id/history GET (MEH-4033, read-only, first names of the business's own people only) · /customer-messages GET (MEH-4034, owner only, the buyer messages rendered for a sample order) · paid (MEH-3962; ?payment=unpaid; ?from=&to= Israel days, at most 42, the «לפי תאריך» view) · ?q= name or phone search, all statuses, newest first (MEH-4518)<br/>MEH-3263 the business acts on its own orders only; every move through product_order_state. 404 while the flag is off]
    App --> ProductRestock[product_restock.router<br/>/producers/:id/restock-requests/mine GET · /products/:id/restock-request PUT · DELETE<br/>MEH-4000 follow-up «לעדכן אותי»: signed-in buyer, one email when a product marked out is back; 404 while the flag is off]
    App --> SlotAlerts[product_order_slot_alerts.router<br/>/producers/:id/slot-alerts/mine GET · /producers/:id/slot-alert PUT · DELETE<br/>MEH-3216 follow-up «לעדכן אותי במייל אם יתפנה»: one email when a full order time has room again; 404 while the flag is off]
    App --> ProductOrderOwnerAdd[product_order_owner_add.router<br/>/producers/me/product-orders/manual POST · …/manual/quote POST<br/>MEH-4200 the business adds an order it took by phone, WhatsApp or at the stall: owner or staff (require_order_access), its own business only (else 404), no phone code, born confirmed, source=owner, the site sends the buyer nothing. MEH-4518 free_items: lines not on the menu (name, qty, the owner's price), items may be empty. 404 while the flag is off]
    App --> ProductOrderEdit[product_order_edit.router<br/>/producers/me/product-orders/:id/lines PUT 👤 owner or active order staff, 120/hour<br/>MEH-3962 the business changes an open order's lines]
    App --> ProductOrderPractice[product_order_practice.router<br/>/producers/me/product-orders/practice POST 120/hour · …/practice/quote POST 120/min 👤<br/>MEH-4882 «הזמנת ניסיון»: the owner's own business only (else 404). The real create and business moves inside a transaction that is always rolled back: nothing is stored or sent. Works before ordering is on. 404 while the flag is off]
    App --> ProductOrderEdit[product_order_edit.router<br/>/producers/me/product-orders/:id/lines PUT 👤 owner or active order staff, 120/hour<br/>MEH-3962 the business changes an open order's lines · /:id/change-request/answer POST (MEH-4467, yes or no to a buyer who asked to move the order) · /:id/late POST, same access, 120/hour, MEH-4035 a later hour the same day]
    App --> ProductOrderMonthReport[product_order_month_report.router<br/>/producers/me/product-orders/month GET 👤 owner only, 30/min<br/>MEH-3962 «סיכום החודש»: the month's orders, received, cost, left, and its payments for the accountant. 404 while the flag is off<br/>/export GET 👤 owner only, 10/min: every order of a month or a year, and its payments, for two CSV files]
    App --> ProductOrderFeed[product_order_feed.router<br/>/producers/me/orders-calendar GET·POST·DELETE 👤 owner only, POST/DELETE 10/hour · /calendar/orders/:token.ics GET 🌐 token, 60/min<br/>MEH-3962 the owner's private calendar link: her confirmed orders in Google / iPhone calendar (time, first name, items). Only the token's hash is stored. 404 while the flag is off]
    App --> OrderHandover[order_handover.router<br/>/producers/me/orders/handover-link GET·POST·DELETE 👤 owner only, POST/DELETE 120/hour · /product-orders/handover-list POST 🌐 token in the body, 60/min<br/>MEH-4232 a link to one list (one day, one pickup place or delivery zone) for a pickup host or a driver; the host gets first name, code, items, sum; the driver name, phone, address, items, sum. 404 while the flag is off]
    App --> BusinessPush[business_push.router<br/>/producers/me/push-subscription GET·POST·DELETE 👤 owner or active order staff, POST/DELETE 30/hour · /test POST 5/hour<br/>MEH-4650 new-order Web Push: one row per browser, max 20 per business. The outbox pushes on the first attempt of the new_order email row; 404/410 deletes the row. MEH-4882 /test: one trial push to the calling browser. 404 while the flag is off]
    App --> ProductOrderNotes[product_order_notes.router<br/>/producers/me/product-orders/:id/owner-note PUT · /producers/me/product-orders/customers/note PUT<br/>MEH-4038 the business's private notes: owner or staff on an order, owner only on a customer; never in a buyer view. 404 while the flag is off]
    App --> ProductOrderPayments[product_order_payments.router<br/>/producers/me/product-orders/:id/payments POST · /producers/me/product-orders/:id/payments/:payment_id DELETE<br/>MEH-3962 the business's payment log (deposit, balance), owner or staff, 240/hour; paid in full sets paid_at. 404 while the flag is off]
    App --> NameRequests[producer_name_requests.router<br/>/producers/me/name-change-requests (live at once when the AI approves)<br/>/admin/name-change-requests]
    App --> Favorites[favorites.router<br/>/users/me/favorites/*]
    App --> FavoritesShare[favorites_share.router<br/>/users/me/favorites-share, /shared-favorites/token, MEH-4783]
    App --> Saved[saved_items.router<br/>/users/me/saved/* MEH-2557]
    App --> Events[events.router<br/>/events/* (POST with repeat_weekly_until makes one row per week, MEH-4082)]
    App --> Experiences[experiences.router<br/>/experiences/*<br/>MEH-2476: host carries her public business<br/>MEH-4019: by_arrangement + interested sign-ups]
    App --> Reviews[reviews.router<br/>/producers/:id/reviews/*]
    App --> Reports[reports.router<br/>/reports/*]
    App --> Upload[upload.router<br/>/upload/*]
    App --> Marketing[marketing.router<br/>/stats, /newsletter, /contact, /cities]
    App --> BizSuggest[business_suggestions.router<br/>POST /business-suggestions]
    App --> Chat[chat.router<br/>/chat/*]
    App --> Mcp[mcp.router<br/>POST /mcp — public read-only MCP server for AI assistants, MEH-2109<br/>8 tools over the catalog and public-list readers · 60/min per IP]
    App --> PublicOpenApi[public_openapi.router<br/>GET /openapi-public.json — OpenAPI of the public catalog reads only, served at /openapi.json; declares the OAuth scheme + 4 scopes of the owner/customer MCP servers, MEH-2109]
    App --> McpOwner[mcp_owner.router<br/>POST /mcp/owner — the owner MCP server, OAuth bearer token<br/>tools act on the connected owner's business only · 120/min per connection]
    Mcp -.->|Origin · protocol version · body| McpTransport[services/mcp_transport<br/>shared by both MCP routes, MEH-2109]
    McpOwner -.-> McpTransport
    McpTransport -.->|then| McpSdk[services/mcp_sdk<br/>official MCP SDK 2.x, stateless, one manager per request]
    App --> McpCustomer[mcp_customer.router<br/>POST /mcp/customer — the customer MCP server, OAuth bearer token of a customer grant<br/>off unless MCP_CUSTOMER_ENABLED · 120/min per connection, MEH-2109]
    McpCustomer -.-> McpTransport
    App --> McpAdmin[mcp_admin.router<br/>POST /mcp/admin — the admin MCP server, OAuth bearer token of an admin grant (role + passkey)<br/>read-only tools · off unless MCP_ADMIN_ENABLED · 120/min per conn]
    McpAdmin -.-> McpTransport
    App --> OAuth[oauth.router<br/>/.well-known/oauth-* · /oauth/register · /oauth/authorize/check·approve·deny · /oauth/token · /oauth/revoke · /oauth/connections (list, disconnect)<br/>OAuth 2.1 for the owner MCP, table oauth_grants]
    App --> Admin[admin_decisions.router then admin.router<br/>/admin/producers/* (decisions first: its static /pending and /rejection-presets must match before /:producer_id, MEH-3267)]
    App --> AdminLocations[admin_producer_locations.router<br/>/admin/producers/:producer_id/locations (MEH-3333, invariants imported from producer_me_locations)]
    App --> AdminBusinessContent[admin_business_content.router<br/>/admin/producers/:producer_id/events + /experiences (GET lists both, MEH-3876), /admin/events/:id, /admin/experiences/:id (MEH-3873, owner_consent on every save — except an event on an ownerless draft, MEH-4181; writes through events/experiences shared writers)]
    App --> AdminTestBusiness[admin_test_business.router<br/>/admin/test-businesses (MEH-2952 chunk 4: «עסק בדיקה — מוסתר מהאתר», writes producers.is_test)]
    App --> AdminOrganize[admin_product_organize.router<br/>/admin/producers/:producer_id/product-groups (+ /assign, /suggest) + product-order + products/:id/group (MEH-3472, same service as the owner) + products/:id/price (MEH-3942) + products/:id/hidden (MEH-3926)]
    App --> AdminImport[admin_product_import.router<br/>/admin/producers/:producer_id/product-import + product-drafts (MEH-2312, drafts → approve) + catalog-platform (MEH-4415, read-only)]
    App --> AdminExtra[admin_extra.router<br/>/admin/users, /analytics, /dashboard, etc.]
    App --> AdminExperiences[admin_experiences.router<br/>/admin/experiences/*]
    App --> Registrations[registrations.router<br/>MEH-2763: POST /events/id/registrations + /experiences/id/registrations public,<br/>GET same paths owner/admin, /registrations/token cancel,<br/>MEH-3315: PATCH /registrations/id/attendance owner/admin,<br/>MEH-3441: a recurring workshop with dates books one date (places, waitlist, repeat check per date)]
    App --> Health[health.router<br/>/health, /health/liveness, /health/readiness, /health/places,<br/>/health/ai, /health/whatsapp, /health/email]
```

<!-- MEH-587: recipes.router removed (chunk 0/4) ahead of producer-recipes feature. -->


## 2. Public discovery (what the homepage/map/producer pages hit)

```mermaid
graph TD
    Home[Homepage + Map + Category pills] --> GProducers[GET /producers<br/>🌐 query: lat/lng/radius_km + require_physical<br/>category, delivery_city, q, verified<br/>sort=daily default (new order each Israel day) | newest | rating MEH-1483 | distance MEH-1829<br/>(distance: lat+lng w/o radius_km, NULLs last, never hides)]
    GProducers --> LProducers[Haversine distance,<br/>status=approved only]

    Home --> GCategories[GET /categories<br/>🌐 list all]
    Home --> GStats[GET /stats<br/>🌐 producers_count, categories_count]
    Home --> GCities[GET /cities<br/>🌐 deduped sorted list]
    GCities -.same fold.-> PCitiesMatch[POST /cities/match<br/>🌐 MEH-3867 pasted list → matched / unmatched<br/>read-only, 30/min, ≤300 names]
    GCities -.same towns.-> GCityCenter[GET /cities/center<br/>🌐 MEH-2944 a town's centre or null, 60/min<br/>opens the owner's «drag the pin» map]
    Home --> GPartnerStores[GET /partner-stores<br/>🌐 MEH-4272 known store names for the<br/>«שמות החנויות» chips, seed + live, 60/min]
    Home --> GSeasonRecipes[GET /recipes/in-season<br/>🌐 MEH-4447 «מתכונים מהעונה»: published + approved recipes<br/>of live businesses with in_season_until ≥ Israel today, newest 6, 120/min]
    Home --> GProducerRandom[GET /producers/random<br/>🌐 MEH-1288: random approved producer<br/>ORDER BY random LIMIT 1, 404 if empty<br/>homepage הפתיעו אותי button]

    ProducerClick[Click producer card] --> GProducer[GET /producers/{id}<br/>🌐 + ?from=search/map/home<br/>logs producer_page_views best-effort]
    GProducer --> GGoogleRating[GET /producers/{id}/google-rating<br/>🌐 MEH-1490 live Places proxy, 60/min<br/>204 fail-quiet; never persists rating ToS §3.2.3b<br/>daily cap 25 Google calls per Israel day MEH-4061<br/>404 for an organizer MEH-2465]
    GGoogleRating -.needs.-> PGooglePlaceId[PUT /admin/producers/{id}/google-place-id<br/>🔒 admin · MEH-2582 one-field write from the approval row<br/>skips licence/delivery gates on purpose, 30/min]
    HolidayPage[Holiday page] --> GHolidayBy[GET /producers/holiday-order-by<br/>🌐 when each card's business stops taking orders for the holiday · MEH-4870]
    ProducerClick --> GSlug[GET /producers/by-slug/{slug}<br/>🌐 same but by slug<br/>410 if the business was deleted · MEH-2534<br/>404 + slug_moved for a renamed business → middleware 301 · MEH-3336<br/>live test business → 200 + noindex · MEH-2952]
    GSlug --> GRecipe[GET /producers/{slug}/recipes/{recipe_id}<br/>🌐 published + approved only, 120/min<br/>404 + slug_moved for a renamed business, only when the recipe is live at the new slug → middleware 301 · MEH-3342]
    GProducer --> WhatsApp[POST /producers/{id}/whatsapp-click<br/>🌐 rate-limited 10/min<br/>logs producer_whatsapp_clicks<br/>MEH-1677: OPTIONAL body {city} — sent only by the coverage CTA;<br/>must stay optional, sendBeacon cannot set application/json]
    GProducer --> Waitlist[POST /producers/{id}/delivery-waitlist<br/>🌐 rate-limited 10/min · MEH-2618<br/>{email, city, wants_to_host?} → delivery_waitlist row<br/>MEH-2673: wants_to_host → confirmation email; after POST /delivery-waitlist/host-confirm the owner sees the email in /producers/me/analytics pickup_hosts<br/>201 added · 200 exists · 404 non-live<br/>JWT optional: sets user_id, fills empty users.city]
    Waitlist -.->|PUT /producers/me adds the city → BackgroundTask<br/>notify_cities: one email per entry, notified_at stamped| WaitlistMail[Resend email<br/>«{business} מגיעים עכשיו גם ל{city}»<br/>fail-open per recipient]
    WaitlistMail -.->|link in the email| WaitlistUnsub[POST /delivery-waitlist/unsubscribe<br/>🌐 signed token → deletes the entry<br/>idempotent 200 · 400 bad token]

    GProducer --> GReviews[GET /producers/{id}/reviews<br/>🌐 paginated · JWT optional · MEH-3221<br/>no user_id · server-shortened user_name · is_mine<br/>MEH-4127 ordered_here = handed order from this business]
    GProducer --> Reports_post[POST /producers/{id}/report<br/>🌐 rate-limited, robot check for guests (MEH-1266)<br/>MEH-3223: emails admin_email (open count)]
    GProducer --> ReportInfo[POST /reports/producer-info<br/>🌐 rate-limited 5/day<br/>MEH-1443 email + a row without the reply address (MEH-4467)<br/>404 for an organizer MEH-2465]
    GProducer --> ReportReview[POST /reports/review<br/>🌐 rate-limited 5/day<br/>MEH-3260 email + a row without the review text (MEH-4467), repeat collapsed]
    GProducer --> ReportItem[POST /reports/{kind}/{item_id}<br/>🔑 5/hour · recipe, experience, event, group_buy<br/>MEH-4182: public items only (404) · one per visitor (409)<br/>flag by distinct reporters · emails admin_email]
```

## 3. Auth + account self-service

<!-- Rate limit: per-IP 10/hour (MEH-417, April 2026) + per-email 5/15min (MEH-624, May 2026) -->

```mermaid
graph TD
    SignUp[/register page] --> RegConsumer[POST /auth/register<br/>🌐 rate-limited 10/hour<br/>📧 per-email 5/15 min (MEH-624)<br/>MEH-328: returns RegisterAck no token<br/>MEH-3975: optional claim_code rides on the verify link]
    SignUp --> RegProducer[POST /auth/register/producer<br/>🌐 multi-step form<br/>🌐 rate-limited 10/hour (MEH-1635)<br/>routers/auth_register_producer.py (MEH-3293)<br/>📧 per-email 5/15 min (MEH-624)<br/>MEH-328: non-upgrade RegisterAck, upgrade Token<br/>creates Producer+User on new-email branch only]
    SignUp --> IdentityCheck[POST /producer-identity-check<br/>🌐 MEH-3884 phone / own account email vs every business, any status, owned or not<br/>returns one masked owner email, never reads an email from the body;<br/>register + submit-for-review also email the admin per suspected pair]
    IdentityCheck --> AccessRequest[POST /producer-access-request<br/>🌐 MEH-4096 «בקשת גישה»: the same match, found again from the phone;<br/>emails its owner (or the admin when it has no account, MEH-4590); grants nothing]
    ShopPage[/business page, live, no owner/] --> OwnershipRequest[POST /producers/:id/ownership-request<br/>🌐 MEH-4590 «לניהול החנות» at the end of «אודות»;<br/>emails the admin with the saved contact; grants nothing<br/>test shop: a code or a link to the saved contact]
    OwnershipRequest --> OwnershipCode[POST /producers/:id/ownership-request/code<br/>🌐 the code from the saved phone;<br/>answers with an owner-invite token]
    SignUp --> OAuthG[POST /auth/google<br/>🌐 id_token + terms_accepted?]
    SignUp --> OAuthGC[POST /auth/google/code<br/>🌐 code → id_token, MEH-3690]
    SignUp --> OAuthA[POST /auth/apple<br/>🌐 identity_token + terms_accepted?<br/>App Store requirement]

    Login[/login page] --> LoginPost[POST /auth/login<br/>🌐 rate-limited 5/min]
    LoginPost -.->|admin with a passkey, MEH-3305| PasskeyVerify[POST /auth/passkey/login/verify<br/>or /login/recovery]
    Login -.->|business owner, no password, MEH-4467, off by OWNER_PASSKEYS_ON| OwnerPasskey[POST /auth/owner-passkey/login/options<br/>then /login/verify<br/>🌐 rate-limited 10/min, producer accounts only]

    Account[/settings page] --> Me[GET /auth/me<br/>🔑 current user]
    Account --> Delete[POST /auth/me/delete<br/>🔑 password or fresh Google/Apple token<br/>403 for admins MEH-3248<br/>cascade delete, App Store requirement]

    Favorites[/favorites page] --> ListFavs[GET /users/me/favorites<br/>🔑 skips not-live businesses MEH-2513]
    Favorites --> AddFav[POST /users/me/favorites/{id}<br/>🔑 404 for an organizer MEH-2465<br/>or a not-live business MEH-2513]
    Favorites --> ShareFavs[GET/POST/DELETE /users/me/favorites-share<br/>🔑 one link per user, MEH-4783]
    SharedFavs[/favorites/shared/token page] --> ReadShared[GET /shared-favorites/token<br/>public, no owner name, MEH-4783]
    Favorites --> DelFav[DELETE /users/me/favorites/{id}<br/>🔑 also deletes her FavoriteAlert row · MEH-3222]
    Favorites --> ListSaved[GET /users/me/saved<br/>🔑 recipes/events/experiences, public only MEH-2557]
    Favorites --> SavedIds[GET /users/me/saved/ids<br/>🔑 hearts cache]
    Favorites --> AddSaved[POST /users/me/saved/{type}/{id}<br/>🔑 404 unless public]
    Favorites --> DelSaved[DELETE /users/me/saved/{type}/{id}<br/>🔑 own rows only]
    AlertPrefs[AlertPrefsPanel · WhatsApp on, phone unverified] --> UserOtp[POST /users/me/verify-phone<br/>🔑 3/10min · 3 per user and 3 per phone a day<br/>none to a number whose last message was «הסר» · MEH-3302]
    AlertPrefs --> UserOtpConfirm[POST /users/me/verify-phone/confirm<br/>🔑 5/min · code bound to the canonical phone<br/>5 wrong guesses kill it · stamps phone_verified_at + whatsapp_consent_at]
    UserOtpConfirm -.->|fire_alerts sends WhatsApp only when both are set| FireAlerts[fire_alerts]
    AlertReach[GET /producers/me/alert-reach<br/>👤 MEH-4281: who a new product or an update reaches] -.->|same query and channel test| FireAlerts
```

## 4. Producer self-management (role=producer)

```mermaid
graph TD
    Dashboard[/producer/dashboard page] --> Me_p[GET /producers/me<br/>👤 own producer record]
    Dashboard --> DashData[GET /producers/me/dashboard<br/>👤 favorites_count + whatsapp_clicks_week +<br/>attention «מה ממתין לטיפול» (incl. live_rescue_offers, MEH-3767)]
    Dashboard --> Analytics[GET /producers/me/analytics<br/>👤 feature/producer-analytics<br/>windowed views+searches+whatsapp,<br/>follower delta, avg rating,<br/>30d chart, top cities,<br/>share_visits (MEH-3331, referrer=share),<br/>previous_windows (MEH-4036, the period before)]
    Dashboard --> Avail[POST /producers/me/availability-state<br/>👤 pause-only write: accepting_orders or on_vacation MEH-2758]
    Dashboard --> AvailConfirm[POST /producers/me/availability-confirm<br/>👤 stamps availability_confirmed_at, changes nothing else MEH-2697<br/>caller: dashboard «עדיין נכון»; a vacation that ended by itself hides the stamp]
    Dashboard --> Update[PUT /producers/me<br/>👤 edit own profile<br/>city: organizer only MEH-2475]
    Dashboard --> UploadImg[POST /upload/image<br/>🔑 magic-byte validated, cleaned and kept in R2 with all sizes MEH-4225<br/>Cloudinary only for a link, a HEIC, faces, or when R2 fails<br/>20/hour per IP · admin 200/hour per user MEH-3906]
    Dashboard --> UploadOwner[POST /upload/owner-photo<br/>👤 MEH-1335 owner photo — no freemium gate,<br/>square crop, writes producers.owner_photo_url]
    AdminEdit[/admin/producers/:id/edit] --> UploadProductImg[POST /upload/product-image/:product_id<br/>🛡️ MEH-3456 admin-only product photo, any business;<br/>same size cap + magic-byte sniff, writes products.image_url]
    Dashboard --> ReqReview[POST /producers/me/request-review<br/>👤 MEH-1236 resubmit ping — pending: notification-only, no DB write;<br/>MEH-2210 rejected: cap 3 → 409, completeness gate → 422, else → pending + resubmission_count+1; other statuses 409; 3/hr]
    App --> AdminReviewLink[admin_review_link.router<br/>POST /admin/producers/:id/review-link<br/>🛡 MEH-4026 the same review_invite URL, minted by an admin for an approved business → url + expires_at; 409 otherwise]
    Dashboard --> ReviewLink[GET /producers/me/review-link<br/>👤 MEH-1428 signed "request a review" URL — approved-only 403, 30/min,<br/>30-day HS256 token scope=review_invite bound to producer_id, not single-use;<br/>presented as review_token on POST /producers/:id/reviews it replaces the<br/>contact-click gate for that producer only → row source=invite_link]
    Dashboard --> SubmitReview[POST /producers/me/submit-for-review<br/>👤 MEH-2100 draft→pending — draft-only 409, 5/hr,<br/>server-side completeness gate → 422 with params.missing,<br/>stamps submitted_for_review_at + pings admin]


    Events[/events + /experiences] --> EventCreate[POST /events<br/>✅👤 verified producer — MEH-1164 F5;<br/>MEH-1161: pending producer's events stay hidden;<br/>MEH-3224: past event_date → 422 (PUT too)]
    Events --> EventReads[GET /events + /upcoming + /id<br/>🌐 approved producers only — MEH-1161:<br/>pending filtered from lists, detail 404,<br/>owner/admin bypass;<br/>MEH-2459: organizer-owned events included,<br/>EventOut.owner_kind + owner_slug;<br/>MEH-2546: + owner_image_url;<br/>MEH-2847: ?category repeats → IN,<br/>checked against VALID_CATEGORIES<br/>(same on GET /experiences)]
    Events --> OrganizerPage[GET /organizers/{slug} + GET /organizers<br/>🌐 MEH-2461: approved organizers only,<br/>upcoming events; sitemap source<br/>MEH-2475: + owner story, contact channels]
    Events --> ItemChange[PUT / DELETE /events/{id} + /experiences/{id}<br/>MEH-3227: cancel (is_active→false) or delete → sign-ups cancelled, registrants mailed;<br/>new date/time → registrants mailed, sign-ups kept]
    Events --> EventMine[GET /events/mine<br/>👤 producer — own events, all states<br/>incl. inactive — MEH-1405 manage list]
    Events --> ExpCreate[POST /experiences<br/>✅👤 verified producer — MEH-2246: same gate as<br/>POST /events, since MEH-1749 hides a<br/>non-business experience from every read path;<br/>then Claude Haiku pre-check + admin approval queue;<br/>MEH-3224: past event_date → 422 (PUT too)]
    Events --> ExpCount[GET /experiences/count<br/>public — MEH-1918<br/>same predicate as GET /experiences;<br/>gates the nav link at >= 3]
    Events --> GbCounts[GET /group-buys/counts<br/>public — MEH-3128<br/>same query as GET /group-buys;<br/>hides an empty status tab]
    Events --> GbCapacity[PATCH /group-buys/{id}/commit · POST + DELETE /group-buys/{id}/waitlist<br/>🔑 signed in — MEH-3592: quantity edit, waitlist of a full group (MEH-3691: not the group's own business)<br/>PATCH /group-buys/{id}/settings<br/>owner or admin — caps + stop/reopen joins,<br/>pickup window (MEH-3597), allergens + own branch (MEH-3610)]
    Events --> GbMine[GET /users/me/group-buys<br/>🔑 signed in — MEH-3609: «הקבוצות שלי» → since MEH-3698 one of the three lists on /my-orders, own commits only, public businesses only, no-store]
    Events --> OrdersAny[GET /users/me/orders/any<br/>🔑 signed in — MEH-3698: any order, group buy or bag to list? one EXISTS read for the menu gate, no-store; MEH-4070: counts a guest order on her verified phone; MEH-4122: her own account's orders without the 30-day window]
```

## 5. Admin surface (role=admin)

```mermaid
graph TD
    Dashboard[/admin «מה מחכה לטיפול» page + admin layout] --> AdminDash[GET /admin/dashboard<br/>🛡️ stats + pending_producers preview +<br/>monthly_producers + daily_active_users +<br/>top_cities + server_health + pending_moderation_count;<br/>MEH-2359 per-queue keys: pending_category_requests,<br/>pending_name_change_requests, undelivered_whatsapp_7d,<br/>experiences_awaiting_review, recipes_awaiting_review —<br/>the page reads stats only;<br/>the layout reads stats for the sidebar pills + queue filter]
    Dashboard --> Approvals[GET /admin/approvals<br/>🛡️ MEH-2359: everything that waits, one ordered list;<br/>read by the home card and by /admin/approvals]

    Producers[/admin/producers page] --> AdminPList[GET /admin/producers/pending<br/>🛡️]
    Producers --> Approve[POST /admin/producers/{id}/approve<br/>🛡️ ?slug= — 422 slug_required when no English address exists yet (MEH-3914)]
    Producers --> Reject[POST /admin/producers/{id}/reject<br/>🛡️ MEH-226 preset_key + reason, persists rejection_reason with the status flip, 400 before mutating, email post-commit;<br/>MEH-2210 also persists rejection_reason_code = preset_key;<br/>MEH-2498 from approved: the business's open/funded group buys → cancelled, participants get the delisted-cancel email;<br/>MEH-3227 + live rescue bags and upcoming event/experience sign-ups cancelled, holders mailed]
    Producers --> RejectPresets[GET /admin/producers/rejection-presets<br/>🛡️ MEH-226 the 5 canonical reasons — backend owns the labels]
    Producers --> ProdChanges[POST /admin/producers/{id}/request-changes<br/>🛡️ MEH-1011 feedback required, pending-only 409, email + WA, non-terminal]
    Producers --> Toggle[POST /admin/producers/{id}/toggle-status<br/>🛡️ MEH-2498 approved→inactive also cancels the business's open/funded group buys + delisted-cancel email<br/>🛡️ MEH-3227 + live rescue bags and upcoming sign-ups, holders mailed, owner mailed<br/>🛡️ MEH-2945 inactive→approved runs the approval gates (422)]
    Producers --> ClaimLink[POST /admin/producers/{id}/claim-link<br/>🛡️ MEH-2322 signed owner-claim URL for an ownerless draft, 14 days, 409 if owned / not draft;<br/>MEH-2495 also minted from the drafts-list row «העתקת הודעה עם קישור»;<br/>MEH-2496 locks the draft FOR UPDATE and stamps producers.claim_link_sent_at on success only]
    Producers --> MergeOwner[POST /admin/producers/{draft_id}/merge-owner<br/>🛡️ MEH-3865 moves an ownerless draft to the owner who registered the same business herself;<br/>her name, contacts and images win, her duplicate row is deleted in the same transaction]
    Producers --> IdentityMatches[GET /admin/producers/{producer_id}/identity-matches<br/>🛡️ MEH-3885 every page sharing a phone, email, website, Instagram or Facebook, with can_merge]
    Producers --> MergeOwned[POST /admin/producers/{keep_id}/merge-owned<br/>🛡️ MEH-3885 a never-public page with its own owner merged into this one;<br/>the kept page wins, a reviewed page takes nothing, the other accounts are unlinked]
    Producers --> AdminPListAll[GET /admin/producers<br/>🛡️ ProducerAdminOut rows; MEH-2495 has_owner derived per row in ONE batched query; MEH-3409 draft_missing for claimed drafts]
    Producers --> OwnerInviteAdmin[POST /admin/producers/{id}/owner-invite · …/resend · DELETE …<br/>🛡️ MEH-2974 invite the owner of an APPROVED or INACTIVE ownerless business, 10/hour;<br/>422 without the recorded written consent · 409 wrong status / already owned / email already a user;<br/>v3 the email is OPTIONAL — with none nothing is mailed and the admin copies the link;<br/>a resend drops a taken address rather than refusing; the raw link is returned ONCE — the DB keeps only its sha256]
    Producers --> OwnerDetach[POST /admin/producers/{id}/detach-owner<br/>🛡️ MEH-3256 D9 «ניתוק בעלים», 10/hour: typed name + expected owner id;<br/>owner → consumer, token_version bumped, accepted_at cleared → invitable again; never an admin]
    Producers --> DraftProducts[POST /admin/producers/{id}/products · PATCH + DELETE …/products/{product_id}<br/>🛡️ MEH-2326 catalogue of an ownerless draft; MEH-4286 also an ownerless approved or inactive page + rename; 409 once owned / pending / rejected]
    Producers --> AdminEdit[PATCH /admin/producers/{id}<br/>🛡️ any field]
    Producers --> GrantVerified[POST /admin/producers/{id}/grant-verified<br/>🛡️ MEH-762 stamp verified_at + doc_type;<br/>MEH-2459: 409 for kind=organizer;<br/>MEH-3524: called from AdminVerifiedPanel on the edit page]
    Producers --> GrantKashrut[POST /admin/producers/{id}/kashrut<br/>🛡️ MEH-3081: attach a certificate + badge for a business with no account;<br/>called from AdminKashrutPanel on the edit page]
    Producers --> ReadKashrutCert[POST /admin/kashrut/read-cert<br/>🛡️ MEH-4238: AI reads a certificate photo for the approval dialog;<br/>advisory, stores nothing, 503 = admin types the date]
    Producers --> AdminRequests[GET /admin/requests · POST /admin/requests/answered<br/>🛡️ MEH-4467 messages people wrote to us: contact_messages + inbound_messages, and the mark «נענה»]
    Producers --> ProductStamps[GET /admin/product-stamps · POST …/{id}/approve · …/{id}/reject<br/>🛡️ MEH-4254 product package stamps pending review, on /admin/kashrut;<br/>approve may correct the body name; never the business kashrut badge (ADR-022)]
    Producers --> HolidayCampaigns[GET /admin/holiday-campaigns · PUT …/{holiday_key} · POST …/{holiday_key}/cancel · …/restore<br/>🛡️ MEH-4210: holiday emails to consented subscribers, written approved by the calendar; the admin changes, cancels or restores one; the hourly job sends; no Shabbat/holiday send]
    HolidayCampaigns --> NewsletterOneClick[POST /newsletter/unsubscribe/one-click?token=<br/>MEH-4210: RFC 8058 target of the campaign List-Unsubscribe header; GET only redirects]
    Producers --> Video[PUT /producers/me/video → GET /admin/videos/pending → POST /admin/producers/{id}/video/approve or /reject<br/>MEH-339: one video link per business, live at once; the queue holds only links sent before 30/12/2026]
    Producers --> Faqs[POST /producers/me/faqs · PUT/DELETE /producers/me/faqs/{id} · POST /producers/me/faqs/check · POST /producers/me/faqs/{id}/confirm · POST /producers/me/faqs/from-site · GET/DELETE /admin/producers/{id}/faqs<br/>MEH-3506: up to 10 questions the business answers itself; AI check before save; read on the page and by the chat; `topic` on POST clears that unanswered topic]
    Producers --> SocialConsent[GET/PUT /producers/me/social-consent · PUT /admin/producers/{id}/social-consent<br/>MEH-3326: consent to a brand post; off cancels the queued social_posts row; on for a live business queues it (MEH-3327)]
    Producers --> SocialPosts[GET /admin/social-posts · POST /admin/social-posts/{id}/approve · POST /admin/social-posts/{id}/outcome<br/>🛡️ MEH-3327: posts queued on approval / un-pause / consent (12:00 Israel, one a day);<br/>Sapir approves, the social-publish-noon job publishes through Meta; a hand-sent post is recorded; delist_business cancels]
    Producers --> RevokeVerified[POST /admin/producers/{id}/revoke-verified<br/>🛡️ MEH-762 clear verified tier]
    Producers --> LicenseExpiry[GET /admin/license-expiry-reminders<br/>🛡️ MEH-2072 approved producers whose licence expires within 30d; read-only, no send, no auto-hide; excludes NULL and already-lapsed]
    Producers --> AdminGetOne[GET /admin/producers/{producer_id}<br/>🛡️ MEH-2072 the FULL ProducerAdminOut for one producer — the edit page was loading the PUBLIC serializer and writing admin-only fields back as blanks. Declared AFTER /pending and /rejection-presets, or the param route swallows both literals]
    Producers --> ReviewChecksGet[GET /admin/producers/{producer_id}/review-checks<br/>🛡️ MEH-1399 the ticks recorded for one producer; 404 on unknown producer, not an empty list]
    Producers --> ReviewChecksPut[PUT /admin/producers/{producer_id}/review-checks<br/>🛡️ MEH-1399 set semantics — present=ticked, absent=deleted. Idempotent; label_snapshot written at tick time; ON CONFLICT DO NOTHING so a concurrent save resolves instead of 500ing]

    Users[/admin/users page] --> AdminUsers[GET /admin/users<br/>🛡️ search + role filter]
    Users --> Role[PUT /admin/users/{id}/role<br/>🛡️ 409 while a business is linked (MEH-2871)]
    Users --> Block[POST /admin/users/{id}/block<br/>🛡️ toggle; the only owner of a live business → hide_business (MEH-2871)]
    Users --> BlockImpact[GET /admin/users/{id}/block-impact<br/>🛡️ read only: business to hide + open bookings to cancel, shown before the block (MEH-3375)]
    Users --> DelUser[DELETE /admin/users/{id}<br/>🛡️ not admins, MEH-2585]
    AuditLog[GET /admin/audit-log<br/>🛡️ MEH-3306: every successful admin change, newest first, with actor_email; keyset cursor before+before_id — the row is scheduled in get_current_user for every change by an admin account]

    Content[/admin/content page] --> AdminCats[GET/POST/PUT/DELETE /admin/categories<br/>🛡️ CRUD; POST takes an English slug, 400 if taken or reserved (MEH-3911)]

    Reports[/admin/reports page] --> AdminReports[GET /admin/reports<br/>🛡️ >=1 open report; auto_flagged >=3]
    Reports --> Resolve[POST /admin/reports/{id}/resolve<br/>🛡️ 409 if closed]
    Reports --> Dismiss[POST /admin/reports/{id}/dismiss<br/>🛡️ 409 if closed]

    ReviewsAdmin[/admin/reviews page] --> AdminRevList[GET /admin/reviews<br/>🛡️ all reviews incl. hidden]
    ReviewsAdmin --> RevHide[PUT /admin/reviews/{id}/hide<br/>🛡️ sticky — author edit keeps it,<br/>author DELETE → 404 MEH-2348<br/>clears edited_after_hidden_at MEH-2381]
    ReviewsAdmin --> RevUnhide[PUT /admin/reviews/{id}/unhide<br/>🛡️ MEH-2348 the only way back]
    ReviewsAdmin --> RevClearReply[PUT /admin/reviews/{id}/clear-reply<br/>🛡️ MEH-3259 remove owner reply]

    Analytics[/admin/analytics page] --> AdminAnalytics[GET /admin/analytics<br/>🛡️ charts + heatmap + top producers<br/>+ zero-result searches MEH-4098]
    Analytics --> AdminLiquidity[GET /admin/analytics/liquidity<br/>🛡️ views + contacts per business, 7d vs prior 7d MEH-4553]

    ExperiencesAdmin[/admin/experiences page] --> AdminExpList[GET /admin/experiences?status=<br/>🛡️ 5-tab queue]
    ExperiencesAdmin --> ExpApprove[POST /admin/experiences/{id}/approve<br/>🛡️]
    ExperiencesAdmin --> ExpReject[POST /admin/experiences/{id}/reject<br/>🛡️ host notification email]
    ExperiencesAdmin --> ExpChanges[POST /admin/experiences/{id}/request-changes<br/>🛡️ host notification email]

    RecipesAdmin[/admin/recipes page<br/>MEH-997 — mirrors experiences queue] --> AdminRecList[GET /admin/recipes?moderation_status=<br/>🛡️ 5-tab queue MEH-589<br/>queue entry pings admin — MEH-1000<br/>email on submit/resubmit, no WhatsApp since MEH-3589]
    RecipesAdmin --> RecApprove[POST /admin/recipes/{id}/approve<br/>🛡️ publishes]
    RecipesAdmin --> RecReject[POST /admin/recipes/{id}/reject<br/>🛡️ no producer notification — notes shown in dashboard]
    RecipesAdmin --> RecChanges[POST /admin/recipes/{id}/request-changes<br/>🛡️ feedback required — notes shown in dashboard]

    Settings[/admin/settings page] --> AdminSettings[GET/PUT /admin/settings<br/>🛡️ admin emails, WhatsApp,<br/>Twilio/Cloudinary health checks]
    Settings --> AdminVacation[GET/POST /admin/settings/vacation<br/>🛡️ MEH-509 PR2a typed vacation toggle<br/>persists to admin_settings keys]
    Settings --> ChecklistGet[GET /admin/checklist-items<br/>🛡️ MEH-1399 ordered by position; ?include_inactive=true only for the settings editor — the review flow must never be offered a retired item]
    Settings --> ChecklistPut[PUT /admin/checklist-items<br/>🛡️ MEH-1399 replace the list — add/edit/reorder/retire in one request. No delete: the FK is ON DELETE RESTRICT. Unknown id is a 404, not a silent insert]

    Meta[Meta WhatsApp Cloud API] --> WebhookGet[GET /webhook/whatsapp<br/>🌐 MEH-509 PR2c subscription challenge<br/>const-time verify_token compare]
    Meta --> WebhookPost[POST /webhook/whatsapp<br/>🌐 MEH-509 PR2c inbound persist<br/>X-Hub-Signature-256 HMAC gate<br/>writes inbound_messages]
    Resend[Resend via Svix] --> ResendHook[POST /webhook/resend<br/>🌐 MEH-3839 delivery events<br/>svix signature gate, 503 until the secret is set<br/>writes email_events; Refs MEH-4259: an owner's failure → digest line + one WhatsApp template after commit]
    App --> EmailStatus[GET /users/me/email-status<br/>🔑 Refs MEH-4259 derived from email_events, no schema<br/>feeds the owner dashboard banner]
    Sheet[Leads Google Sheet Apps Script] --> LeadsSync[GET /internal/leads-sync<br/>🔑 MEH-4310 shared secret, 404 until set<br/>read only, phones + status per business<br/>+ outreach leads, no suggester MEH-4536]
    AdminWhatsapp[/admin/whatsapp-failures page] --> AdminWaFailed[GET /admin/whatsapp/failed<br/>🛡️ MEH-771 Chunk C undelivered outbound<br/>status IN failed,window_expired, or accepted &gt;1 day<br/>with no receipt (stuck, MEH-2122 E) · last 7d<br/>list-only, no resend/retry]
    AdminWhatsapp --> AdminWaBlocked[GET /admin/whatsapp/blocked<br/>🛡️ MEH-3402 staging-only capture<br/>status = blocked_nonprod, with content · last 7d · max 200]
    AdminEmails[/admin/emails page] --> AdminEmailList[GET /admin/emails<br/>🛡️ MEH-3404 sent emails, last 30 days<br/>status from email_events, keyset cursor before+before_id]
    AdminEmails --> AdminEmailResend[POST /admin/emails/#123;log_id#125;/resend<br/>🛡️ MEH-3404 reads the email back from Resend, sends it once per 10 min]
```

## 6. Marketing + misc (anonymous, rate-limited)

```mermaid
graph LR
    Footer[Footer newsletter form] --> Newsletter[POST /newsletter<br/>🌐 5/hour per IP + 3/hour, 5/day per email<br/>MEH-3300 double opt-in: writes nothing,<br/>mails a confirm link · same 201 either way]
    Newsletter -.->|existing row only: back-fill,<br/>opt-out kept| ResendContacts[Resend Contacts<br/>segment newsletter · MEH-2611<br/>sent from Resend Broadcasts]
    ConfirmPage[/newsletter/confirm page<br/>button click] --> Confirm[POST /newsletter/confirm<br/>🌐 20/hour · signed token,<br/>scope newsletter_confirm, 48 h]
    Confirm -->|insert, idempotent| NewsletterTable[(newsletter_subscribers)]
    Confirm -.->|background: sync, clears opt-out| ResendContacts
    Unsub[POST /newsletter/unsubscribe<br/>signed token] -.->|delete contact| ResendContacts
    WeeklyUnsub[POST /weekly-summary/unsubscribe<br/>🌐 20/hour · signed token, MEH-3079] -->|weekly_summary_opt_out = true| ProducersTable[(producers)]
    WeeklyOneClick[POST /weekly-summary/unsubscribe/one-click<br/>🌐 300/hour · List-Unsubscribe header, MEH-3212<br/>GET → 303 to the page, changes nothing] -->|weekly_summary_opt_out = true| ProducersTable
    WeeklyToggle[GET·PATCH /producers/me/weekly-summary<br/>👤 owner switch on «תובנות», MEH-3212] -->|weekly_summary_opt_out = !enabled| ProducersTable
    OwnerUnsub[POST /owner-emails/unsubscribe + /one-click<br/>🌐 20/hour · 300/hour · signed token per category] -->|email_opt_outs += kind| ProducersTable
    FreshConfirm[POST /page-freshness/confirm<br/>🌐 20/hour · signed token, 404 on any dead link] -->|last_confirmed_at = now| ProducersTable
    HolidayConfirm[POST /holiday-hours/confirm<br/>🌐 20/hour · signed token, MEH-4568] -->|special_hours / opt-out| ProducersTable
    HolidayOwner[GET·POST /producers/me/holiday-hours<br/>👤 owner, MEH-4568] -->|special_hours| ProducersTable

    ContactForm[/contact page form] --> Contact[POST /contact<br/>🌐 5/hour per IP<br/>persists to contact_messages +<br/>SMTP email to CONTACT_EMAIL,<br/>fail-open on SMTP errors]
    RecommendForm[/recommend page form] --> BizSuggestion[POST /business-suggestions<br/>🌐 5/hour per IP<br/>MEH-2633 · outreach_leads row, source=community<br/>response is ALWAYS ok:true — no id, no echo<br/>honeypot filled → 201, nothing stored<br/>duplicate → note appended, no second row<br/>own_business=true (?mine=1) → source=self_request, phone required,<br/>email + Facebook + extra links into notes<br/>MEH-4399: city optional; photo_urls ≤3 from<br/>POST /upload/request-photo (🌐 10/hour, no login) into notes]

    Chat[ChatWidget.jsx floating button] --> ChatQA[POST /chat/qa<br/>🌐 Anthropic Haiku<br/>fail-open if ANTHROPIC_API_KEY unset]
    ChatQA --> ChatRouter[chat_intent_router<br/>Haiku structured output: db_query | freeform]
    ChatRouter -->|db_query, 5/min per IP| ChatTools[chat_db_tools<br/>4 bounded SELECTs as mcp_reader<br/>READ ONLY · 5s timeout · fail-open]
    Owner[OwnerAssistant.jsx in the dashboard tab row] --> ChatOwner[POST /chat/owner<br/>👤 owner · MEH-3902<br/>her status + missing items + screen]
    ChatOwner -->|fill_page_from_chat| PageFiller[page_filler.read_page<br/>draft only, she ticks what to save<br/>PUT /producers/me]
    Owner -->|camera button| OwnerPhoto[POST /chat/owner/product-photo<br/>👤 owner · MEH-4013<br/>stored in her folder, then a name suggestion<br/>product added only by POST /producers/me/products]
    ChatOwner -->|a change, previewed| OwnerConfirm[POST /chat/owner/confirm<br/>👤 owner · MEH-2109<br/>her button applies the owner MCP tool<br/>confirm=true + the preview's token]
    ChatQA -->|names one business| ChatBiz[chat_business_context<br/>MEH-3481: whitelisted page facts<br/>no phone/email/address · fail-open]
```

## 6b. Rescue bags — pilot, flag-gated (MEH-2646)

Every route below answers **404** unless `RESCUE_BAGS_ENABLED` is true, which is
not its default. 404 and not 403, so the feature's existence is not advertised
before launch. **There is no payment endpoint and no amount field anywhere** —
the buyer pays the business at the counter (03/11 pilot ruling).

```mermaid
graph LR
    Dash[business dashboard · chunk 5] --> Publish[POST /rescue/offers<br/>✅👤 approved business only<br/>pickup point must be location_precision=exact MEH-829<br/>qty_total 1..20 · one active bag per point per day → 409]
    Dash --> OwnerHistory[GET /producers/me/rescue/history<br/>👤 owner · MEH-4461 · the 30 days before today, max 300 rows<br/>counts only: reserved / handed / no-show, never a buyer or a code<br/>feeds «הסתיימו» of the orders tab MEH-4464]
    Dash --> BagRatings[GET /producers/me/rescue/ratings<br/>👤 owner · MEH-4467 · sums only: count, average, per star, ticked contents<br/>only ratings whose buyer was told the business sees them]
    Dash --> OfferCancel[POST /rescue/offers/:id/cancel<br/>👤 owner or admin · 409 after pickup_end<br/>cancels every open reservation with it, handed stays handed<br/>after commit: one email per buyer MEH-2738 · no WhatsApp]

    List[/rescue list · chunk 4] --> Browse[GET /rescue/offers?city=&lat=&lng=<br/>🌐 today's active bags with stock<br/>distance is to THE pickup point, not the nearest branch<br/>+ producer summary + typical_items]
    BagPage[/rescue/:offerId bag page · MEH-3586] --> One[GET /rescue/offers/:id<br/>🌐 one of today's bags + state available/sold_out/cancelled/ended<br/>+ pickup lat/lng + business avg_rating/reviews_count<br/>404 for another day, test/unapproved business, town outside the pilot]

    Buyer[buyer] --> Reserve[POST /rescue/orders<br/>🔑 verified email only, else 403 email_unverified MEH-3225<br/>qty 1..2 · SELECT … FOR UPDATE on the offer MEH-773<br/>returns a 4-digit pickup_code, UNIQUE per offer<br/>422 when 2 no-shows in 30 days are on record<br/>after commit: confirmation email to the buyer, BackgroundTask MEH-2715]
    Buyer --> BuyerCancel[POST /rescue/orders/:id/cancel<br/>🔑 own order, only before cancel_until<br/>locks the offer, then the order, re-reads its status MEH-2737<br/>returns the bag once · emails the buyer a cancel confirmation · MEH-3895: and the owners «להחזיר X ₪» when the business shows a prepay link]
    Buyer --> Mine[GET /rescue/orders/mine<br/>🔑 own reserved/handed orders on today's bags<br/>+ reviewed, producer_id — restores the code after a reload MEH-2680<br/>+ business-cancelled ones, cancelled_by_business MEH-2738]
    Buyer --> History[GET /rescue/orders/history<br/>🔑 own reservations, any day, newest first, max 50<br/>+ producer_name, no pickup_code — «ההזמנות שלי» MEH-3698]
    Buyer --> Review[POST /rescue/orders/:id/review<br/>🔑 own order, only after handed, once<br/>uq_rescue_reviews_order<br/>MEH-4242: stars + comment → producer_reviews via reviews.py writer]

    Counter[at the counter] --> Handed[POST /rescue/orders/:id/handed<br/>👤 owner, admin or order staff MEH-4461<br/>second call → 409 naming handed_at, never a silent 200]
    Counter --> NoShow[POST /rescue/orders/:id/no-show<br/>👤 owner or admin, only after pickup_end<br/>increments users.rescue_no_show_count<br/>MEH-3226: mails the buyer each time (warning / block on)]
    Counter --> Paid[POST /rescue/orders/:id/paid<br/>👤 owner or admin · body paid: bool<br/>reserved or handed only, else 409<br/>MEH-3897 stamps or clears rescue_orders.paid_at]

    Admin[admin] --> ClearBlock[POST /admin/rescue/users/:id/clear-block<br/>🛡️ stamps users.rescue_block_cleared_at<br/>the no_show rows stay for the chunk-5 metrics<br/>MEH-3226: /admin/users row menu «שחרור חסימת סלים»]

    Dash --> MyOrders[GET /producers/me/rescue/orders<br/>👤 owner or order staff MEH-4461 · today's codes for this business, Israel clock<br/>NO buyer identity — four digits is the whole job<br/>carries pickup_end so «לא הגיע» can be gated client-side]
    Dash --> Pilot[GET /producers/me/rescue/pilot-locations<br/>👤 MEH-2921: own pickup points in a pilot town, ids only]
    Dash --> Schedule[GET /producers/me/rescue/schedules · PUT · DELETE /producers/me/rescue/locations/:id/schedule<br/>PUT · DELETE …/schedule/skips/:day<br/>PUT /producers/me/rescue/schedules/skip-range: a holiday at every point, day+2 to day+120 (skip:false brings it back)<br/>👤 owner of the point · save and unskip: verified email + paid tool open · 422 without an exact address · 403 outside the pilot<br/>MEH-3703: a save or an unskip publishes at once; the hourly job does the rest<br/>a skip of a day whose bag is up cancels it in the same transaction (409 first if it has reservations; ?cancel_reserved=true confirms)]
    Dash --> Typical[GET · PUT /producers/me/rescue/typical-items<br/>👤 «בדרך כלל: …», one row per business, upsert in place<br/>bounded at 12 so the line stays one line on a phone]
    Admin --> Metrics[GET /admin/rescue/metrics?days=<br/>🛡️ offers/day · sell-through · no-show rate · repeat buyers · bags_donated MEH-2703<br/>rates are NULL not 0 when the denominator is zero]
    Dash --> MyOffers[GET /producers/me/rescue/offers<br/>👤 today's bags + leftover MEH-2703<br/>leftover = qty_left + no_show bags, 0 before pickup_end or when cancelled]
    Dash --> Donated[PUT /producers/me/rescue/offers/:id/donated<br/>👤 owner or admin · a set, not an increment<br/>409 before pickup_end or on a cancelled bag · 422 above leftover]
```

> **The per-town gate (MEH-2649).** `RESCUE_BAGS_CITIES` is comma separated and
> **empty means NO town, not every town** — the value a missing env var
> produces must not open the pilot nationwide. Only the explicit value `*` opens every town
> (MEH-4160, `rescue_reads.ALL_TOWNS`). Names run through
> `canonical_city`, so «תל אביב» matches rows stored as «תל אביב-יפו». It is
> enforced on the **read** as well as the write: without that, an offer
> published while a town was listed keeps being served after the town is
> removed.

> **What blocks a buyer, precisely.** The 422 gate counts no-shows from
> `rescue_orders` whose offer's `pickup_end` falls inside 30 days **and** after
> `users.rescue_block_cleared_at`. `users.rescue_no_show_count` is a lifetime
> counter for display and metrics and is deliberately NOT the gate — it carries
> no window, so gating on it would ban a buyer whose two no-shows were a year
> apart (`tests/test_rescue.py::test_two_no_shows_outside_the_window_do_not_block`
> is that case).

> **Not built in chunk 2, by decision not omission:** the `pickup_start` WhatsApp
> digest of the day's codes to the business. `fire_alerts` is the wrong
> mechanism — it fans out to CONSUMERS who opted in via `FavoriteAlert` columns,
> from inside a request rather than on a clock. It needs a scheduler job in the
> `services/pending_nudge.py` shape plus an idempotency stamp; MEH-2646 carries
> the choice.

## 7. Health probes (no page — platform + operators)

Undocumented here since MEH-483 shipped them; added in MEH-1598 with the
MEH-1596 version block. Full response shapes: `docs/DATA.md` → "Health".

```mermaid
graph LR
    Platform[Railway healthcheck<br/>+ operators/curl] --> Liveness[GET/HEAD /health/liveness<br/>🌐 status:alive<br/>always 200 while the worker is up<br/>no DB call]

    Platform --> Readiness[GET/HEAD /health/readiness<br/>🌐 200 ready · 503 not_ready<br/>reason: db_unreachable / db_init_failed / db_init_pending<br/>503 = boot init failed or pending, NOT service down<br/>migrations: unknown when alembic_version absent<br/>MEH-1530 Chunk 2 points the healthcheck here]

    Platform --> HealthAlias[GET/HEAD /health<br/>🌐 ALWAYS 200 — never signals failure by status<br/>status, db_init, version<br/>version = EXACTLY 4 fields MEH-1596:<br/>git_sha · git_branch · alembic_head · booted_at<br/>any may be 'unknown' — a known state, not a bug]
```
