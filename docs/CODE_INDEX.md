# אינדקס הקוד — שורה אחת לכל מודול

**לפני שכותבים helper, רכיב, כרטיס או service — מחפשים כאן.** כל שורה היא קובץ קוד אחד והשורה הראשונה מהכותרת שלו (שדה `Purpose:` של כותרת §14 ב-`.claude/rules/code-execution.md`, או המשפט הראשון של הכותרת). מחפשים במילה (`grep -i "date\|תאריך" docs/CODE_INDEX.md`), לא בשם קובץ משוער.

**הטבלאות נוצרות מהקוד ולא נכתבות ביד** (MEH-3604). ‏`tests/test_meh3604_code_index.py` נכשל כשנוסף, נמחק או שונה תיאור של מודול בלי לחדש, וכשקובץ חדש נכנס בלי כותרת. לחידוש:

```
UPDATE_CODE_INDEX=1 pytest tests/test_meh3604_code_index.py
```

**מה האינדקס לא אומר:** שהתיאור נכון. הוא מעתיק את מה שהקובץ אומר על עצמו; כותרת ישנה נשארת ישנה כאן. עמודים (`page`, `layout`, ‏`route`) לא כאן — הם ב-`docs/FEATURES.md` «route inventory». רכיבי `components/ui/` מופיעים כאן וגם בטבלת הבעלים ב-`frontend/components/CLAUDE.md`, שהיא שאומרת **איזה** מהם להשתמש. קבצים בלי כותרת היום רשומים ב-`scripts/checks/code-index-no-header-baseline.txt`, שרק מתקצר.

רשימת כל הרשימות בריפו (עמודים, API, טבלאות, סטטוסים, משתני סביבה, משימות, הודעות, רכיבים): `docs/ARCHITECTURE.md` §5.

<!-- BEGIN GENERATED: code-index (tests/test_meh3604_code_index.py) -->

### שרת — `backend/app`

| קובץ | מה הוא עושה (מהכותרת) |
|---|---|
| `allergens.py` | Product allergen codes (MEH-2662). |
| `api_errors.py` | Build the '{code, message, params}' error detail (MEH-1943) that an HTTPException carries, so the copy a person reads lives in frontend/messages/*.json under … |
| `auth.py` | — אין כותרת — |
| `body_limit.py` | No request body above MAX_BODY_BYTES enters the app. A declared Content-Length above the cap is answered 413 before a byte is read; … |
| `cloudinary_utils.py` | Cloudinary helpers for orphan-image cleanup (MEH-375). |
| `config.py` | — אין כותרת — |
| `constants.py` | Shared cross-cutting constants used by multiple services / routers. Single source of truth for category-name lists and format regexes that the frontend reads … |
| `content_checks.py` | One table of every place a business or a user can send free text or a file, and the check that runs on it before anyone else can see it. … |
| `cuisine_styles.py` | The one closed list of cuisine styles a business can declare («סגנון מטבח», MEH-4368) and how many it may pick. … |
| `data/cities.py` | Static Israeli city + neighborhood fallback list (~100 entries) used by GET /cities ONLY while the cities table is unseeded (MEH-1349 baseline, demoted to … |
| `data/regions.py` | Region -> cities, so a search for «נגב», «הצפון» or «השרון» reaches the businesses in (or delivering to) that region's cities. |
| `data_ownership.py` | Machine-readable half of the data-ownership registry — the set of Producer fields whose OWNER write path was deliberately closed, so a later change cannot … |
| `database.py` | — אין כותרת — |
| `db_bulkhead.py` | Keep the server answering under a burst: at most N requests run inside the app at once; … |
| `diet_tags.py` | The one closed list of diet tags a product can carry, and who may set each one (MEH-4237 §6). … |
| `limits.py` | The one place that says how much of each thing a business (or a request) may hold. … |
| `logging_config.py` | — אין כותרת — |
| `main.py` | — אין כותרת — |
| `market.py` | The one place that says which country (market) this deployment serves, and that country's settings: clock, currency, phone prefix, the country a place search … |
| `middleware.py` | — אין כותרת — |
| `models/__init__.py` | — אין כותרת — |
| `models/admin_ops.py` | Rows the admin side runs on: outreach leads, phone OTP tokens, requests awaiting a decision (kashrut badge, category, name change), inbound and outbound … |
| `models/admin_passkeys.py` | Where an admin account's second factor lives: its registered passkeys (WebAuthn credentials) and its one-time recovery codes. |
| `models/analytics.py` | Counters and daily rollups: page views, contact and WhatsApp clicks, per-day analytics. |
| `models/billing.py` | The 'billable_events' table — one row per booking a business got through the site (ADR-042), kept so the count survives after the booking itself is purged or … |
| `models/catalog.py` | What a business sells and where: products, delivery areas, locations (branches and sale points) and offers. |
| `models/catalog_sync.py` | Where a business's catalog comes from (a connection: a sheet, a CSV, a store), and the log of each time it was read (a run). The schema of ADR-044 §7; … |
| `models/email_events.py` | One delivery event Resend reported for an email we sent (delivered, bounced, marked as spam, suppressed, clicked), so we can see which emails reach people and … |
| `models/email_outbox.py` | One email the site owes someone, written in the same transaction as the thing that caused it (a business approved, a sign-up taken), so a deploy, a crash or a … |
| `models/engagement.py` | What visitors do with a business page: favourites, saved items, alerts, delivery waitlist, reviews, newsletter, contact messages, reports, search queries. |
| `models/events.py` | Events, workshops (experiences), their registrations and group buys. |
| `models/holiday_campaigns.py` | One email campaign before a holiday (MEH-4210): its subject, body, link and send time, and where it is between draft and sent. … |
| `models/home_products.py` | Home-kitchen products posted by neighbours, their WhatsApp clicks and ratings. |
| `models/models.py` | The core tables every other model module points at: City, Producer, User, RetiredSlug, AdminSetting, StaticPage, Category, ProducerCategory. |
| `models/oauth.py` | The table behind «חיבור עוזרת AI»: a business owner lets Claude or ChatGPT reach her own page through the owner MCP server (/api/mcp/owner), by OAuth 2.1 as … |
| `models/producer_staff.py` | Who besides the owner may handle a business's orders. One row per invite; an accepted invite is the staff member's access. |
| `models/product_order_notes.py` | A business's private note on one of its customers (MEH-4038), e.g. «אלרגיה לאגוזים». … |
| `models/product_order_repeats.py` | A buyer's weekly repeat of an order (MEH-3933, Fischgrund bakery 27/11): the same lines, the same weekday and time on the Israel clock, the same way to get … |
| `models/product_orders.py` | The tables behind on-site ordering («בקשת הזמנה»): a business's ordering settings, an order, its lines, and the log of its status changes. |
| `models/product_restock.py` | «לעדכן אותי»: a signed-in buyer asks for one email when a product the business marked «אזל כרגע» is back in stock (MEH-4000 follow-up, Sapir 29/11). |
| `models/recipes.py` | Recipes a business publishes on its page, and their moderation state. |
| `models/rescue.py` | The rescue-bags pilot: offers, orders, reviews and the typical items a business lists for its bags. |
| `models/share_links.py` | A short link an admin sends a business (MEH-3896): a random 12-character code that opens one draft's preview or claim page, instead of a ~250-character JWT … |
| `owner_sections.py` | The one list of owner-dashboard screens the owner assistant knows: each screen's path, name and what is on it, and the edit-page cards it may send the owner … |
| `pricing.py` | The server's copy of the price list (ADR-042) and the two fee calculations the billing ledger needs. Money is in agorot, as ints. |
| `rate_limit.py` | Shared rate limiter instance used across all routers. |
| `router_registry.py` | — אין כותרת — |
| `routers/admin.py` | — אין כותרת — |
| `routers/admin_business_content.py` | Admin creates and edits a business's events and experiences on its behalf, with the business's written consent confirmed on every save (the box on the form → … |
| `routers/admin_checklist.py` | MEH-1399 Phase 2 — the pre-approval review checklist as data. Serves the editable item list and records which items an admin ticked for a given producer, with … |
| `routers/admin_decisions.py` | The admin review decisions under /admin/producers: the pending queue, approve, reject (with presets), request changes, and the verified badge, plus the two … |
| `routers/admin_draft_merge.py` | Move a draft the admin prepared to the owner who registered the same business herself: the draft becomes the page in her account, and what she had added moves … |
| `routers/admin_experiences.py` | Admin moderation routes for experiences (community workshops). |
| `routers/admin_extra.py` | Extended admin endpoints for the full dashboard: users management, content (categories + static pages), analytics, settings. |
| `routers/admin_holiday_campaigns.py` | Admin routes to write, approve and cancel a holiday email campaign (MEH-4210), and to see how many subscribers have proven consent. … |
| `routers/admin_kashrut.py` | MEH-51: Admin endpoints for kashrut badge review + ambassador toggle. |
| `routers/admin_order_on_behalf.py` | An admin switches a business's site orders on (or off) for it, after the owner agreed: the switch, the pickup week and opening its priced products, in one … |
| `routers/admin_outreach.py` | Admin outreach lead management (MEH-22). |
| `routers/admin_owned_merge.py` | Two pages of one business, each with its own account (the Farmerim case, 26/11): the admin sees, on a business's edit page, every page that shares a phone, … |
| `routers/admin_passkey.py` | An admin account's passkeys: add one, list them, remove one, new recovery codes, and the second step of signing in (a passkey, or a recovery code when the … |
| `routers/admin_producer_locations.py` | Admin CRUD for one business's locations (branch / pickup / market_stand) under /admin/producers/{producer_id}/locations, so an admin who builds a page on the … |
| `routers/admin_product_import.py` | The admin imports a business's catalog as DRAFTS, reviews them, and approves them (in the owner's place, Sapir 16.11) or deletes them. |
| `routers/admin_product_organize.py` | The admin sorts a business's products into groups and sets their order, drafts included, so a page built on the owner's behalf is complete before it is … |
| `routers/admin_product_stamps.py` | Admin review of the kashrut stamp printed on a product's package (MEH-4254): list the stamps waiting, approve (optionally fixing the body's name to read as … |
| `routers/admin_recipes.py` | Admin moderation queue + three terminal actions for producer recipes (MEH-589 chunk 2/4). |
| `routers/admin_review_link.py` | Let an admin mint an approved business's «request a review» link, so she can send it to the owner ready-made (MEH-4026). … |
| `routers/admin_test_business.py` | The admin's «עסק בדיקה — מוסתר מהאתר» switch: marks a business as a seeded test row ('producers.is_test'), which hides it from every listing (list, search, … |
| `routers/admin_whatsapp.py` | Admin-only read view of outbound WhatsApp messages that did NOT reach the recipient — 'failed' (Meta-side error) and 'window_expired' (24h customer-service … |
| `routers/alerts.py` | MEH-54: Favorite alert preferences + push notification triggers. |
| `routers/auth.py` | — אין כותרת — |
| `routers/auth_google_code.py` | POST /auth/google/code — our own Google button's one server step: swap the code from Google's popup for a verified Google ID token. |
| `routers/auth_register_producer.py` | The two routes that create a business account: POST /auth/register/producer (email and password, or an upgrade of a signed-in consumer) and POST … |
| `routers/billing.py` | Read-only billing summaries (MEH-3181): a business sees what it got through the site this month; the admin sees who passed the results threshold. … |
| `routers/business_suggestions.py` | Let a visitor suggest a business that is not on Mehamakor yet, and turn that suggestion into an ordinary outreach lead the team works by hand. … |
| `routers/catalog_connections.py` | The owner's catalog sources under /producers/me/catalog-connections (ADR-044 §8 phase 2): connect a Google Sheet, upload a CSV, read a sheet again now, list, … |
| `routers/category_requests.py` | MEH-141: Category request flow — public submit + admin review. |
| `routers/chat.py` | Chat assistant router — answers questions about mehamakor.co.il via Claude. |
| `routers/chat_owner.py` | POST /chat/owner — the assistant inside the business owner's dashboard. It knows her business (status, what still blocks «שליחה לבדיקה», empty fields), the … |
| `routers/chat_owner_photo.py` | POST /chat/owner/product-photo — the owner attaches a photo of a product in her dashboard assistant; … |
| `routers/cities.py` | MEH-213: GET /cities — autocomplete endpoint backed by the canonical cities table. … |
| `routers/events.py` | Events feature — sits on top of producers. |
| `routers/experiences.py` | Public + authenticated routes for the experiences (community workshops) feature. |
| `routers/favorites.py` | — אין כותרת — |
| `routers/form_fill.py` | One route for every «fill the form from text» box on the owner dashboard (MEH-3740): POST /producers/me/ai-fill/{form} returns a draft of that form. … |
| `routers/google_rating.py` | Serve the quiet public "Google rating" trust line for a producer — live star rating + review count fetched per-request from Google, only for producers an … |
| `routers/group_buy_capacity.py` | The MEH-3592 group-buy routes: a participant changes her quantity, a visitor joins or leaves the waitlist of a full group, and the business changes its caps … |
| `routers/group_buy_mine.py` | «הקבוצות שלי» (MEH-3609): the signed-in person's own group buys, so she can get back to one without the email link. |
| `routers/group_buy_pickup.py` | MEH-3735 — the business's pickup list for a group buy (codes and quantities only) and its «נמסר» / «לא הגיע» marks; … |
| `routers/group_buys.py` | MEH-52: Group buy endpoints — commit counter + price unlock. |
| `routers/health.py` | Health endpoints — MEH-483. |
| `routers/holiday_mode.py` | — אין כותרת — |
| `routers/leads_sync.py` | GET /internal/leads-sync — the snapshot the leads Google Sheet pulls every 30 minutes, behind a shared secret (MEH-4310). |
| `routers/marketing.py` | Marketing-facing endpoints: homepage stats, newsletter signup, contact form. |
| `routers/mcp.py` | POST /mcp — the public, read-only MCP endpoint AI assistants connect to (https://mehamakor.co.il/api/mcp through the Next.js /api rewrite). |
| `routers/mcp_customer.py` | POST /mcp/customer — the MCP server a customer connects to Claude or ChatGPT to order from Mehamakor businesses inside the chat … |
| `routers/mcp_owner.py` | POST /mcp/owner — the MCP server a business owner connects to Claude or ChatGPT (https://mehamakor.co.il/api/mcp/owner). … |
| `routers/menu_import.py` | The owner uploads a menu (photos or a PDF), gets product rows back to review, and publishes the rows she approved. MEH-3430. |
| `routers/my_orders_any.py` | MEH-3698 — whether «ההזמנות שלי» has anything to show the caller: a product order, a group buy or a surprise bag. … |
| `routers/newsletter_one_click.py` | The RFC 8058 one-click target of the holiday campaign's List-Unsubscribe header (MEH-4210): a mail client's own «unsubscribe» button removes the address with … |
| `routers/oauth.py` | The HTTP face of the OAuth 2.1 server that lets a business owner connect Claude or ChatGPT to her page (owner MCP): GET … |
| `routers/organizers.py` | The public face of a markets / events organizer (kind='organizer', ADR-036): its page (/organizers/{slug}) and the slug list the sitemap reads. … |
| `routers/page_fill.py` | «ספרו לנו על העסק» (MEH-3483): the owner (or the admin, for a business) sends free text and gets a draft of the page fields back. |
| `routers/page_freshness.py` | POST /page-freshness/confirm — the «כן, הכול נכון» button behind the monthly email. … |
| `routers/partner_stores.py` | GET /partner-stores (MEH-4272): the store names the «שמות החנויות» field offers as one-tap suggestions, so the same store is spelled the same way on every … |
| `routers/producer_access_request.py` | POST /producer-access-request — «בקשת גישה» on the sign-up warning: email the owner of the page the warning named (MEH-4096). |
| `routers/producer_claim.py` | Owner-claim link — an admin prepares a DRAFT business with no owner, sends its owner a signed link, and she takes it over with her OWN account and her own … |
| `routers/producer_draft_preview.py` | The two steps between "the admin built a draft page for a business" and "the page is live because its owner said yes" (MEH-3377): a preview link the owner can … |
| `routers/producer_google_profile.py` | The owner's «הפרופיל שלכם בגוגל» tool (MEH-3641): see whether her business is linked to its Google profile, search for it, link or unlink it, and check that … |
| `routers/producer_identity_check.py` | Tell the sign-up form, before the business is created, that this business already has a page on Mehamakor, and (masked) which account holds it, so a staff … |
| `routers/producer_me.py` | — אין כותרת — |
| `routers/producer_me_analytics.py` | The owner's own traffic numbers under /producers/me/analytics: views, WhatsApp clicks and favourites per window, measured on the Israel calendar day. |
| `routers/producer_me_locations.py` | The owner's branches and sale points under /producers/me/locations: list, add, edit (which also sets the primary), delete. |
| `routers/producer_me_review.py` | The steps that put an owner's page in front of an admin, under /producers/me: WhatsApp phone verification (OTP), the kashrut certificate request, the … |
| `routers/producer_me_weekly_summary.py` | Lets a business turn the weekly summary email back on after it was stopped (MEH-3212). … |
| `routers/producer_name_check.py` | Tell the registration form whether a LIVE business already carries the name being typed, so its owner asks for the existing page instead of opening a second … |
| `routers/producer_name_requests.py` | The re-moderated route for changing a business name — owner files a request, the public name holds still, an admin approves or rejects. |
| `routers/producer_owner_detach.py` | Admin «ניתוק בעלים» — unlink a business from its current owner's account so the business can be handed to a new owner (a sale, a change of who runs it). … |
| `routers/producer_owner_invite.py` | Owner invite — an admin builds a business's page end to end, after written consent from its owner, then hands it over: a one-time link on which the owner sets … |
| `routers/producer_owner_invite_existing.py` | Accept an owner invite on an account that ALREADY EXISTS (MEH-3256, grill retro D8). … |
| `routers/producer_recipes.py` | Producer-self CRUD + public read for producer-owned recipes (MEH-589 chunk 2/4 of the producer-recipes epic). |
| `routers/producer_staff.py` | A business invites up to 5 people by email to handle its orders; the invited person signs in with their own account and accepts; … |
| `routers/producer_video.py` | The business video (MEH-339): the owner sets or removes one link, the admin approves, rejects, or sets it directly. |
| `routers/producers.py` | — אין כותרת — |
| `routers/product_describe.py` | «הצעת תיאור» (MEH-3479): Claude suggests a short description for one product; the owner (or the admin, in her place) edits it in the form and only the product … |
| `routers/product_order_business.py` | The business's side of on-site ordering: list the orders sent to it, and act on one — confirm, decline, propose a change, mark ready, hand over, report a … |
| `routers/product_order_buyer.py` | The buyer's side of on-site ordering: ask for a phone code, send an order, read its status, cancel it, accept a change the business proposed, and list one's … |
| `routers/product_order_notes.py` | A business's private notes (MEH-4038): one on an order («אלרגיה לאגוזים»), written by the owner or her order staff, and one on a customer («לקוחה קבועה»), … |
| `routers/product_order_offer.py` | What a business offers for on-site ordering: the owner sets her weekly windows and each product's ordering fields, and anyone can read the resulting order … |
| `routers/product_order_owner_add.py` | The business adds an order it took by phone, WhatsApp or at the stall, through the same order form a buyer uses, so every order is on one list, one prep list … |
| `routers/product_orders.py` | A business's on-site ordering settings: the owner reads and saves them, and an admin marks a business as licensed to sell alcohol. |
| `routers/product_organize.py` | The owner sets the order of her products and sorts them into groups (MEH-3055) — the two things the public page then shows as "her order" and as group chips. |
| `routers/product_restock.py` | «לעדכן אותי» routes (MEH-4000 follow-up, Sapir 29/11): a signed-in buyer asks for, or cancels, one email when a sold-out product is back; … |
| `routers/product_variants.py` | The owner (or an admin) replaces one product's list of sizes or flavours, in the order the page shows them. |
| `routers/public_openapi.py` | GET /openapi-public.json — an OpenAPI 3 description of the public, read-only catalog routes only, served to agents at https://mehamakor.co.il/openapi.json … |
| `routers/registrations.py` | MEH-2763 — on-site sign-ups for events and experiences («איך נרשמים?» = טופס הרשמה באתר). |
| `routers/report_info.py` | "מצאתן טעות בפרטים?" — let a visitor report wrong info on a producer page. v1 emails the admin; no DB row, no auth (MEH-1443). |
| `routers/reports.py` | A signed-in visitor reports a business (MEH-1266) or one of its items — a recipe, an experience, an event or a group buy (MEH-4182) — and the admin works the … |
| `routers/rescue.py` | The rescue-bags pilot API — a business publishes today's or tomorrow's bags (MEH-3702), a buyer reserves one and gets a 4-digit code, the business marks it … |
| `routers/rescue_pilot.py` | Tell the business, before the publish form, which of its pickup points are in a town the rescue-bags pilot is open in (MEH-2921 c). |
| `routers/resend_webhook.py` | Receive Resend's signed delivery events (delivered, bounced, complained, suppressed, failed, clicked) and keep one row each, so a business owner whose address … |
| `routers/review_reply_suggest.py` | «הצעת תשובה» (MEH-3480): Claude drafts a short reply from the business to one review; the owner edits it in the reply box and only her own «שמירה» sends it. |
| `routers/reviews.py` | Producer reviews (1-5 stars + optional body, 10-500 chars). |
| `routers/saved_items.py` | MEH-2557 — save recipes, events and experiences to «המועדפים שלי». |
| `routers/search.py` | Smart-search endpoint for the hero autocomplete + /search results page (MEH-13). |
| `routers/system.py` | — אין כותרת — |
| `routers/upload.py` | Image upload endpoint. |
| `routers/users_me.py` | User self-service endpoints (MEH-16). |
| `routers/whatsapp_webhook.py` | Meta WhatsApp Cloud API webhook receiver — GET verification challenge + POST inbound-message persistence + outbound-status reconciliation, all gated by … |
| `schemas/__init__.py` | Load schemas.py first: its sibling modules import the shared validators from it, and it re-exports them at its bottom (MEH-3270). |
| `schemas/admin_block.py` | Admin moderation switches on a user or a business. |
| `schemas/admin_on_behalf.py` | Request bodies for an admin writing a business's events and experiences: the owner's own create/update shapes plus 'owner_consent', that the business agreed … |
| `schemas/admin_passkey.py` | Request and response shapes of the admin passkey routes (MEH-3305). |
| `schemas/admin_review.py` | Admin review inputs and outputs: kashrut requests and reminders, checklist, review checks, approve / reject / request-changes bodies. |
| `schemas/billing.py` | Response shapes for the billing summary routes (MEH-3181). |
| `schemas/catalog.py` | Categories, cities, delivery areas, locations, offers and products as the API reads and writes them. |
| `schemas/catalog_sync.py` | The owner's catalog connections (ADR-044) as the API reads and writes them: connect a sheet, a connection row, one run's result. |
| `schemas/cities_match.py` | Body and answer of POST /cities/match — a pasted list of city names checked against the canonical city list in one request (MEH-3867). |
| `schemas/community.py` | Users, favourites and reports. |
| `schemas/delivery_time.py` | One rule for «מגיע תוך 3–5 ימי עסקים» wherever it is stored (the business, a delivery zone — MEH-3511): whole business days within bounds, and the shorter end … |
| `schemas/dismissed_hints.py` | MEH-4463: request and response of PUT /producers/me/dismissed-hints (ADR-006 R1). |
| `schemas/events.py` | Events, organisers and the event filters. |
| `schemas/experiences.py` | Workshops (experiences) and their registrations. |
| `schemas/form_fill.py` | The shared «fill the form from text» route (MEH-3740): the owner's free text in, a draft of one dashboard form out. Nothing is saved. |
| `schemas/google_profile.py` | Response shapes for the owner's «הפרופיל שלכם בגוגל» tool (MEH-3641). |
| `schemas/group_buy_counts.py` | The public per-status count behind the /group-buys status tabs, so a tab with nothing in it is not drawn (MEH-3128). |
| `schemas/group_buy_mine.py` | «הקבוצות שלי» — one row per group buy the signed-in person joined (MEH-3609), enough to list it and open its page. |
| `schemas/group_buy_pickup.py` | MEH-3735 — what the business sees at pickup: codes and quantities, and the mark it wrote. Never a name, email or user id (MEH-1651). |
| `schemas/group_buys_requests.py` | Group buys, category requests and business name-change requests. |
| `schemas/holiday_campaigns.py` | Request and response shapes for the admin holiday-campaign routes (MEH-4210). |
| `schemas/identity_check.py` | Body and answer of POST /producer-identity-check — the sign-up form asks whether the business being registered already has a page (MEH-3884). |
| `schemas/leads_sync.py` | The exact shape GET /internal/leads-sync may answer with, so a new field (an email, an owner's name) cannot leak to the leads sheet by being added to a dict … |
| `schemas/market_stands.py` | The «דוכן בשוק» rows a business enters at registration (MEH-4423, business type T9): the market's name, its city and, optionally, the days and hours («שישי … |
| `schemas/menu_import.py` | The menu reader's rows (what the owner reviews) and the publish body (what the owner approved). MEH-3430. |
| `schemas/my_orders_any.py` | The answer of GET /users/me/orders/any (MEH-3698): whether «ההזמנות שלי» has anything to show the caller. |
| `schemas/oauth.py` | The bodies our own consent page sends: the authorize request it read from its address (check and approve), and what the check answers. |
| `schemas/order_cutoff.py` | One rule for «מזמינים עד יום X בשעה HH:MM» wherever a row carries its own cutoff (a pickup point, MEH-3512; … |
| `schemas/owner_chat.py` | The owner-dashboard assistant's request and answer: her chat, the screen she is on and her interface language; … |
| `schemas/owner_detach.py` | Request body for the admin's «ניתוק בעלים» (MEH-3256, grill retro D9). |
| `schemas/owner_invite_existing.py` | Request bodies for accepting an owner invite on an account that already exists (MEH-3256, grill retro D8). |
| `schemas/packaging_stamp.py` | The kashrut stamp printed on a packed product's package (MEH-4254): the owner's input fields, the public read shape («על האריזה: בהשגחת X», only once admin … |
| `schemas/page_fill.py` | «ספרו לנו על העסק» (MEH-3483): the owner's free text in, a draft of the business-page fields out. Nothing is saved by the read. |
| `schemas/partner_stores.py` | Normalise the «נמכר דרך חנויות אחרות» list (MEH-3977): the names of other stores that sell a business's products. … |
| `schemas/password.py` | MEH-305 — Pydantic password field type. |
| `schemas/payment_link.py` | The business's own prepay link inside producers.payment_info (MEH-3895, option A of docs/research/rescue-prepay-2026-11.md): one validator for the write, one … |
| `schemas/producer.py` | The business page, write side: create, admin create, owner update, admin update, plus AVAILABILITY_STATES and normalize_google_place_id, which services import. |
| `schemas/producer_out.py` | The business page, read side: list card, detail, admin and owner views, kashrut certificate ref, Google place id and rating. |
| `schemas/producer_staff.py` | Request and response shapes of the order-staff routes (MEH-3526). |
| `schemas/producer_video.py` | Request and response shapes for the business video (MEH-339). |
| `schemas/product_describe.py` | The request and answer of «הצעת תיאור» (MEH-3479). Every string is capped; nothing here is stored. |
| `schemas/product_order_buy.py` | Request/response shapes for an on-site order: asking for a phone code, sending the order, the buyer's status view, and what a business sends when it acts on … |
| `schemas/product_order_custom.py` | The buyer's custom request («בקשה להזמנה אישית», MEH-4390): a day, how many guests, what she wants in her words, an optional photo, and the same contact and … |
| `schemas/product_order_notes.py` | Request/response shapes for a business's private notes (MEH-4038): the note on one order and the note on one customer. |
| `schemas/product_order_offer.py` | Request/response shapes for what a business offers for on-site ordering: its weekly windows, a product's ordering fields, and the public order menu. |
| `schemas/product_orders.py` | Request/response shapes for a business's on-site ordering settings. |
| `schemas/product_organize.py` | Request bodies for the owner's product order and product groups (MEH-3055). Every list is capped (MEH-3022) and every refusal is Hebrew. |
| `schemas/product_restock.py` | The shape the business page reads for «לעדכן אותי». |
| `schemas/product_variants.py` | The shapes of a product's sizes or flavours: what the owner sends (the whole list, in her order) and what every read returns. |
| `schemas/recipes_outreach.py` | Business recipes, outreach leads and the public suggest-a- business form. |
| `schemas/registration.py` | Request and response shapes for sign-up, login, OAuth, password reset, the owner-claim link and the owner invite. |
| `schemas/rescue.py` | Request/response shapes for the rescue-bags pilot — what a business sends to publish a bag, what a buyer sends to reserve one, and what the three tables … |
| `schemas/rescue_schedule.py` | The shape of a pickup point's weekly surprise-bag routine — what the business sends, what is stored in producer_locations.rescue_schedule, and what the … |
| `schemas/review_reply_suggest.py` | The answer of POST /reviews/{id}/reply/suggest (MEH-3480). |
| `schemas/reviews.py` | Reviews, review invites, owner replies and listing removal. |
| `schemas/schemas.py` | — אין כותרת — |
| `schemas/site.py` | Everything else the site sends or receives: users admin, static pages, profile, search, alerts, chat, stats, newsletter, contact, click tracking, delivery … |
| `sentry.py` | MEH-500: backend Sentry SDK init. |
| `services/access_request.py` | «בקשת גישה» on the sign-up warning: email the owner of the page the warning named, with the requester's name and address and where to add her to the team … |
| `services/account_guards.py` | MEH-3248 — who may be deleted, and through which door. |
| `services/address_line.py` | One printed «street, city» line for every place the site shows or sends: the city is added only when the street a business typed does not already end with it, … |
| `services/admin_audit.py` | One append-only row for every successful change an admin makes: who, what (method + route template), on what, when, from where. |
| `services/admin_category_writes.py` | The admin's create, rename and delete of a category, with the guards that keep the taxonomy safe: a duplicate name, a seeded (system) row, a licensed row, and … |
| `services/admin_create_duplicates.py` | Stop the admin «new business» form from opening a second page for a business we already have. … |
| `services/admin_dashboard.py` | The numbers behind the admin home ('GET /admin/dashboard') and the admin analytics page ('GET /admin/analytics'). |
| `services/admin_digest.py` | One morning email to the admin instead of one email per event. A notice that does not need her action now is written here with 'defer'; … |
| `services/admin_draft_missing.py` | For a draft its owner has claimed («נקלט, בהשלמה»), say what is still missing before she can send it for review, so the admin's follow-up call is about one … |
| `services/admin_passkey.py` | The second factor of an admin account: a passkey (WebAuthn) checked after the password or Google / Apple sign-in, and ten one-time recovery codes for a lost … |
| `services/admin_pending_reminder.py` | The businesses that have waited for approval 2 business days or more, for the admin's morning digest (MEH-4148; one email of its own until then). … |
| `services/admin_producer_emails.py` | Text and HTML bodies of the emails an admin decision sends to a business owner: approved, rejected, changes requested. |
| `services/admin_producer_reads.py` | What the admin business screens READ: the business list with its queue order and per-row enrichment, one business, the licence-expiry list and the … |
| `services/admin_producer_writes.py` | The admin's create and edit of a business (POST /admin/producers and PUT /admin/producers/{id}): slug, categories, delivery areas, the editorial pick, the … |
| `services/admin_settings.py` | Read and write the admin toggles kept in 'admin_settings' ('GET/PUT /admin/settings', 'GET/POST /admin/settings/vacation'). |
| `services/admin_user_writes.py` | The admin's changes to one account: the role change (with the linked-business and super-admin refusals), the block toggle (which hides a live business left … |
| `services/agent_usage.py` | Count how often AI assistants call the site's MCP servers: one row per Israel day × server × client family (every POST) or tool (every tool call), in … |
| `services/ai_budget.py` | One site-wide daily ceiling on paid AI calls, per model tier (MEH-3498). Above it every generation tool answers as if the key were missing: the chat gives its … |
| `services/ai_text.py` | One short plain-text answer from Claude, and the claim filter, for the owner-side suggestions: a product description (MEH-3479) and a review-reply draft … |
| `services/analytics.py` | Analytics tracking + metrics helpers for feature/producer-analytics. |
| `services/analytics_rollup.py` | Roll the raw producer analytics rows ('producer_page_views', 'producer_whatsapp_clicks') up into one anonymous row per (business, Israel day) in … |
| `services/approved_edit_moderation.py` | MEH-3261 — once a business is approved its public text and photos go live with no review. … |
| `services/auth_emails.py` | Email senders for the auth flows. |
| `services/auth_notifications.py` | WhatsApp + email notifications for the producer-registration flow, plus the admin-facing recipe-submission ping (MEH-1000) that reuses the same admin channel … |
| `services/auto_reply_watchdog.py` | Periodic scan of recent inbound WhatsApp messages; auto-replies when outside business hours or vacation mode is active. |
| `services/availability_validation.py` | Server-side guards shared by every availability_state write path — value membership, the allowed-transition matrix, and the vacation return-date rules … |
| `services/billing_ledger.py` | Write the billable-events ledger: one row when a business gets a booking through the site, and a void when that booking is cancelled in time. … |
| `services/billing_start_signal.py` | On the 1st of each month, read the month that just ended and email the admin «הגיע הזמן» when enough businesses were over the paid threshold enough months in … |
| `services/billing_summary.py` | Read the billable-events ledger: what one business got through the site in a month, and — for the admin — which businesses passed the results threshold and … |
| `services/bio_generator.py` | Drafts a Hebrew business description of up to BIO_MAX_CHARS from the owner's three answers plus what the site already knows about the business (name, city, … |
| `services/booking_cancellations.py` | When bookings stop being real, cancel them and tell the people who made them (D1 of the 14/11 grill retro, MEH-3227): 1. … |
| `services/business_identity.py` | The one answer to «is this already a business we have?». Compares the strong identity signals (phone, email, Instagram, website, Facebook) of a business being … |
| `services/business_name_key.py` | The one comparison key for a business name: lower-case, no quote marks or invisible characters, single spaces. «ג׳חנון» and «ג'חנון» get the same key. |
| `services/capabilities.py` | The one place that answers "what may this business do?" — so no route reads 'producer.plan' or a billing column on its own. … |
| `services/catalog_ingest.py` | The one pipeline of ADR-044: apply a snapshot of a catalog source (a sheet, a CSV, a store) to a business's products under the change policy of ADR-044 §4, … |
| `services/catalog_platform.py` | Say, from a business's website link alone, which platform its catalog lives on (mypips, Wix, Shopify, yummi, its own site...) and which import path fits it. … |
| `services/catalog_sources.py` | The Sheet / CSV door of catalog sync (ADR-044 §8 phase 2): turn a Google Sheets link into its CSV export, fetch it safely, and parse a CSV (from that fetch or … |
| `services/category_slug.py` | Produce the stable ASCII identity for a category row, server-side, so 'categories.slug' can be NOT NULL without any writer having to remember it. |
| `services/cert_badges.py` | Which certificate badges (organic, olive oil) and which «בעונה» badge a business shows today, set on a page of producers in one query. |
| `services/chat_business_context.py` | The facts the site chat answers from when a question names ONE business (MEH-3481). … |
| `services/chat_business_extras.py` | The business-page facts added after the chat first learned a business (MEH-3510): delivery zones with several days per city (MEH-3484), the next delivery date … |
| `services/chat_db_tools.py` | Four bounded, parametrized, read-only Postgres queries the site chat can run to answer live-data questions (counts, producers by category/city, site stats, … |
| `services/chat_feature_coverage.py` | For every tool in frontend/lib/business-features.js, say whether the site chat's knowledge covers it — so a new tool cannot ship while the chat still answers … |
| `services/chat_intent_router.py` | Decide, per user message, whether the site chat should answer from live data (one of four bounded DB tools) or from the fixed system-prompt knowledge. … |
| `services/chat_site_knowledge.py` | The prompt paragraph that tells the AI assistant which tools a business gets — built from the site's own tool registry, not written by hand, so a new tool … |
| `services/city_centroid.py` | Answer "where is this town?" from the seeded 'cities' table, so a business that gave only a town (no street address) still gets a usable, approximate map … |
| `services/claim_phone_code.py` | The WhatsApp code that proves a /v/ preview-link holder has the business's phone before the draft is handed over (MEH-4370, Sapir 06/12/2026: «כמו גוגל … |
| `services/cloudinary_usage_alert.py` | Once a day, read how much of the Cloudinary plan's monthly credits is spent and email the admin at 75% or more, so the plan is upgraded or the traffic found … |
| `services/content_notifications.py` | Email notifications for recipe and kashrut moderation, and for reviews. |
| `services/content_publish.py` | Put a recipe or an experience on the site: the one place that does it, called by the admin's «אישור» and by the auto-publish of an item the AI really approved … |
| `services/course_meetings.py` | MEH-3898 — a course: one experience that meets several times (a 5-meeting cheese-making course), with ONE sign-up for all of them. … |
| `services/credential_probes.py` | Ask WhatsApp Cloud API and Resend, on a schedule, whether the keys the product sends with still work, so a dead or missing key is seen by the uptime cron … |
| `services/cuisine_filter.py` | The «סגנון מטבח» listing condition (?cuisine= on GET /producers, MEH-4368): a business that declared ANY of the asked styles (OR within the axis, AND with … |
| `services/customer_questions.py` | The questions customers usually ask a business of a given category (is it kosher, what does it cost, how do I pay, allergens, ingredients, storage), and which … |
| `services/date_rules.py` | One rule for "an event or experience date may not be in the past" (D6 of the 14/11 grill retro, MEH-3224), read by both routers. |
| `services/delivery_validation.py` | Guard the MEH-1255 delivery-exclusion invariant on PATCH-style producer updates: an exclusion list ("לכל הארץ חוץ מ:") is only legal while delivery_nationwide … |
| `services/delivery_waitlist.py` | The one owner of the waitlist's two writes — adding an entry (POST /producers/{id}/delivery-waitlist, routers/producers.py) and the once-only email fan-out … |
| `services/delivery_waitlist_requests.py` | What the three public delivery-waitlist routes do with a request: join a business's per-city waitlist (with the «אשמח לארח» host confirmation), confirm … |
| `services/delivery_zones.py` | Write a business's named delivery zones and copy each zone's days, minimum, fee and free-delivery threshold onto the delivery_areas rows of its cities. |
| `services/description_writer.py` | Suggest a short Hebrew description for one product from what the owner already typed (name, group, price, current description). … |
| `services/dietary_scope_conflict.py` | MEH-3982 — name the categories that contradict a business's «טבעוני / צמחוני: כן» answer (honey, dairy, eggs, meat, fish are animal products) or «אין גלוטן … |
| `services/dismissed_hints.py` | Dashboard tips an owner marked «לא רלוונטי לעסק שלנו» (MEH-4463). |
| `services/draft_merge_emails.py` | The two emails of the draft-twin flow (MEH-3865): the admin hears that a business sent for review looks like a draft she prepared, and the owner hears that … |
| `services/draft_merge_policy.py` | What survives when an admin-prepared draft is moved to the owner who registered the same business herself (MEH-3865): column by column of 'producers', and … |
| `services/draft_preview.py` | The signed token behind a draft business's read-only preview link (MEH-3377): decode only. Since MEH-3896 the app sends short codes and mints no JWT; … |
| `services/draft_twins.py` | Find the admin-prepared draft (ownerless, status 'draft') that is the same business as one its owner registered herself, and say WHY they match, so the admin … |
| `services/email.py` | Email delivery via Resend HTTP API. |
| `services/email_branding.py` | The brand header shared by every HTML email (MEH-2834 PR 2). |
| `services/email_change_guard.py` | The password gate on an account-email change (PATCH /users/me): a per-ACCOUNT cap on wrong passwords, and the messages for an account that has no password at … |
| `services/email_failure_digest.py` | A business owner whose email bounced, was marked as spam or is on Resend's suppression list becomes one line in the admin's morning digest, so a business that … |
| `services/email_layout.py` | The ONE branded frame every email is sent in (MEH-3587). Logo on the public origin, white card on the site's warm background, RTL, viewport, the green heading … |
| `services/email_outbox.py` | The durable email queue. A caller writes the email with 'enqueue_email' in the same transaction as the thing that caused it; … |
| `services/experience_interest.py` | MEH-4019 — a workshop «בתיאום מראש» (no fixed date). While it has no upcoming date, «אני רוצה להשתתף» stores an 'interested' row instead of a sign-up, and the … |
| `services/experience_moderation.py` | AI pre-moderation for community-submitted experiences. |
| `services/experience_notifications.py` | Email notifications for the experiences moderation flow. |
| `services/experience_sessions.py` | MEH-3441 (stage 2 of MEH-3264) — a recurring workshop's dates. An owner lists dates (date + time); … |
| `services/farmer_declaration.py` | Server-side gate + record for the grower declaration («גידלתי בחלקתי בלבד») at producer registration, apart from the licensing declaration (declared_at / … |
| `services/form_fill_windows.py` | The hand-over windows of an order-setup draft (MEH-3752): keep a window only when the text names its day and states its hours (a clock time, an hour number, … |
| `services/form_filler.py` | The shared «fill the form from text» engine (MEH-3740): an owner pastes free text and gets a DRAFT of one dashboard form back. … |
| `services/freshness_month_numbers.py` | Last calendar month's numbers for the one monthly owner email on the 1st (MEH-3194, Sapir 24/11: one monthly touch, value before any bill): bookings through … |
| `services/google_code_exchange.py` | Swap the one-time authorization code from our own Google button (GIS code client, popup, redirect_uri "postmessage") for a Google-signed ID token, and accept … |
| `services/google_profile.py` | The owner's «הפרופיל שלכם בגוגל» tool: search Google for her own profile, decide whether a picked profile is hers (name or phone matches the business), and … |
| `services/group_buy_capacity.py` | What a group buy may still take — people, units, an open/closed switch — and who is told when a place frees (MEH-3592). |
| `services/group_buy_delist.py` | When an admin takes a business off the site, cancel its live group buys and tell their participants (MEH-2498). |
| `services/group_buy_expiry.py` | Close every open group buy whose deadline passed below its minimum, and tell each participant it is not going ahead (MEH-3287). |
| `services/group_buy_goal_flap.py` | A funded group buy can drop below its minimum when someone leaves, and then cross it again. … |
| `services/group_buy_no_show.py` | MEH-3735 — «לא הגיע» for group buys, the rescue mechanism's sibling. Each participant has a pickup code; … |
| `services/group_buy_notifications.py` | Tell both sides that a group buy reached its goal — the business that it is funded and by how many participants, each participant that they should reach out … |
| `services/group_buy_pickup_place.py` | The branch a group buy is picked up from (MEH-3610): check that a chosen branch is the business's own, and render it as public as the business made it. |
| `services/group_buy_pickup_reminder.py` | The reminder before pickup (MEH-3610): once per funded group buy, the evening before its pickup window, each participant gets the time, the place and the notes. |
| `services/group_buy_pickup_text.py` | The pickup / delivery lines a group-buy email carries («מועד איסוף: יום שישי 4.12, 09:00–13:00»), in Israel time. |
| `services/group_buy_pricing.py` | The one owner of "what does a unit cost in this group buy" (slk item 2, price tiers). … |
| `services/group_suggester.py` | Suggest product groups for a business's ungrouped products with Claude, from their names. … |
| `services/hebrew_calendar.py` | The Israeli days of rest (Shabbat and the festival days) and the wall-clock windows around them, computed from the Hebrew calendar for any year, so nobody … |
| `services/holiday_campaigns.py` | Send an approved holiday campaign (MEH-4210) by email to every newsletter subscriber whose consent is recorded, once, at its time, never on Shabbat or a … |
| `services/holiday_campaigns_job.py` | Run services/holiday_campaigns.send_due every hour from 10:00 to 19:00 on the Israel clock (MEH-4210), so a campaign never leaves at night and a restart costs … |
| `services/identity_nightly_scan.py` | Once a night, compare every real business with every other one and email the admin ONE list of the pairs that look like the same business and were not … |
| `services/image_mirror.py` | Keep a copy of every uploaded Cloudinary image in Cloudflare R2, in the site's fixed crops and widths (WebP), so the site can show it from img.mehamakor.co.il … |
| `services/image_ownership.py` | A user may store only Cloudinary photos SHE uploaded. Uploads land in a per-uploader folder ('mehamakor/u/<owner_key>/'); … |
| `services/image_refs.py` | Answer "does any row still use this Cloudinary asset?" so a cleanup never destroys a photo another business (or user) still shows. |
| `services/indexnow.py` | Tell Bing (and every IndexNow engine) within seconds that a public page on mehamakor.co.il appeared, changed or disappeared. … |
| `services/invite_gate.py` | An owner invite goes out only for a page that could have been approved: at least one photo. … |
| `services/job_heartbeat.py` | Give every APScheduler job a Sentry Crons heartbeat. When a job stops running (the scheduler did not start after a deploy, the thread died, a run hangs), … |
| `services/job_staleness.py` | Free replacement for the Sentry cron monitors the $0 plan does not allow. Every @heartbeat job records its last successful run; … |
| `services/kashrut_cert_proxy.py` | Decide which kashrut certificates a public page may show, and stream one of them from Cloudinary without ever handing out its address. |
| `services/kashrut_cert_reader.py` | Read a kashrut (or other) certificate photo with Claude and return what is printed on it — issuing body, level, business name, expiry — plus whether that name … |
| `services/kashrut_filters.py` | The «מהדרין ומעלה» and «חלבי · בשרי · פרווה» listing conditions (?kosher_level, ?kashrut_dairy on GET /producers). |
| `services/kashrut_grant.py` | Turn a kashrut badge on for a business, with the expiry printed on its certificate. … |
| `services/kashrut_status.py` | «בלי תעודת כשרות» (MEH-4476): the owner's own statement that her business has no kashrut certificate, and the three answers the chat and the AI apps give … |
| `services/leads_sync.py` | One snapshot of every business on the site, shaped for the leads Google Sheet, so the sheet follows the site without anyone copying status by hand (MEH-4310). |
| `services/license_validation.py` | Single source of truth for the conditional-required check on 'producer_license_number'. … |
| `services/listing_extra_filters.py` | Two narrowing filters of GET /producers that live outside producer_listing.py: ?allergen_free (MEH-4360, «התאמה אישית») and the semantic fallback's 'ids' … |
| `services/mcp_activities.py` | The five read-only "what is on" tools of the public MCP server: upcoming events, experiences (workshops, tours), open group buys, today's rescue bags and … |
| `services/mcp_apps.py` | The MCP Apps view (the 'io.modelcontextprotocol/ui' extension) for search_businesses: a 'ui://' HTML resource that hosts which support MCP Apps (Claude, … |
| `services/mcp_business_out.py` | What an AI agent reads about a business and its products, taken from the same payload the business page renders (ProducerDetailOut, ProductOut), plus the … |
| `services/mcp_confirm_token.py` | The confirm token of an MCP write tool: a preview hands it out, and only a confirm call that carries it, for the same subject, within CONFIRM_TTL, goes through. |
| `services/mcp_customer_orders.py` | The order tools of the customer MCP server: an AI app a customer connected to her own account can list and read her orders, send an order, cancel one, and … |
| `services/mcp_customer_tools.py` | The customer MCP server (/api/mcp/customer): what an AI app a customer connected to her own account may read or do: the public catalog tools behind her … |
| `services/mcp_directory.py` | The three read-only tools of the public MCP server: search the approved businesses, read one business, list the categories. … |
| `services/mcp_orders.py` | The two read-only order tools of the public MCP server: a business's order menu (what can be ordered, sizes, prices, the free pickup and delivery slots, the … |
| `services/mcp_output_docs.py` | One sentence for every field an MCP tool returns, sent to the AI app as the tool's 'outputSchema' (MCP 2025-06-18). … |
| `services/mcp_owner_orders.py` | The order tools of the owner MCP server: an AI app the business owner connected can list her orders, read one, and confirm, decline or propose a change to one … |
| `services/mcp_owner_page.py` | The page tools of the owner MCP server (/api/mcp/owner): what an AI app the owner connected may read about HER page and products. … |
| `services/mcp_owner_page_writes.py` | The page write tools of the owner MCP server: order hours, special dates, payment and delivery costs; a pause or vacation; … |
| `services/mcp_owner_tools.py` | The tools of the owner MCP server (/api/mcp/owner): what an AI app the business owner connected may read or do on HER page. … |
| `services/mcp_paging.py` | One way for every MCP list tool to page: an 'offset' argument and a 'next_offset' answer, so an agent can see every row a visitor sees. |
| `services/mcp_protocol.py` | What our MCP servers have in common: the public directory tools and their schemas, McpServer (a server's tools, handlers, instructions), and call_tool, which … |
| `services/mcp_sdk.py` | Runs our MCP servers on the official Python MCP SDK ('mcp' 2.x): the SDK speaks the protocol (initialize, tools/list, tools/call, ping, both the 2025 … |
| `services/mcp_search_args.py` | The filters search_businesses offers an AI agent, each mapped to the axis of the public business list it sets (services/search_service.py SearchFilters), and … |
| `services/mcp_transport.py` | The HTTP checks every MCP route here runs before the SDK sees the request: the Origin and MCP-Protocol-Version checks the Streamable HTTP transport asks for, … |
| `services/menu_reader.py` | Read a business's menu / price list (photos or a PDF) with Claude and return product ROWS for the owner to review. Nothing is saved here. |
| `services/moderation_common.py` | The parts the AI pre-moderation services share: building the Anthropic client, reading the JSON verdict out of a reply, and the fast-model call with its … |
| `services/moderation_fail_open.py` | MEH-2352: make a moderation fail-open visible. |
| `services/moderation_prompt.py` | MEH-2350: wrap user-submitted text as data before it reaches a moderator. |
| `services/moderation_schemas.py` | MEH-2351: JSON schemas for the moderation calls' structured outputs. |
| `services/natural_search.py` | Read a typed search the way a person means it: «משלוח שמן זית אשדוד» is a product (שמן זית), a place (אשדוד) and a way to receive it (משלוח) — not four words … |
| `services/newsletter_sync.py` | Mirror newsletter subscribers into Resend Contacts (MEH-2611). |
| `services/next_handover.py` | The coming pickup or delivery dates of one pickup point or one delivery area, each with the moment it stops taking orders, so the business page, the WhatsApp … |
| `services/nightly_reported.py` | What a nightly admin scan shares: one advisory lock so two processes never queue the same digest lines, and the list of cases already reported, kept as a JSON … |
| `services/oauth_clients.py` | Who may ask a business owner for a connection: the AI apps (Claude, ChatGPT) that reach the owner MCP server. … |
| `services/oauth_connections.py` | The AI apps connected to a person's account, for her settings page, and disconnecting one there (deletes the grant, so its tokens stop on the next call, the … |
| `services/oauth_refusals.py` | So a new AI assistant is never missed: when an app that is not on the allowlist tries to register (POST /oauth/register), log it and put one line in the … |
| `services/oauth_server.py` | The OAuth 2.1 authorization server behind the owner MCP server, as the MCP authorization spec (2025-11-25) asks: the two metadata documents (RFC 9728, RFC … |
| `services/oauth_verifiers.py` | OAuth provider verification + Google avatar re-host. |
| `services/offer_supply.py` | Which businesses have something on today besides their products: a surprise bag today, an open group buy, an upcoming event, a listed experience (MEH-3824). … |
| `services/onboarding_day30_numbers.py` | The numbers block of the day-30 onboarding email («חודש איתנו»): the business's last 30 days of page views, WhatsApp clicks, contact clicks and saves, so the … |
| `services/onboarding_followup.py` | Daily-scheduler entry point for the 4 onboarding follow-up emails (Day 2 / 5 / 10 / 30 after producer registration). … |
| `services/one_time_secret.py` | The one way the site mints, stores and checks a one-time secret: a link token sent by email, or a six-digit code sent to a phone. … |
| `services/open_saturday.py` | «פתוח בשבת» (?open_saturday=true on GET /producers, MEH-4475): a business whose own hours, or the hours of one of its locations, give a time on Saturday, or … |
| `services/ops_alert.py` | Send a technical alert (a job that stopped running, pages nobody confirmed) to Sentry as one tagged warning, where the daily Claude check reads it, instead of … |
| `services/order_access.py` | Who may handle a business's orders: its owner, or a staff member with an active 'producer_staff' row on a business that still has an owner. … |
| `services/order_date_filter.py` | «למתי?» on the businesses list (MEH-4074): which businesses a buyer can really order from for one Israel date — they take orders on the site and the slot … |
| `services/order_delivery_days.py` | MEH-4207: which delivery slots reach the buyer's city. A city in a zone with hours of its own gets only those; … |
| `services/order_places.py` | The place of an order slot (MEH-4180): which pickup point or delivery zone a slot and an order belong to, the points the order menu lists, and the text kept … |
| `services/outbound_guard.py` | Outside production, no message reaches a real person. Every channel that can reach a person asks this module first, so the protection comes from the … |
| `services/outreach_lead_registration.py` | Mark an outreach lead «registered» when its owner signs up through the lead's prefill link (MEH-3026 F11) — until now the pipeline status never moved, so the … |
| `services/own_business.py` | One rule for every way of buying: a business buys from other businesses like any customer, never from itself (MEH-3691). … |
| `services/own_page_link.py` | Refuse an owner save that points the business's own website or order-form link back at Mehamakor (a loop: the button reopens the same page). |
| `services/owned_merge_policy.py` | What survives when the admin merges a second page of a business into the page that stays, when BOTH have an owner (MEH-3885). … |
| `services/owner_assistant.py` | What the owner-dashboard assistant knows and may do: the prompt (every dashboard screen, the edit cards it links to), the owner's own business state (status, … |
| `services/owner_attention.py` | The «מה ממתין לטיפול» card on the business dashboard home (MEH-3108): what is waiting for the owner right now — reviews with no reply, new sign-ups to her … |
| `services/owner_detach.py` | The one mail of the admin «ניתוק בעלים» action: tells the former owner that her account is no longer linked to the business and that the account itself stays. |
| `services/owner_invite_google.py` | Let a FRESH Google sign-in stand in for the email code when a signed-in account accepts an owner invite (MEH-3675, Sapir's choice 22/11: «כן, רק בכניסה טרייה»). |
| `services/owner_page_writes.py` | The owner's product create/update and availability (pause, vacation) saves, as functions both the dashboard routes and the owner MCP tools call, so an AI app … |
| `services/owner_products.py` | The owner's own product rows: the lookup that keeps a draft (the admin import's until approved) and another business's product out, and the rules a product … |
| `services/owner_tomorrow_email.py` | MEH-3962 — the evening before, each business with orders for tomorrow gets one email «מחר אצלכם»: every accepted order with its hour, first name and items, … |
| `services/packaging_stamp.py` | The review status of a product's package stamp (MEH-4254): any owner change to the body name or the stamp photo sends it back to 'pending', so nothing an … |
| `services/page_filler.py` | Read what an owner wrote about her business and return a DRAFT of the page fields (MEH-3483). Nothing is saved here. |
| `services/page_freshness.py` | The monthly "is everything on your page still correct?" email to a live business's owner, and the signed link whose «כן, הכול נכון» stamps … |
| `services/page_freshness_digest.py` | Once a week (Sunday, Israel clock) report to Sentry (ops_alert, MEH-3705; email to the admin when Sentry is off) the live pages whose owner has not confirmed … |
| `services/password_policy.py` | MEH-305 — Password policy validation service. |
| `services/pending_nudge.py` | Daily-scheduler entry point for the nudge emails sent to a business that registered but has not reached the review queue. … |
| `services/phone_reverify.py` | A business that changes its WhatsApp number loses its phone verification, and any code sent to the old number stops working. |
| `services/pickup_schedule.py` | Keep a location's pickup schedule consistent after a write: a branch holds no pickup days or cutoff, and the stored cutoff is a day and a time together or … |
| `services/prep_other_tools.py` | The group buys and surprise bags that land on each day of the owner's «מה להכין» week, so the orders tab is one place for the day's work (MEH-4462, Barn2Door … |
| `services/prepay_copy.py` | How a bag paid ahead through the business's own link (MEH-3895) is described in the reservation emails: the buyer's code email and its reminder, and the … |
| `services/prepay_refunds.py` | When money may have been paid ahead through the business's own link (MEH-3895) and the thing it paid for is gone, the business is told what to return: a … |
| `services/price_on_request.py` | MEH-4423 — «מחיר בפנייה» on a workshop or an event: keep the flag and the price from saying two things at once. … |
| `services/pricing_reader.py` | «ספרו במילים» on the pricing calculator (MEH-4124, 6/12): an owner writes her costs in her own words, or pastes the post she was asked for a price on, and … |
| `services/producer_approval.py` | What approving a business page does to its row: slug guard and minting, the approvable-state check, applying the approved state and persisting it with … |
| `services/producer_catalog.py` | The small public catalog reads (total count, one random business) and the request checks of GET /producers. |
| `services/producer_detail.py` | Load one public business page (by slug or by id) and build the ProducerDetailOut it answers with. |
| `services/producer_duplicates.py` | Tell the admin producers list, per row, whether ANOTHER business in any status shares its name or its phone, so «כפילות?» sees a draft's self-registered twin … |
| `services/producer_images.py` | The one answer to "which of this business's photos stands for it" on a card, a row or a share preview: the first non-blank entry of 'producers.images', … |
| `services/producer_insights.py` | The counting rules behind the business dashboard's numbers — page views, search appearances, WhatsApp clicks, other contact clicks and new followers — in ONE … |
| `services/producer_listing.py` | Producer listing query builder. |
| `services/producer_me_writes.py` | The owner PUT /producers/me write helpers — delivery areas, the active offer, the second phone, the gallery rules, the per-producer advisory lock, the … |
| `services/producer_owner_update.py` | The owner's save of her own business card (PUT /producers/me): the writable-field set, the delivery/offer/category writes, and the admin pings that follow a … |
| `services/producer_queries.py` | Producer query helpers — pure ORM utilities used by the producers router. |
| `services/producer_recipe_moderation.py` | Claude Haiku pre-check on producer-submitted recipes before they enter the admin queue (MEH-589 chunk 2/4). |
| `services/producer_risk.py` | Anthropic-Haiku-backed signup risk score (0-100) + one-sentence Hebrew reasoning, written to producers.risk_score / producers.risk_reasoning asynchronously … |
| `services/producer_video.py` | Turn a pasted video link into (provider, key) and back into the one canonical URL the site links or embeds, and decide which video a business page shows. |
| `services/product_daily_stock.py` | Daily stock: how many units of a product (all its variants) or of one variant were already ordered for a pickup day, how many are left, the refusal of an … |
| `services/product_import.py` | Turn a list of rows from a business's existing store (first source: mypips) into DRAFT products for that business. … |
| `services/product_lead_days.py` | Refuses an order whose pickup day, on the Israel clock, is sooner than a product's 'products.lead_days' allows: the pickup's day must be at least today + … |
| `services/product_order_actions.py` | Everything that happens to an order after it was sent: the buyer cancels or accepts a proposed change; … |
| `services/product_order_buyer_scope.py` | Which product orders belong to a signed-in buyer: the ones she placed while signed in, and the ones placed as a guest to the phone her account has verified. … |
| `services/product_order_clock.py` | The clock an order's timers run on: hours that are counted only outside Shabbat and the festivals (Sapir, 14/11: «שעון 24 השעות נעצר אז לכולם»), and the … |
| `services/product_order_create.py` | Write one buyer's order request: check that the business takes orders, that the slot, the products and the delivery are still real, price everything from the … |
| `services/product_order_custom.py` | Write a buyer's custom request («בקשה להזמנה אישית», MEH-4390): an order with no lines, for a whole day with the hour agreed later, at an estimate of 0 that … |
| `services/product_order_customer_messages.py` | «מה הלקוחות מקבלים» — the exact messages a customer gets about an order from this business, rendered from the same template bodies and builders the sender … |
| `services/product_order_customers.py` | «הלקוחות שלכם» — who ordered from a business through the site, one row per customer: the name on their latest order, the phone, how many orders, what they … |
| `services/product_order_delivery.py` | Decide whether a business delivers an order to a city, and what the delivery costs, from the delivery facts the business already keeps. |
| `services/product_order_guards.py` | Rules about orders that other parts of the app must respect. Today one: a business with an open order cannot be hard-deleted. |
| `services/product_order_handover.py` | The hour a business agrees for a day order («יום שלם, השעה בתיאום») when it confirms it: checked, then stored in product_orders.handover_start/end (naive UTC). |
| `services/product_order_history.py` | «היסטוריית ההזמנה» — one order's status changes, oldest first, with who made each one, for the business's order card. |
| `services/product_order_menu.py` | The two reads that both the public order menu and the order route need: whether a business takes orders, and the slots it offers now. |
| `services/product_order_menu_view.py` | The order menu of one business as a buyer reads it: the products on the menu, the daily stock, the offered slots and the pickup points. … |
| `services/product_order_month.py` | How many product orders a business handed over in one Israel calendar month, and their value, for the dashboard's «החודש הגיעו דרך האתר» line (MEH-3980). |
| `services/product_order_outbox.py` | The messages an order owes: written in the same transaction as the status move that causes them, and sent later by the dispatcher, with retries, so a message … |
| `services/product_order_paid.py` | MEH-3962 — the business marks that the buyer paid it, or takes the mark back (a mis-tap on a phone), and the list's «לא שולם» filter. |
| `services/product_order_phone.py` | Prove that a buyer holds the phone she orders with: issue a one-time code, count wrong tries, and consume the code when the order is written. |
| `services/product_order_privacy.py` | What happens to a buyer's orders when she deletes her account: the open ones are cancelled, and every one of them loses her name, phone, address, note and … |
| `services/product_order_quote.py` | The price of an order before it is sent: the goods at the price the order route will store, the delivery fee for the buyer's city, and the total — so the … |
| `services/product_order_repeat.py` | A buyer's weekly repeat of an order (MEH-3933): start one from her order, stop one (her, the business, or three skipped weeks in a row), and make next week's … |
| `services/product_order_repeat_job.py` | Run the weekly-repeat orders (MEH-3933) every hour from 09:00 to 20:00 on the Israel clock, so a restart costs at most an hour and no email about a repeat … |
| `services/product_order_slots.py` | Turn a business's weekly ordering windows into the concrete time slots a buyer can pick in the coming days. |
| `services/product_order_state.py` | The one place an on-site order changes status. It says which moves are allowed, who may make each one, and writes the log row for every move it makes. |
| `services/product_order_sweeper.py` | Close the requests nobody answered in time: a 'pending' or 'change_proposed' order past its 'expires_at' becomes 'expired', moved by the system, and the buyer … |
| `services/product_order_views.py` | Turn an order row into what its two readers may see: the buyer (opened with a token: phone masked, no street address, the pickup code only while it is usable) … |
| `services/product_organize.py` | One implementation of product groups and product order for a business, shared by the owner's routes (/producers/me/...) and the admin's … |
| `services/product_photo_reader.py` | Look at ONE photo the owner attached in her dashboard assistant and suggest a product name and a short description, or say the photo is a menu. … |
| `services/product_restock.py` | «לעדכן אותי» (MEH-4000 follow-up, Sapir 29/11): who may ask to hear when a product is back, how many wait for each product, and the one email each of them … |
| `services/product_source.py` | «מבית» — what a product's page may say about the business that makes it: that business's name and slug, only while it is a live business (approved, not an … |
| `services/product_source_match.py` | Find products that look like another business's: the product's name, description or ingredients name a live business on the site by its name, Instagram, … |
| `services/product_source_scan.py` | Once a night, find where one business on the site seems to sell another's products, and put each case not reported before in the admin's 08:00 digest («כדאי … |
| `services/product_tags.py` | Keep 'product_tags' in step with a product's diet ticks when the business saves her product (MEH-4237 §6, part A dual-write). |
| `services/product_variants.py` | The rules every surface shares about a product's sizes or flavours: which variants can be ordered, what one unit of each costs, and which variant an order … |
| `services/product_weekdays.py` | Refuses an order whose slot falls, on the Israel clock, on a day one of its products is not made ('products.available_weekdays', the bitmask of … |
| `services/push.py` | MEH-54: Web Push notification sender (VAPID-based). |
| `services/registration_emails.py` | 1. to the visitor: her sign-up was taken, with date, time, place, who hosts it and the «ביטול ההרשמה» link; 2. … |
| `services/registration_reminders.py` | The evening before an event or a one-off workshop, each person who signed up on the site gets one reminder with the time, the place and her cancel link … |
| `services/registration_waitlist.py` | A full event or one-off workshop takes a waitlist through the same on-site form (MEH-3314). … |
| `services/registrations.py` | - registered_counts(): active on-site sign-ups per item, in ONE query for a whole list (the list routes would otherwise go N+1); … |
| `services/reply_writer.py` | Draft a short, polite Hebrew reply from a business owner to one customer review (MEH-3480). The owner edits it and sends it herself. |
| `services/report_notifications.py` | Tell the admin, by email, that a business was just reported (D12 of the 14/11 grill retro, MEH-3223). … |
| `services/rescue_business_emails.py` | The business hears about each surprise-bag reservation: one email to every owner login with the quantity, the pickup code and the window, so the counter knows … |
| `services/rescue_digest.py` | At pickup_start, send one WhatsApp message per rescue offer to the BUSINESS, listing the day's pickup codes and how many bags each one is for, so the counter … |
| `services/rescue_emails.py` | One email per reservation with the pickup code, what is paid at the counter, the pickup window and address, and the free-cancel cutoff. … |
| `services/rescue_items.py` | The single-item half of publishing a rescue offer (MEH-4421): who may name which product, what the struck regular price is, and how many offers one pickup … |
| `services/rescue_no_show.py` | MEH-3226 (D4 of the 14/11 grill retro) — the buyer hears about every no-show the business marks, so a block never arrives as a surprise: the first mail says … |
| `services/rescue_notify.py` | Queue what the rescue-bags routes tell people after a commit: the follower alert on a bag for today, the buyer's reservation and cancel emails, and one email … |
| `services/rescue_payment.py` | The business marks a surprise-bag reservation as paid ahead, or undoes the mark (MEH-3897). … |
| `services/rescue_reads.py` | What the surprise-bag (rescue) screens read: today's public list, the buyer's own reservations, the business's orders and bags of the day, the business's … |
| `services/rescue_reminders.py` | MEH-3702 — on the morning of the pickup day, remind every buyer who reserved a bag on an EARLIER day: the code, the window, the free cancel. … |
| `services/rescue_routine_writes.py` | The rules behind the weekly-routine routes under /producers/me/rescue (MEH-3703): find the caller's own pickup point, save or stop its routine, skip or … |
| `services/rescue_schedule.py` | Turn each pickup point's weekly routine into ordinary rescue_offers rows for the days buyers can reserve (today and tomorrow), and keep the routine itself: … |
| `services/rescue_writes.py` | The state changes behind the rescue-bag write routes: cancel a whole offer, reserve, hand over, no-show, buyer cancel, review, clear a no-show block, record … |
| `services/resend_client.py` | One place that configures the Resend SDK: the API key, and a 10 s HTTP timeout instead of the SDK's 30 s default. … |
| `services/resend_verify_cap.py` | A per-ACCOUNT cap on POST /auth/resend-verify, on top of the route's per-IP limit, so rotating IPs cannot flood one inbox (MEH-2906). |
| `services/retention_purge.py` | Enforce the retention windows the privacy policy promises (Sapir's ruling 05/09, wording live via #3457): raw business-page views and WhatsApp clicks are kept … |
| `services/retired_slugs.py` | MEH-2528 — tombstones for public business URLs ('retired_slugs'). |
| `services/review_conflicts.py` | Keep a review out of the public list and the rating once its author has a conflict of interest with the business: she now owns it, or she owns a business … |
| `services/review_invite.py` | The one builder of a business's «request a review» URL — the verified-review link ('?rt=<30-day invite token>') that the owner shares from her dashboard and … |
| `services/review_ordered_here.py` | Which reviewers of one business received an order from it through the site, so their review shows «הזמנה דרך מהמקור» (Amazon «Verified purchase», Etsy … |
| `services/review_reports.py` | «דיווח על ביקורת» (MEH-3260) — build the admin email for a visitor's report on one review, and drop a repeat of the same report. |
| `services/sanitization.py` | HTML sanitization helper — defense-in-depth per ASVS V13 (MEH-329). |
| `services/search_service.py` | The one entry point for finding businesses: text + filters + sort in, (rows, total) out. … |
| `services/semantic_search.py` | Meaning-based fallback for a text search that matched nothing (MEH-4369). Every business gets one embedding of its search document (name, tagline, … |
| `services/send_stamp.py` | MEH-4455: the values of a bookkeeping stamp on a business row. |
| `services/share_links.py` | Mint and resolve the short code behind a draft's preview link (/v/<code>) and claim link (/c/<code>) — MEH-3896. … |
| `services/signup_fill_digest.py` | Once a week (Sunday, Israel clock) check what share of the businesses that signed up in the last 7 days have a referral source («מאיפה שמעתם») and a location, … |
| `services/signup_race.py` | Commit a brand-new account (email signup or first Google / Apple login) and, when a parallel request with the same email committed first, answer from the … |
| `services/spelling.py` | Correct a misspelt search word to a word that is in the catalog («גבינע» → «גבינה», «עזים» → «עיזים», «שוקולט» → «שוקולד»), for a search that found nothing. … |
| `services/staff_emails.py` | The email a business sends to invite someone to handle its orders. |
| `services/staff_membership.py` | When an account becomes a business owner, end its active order-staff membership and the pending staff invites sent to its address, so no team list or 5-seat … |
| `services/staging_reset_job.py` | Once a week, put the STAGING database back to the seed recipe by running 'scripts/reset_staging.py --confirm', so E2E users and hand-made test rows stop … |
| `services/store_condition.py` | The SQL test for "a walk-in store": a physical place with opening hours stated, and the same test scoped to a list of cities — the store arm of the «איסוף … |
| `services/submission_confirmation.py` | Confirm in writing, to the business owner, that a profile reached the review queue — fixing the submission timestamp and the "עד 3 ימי עסקים" promise the SLA … |
| `services/submission_gate.py` | The single answer to "may this business be sent to the admin review queue, and if not, what is it missing?". … |
| `services/top_categories.py` | MEH-4459: the categories with the most live businesses, by name. |
| `services/trust_tier.py` | MEH-51: real-time trust tier computation — never stored, always computed. |
| `services/user_deletion.py` | Hard-delete a user and everything that belongs to her. |
| `services/user_phone_verify.py` | the send / confirm logic behind POST /users/me/verify-phone and /verify-phone/confirm, plus the two state changes the decision names: a phone change clears … |
| `services/vacation_state.py` | Single source of truth for the AdminSetting-backed vacation mode state. Returns a 'tuple[bool, date \| None]' that both the admin-facing typed wrapper and the … |
| `services/verification_status.py` | MEH-2520 — is a business's public verification signal still true today? |
| `services/verify_session.py` | Build the reply of GET /auth/verify-email: the Hebrew ack, plus a session when the link is opened in the browser that registered. … |
| `services/weekly_owner_summary.py` | Once a week, each live business owner gets a short email with the last 7 days of her page: views, WhatsApp clicks, other contact clicks and new saves to … |
| `services/whatsapp.py` | WhatsApp Cloud API client (MEH-508). |
| `services/whatsapp_template_bodies.py` | The exact body text of each WhatsApp template as submitted to Meta, one entry per template name. … |
| `services/whatsapp_template_lint.py` | Check a WhatsApp template body against Meta's automatic rejection rules BEFORE it is submitted, so a rejection costs a test run and not a round trip through … |
| `services/whatsapp_templates.py` | One Pydantic class per Meta-approved WhatsApp template, so a param mismatch (missing / extra / wrong-count) is caught at construction + type-check time … |
| `site_pages.py` | The one list of site pages the AI assistants may point a visitor to — a path and the page's Hebrew name. … |
| `slug_utils.py` | Shared slug utilities used across admin, producer_me, and import service. |
| `startup.py` | — אין כותרת — |
| `utils/clock.py` | Asia/Jerusalem-aware "now"/"today" helpers so availability and vacation logic compare against Israel local time, not the server's UTC clock (Railway runs UTC). |
| `utils/hebrew_search.py` | Turn a raw Hebrew search string into per-token ILIKE patterns so a row matches when EVERY token hits at least one searchable field — instead of the whole … |
| `utils/money.py` | The agorot ↔ shekels conversions that order and rescue code shared as copies — one definition of each. |
| `utils/phone.py` | The one place that takes a phone number apart. 'split_number' parses any notation (local, +972, 972, 00972, spaces, dashes, direction marks) with Google's … |
| `utils/pii.py` | PII masking helpers for log/error output. |
| `utils/sql.py` | SQL LIKE/ILIKE pattern hygiene — escape user input so '%'/'_' match literally instead of acting as wildcards. |
| `utils/weekdays.py` | A product's days as a bitmask (MEH-3618): Sunday = 1 … Saturday = 64, NULL = every day. … |
| `worker.py` | The outbox worker: a process of its own (a separate Railway service, 'python -u -m app.worker') that sends the queued emails and runs the on-site order tick, … |

### אתר — `frontend/lib`

| קובץ | מה הוא עושה (מהכותרת) |
|---|---|
| `about-field-hints.js` | Find facts a business wrote only in its «אודות» text (or that contradict a field), so the admin can move each one into the field the page, the filters and the … |
| `added-order.js` | Hands the order the business just added (MEH-4200) from the add form to the orders tab: its id and status token, in memory only. |
| `address-line.js` | One printed «street, city» line on every screen: the city is added only when the street a business typed does not already end with it, so «הרצל 5, חיפה» never … |
| `admin-billing-export.js` | MEH-3189 — the monthly billing CSV for the bookkeeper: one row per business with a counted booking in the month, built from the SAME answer the /admin/billing … |
| `admin-producers-export.js` | CSV export for the admin producers table. |
| `admin-review-checklist.js` | The one copy helper of the pre-approval review checklist: which approve-confirm message to show (MEH-2175). |
| `all-producers.js` | Every approved business, walked page by page over GET /producers. One owner for the walk that /sitemap.xml and /llms.txt both need. |
| `allergens.js` | — אין כותרת — |
| `analytics.js` | MEH-435: PostHog is loaded lazily the first time a production event fires with a key configured, then reused. … |
| `api-responses.js` | The response schemas the app's non-map call sites parse with (workflow rule 19), taken from the GENERATED schemas in lib/generated/api.zod.js under the names … |
| `api.js` | — אין כותרת — |
| `attribute-labels.js` | MEH-1082 [T-C]: single source of truth for shared attribute chip labels. |
| `auth-context.js` | — אין כותרת — |
| `availability-confirmed.js` | How many Israel days ago a business confirmed its availability («עדיין נכון», MEH-2697), whether the public page shows it, and whether the dashboard asks again. |
| `availability.js` | One enum-first read of a business's availability, so every surface answers "is this business on vacation" from the same rule instead of four hand-rolled … |
| `badges.js` | Badge system (MEH-18). Pure functions — no React, no DOM. |
| `bidi.js` | MEH-3978: text a person typed (a product, a name, an address, a note) has a direction of its own. … |
| `brand-seeds.js` | The seed layer's one source: the logo's five pomegranate seeds — shape, colours (light + on-dark), order — and a stable colour per id for single-seed marks. |
| `bring-list.js` | The host writes «מה להביא» as free text. One item per line; a single line is split on commas («סינר, נעליים סגורות») — but not on a comma inside parentheses … |
| `business-chat-handoff.js` | The «ask the business» link under an answer in the business-page chat (MEH-3513). Yelp and Shopify both hand a question the assistant cannot settle to the … |
| `business-chat-prompts.js` | The suggested questions in the chat opened from a business page, built from THAT page's data (MEH-3505). … |
| `business-chat.js` | Open the site chat for ONE business from that business's page (MEH-3489). The page has no floating chat button (MEH-1168), so a button inside the page asks … |
| `business-features.js` | Single owner of the tools a business gets on mehamakor — what exists, which group it belongs to, and which file implements it. … |
| `business-text-limits.js` | Names for the business-page caps that the owner's dashboard, the admin form and registration all show, so the screens can never offer different limits again … |
| `buyer-order.js` | The buyer's side of one on-site order: read it, cancel it, accept the business's proposed change, and decide which approved sentences the status page shows … |
| `card-image-priority.js` | How a grid card's photo loads, by its position in the grid. One owner, so /producers and the category/region landing grids agree. |
| `catalog-chip-gate.js` | The count-gated chips' counts for one GET /producers response, taken over the rows the browser keeps, so the chips the server draws are the chips the … |
| `catalog-complete.js` | The one answer to "is this GET /producers response the whole catalog?", for the server's chip gate and the browser's snapshot. |
| `catalog-for-cache.js` | The whole catalog for a "use cache" function, with the cache life set by the answer: an hour when the backend answered, a minute when it did not, so one blip … |
| `category-label.js` | The one place a category's shown name is chosen: the locale's 'category_names.<slug>' message when the category has a known slug, else the DB name. … |
| `category-registry.js` | Single source of truth for every category's presentation data — the map-PIN style (colour + pin glyph + the /map legend rows) AND the line-art glyph used on … |
| `category-taxonomy.js` | The ONE list of product categories the frontend knows: each category's stable slug and its department group (the 6 groups of the /map and /producers chip … |
| `chat-knowledge.js` | Builds what the AI assistant knows about the tools a business gets, from the same registry and words /join renders — so a tool added to the site reaches the … |
| `chip-copy.js` | MEH-2748 — attach the words to a filter chip at render time. lib/filter-taxonomy.js (FILTER_AXES) and lib/map-chips.js (CATEGORY_CHIPS) hold keys and wiring … |
| `chip-gate-ssr.js` | The counts of the count-gated filter chips, read on the server, so a list page draws those chips in its server HTML and they do not arrive after the first … |
| `chip-gate.js` | The site rule for any chip row: a chip that would open on an empty result is not drawn (MEH-3128). … |
| `chip-icons.js` | MEH-1418 — leading Phosphor icons for the toggle/attribute filter chips (verified · delivery · kosher · diet · quality) across the three discovery surfaces … |
| `claim-return.js` | Bring a business owner who signs up BY EMAIL from the claim page back to the claim after she verifies the address, from whichever browser opens the mail … |
| `claim-token.js` | Keep bearer tokens that arrive in a URL out of every URL after the first one — the owner-claim token (MEH-2321) and, since MEH-2974, the owner-INVITE token. … |
| `client-messages.js` | MEH-2233: which message namespaces the ROOT client provider ships. |
| `clipboard.js` | The one way to copy text on the site. It tries the Clipboard API, then the old textarea + execCommand path, and always answers true/false. … |
| `closed-day-orders.js` | After the owner saves a vacation or a closed date, warn her about the orders she already accepted on those days, with the first few listed and a way to the … |
| `cloudinary.js` | Cloudinary URL helper — injects f_auto,q_auto so images ship as WebP/AVIF with automatic quality. Safe for non-Cloudinary URLs (returned unchanged). |
| `color-tokens.js` | MEH-3169: the design colour tokens as hex strings, for the JS places a Tailwind class cannot reach — canvas drawing, SVG attributes, Leaflet options and … |
| `constants.js` | — אין כותרת — |
| `contact-history.js` | Remember, in this browser only, which businesses the visitor contacted and when, so the home page can ask «איך היה אצל X?» 2–14 days later (MEH-4092). |
| `contact-method.js` | Primary contact method helpers (MEH-17). Pure functions — no React. |
| `contact-topics.js` | The one whitelist of contact-form topics, and the ?topic= reader that falls back to the default for anything else. |
| `contact-tracking.js` | Analytics beacons for any /producer surface. |
| `cookie-banner-height-inline.js` | Publish the cookie banner's height as --cookie-banner-h on <html> while the banner is being parsed, so /map reserves the banner's strip from the first paint … |
| `cookie-consent.js` | Cookie-consent storage contract — the ONE place that knows the localStorage key, the accepted values and the event name (MEH-2394 reviewer note: the … |
| `css-url.js` | A quoted, escaped CSS 'url()' for an inline background-image. The picture can be an owner-supplied URL; … |
| `custom-request.js` | What the custom request form needs that is not a screen: the days she may pick, the request body, and the send call. |
| `customer-message-steps.js` | Groups the messages a customer gets about an order into the steps of the order, in the order they happen, so «מה הלקוחות מקבלים» reads as a timeline: the … |
| `daily-stock-owner.js` | The owner's side of daily stock: read the week's prep list («מה להכין») and name its days. |
| `daily-stock.js` | Daily stock on the buyer's side: how many of a product or variant are left on each offered day (the menu's 'stock' rows), the most she can pick, the «נשארו N» … |
| `dashboard-edit-anchors.js` | The deep-link registry for the producer dashboard's edit page — which card a URL hash means, where to scroll, and which accordion group to open. |
| `dashboard-status-classes.js` | Dashboard status colours — one owner for the four "tools" spokes (MEH-1640). |
| `dates.js` | — אין כותרת — |
| `delivery-coverage.js` | The rule for whether a producer's public page shows the «מגיעים אלייך?» checker, and through it the coverage CTA. … |
| `delivery-days.js` | The canonical delivery-day vocabulary — bare Hebrew day names, the exact values the backend whitelist accepts on DeliveryArea writes. |
| `delivery-errors.js` | MEH-1943 chunk 3 — code→copy resolver for the delivery 422s from backend/app/services/delivery_validation.py (owner PUT /producers/me and admin PUT … |
| `delivery-fee.js` | MEH-2602: the ONE reading of "what does delivery cost" for a business — shared by the discovery card and the business page's DeliveryBlock. |
| `delivery-groups.js` | Pivot a producer's delivery_areas by dispatch day (MEH-1305 A) so a shared "יוצאים בימי שישי" is stated ONCE instead of repeating on every city row (the … |
| `delivery-time.js` | Which «מגיע תוך … ימי עסקים» line a delivery time reads as (MEH-3511): a range «3–5», an upper bound only «עד 5», or one number. Returns an i18n key + values; … |
| `diet-pages.js` | Single owner of the six indexable diet landing pages (MEH-1935) — slug → attribute key → API filter param → page path. … |
| `dietary-scope-conflict.js` | MEH-3982 — tell an owner (or the admin) that a «טבעוני / צמחוני: כן» answer contradicts the business's own category: honey, dairy, eggs, meat and fish are … |
| `distance.js` | Distance helpers (MEH-12). JS port of the Haversine formula that the backend uses in raw SQL on producers.lat/lng (see CLAUDE.md "no PostGIS" decision). … |
| `distinct-text.js` | Decide whether a second line of text says anything the first one does not, so a card never shows the same words twice (MEH-4451: a group buy titled «ארגז … |
| `edit-accordion-chips.js` | Answer one question per edit-hub accordion card — does this card gate the submit button, or is it optional? The header chip («חובה» / «רשות») is rendered from … |
| `edit-auto-open.js` | Which card opens by itself when the owner taps a group tile in the «עריכה» hub — so she reaches a form in one tap instead of two (MEH-3762, part 2 of the … |
| `email-typo.js` | Suggest a fix for a mistyped email DOMAIN (gmial.com → gmail.com, gmail.con → gmail.com, walla.co.ill → walla.co.il) — the mailcheck pattern (MEH-3123, Sapir … |
| `entity-registry.js` | One list of the site's public entities (business, organizer, event, workshop, group buy, recipe, rescue bag) and, per entity, which shared building blocks its … |
| `env.client.js` | CLIENT-SAFE INVARIANT |
| `env.js` | MEH-465: env.js is now a shim. Real implementation lives in env.client.js (client-safe, NEXT_PUBLIC_* only) and env.server.js (server-only vars + import … |
| `env.server.js` | — אין כותרת — |
| `errors.js` | MEH-251 — Central mapper: axios/fetch error → Hebrew toast message. |
| `established-year.js` | Shared client-side bounds for the producer "שנת הקמה" (established_year) number input, so the field's min/max mirror the server validator (backend schemas.py … |
| `event-categories.js` | Single source of truth for the /events (4) and /experiences (7) category sets — previously duplicated across 5 call-sites in 4 files (EventsClient, the … |
| `event-category-gate.js` | Decide which category chips /events and /experiences show — only categories that have at least one result in the current city, so no chip leads to «לא נמצאו … |
| `event-date-filter.js` | MEH-3118 — the three date shortcuts on /events and /experiences («היום», «מחר», «סוף השבוע»), as Eventbrite and Meetup offer them. … |
| `event-draft.js` | Put a «יש לכם מודעה על האירוע?» draft (MEH-3751) into the event form's state: a field the draft fills replaces the form's value, a field it leaves empty keeps … |
| `event-entry.js` | toEventEntry — normalizes an event OR experience API row into the one shape EventEntryRow renders. … |
| `event-ics.js` | Turn one event into an iCalendar (RFC 5545) file the visitor can open in Google / Apple / Outlook calendar — the «הוספה ליומן» button on the event page. |
| `event-when.js` | How close an event's date is to today in Israel — the «היום» / «מחר» / «השבוע» chip beside the date, and whether the event is already over (MEH-2548). |
| `experience-draft.js` | Put a «יש לכם מודעה על החוויה?» draft into the experience form's state: a field the draft fills replaces the form's value, a field it leaves empty keeps what … |
| `experience-format.js` | An experience's duration as a reader says it — «שעה וחצי», not «90 דקות» (MEH-2476). |
| `extension-import.js` | Reads the «הוסף למהמקור» Chrome extension's #import=… fragment on /admin/producers/new (and, MEH-4141, a draft's edit page) and turns it into ProducerForm … |
| `farmer-declaration.js` | MEH-759 Chunk C (ADR-022 gate 2): agricultural categories that trigger the conditional grower declaration ("תוצרת שגידלתי בחלקתי בלבד"). … |
| `favorites-cache.js` | In-memory cache of the current user's favorited producer IDs. |
| `featured-producer.js` | §10 "Meet a Producer" selector — extracted from use-home-page.js for unit testability (MEH-542). Reuses the existing is_recommended flag (no schema). |
| `filter-taxonomy.js` | MEH-2130 — THE single definition of every consumer filter axis. One object per axis carrying its key, consumer label, Label Scope Contract metadata (scope × … |
| `filter-url.js` | — אין כותרת — |
| `first-moments.js` | The once-only «רגע ראשון» cards on the dashboard home (MEH-3200 part 2, approved by Sapir 14/11): first review, first WhatsApp click, 100 page views, first … |
| `form-draft.js` | The one rule for putting a «fill the form from text» draft into a form's state (MEH-3751, rule of two): a text field the draft fills replaces the form's … |
| `format-date.js` | Locale-aware date formatting for event / experience surfaces. Single source replacing 4 duplicated formatDate helpers that hardcoded "he-IL" (so /en/* … |
| `format.js` | Locale-aware number formatting helpers shared across pages. |
| `friday-mode.js` | MEH-50: שוק שישי mode — Thu 18:00 → Fri 14:00 Israel time. Pure function, no async. Uses Intl for correct DST handling; … |
| `fulfillment-tags.js` | — אין כותרת — |
| `generated/api.zod.js` | Generated by orval 🍺 Do not edit manually. מהמקור - MeHaMakor API OpenAPI spec version: 1.0.0 |
| `group-buy-draft.js` | Put a «יש לכם מודעה על קבוצת הרכישה?» draft into the group-buy form's state: a field the draft fills replaces the form's value, a field it leaves empty keeps … |
| `group-buy-pickup.js` | The group buy's pickup window as one line — «יום שישי, 5 בדצמבר, 09:00–13:00», or two dates when it spans days (MEH-3597). … |
| `group-buy-progress.js` | MEH-2540: progress toward the group price, for the list card and the page. |
| `group-buy-transitions.js` | MEH-2868 — which status a group buy may move to, from each status, as the server enforces it. … |
| `guest-to-login-inline.js` | Send a visitor with no stored session from a signed-in-only page to /login before the page's JavaScript loads, instead of after it hydrates and the auth check … |
| `guide-blocks.js` | MEH-3623: the three business guides each carried the same buildBlocks(): turn a page's block outline into the translated blocks GuideArticle renders. … |
| `guide-dashboard-links.js` | Where each business guide points into the dashboard (a screenshot of the place + a link to it), and which 2–3 guides close it under «מדריכים נוספים». |
| `guide-metadata.js` | MEH-3590: one generateMetadata for the three business guides — they were three copies, and the share image had to be added to each by hand. |
| `handover-options.js` | The ways a buyer can get her order from a business — each pickup point and each delivery zone — with the next date of each, for «איך תרצו לקבל את ההזמנה?» … |
| `handover-week-share.js` | The text of «הימים הקרובים»: the next pickup and delivery date of each point and zone, with its order cutoff, for a business that takes orders on WhatsApp to … |
| `hebrew-holidays.js` | Computes the Israeli dates of the food holidays from the Hebrew calendar, for any year, so nobody has to type next year's table (MEH-3017). … |
| `highlight-match.js` | highlightMatch(text, query) — MEH-99 Enhancement 3. |
| `holiday-offers.js` | Which events and group buys belong on a holiday page: the ones dated from three weeks before the holiday's first day to a week after it (Hanukkah runs 8 … |
| `holiday-pages.js` | Single owner of the holiday pages (MEH-4283 · MEH-4285): holiday key → English slug → page path, and the count below which a page is kept out of Google. … |
| `holiday-shelf-rows.js` | The businesses on the homepage holiday shelf (MEH-4051): first the holiday's own category (chanuka → שמנים), then, to fill up to the shelf's max, businesses … |
| `holiday-shelf-ssr.js` | Reads the homepage holiday shelf's businesses on the server, so the shelf is in the first HTML and is not inserted above «מה קורה» after the page has painted … |
| `holidays.js` | MEH-55: Israel food holiday calendar. Holidays include advance window (21 days before, MEH-4283) and active period. … |
| `home-categories.js` | Category card data for the homepage category grid. Pure module (no React imports) so it can be consumed by both the HomeCategoryGrid component … |
| `home-filter-gate-inline.js` | MEH-3887 — a home URL that carries a filter (?city=, ?category=, a chip) must not paint the server's default feed and then swap it. … |
| `hours-serialize.js` | The inverse of lib/hours.parseHours — turn the structured 7-day opening-hours editor model into the canonical backend string ("Sun-Thu 09:00-18:00, Fri … |
| `hours.js` | Parse a producer's 'opening_hours' string and compute the current open/closed status in Asia/Jerusalem time. … |
| `hub-faq.js` | MEH-3737: which questions each hub list shows under it, in order. The keys name 'items.<key>' in the messages namespace of each list. … |
| `hub-landing.js` | MEH-2975 — where a link to the listing hub should land. The hub is four routes under one tab row (ListingHubTabs); … |
| `hub-layout.js` | MEH-3013: the content width every «מה קורה» hub tab uses below the shared head (components/HubShell.jsx) — the same width the tab row and hero text use. … |
| `i18n-seo.js` | Shared i18n SEO helpers — MEH-476 PR 3b2. |
| `inert-attr.js` | MEH-2253 — the prop value that makes the 'inert' attribute PRESENT depends on which React is rendering, and this repo runs two of them: |
| `israel-date.js` | One owner for "what calendar day is it in Israel" on the client, so a date the UI offers is a date the server will accept. |
| `keep-focused-chip-clear.js` | MEH-2537 (home) → shared with /producers by MEH-2569: a filter rail whose «סינון» trigger is sticky at its inline-start edge. … |
| `label-in-name.js` | WCAG 2.5.3 Label in Name (axe 'label-content-name-mismatch'). |
| `landing-listing.js` | The two reads the MEH-4406 landing pages make — a filtered /producers listing with its total, and the category list — with the MEH-1754 failure semantics in … |
| `launch-cohort.js` | Tag launch-window (month-1) sessions in Sentry so launch users can be filtered apart from later/random traffic in Replay. |
| `legal-page-metadata.js` | MEH-3623: one generateMetadata for the three legal pages (privacy, terms, accessibility) — they were three copies of the same openGraph + twitter block. … |
| `license-required-categories.js` | MEH-530: client-side copy of backend/app/constants.py LICENSE_REQUIRED_CATEGORIES (Hebrew category NAMES). |
| `listing-supply.js` | — אין כותרת — |
| `llms-text.js` | The cached text of /llms.txt, shared by its Markdown twins /index.md and /llms.md (MEH-2109), so all three say the same. |
| `llms-txt.js` | The text of /llms.txt (llmstxt.org): the site summary, the main pages, and one line per approved business, so an AI assistant finds each business page by … |
| `locate-city.js` | The device's location → the name of the city it is in, for a «קרוב אליי» / «המיקום שלי» button. One flow for every caller. |
| `map-chips.js` | Map filter chips (MEH-14). Category chips: all · meat · produce · dairy · bread (keys). … |
| `map-city-params.js` | /map's city → GET /producers param, in one place. |
| `map-offer-marks.js` | MEH-3824 — the small mark on a business's pin while one of the map's offer switches is on (סלי הפתעה · קבוצות רכישה · אירועים · חוויות). … |
| `map-pin-labels.js` | The business name next to its pin once the map is zoomed in close (Google Maps pattern) — so a pin can be read without tapping it. … |
| `map-ssr-producers.js` | Fetch a representative batch of businesses server-side, for the sr-only index /map renders so Googlebot can see the businesses the interactive map holds … |
| `map-view-state.js` | MEH-1414 — persist the /map camera (center + zoom) across navigation so back-navigation from a producer page lands on the spot the visitor left, not the … |
| `marker-glyph.js` | Stringify a Phosphor icon component to a white, fill-weight SVG for the Leaflet divIcon marker fallback on /map (MEH-936). |
| `menu-image.js` | Shrink a menu photo in the browser before it is sent (MEH-3430). A phone photo is 3–6 MB; … |
| `middleware-exists.js` | Existence checks the middleware runs so a missing recipe or an unservable category × region page answers a REAL 404 instead of a streamed 200 (their … |
| `mini-map-points.js` | The Leaflet-free half of MiniMap: which points it draws, where it centres, and whether it shows the Waze / Google row. … |
| `money.js` | The one place that turns agorot (what the API stores) into shekels (what people read). Prices travel as whole agorot. |
| `motion-features.js` | framer-motion's animation features, as their own chunk. A 'motion.*' element bundles them into whatever imports it; … |
| `my-orders-merge.js` | MEH-3698 — turn the three buyer lists (product orders, group buys, surprise bags) into the one «ההזמנות שלי» list: one row shape, a kind per row, split into … |
| `my-orders-nav-cache.js` | MEH-3698 — the session cache key of the «ההזמנות שלי» menu gate, and the one call that drops it after an order, a group-buy join or a bag reservation. |
| `nav-links.js` | The one place that builds "navigate there" links (Waze + Google Maps) — from a map point, or from a text address when there is no point. … |
| `nav-progress.js` | The one record of "a navigation to another page has started and not yet arrived", for the top bar (components/NavigationProgress). |
| `nav-registry.js` | MEH-1703 chunk 1 — one declaration per navigation item, covering the four nav surfaces (desktop pill, desktop avatar dropdown, mobile bottom pill, mobile … |
| `nav-supply-context.js` | MEH-4060 — carry the server's answer to "does this hub have anything to show?" down to the nav gate hooks, so the Header, the BottomNav, the Footer and the … |
| `nav-supply-rules.js` | MEH-4060 — turn the four hub counts into the four yes/no answers the conditional nav links need («אירועים», «חוויות», «קבוצות רכישה», «סלי הפתעה»), with one … |
| `next-delivery.js` | The date of a business's next delivery to a city — «המשלוח הבא: יום שלישי 24.11» (MEH-3485) — from the city's delivery days and the business's weekly order … |
| `oauth-terms-key.js` | The consent line under the Google/Apple buttons names only the providers actually rendered — each button is gated on its own NEXT_PUBLIC_*_CLIENT_ID, and a … |
| `official-registries.js` | Canonical URLs for the official government registries admins cross-check against when verifying producers (Tier-1 "מאומת"). … |
| `og-producer-card.js` | The branded link-preview image of a business page (1200×630): what WhatsApp and Facebook show when the page is pasted. … |
| `og-rtl.js` | Hebrew text for next/og (Satori), which has no bidi: it lays every string out LTR, so «מאפייה» comes out «הייפאמ». … |
| `og-site-image.js` | The one owner of the site's link-preview image path, per locale. A page that sets its own 'openGraph' replaces the layout's object (Next merges metadata … |
| `optional-chunk.js` | A lazily loaded add-on (the chat widget, a mini map) whose code fails to download renders nothing instead of taking the page down. … |
| `order-again.js` | «להזמין שוב» and «לשנות את ההזמנה» (MEH-4125): carry an order's lines from its status page to the business page, where they fill the cart again — the items … |
| `order-calendar.js` | The owner orders board by date: which days a day / week / month view covers, the orders of each day with its count and sum, and the three numbers above the … |
| `order-cart-saved.js` | Keep the buyer's picks on a business page through a reload, a back-swipe or a visit to another page, the way Wolt's saved basket does: one cart per business, … |
| `order-cart.js` | What a buyer has picked on a business page before she sends an order request: the menu read, and the pure sums over her picks. |
| `order-customers.js` | «הלקוחות שלכם» — read the business's customers and turn them into a CSV the business can open in Excel or Google Sheets. |
| `order-date.js` | The dates «למתי?» offers on the businesses list (MEH-4074): today, tomorrow, and the last day a buyer may pick, as 'YYYY-MM-DD' on the Israel clock — the form … |
| `order-day.js` | The owner's day sheet, as data: which days have accepted orders, the orders of one day, and how they split into pickup places and delivery zones, the … |
| `order-delivery-days.js` | MEH-4207: the delivery slots that reach the buyer's city. A city in a zone with hours of its own gets only those; … |
| `order-paid.js` | MEH-3962 — the business's «שולם» mark on an on-site order: which orders can carry it, which are still owed for, and the call that sets or clears it. |
| `order-reminder.js` | The ready reminder a business sends a customer of an order she added herself (MEH-4202, MEH-4200): which day (today, tomorrow or a dated weekday), the slot, … |
| `order-repeat.js` | A buyer's weekly repeat of an order (MEH-3933): the weekday and time it repeats on, on the Israel clock, and the two ways to stop it — the buyer from her … |
| `order-setup-draft.js` | Put a «ספרו לנו איך אתם מקבלים הזמנות» draft (MEH-3752) into the three order-setup cards: the settings numbers, the weekly hand-over windows and the products … |
| `order-sheet.js` | What the order sheet needs that is not a screen: which ways of getting the order and which slots to offer, the cancel deadline, the request bodies, and the … |
| `order-style.js` | «איך מזמינים אצלכם?» (MEH-4011): three answers, each a set of order settings the owner would otherwise pick one by one. … |
| `order-window-editor.js` | Convert between the backend 'producers.order_window' JSONB shape ({"sunday": {open, close}, …}) and the 7-row editor model the dashboard renders, plus the … |
| `order-window-status.js` | Derive the CURRENT order-acceptance status from a producer's weekly 'order_window' (MEH-1543) — open / closing_soon / closed, plus when the window next … |
| `orderable-products.js` | The business's own products as the «הזמנות» tab switches them (open for ordering on the site, sold out, daily stock). … |
| `orders-guide.js` | The address of the «איך מקבלים הזמנות» page (MEH-3981) and the numbers its copy states, so the page and its entry points share one place. |
| `orders-on-behalf.js` | The admin's «הזמנות מהאתר בשם בית העסק» panel edits one pickup range (days + from/to) — these turn the business's saved week into that range and back into the … |
| `own-business.js` | MEH-3691 — whether the signed-in account owns this business, the one test behind «a business does not buy from itself» on the client: no cart on its own page, … |
| `own-page-link.js` | Tell whether a link the owner typed points back at Mehamakor, so the dashboard can warn before save. |
| `owner-assistant-store.js` | Keep the owner's assistant conversation in this browser for a week, so closing the tab or reloading does not lose it. |
| `owner-guides.js` | The business guides: one list for the public index (/about/for-businesses/guides) and the «מדריכים» group in the dashboard's tools tab, so a guide added here … |
| `owner-notes.js` | Save a business's private notes (MEH-4038): the note on one order and the note on one customer. The buyer never sees either. |
| `owner-page-updated.js` | Tell the open dashboard screen that the business was saved from somewhere else on the page (the dashboard assistant's fill), so it reads the business again … |
| `owner-pages.js` | The dashboard paths the owner assistant may link to, which screen a dashboard URL belongs to, and the function that splits an answer into text and links to … |
| `owner-photos.js` | The owner attaches product photos in her dashboard assistant (MEH-4013): send each one to POST /chat/owner/product-photo, and turn the answers into the chat's … |
| `owner-preview.js` | One rule for "an owner or admin is opening an item that may not be public yet" (MEH-2977 follow-up). … |
| `owner-tool-items.js` | The business's group buys and surprise bags as items of the «היום» and «הסתיימו» lists of the orders tab (MEH-4464). … |
| `page-dates.js` | The «עודכן» date shown on a page, read from frontend/lib/page-dates.json, which scripts/page-dates.mjs stamps whenever that page's text changes (MEH-4459, … |
| `page-fill.js` | «ספרו לנו על העסק» (MEH-3483): turn the server's draft of the page fields into preview rows, and the rows the owner kept into the writes that save them. |
| `page-md.js` | The Markdown twins of content pages (/about.md, /en/about.md, /map.md, /join/pricing.md …) and the Markdown 404 for any other '.md' path, so an AI agent that … |
| `pagination.js` | Pagination helpers (MEH-23). Pure functions — no React, no DOM. |
| `panel-position.js` | Viewport-fit geometry shared by every portaled, 'position: fixed' panel — the one owner of "does this panel fit below its trigger, and where does it go when … |
| `password-messages.js` | Failure-key → translation lookup for the MEH-306 password policy. |
| `payment-info.js` | The closed lists behind producers.payment_info and the one serializer the dashboard editor sends, so the dashboard and the public page agree on order and shape. |
| `pending-action.js` | One-shot "finish what the guest started" intent across the login round-trip (MEH-1334 revision-2 #7): a guest tap on שמירה/מעקב stores the intended action + … |
| `personal-match.js` | The «התאמה אישית» quiz's data: the answers kept on this device, the /producers query that finds the businesses they match, and the re-order that puts those … |
| `phone.js` | The one place in the frontend that takes a phone number apart. 'marketNational' reads any notation of a number of this market (local «050-…», «+972…», «972…», … |
| `pickup-note-link.js` | The «הוראות איסוף» text of a pickup point without its WhatsApp invite, which the point shows as its own link instead (PickupGroupLink). |
| `places.js` | Address-autocomplete provider abstraction for AddressSearch (MEH-1234). Two backends behind one normalized shape so the component stays provider-agnostic: • … |
| `post-auth-return.js` | Remember the page a customer was on when she signed up by email, so the verification link brings her back to it instead of "/". |
| `post-login-action.js` | Post-login action queue. Stores one pending action in sessionStorage so a guest tap on "save" can be replayed after authentication. |
| `prehydration-capture-inline.js` | MEH-3164: the first-byte half of the pre-hydration capture. |
| `prehydration-capture-key.js` | MEH-3164: the window property the <head> capture script (lib/prehydration-capture-inline.js) and the replay module (lib/replay-prehydration-input.js) share. … |
| `prehydration-flags-inline.js` | MEH-2233 — two facts that live only in localStorage, published on <html> before the first paint, so content that depends on them can be in the server HTML … |
| `prepare-upload.js` | Shrink a big phone photo in the browser before it is uploaded, so a business owner never meets «תמונה גדולה מדי» for an ordinary camera shot (3–8 MB). … |
| `presence-check.js` | The questions, points and scoring of the free business presence check (/join/check, MEH-4407). A business owner answers eight tap questions; … |
| `preview-mode.js` | Tell the business-page tree that it is being rendered as the OWNER'S PREVIEW rather than as the live public page. |
| `pricing-calculator.js` | The math behind the pricing calculator in the «איך לתמחר מוצר» guide (MEH-4124): costs in, suggested price per unit out. … |
| `pricing-draft.js` | «ספרו במילים» on the pricing calculator (MEH-4124 v2): turns the server's draft (POST /pricing/ai-fill) into the calculator's field values, and names what the … |
| `pricing-md.js` | The text of /pricing.md: the public price list for businesses in plain Markdown, so an AI agent can read the tiers, fees and limits without scraping the HTML … |
| `pricing.js` | The one place the site reads its prices from — subscription, booking commissions (with and without a subscription), the results threshold and the notice … |
| `producer-completeness.js` | Single source of truth for the producer-completeness check used by the admin producers list. … |
| `producer-description-placeholders.js` | — אין כותרת — |
| `producer-filters.js` | The home + /producers filter config, DERIVED from lib/filter-taxonomy.js. |
| `producer-path.js` | The one path to a business page. |
| `producer-points.js` | Derive a producer's map-able points from its own data — the single answer to "where is this business on the map?", shared by the marker layer and the /map … |
| `producer-route.js` | Single source of truth for "is this the public producer detail page?" — BOTH surfaces that render it: the '/producer/[id]' leaf (excluding the … |
| `producer-status.js` | Producer status — render-only labels and color tokens. DB emits raw codes (draft / pending / approved / rejected / inactive — see … |
| `producers-sort.js` | The /producers sort axis (?sort=): which values are legal, how a URL value is read, and what each sends to the API. |
| `product-display-order.js` | The ONE place that decides the order products are shown in, for the public business page and the owner's dashboard alike (MEH-3055). … |
| `product-orders.js` | The one place on-site ordering's business-side fetches, list groups and money/time formatting live, so the dashboard screens never re-derive them. |
| `product-price.js` | What a product's price is per (MEH-2936): «80₪ לבקבוק», «35₪–60₪ לק״ג», and for 'unit' just the price, so a product that never chose a unit reads exactly as … |
| `product-variants.js` | The pure rules the business page and the order cart share about a product's sizes or flavours: the cart key of a line, the variant a line means, the «מ-X ₪» … |
| `product-weekdays.js` | The days a product is made (MEH-3618): 'available_weekdays' is a bitmask, Sunday = 1 … Saturday = 64, null = every day. … |
| `push.js` | MEH-54: Web Push subscription utility. Handles the browser-side push subscription flow. |
| `qr.js` | — אין כותרת — |
| `quick-answers.js` | Pure answer descriptors for the producer contact card's "Quick Answers" (MEH-1302) — turn the producer's already-public delivery and contact data into a small … |
| `rating-gate.js` | MEH-1864 — rating data gate. |
| `recently-viewed.js` | Recently-viewed producers — localStorage helpers (MEH-11). |
| `recipe-draft.js` | Put a «יש לכם מתכון כתוב?» draft (MEH-3740) into the recipe form's state: a field the draft fills replaces the form's value, a field it leaves empty keeps … |
| `recipe-lines.js` | MEH-2540: one recipe line-splitter for the page and its JSON-LD. |
| `recipe-scale.js` | Scale the amount at the start of a free-text ingredient line when the reader changes the number of servings (MEH-3121; NYT Cooking / Allrecipes do the same). |
| `region-pages.js` | Single owner of the category x region landing pages (MEH-2790) — the threshold, the path shape, and the region lookup. … |
| `register-draft.js` | Own the on-disk shape of the producer-registration draft — what is written, what counts as content worth resuming, and when a stored draft is too old to offer … |
| `register-route.js` | The ONE predicate for "is this pathname inside the registration flow", shared by every surface that has to stay out of its way. |
| `render-time.js` | The moment the server rendered this HTML, written into <head> by the root layout, so a component that shows something by the clock can hydrate with the … |
| `replay-prehydration-input.js` | MEH-2602: typing that lands before hydration must not be silently dropped. |
| `rescue-sort.js` | The /rescue list's sort orders (MEH-3704): by pickup time (the server's order, the default), closest, cheapest, highest rated. |
| `rescue.js` | The one place the rescue-bags pilot's flag, its fetches and its unit formatting live, so no component re-derives any of them. |
| `resolved-questions.js` | Resolve WHICH ready-made questions a producer's public page shows right now, and how each one is served (answered in-page vs opens a channel). … |
| `restock-requests.js` | «לעדכן אותי» on a business page (MEH-4000 follow-up, Sapir 29/11): which sold-out products the signed-in buyer waits for, shared by every row and the product … |
| `reveal-gate-inline.js` | MEH-4135 — the scroll reveal of components/FadeInSection.jsx fails visible. A '.reveal' block is hidden (opacity 0, slid down) only under 'html[data-reveal]', … |
| `review-excerpt.js` | Pick the one review quote the business page shows under its header (ReviewExcerpt): the newest review on page 1 that has text, cut to 120 characters. |
| `review-invite.js` | Keep the owner's "request a review" token ('?rt=' on the shared link) for the producer it was minted for, so ReviewsSection can unlock the form and forward it … |
| `reviews-page.js` | One read of a business's reviews page 1 shared by the two parts of the business page that need it: the quote under the header (ReviewExcerpt) and the reviews … |
| `route-memory.js` | Small facts about client-side navigation that the page components cannot learn on their own, and one use of them: 1. … |
| `safe-redirect.js` | Clamp a post-login '?redirect=' value to an internal, same-origin path so an attacker-supplied param can't bounce the user off-site. |
| `saved-cache.js` | In-memory set of the current user's saved recipes / events / experiences (MEH-2558), keyed "<type>:<id>". … |
| `schemas.js` | — אין כותרת — |
| `sentry-browser.js` | Start the browser Sentry SDK: init with the claim-token scrub, the sampling and the environment, and the consent-gated replay. … |
| `sentry-capture.js` | The calls the app makes into Sentry (captureException, captureMessage, setTag), without importing the SDK. … |
| `sentry-environment.js` | Label every Sentry event with where it really ran. NODE_ENV is "production" in every Vercel build, staging included, so staging events used to arrive as … |
| `sentry-replay-gate.js` | decide when the browser may record a Sentry error replay. Two conditions, both required: the visitor accepted ALL cookies (a replay is a session recording, … |
| `sentry-replay.js` | The one export lib/sentry-browser.js loads lazily, once a replay is allowed. A dynamic import of "@sentry/nextjs" itself returns the whole namespace, so the … |
| `sentry-sampling.js` | MEH-2887 — one place that decides the Sentry traces sample rate, so staging and previews stop burning the span quota production shares with them (≈95% of it, … |
| `seo-page-metadata.js` | generateMetadata for a static page whose copy lives in an 'seo.<page>' block (title, description, og_title, og_description). … |
| `seo.js` | Shared SEO helpers for producer pages (both /producer/[id] and /[slug]). |
| `server-fetch.js` | — אין כותרת — |
| `server-first-json.js` | — אין כותרת — |
| `share-link.js` | One way for a business owner to share her public link: the phone's own share sheet when there is one (Instagram stories are reachable only there), else a copy … |
| `share-post.js` | The data behind the owner's ready-made feed post (MEH-3330): which products go on it, how a price reads, the tracked link, and the caption. … |
| `site-pages.js` | The paths the chat assistants may link to, and the function that splits an answer into text and links to exactly those paths. |
| `site-region.js` | The one place that says which country (market) this site serves, and that country's clock. Everything regional (the holiday pack today; … |
| `sitemap-static.js` | The fixed (non-data) pages the sitemap offers, in one list that app/sitemap.js emits and __tests__/PublicPageReachabilityGuard reads, so the guard tests the … |
| `slug.js` | Cheap slug-shape guard for the root catch-all route — reject bot probes (/wp-admin, /.env, /xmlrpc.php …) BEFORE any backend fetch. |
| `social-links.js` | ONE definition of "turn a stored instagram field into a link". |
| `special-hours.js` | Convert between the backend 'producers.special_hours' JSONB shape ({"YYYY-MM-DD": {ranges: [{open, close}], note?}}) and the date-row editor model the … |
| `ssr-entity-fetch.js` | The server-side fetch at the top of the four detail pages (producer, event, experience, group-buy): one request, one three-way answer, one way of reporting it. |
| `staff.js` | The order-staff calls (MEH-3526): the owner lists, invites and removes; the invited person accepts. |
| `stories.js` | The registry of «סיפורים» (MEH-3994): one long-form story per real business, shown at /stories/<slug>, and — when its holiday is up — as a card on the home … |
| `stream-settled.js` | Run a mount-time state update only once no streamed part of the page is still waiting to be revealed, so the update cannot make React throw the server HTML … |
| `submission-gate.js` | Answer "may this business be sent for review, and if not, what is missing?" on the CLIENT, so the dashboard can disable the "שליחה לבדיקה" CTA and name the … |
| `theme-choice.js` | MEH-4353 — the visitor's colour theme, as Claude's own setting offers it: light (the default, Sapir 06/12), dark, or system (follows the device, so a phone … |
| `time-format.js` | The single owner of how a time-of-day is SHOWN to a reader — "09:00" becomes "9:00". … |
| `time-range.js` | One owner for how an event's time reads: «09:30», or «09:30–15:00» when it has an end time (MEH-2469). |
| `toast.js` | Minimal toast store — module-level pub/sub, no context provider needed. |
| `tool-guides.js` | The addresses of the «how it works» pages for surprise bags and group buys (MEH-4316), so each page and its entry points (the /join tool list, the dashboard … |
| `top-categories.js` | The category names with the most businesses right now, for meta descriptions that name what the site carries (MEH-4459). … |
| `upload-limits.js` | MEH-3399: upload size cap, in its own module so tests that mock "@/lib/api" (default export only) still get the real number. … |
| `use-account-prefill.js` | Fill a public form's empty contact fields from the signed-in visitor's own account (MEH-3112, Sapir 14/11 option א: prefilled, still editable — the Luma / … |
| `use-active-holiday.js` | Which holiday the home page is in, for the client sections that follow it (the holiday shelf, the story card): the admin override from /holiday-mode when it … |
| `use-admin-action.js` | useAdminAction — double-submit protection for admin fire-and-reload handlers (UIS Pattern A, MEH-228). |
| `use-admin-list.js` | A signed-in list screen's read (an admin queue, an owner's list): the rows, whether the first answer is still on its way, the error, and 'reload' for after a … |
| `use-api.js` | The one way a client component reads from the backend (MEH-3536). A thin layer over SWR: every read goes through lib/api.js (axios, so the auth header, the … |
| `use-badge-copy.js` | useBadgeCopy — the one reader of a badge's words (MEH-2740, MEH-1687 phase 7b). |
| `use-catalog-snapshot.js` | — אין כותרת — |
| `use-category-chips.js` | The category chip row of the discovery surfaces: «כל הקטגוריות» first, then the 6 department groups /map shows (MEH-2783), each with its glyph and tint, plus … |
| `use-chip-copy.js` | MEH-2748 — React hook over lib/chip-copy.js. Returns a stable 'withCopy(chip)' that adds 'label' / 'subtext' from messages to a registry chip (FILTER_AXES or … |
| `use-client-store.js` | Browser-only values a component draws from (is this the client yet, does a media query match, what does localStorage say), read through 'useSyncExternalStore' … |
| `use-dashboard-title.js` | give every owner-dashboard screen its own <title> (WCAG 2.4.2): «<tab label> \| <brand>». … |
| `use-duplicate-source.js` | «שכפול» on the events / experiences list opens the create form at '?from=<id>'. This hook finds that row among the owner's own items and returns it as a … |
| `use-events-nav-gate.js` | MEH-2369 — decide whether the footer's "אירועים" link appears. It appears only when at least one upcoming public event exists, so a reader who follows it … |
| `use-experiences-nav-gate.js` | MEH-1918 — decide whether the "חוויות" link appears in the nav. It appears only once the surface has real supply, so a reader who follows it never lands on a … |
| `use-favorite-producers.js` | — אין כותרת — |
| `use-focus-return.js` | — אין כותרת — |
| `use-google-code-sign-in.js` | Sign-in for our own Google button (MEH-3690): open Google's popup (GIS code client), swap the one-time code at POST /auth/google/code, and hand the caller the … |
| `use-google-sign-in.js` | The one place that adds Google's GSI <script>: loadGsiScript() for our own Google button, and preloadGsiWhenIdle() so the library is ready before a sign-in … |
| `use-home-filter-gate.js` | MEH-3887 — the browser half of lib/home-filter-gate-inline.js. While html[data-home-filtered] is set, the default grid and the sections under it are hidden … |
| `use-home-page.js` | — אין כותרת — |
| `use-hub-nav-gate.js` | MEH-2858 — decide whether the footer's «קבוצות רכישה» / «סלי הפתעה» links appear. Each appears only while its hub has at least one public item, so no list on … |
| `use-image-loads.js` | For a picture drawn as a CSS 'background-image' (no <img>, so no onError): returns the URL while it loads or has loaded, and null once the browser reports it … |
| `use-instant-profile-save.js` | One dashboard field that saves the moment it changes: PUT /producers/me, tell the page, show «נשמר» for 3 s, and on failure put the old value back and show … |
| `use-intent-prefetch.js` | Start loading a page the moment a reader shows intent to open it — a finger touches the link, the mouse enters it, or it takes focus — instead of waiting for … |
| `use-israel-today.js` | Today's date on the Israel clock for anything a component draws from it («היום», «מחר», a list without yesterday's events). … |
| `use-keyed-read.js` | One async read per 'key', with no state reset inside an effect (react-hooks/set-state-in-effect, MEH-4467). … |
| `use-latest-ref.js` | A ref that always holds the latest value of a prop or callback, for code that runs later and outside render: a listener bound once, a third-party callback … |
| `use-linked-card.js` | Opens a list screen on the one card a link named ('?gb=<id>'): scrolls to it once it is drawn, focuses it, and returns the id so the page can mark it. … |
| `use-list-return.js` | Back from a card on an infinite-scroll list returns the reader to the pages she had loaded and to her place in them, the way the big sites do (Etsy, Airbnb, … |
| `use-my-orders-nav-gate.js` | MEH-3525 — decide whether «ההזמנות שלי» appears in the account menus. MEH-3698: it appears only for a signed-in person who has something to see there — an … |
| `use-order-cart.js` | The buyer's picks on one business page, held by ProducerDetail so the product rows and the order bar read the same state. |
| `use-order-sheet-open.js` | Whether the order sheet is open on a business page. It shuts by itself when the cart empties, so a later «הוספה» does not pop the sheet open again on its own. |
| `use-orders-live.js` | Keep an open «הזמנות» tab current (MEH-3964): once a minute while the tab is visible, and once when it comes back into view, read the pending orders (one … |
| `use-orders-tab.js` | Whether the dashboard shows the «הזמנות» tab, and its counter (orders waiting for an answer). |
| `use-personal-match.js` | /producers' «התאמה אישית» state: the saved answers, the sheet's open state, and the ids of the businesses that match (one GET /producers with the existing … |
| `use-query-param.js` | One query value of the page URL, read without useSearchParams (which needs a Suspense boundary): null on the server, the value from the first client render. |
| `use-rescue-reservation.js` | — אין כותרת — |
| `use-resend-verification.js` | Shared resend-verification-email action + status state, so both the global VerifyBanner nudge and the per-form unverified-email notice drive the same POST … |
| `use-seeded-state.js` | Local, editable state seeded from a prop, re-seeded when the prop's VALUE changes (another card's save patched the profile), without a 'useEffect' that copies … |
| `use-test-business-ids.js` | — אין כותרת — |
| `use-theme-choice.js` | MEH-4358 — the theme choice the page shows now, as React state, for the pickers (components/ThemePicker.jsx, the desktop account menu in Header.jsx). … |
| `use-user-city.js` | — אין כותרת — |
| `use-visual-viewport-box.js` | — אין כותרת — |
| `user-location.js` | User location — localStorage cache + cross-component sync hook. |
| `utils.js` | Frontend utility helpers — keep small, pure, and side-effect-free. More specialized utilities live in their own files (see 'validators.js' for form … |
| `validators.js` | Shared validators for form inputs across the site. Used in /register, /register/producer, and anywhere phone/password need client-side validation. |
| `wa-greeting.js` | The first line of every WhatsApp message a buyer opens from a business page («היי! הגעתי דרך מהמקור — {name}»), MEH-4147. |
| `watch-favorited.js` | MEH-3465: one business's saved state, now and on every change. FavoriteButton, ProducerUpdatesButton, ProducerHeader and ProducerCard each carried this … |
| `webauthn.js` | The browser half of an admin passkey (MEH-3305): turn the server's JSON options into what 'navigator.credentials' takes, and the credential it returns back … |
| `weekly-menu-share.js` | «מה יש השבוע»: the ready WhatsApp message a business sends to her customers, a group or her status. … |
| `whats-new.js` | The «מה חדש» release list for business owners (MEH-3200): which versions have news for businesses, how many lines each has, and whether the owner has already … |
| `whats-on-feeds.js` | The four public lists behind the home page's «מה קורה» strip, in one place: the browser's own read (components/HomeWhatsOn.jsx) and the server's seed … |
| `whats-on-ssr.js` | Reads the «מה קורה» strip's lists on the server, so the home page draws the strip in its first HTML and nothing is inserted above the closing blocks after the … |
| `wizard-step-numbers.js` | Turn a wizard's STEP enum into the numbers a user actually SEES. A step that is conditionally absent makes the enum value and the visible position diverge, … |
| `zod-csp.js` | Turn off Zod's eval probe in the browser, so the CSP stops reporting «Blocked unsafe eval()» on every page that parses an API response. |

### אתר — `frontend/hooks`

| קובץ | מה הוא עושה (מהכותרת) |
|---|---|
| `useDialogFocus.js` | The focus half of a modal dialog's contract, in one place: focus moves into the dialog when it opens, Tab and Shift+Tab stay inside it, and focus returns to … |
| `useDismissedHints.js` | The dashboard tips an owner marked «לא רלוונטי לעסק שלנו» — the questions customers ask (CustomerQuestions.jsx) and the recommended «לשפר את העמוד» rows … |
| `useFirstMoment.js` | The «רגע ראשון» due on the dashboard home right now, if any (MEH-3200 part 2). Wraps lib/first-moments.js with storage. |
| `useMyProducts.js` | The signed-in business's own products (GET /producers/me/products, drafts already left out by the route), for a picker that fills a form from one of them. … |
| `useNearViewport.js` | True once an element comes within 'margin' of the viewport, and true from then on — so a below-the-fold section sends its request only when the reader is … |
| `useScrollAffordance.js` | — אין כותרת — |
| `useTabsKeyboard.js` | The W3C APG Tabs keyboard layer, in one place, for every tablist on the site. Returns the 'onKeyDown' a 'role="tablist"' element wears. |
| `useUnsavedGuard.js` | Warns before an owner leaves a dashboard form with unsaved edits: the browser's own prompt on refresh / tab close, and a confirm on any in-app link that … |
| `useWhatsNew.js` | Two small client-only state holders for the dashboard home (MEH-3200): the newest «מה חדש» release the owner has not seen, and whether the one-time welcome … |

### אתר — `frontend/components`

| קובץ | מה הוא עושה (מהכותרת) |
|---|---|
| `AccountDeleteCard.jsx` | The «מחיקת חשבון» card on /settings → security. It proves the person asking owns the account before calling POST /auth/me/delete, and tells a business owner … |
| `AccountSheet.jsx` | MEH-2578: locale-aware Link — next/link dropped the /en prefix, and with localeDetection off an /en reader landed on the Hebrew page. |
| `AddressSearch.jsx` | — אין כותרת — |
| `AiTextSuggest.jsx` | One button that asks the server for a short AI text, shows it as an editable preview, and on «שימוש ב…» hands it to the caller's field. … |
| `AlertPrefsPanel.jsx` | MEH-54: Alert preference panel shown after a producer is favorited. Allows users to choose which notifications to receive and opt in to push. |
| `AllergenPicker.jsx` | The allergen chips a business ticks for what it sells: one toggle per code, in the canonical order. One picker for the rescue bag and the group buy (MEH-3610). |
| `AppleAuthButton.jsx` | <reference path="../types/browser-globals.d.ts" /> |
| `AreaTermsRow.jsx` | One row of the business page's delivery list: the towns that share the same terms (a zone shows its name, then its towns), and those terms once, on one muted … |
| `AuthUnreachableState.jsx` | What a signed-in area (/admin, /producer/dashboard) shows when a token is stored but /auth/me never answered: a network error with a retry, in place. … |
| `BackToTop.jsx` | — אין כותרת — |
| `BadgeRow.jsx` | — אין כותרת — |
| `BottomNav.jsx` | MEH-731: locale-stripping usePathname (returns "/" on /he and /en) so the home-tab match fires on the localized homepage. … |
| `BrandLoader.jsx` | BrandLoader — the site-wide "waiting for a whole page" indicator (MEH-2599). |
| `Breadcrumb.jsx` | — אין כותרת — |
| `BusinessChatAfterAnswer.jsx` | — אין כותרת — |
| `BusinessCtaLink.jsx` | — אין כותרת — |
| `BusinessLogo.jsx` | A business's logo in a white circle beside its name (MEH-3611). Renders nothing without a logo, so each caller keeps whatever it showed before (a letter … |
| `ButtonSpinner.jsx` | — אין כותרת — |
| `CalendarView.jsx` | — אין כותרת — |
| `CardFulfillmentLine.jsx` | The list card's two fact lines (MEH-4222, Sapir 03/12 «הכל צריך להיות סיבה»): «איך מקבלים» — the same facts as the map card (lib/fulfillment-tags.js), joined … |
| `CategoryIcons.jsx` | The single geometric icon set for every non-photo category surface (map pins, register selector, category-card glyph fallback). … |
| `CategoryRequestModal.jsx` | — אין כותרת — |
| `CategorySelector.jsx` | — אין כותרת — |
| `CategoryTag.jsx` | — אין כותרת — |
| `ChatMessageText.jsx` | — אין כותרת — |
| `ChatWidget.jsx` | — אין כותרת — |
| `ChatWidgetLazy.jsx` | — אין כותרת — |
| `ChipScrollRow.jsx` | — אין כותרת — |
| `CitiesAutocomplete.jsx` | — אין כותרת — |
| `CitySearch.jsx` | — אין כותרת — |
| `ClarityScript.jsx` | — אין כותרת — |
| `ClosingCtaBand.jsx` | The one full-green band that ends every page closing on a business call to action: inverted mark, cream heading, a line or three, the cream join button, an … |
| `CollectionNotice.jsx` | One short line at the point of input telling a person what happens to what they are about to type, plus a link to the privacy page. … |
| `ConnectedAiAppsCard.jsx` | The «עוזרי AI מחוברים» card on /settings → security (MEH-2109). Lists the AI assistants (Claude, ChatGPT) connected to her account and lets her disconnect … |
| `ContactChannelFields.jsx` | The value fields of a business's contact channels (Instagram, site, WhatsApp updates, email, Facebook, order form), one look and one set of labels for every … |
| `ContactCtaVariants.jsx` | — אין כותרת — |
| `CookieBanner.jsx` | — אין כותרת — |
| `CookieSettingsButton.jsx` | — אין כותרת — |
| `CourseMeetingsList.jsx` | MEH-3898 — the meetings of a course on the experience page, one line each: «מפגש 2 · יום שלישי, 12 בינואר 2027 · 18:00». … |
| `CoverageRequestCta.jsx` | — אין כותרת — |
| `CustomCursor.jsx` | — אין כותרת — |
| `CustomerQuestions.jsx` | «שאלות שלקוחות שואלים» — up to 3 questions customers usually ask a business of this category that the page does not answer yet, most important first. … |
| `DashboardFooter.jsx` | MEH-2578: locale-aware Link — next/link dropped the /en prefix, and with localeDetection off an /en reader landed on the Hebrew page. |
| `DateTile.jsx` | The small month/day calendar tile that leads the date row of the event and experience details cards (Luma's date-row icon). … |
| `DeliveryBlock.jsx` | — אין כותרת — |
| `DeliveryChecker.jsx` | — אין כותרת — |
| `DeliveryDayRow.jsx` | — אין כותרת — |
| `DeliveryTerms.jsx` | The MEH-3511 delivery lines on the business page: «מגיע תוך 3–5 ימי עסקים», «מינימום 150₪», and a zone's own «מקבלים הזמנות עד יום שני 12:00». … |
| `DeliveryWaitlistForm.jsx` | — אין כותרת — |
| `DietaryScopeNotes.jsx` | MEH-3982 — under a «האם כל מה שהעסק מוכר טבעוני / צמחוני?» question: one line that says what the word means, and a soft warning when «כן» contradicts the … |
| `DirectoryDisclaimer.jsx` | Directory-only disclaimer — required by Israeli consumer protection law. |
| `DismissHintMenu.jsx` | The ⋮ at the end of a dashboard suggestion row, holding one item, «לא רלוונטי לעסק שלנו». … |
| `EditAccordionCard.jsx` | Accordion shell for the producer edit-tab cards (MEH-1116). The edit page was one long page with 6+ expanded cards; … |
| `EditHubCard.jsx` | Hub-view group tile for the producer edit tab (MEH-1408). The edit tab moved from one flat accordion list to hub-and-spoke: a hub of 4 group tiles, each … |
| `EditorialPhoto.jsx` | — אין כותרת — |
| `EmailLinkUnsubscribe.jsx` | — אין כותרת — |
| `EmailTypoHint.jsx` | «אולי התכוונו ל־noa@gmail.com?» under an email field whose domain looks mistyped (MEH-3123; copy approved by Sapir 14/11). … |
| `EnSearchNotice.jsx` | — אין כותרת — |
| `EntityCover.jsx` | The masthead of an entity detail page — the entity's photo, else a coloured band carrying its category icon (never an empty frame), and an actions corner (the … |
| `EventEntryRow.jsx` | EventEntryRow — the date-rail row for one event or experience (MEH-134 "The Almanac"). … |
| `EventForm.jsx` | Shared create/edit form for producer events. Owns the form state, image upload, and submit (POST /events on create, PUT /events/{id} on edit). … |
| `EventRepeatField.jsx` | «האירוע חוזר כל שבוע» on a NEW event (MEH-4082): a checkbox, and when ticked, the last date. … |
| `ExperienceForm.jsx` | Shared create/edit form for community experiences. Owns form state, the debounced live-moderation check, and submit (POST /experiences on create, PUT … |
| `ExperienceSessionsField.jsx` | MEH-3447 (stage 4 of MEH-3264) — the dates of a recurring workshop, inside the «החוויה חוזרת» block of the owner's form (placement option א of the MEH-3264 … |
| `ExperienceWhenField.jsx` | «מתי זה קורה?» on the experience form: one date, several dates, or «בתיאום מראש» (no date; interested visitors leave details). |
| `FadeInSection.jsx` | — אין כותרת — |
| `FarmerDeclarationCheckbox.jsx` | The grower line («גידלתי בחלקתי בלבד») as a checkbox, for a business that moves into ירקות/פירות after registration. |
| `FavoriteButton.jsx` | — אין כותרת — |
| `FieldHelpLabel.jsx` | A form field's label with a small «?» beside it that opens a one-line explanation of the field under the label (MEH-3740). … |
| `FilterSheet.jsx` | — אין כותרת — |
| `Footer.jsx` | MEH-2578: locale-aware Link — next/link dropped the /en prefix, and with localeDetection off an /en reader landed on the Hebrew page. |
| `FooterSlot.jsx` | MEH-731: locale-stripping usePathname (returns "/map" on /he/map and en/map) so the '=== "/map"' check below fires under next-intl [locale] routing — … |
| `FormFillBox.jsx` | «יש לכם מתכון כתוב?» (MEH-3740): the owner pastes text she already has and the form fills itself as a draft. … |
| `FridayDeliveryStrip.jsx` | — אין כותרת — |
| `GalleryViewAllButton.jsx` | The «כל התמונות (n)» pill on a cover photo that opens the shared Lightbox at the first image. … |
| `GoogleAuthButton.jsx` | <reference path="../types/browser-globals.d.ts" /> |
| `GoogleRatingLine.jsx` | Two views of ONE live Google rating, both fed by useGoogleRating: GoogleRatingChip (named) — a bordered pill under the header one-liner: «★★★★½ 4.5 · 610 … |
| `GroupBuyProductPicker.jsx` | «מילוי ממוצר קיים» above the group-buy product name: picking one of the business's own products fills the name and the regular price, both still editable. … |
| `GuideArticle.jsx` | Shared shell for MEH-539 onboarding guide pages under /about/for-businesses/guides/{slug}. … |
| `GuideCard.jsx` | One business guide as a card: read time, title, preview, «לקריאה». The guides index lists them; a guide's «מדריכים נוספים» shows 2–3. |
| `GuideDashboardLink.jsx` | Inside a business guide: a screenshot of the dashboard place the text is talking about, and a link that opens that exact place. |
| `GuideDetails.jsx` | A guide section closed by default («לסקרנים»), so a long guide stays short for most readers (Sapir 9/12/2026). … |
| `GuideHelpLine.jsx` | One line at the end of every business guide: stuck? write to the team on WhatsApp (Sapir 7/12/2026, «שאם צריכים עזרה יכולים לפנות אליי»). … |
| `HandoverChooser.jsx` | «איסוף או משלוח?» — for a business whose contact button opens WhatsApp and that has two or more pickup points or delivery zones, the buyer picks one before … |
| `Header.jsx` | Header — the site's top bar: the logo, the main navigation, search and the account menu (with the appearance picker). … |
| `HeroSearch.jsx` | — אין כותרת — |
| `HistoryBackLink.jsx` | MEH-2857 — «→ חזרה» on an item page (group buy, event, experience, recipe) that returns to the exact page the visitor came from, with its scroll and filters … |
| `HolidayIcon.jsx` | — אין כותרת — |
| `HomeWhatsOn.jsx` | MEH-2859 — one home strip for everything date-bound at the businesses: events, experiences, group buys and surprise baskets. … |
| `HomepageMiniMap.jsx` | Lazy-loaded mini-map preview on the homepage — discovery prominence per MEH-538. Click anywhere → /map. |
| `HomepageMiniMapLazy.jsx` | Fetch the homepage mini-map (Leaflet + its tiles) only when the visitor scrolls near it. … |
| `HomepageMiniMapSkeleton.jsx` | SSR-able loading fallback for the HomepageMiniMap dynamic import on the homepage. Reserves height on first paint (before JS hydrates) so the above-the-fold … |
| `HostAddCta.jsx` | The «הוסיפו חוויה / אירוע» call to action on a public list. A business owner goes straight to the dashboard form; … |
| `HoursText.jsx` | MEH-2604: free-text hours as the owner typed them («א׳–ה׳ 9:00–17:00»), rendered inside the RTL page with every time RANGE isolated left-to-right. |
| `HubAlertHint.jsx` | MEH-3117 — the way out of an empty hub tab (/rescue, /group-buys): one line saying how to hear about the next one (save a business, turn on its alert) and a … |
| `HubFaq.jsx` | A short «שאלות נפוצות» block at the bottom of a hub list (/group-buys, /rescue): closed <details> rows and the matching FAQPage JSON-LD, both built from the … |
| `HubFaqLink.jsx` | One short link to a hub's «שאלות נפוצות» (HubFaq). The questions sit under the list, and the list has no pages, so with many group buys or bags nobody scrolls … |
| `HubShell.jsx` | MEH-3013 — the ONE head every «מה קורה» tab renders: the photo hero (eyebrow · H1 · subtitle) and, directly under it, the shared tab row. … |
| `ImageGallery.jsx` | — אין כותרת — |
| `ImageWithFallback.jsx` | — אין כותרת — |
| `InfoTooltip.jsx` | — אין כותרת — |
| `InstallPrompt.jsx` | <reference path="../types/browser-globals.d.ts" /> |
| `IosViewportPin.jsx` | — אין כותרת — |
| `KashrutBadgeStrip.jsx` | — אין כותרת — |
| `LanguageToggle.jsx` | — אין כותרת — |
| `Lightbox.jsx` | — אין כותרת — |
| `ListingHubTabs.jsx` | MEH-2859 — the one tab row for everything date-bound at the businesses: «אירועים» · «חוויות» · «קבוצות רכישה» · «סלי הפתעה». … |
| `LocationBanner.jsx` | — אין כותרת — |
| `LocationModal.jsx` | — אין כותרת — |
| `LoginPromptGoogle.jsx` | — אין כותרת — |
| `LoginPromptModal.jsx` | — אין כותרת — |
| `MapBottomSheet.jsx` | — אין כותרת — |
| `MapComponent.jsx` | <reference path="../types/browser-globals.d.ts" /> <reference path="../types/leaflet-plugins.d.ts" /> |
| `MapProducerCard.jsx` | — אין כותרת — |
| `MenuImport.jsx` | «העלו תפריט» on the products card (MEH-3430). The owner picks photos or a PDF of her menu, the server reads it with Claude and returns rows, she checks and … |
| `MenuReviewRow.jsx` | One product the menu reader found, editable before it is published (MEH-3430): name, description, price from/to, unit. … |
| `MiniMap.jsx` | <reference path="../types/leaflet-plugins.d.ts" /> |
| `MiniMapLazy.jsx` | The one way a page mounts MiniMap. Leaflet loads in the browser only (ssr: false), so until its chunk arrives this draws a placeholder of the map's exact box … |
| `NationwideZones.jsx` | Under «משלוחים לכל הארץ»: the areas on other terms (MEH-3511) — e.g. «גוש דן, אקספרס»: its cities, fee, minimum, delivery time, own order cutoff and next … |
| `NavAppGlyphs.jsx` | — אין כותרת — |
| `NavigationProgress.jsx` | A thin bar along the top of the window from the moment a navigation to another page starts until that page is on screen. |
| `NextDeliveryLine.jsx` | «המשלוח הבא: יום שלישי 24.11» under a delivery day heading, and «המשלוח הבא לחיפה: …» under the «מגיעים אלייך?» answer (MEH-3485). |
| `OAuthTermsLine.jsx` | — אין כותרת — |
| `OfferBadge.jsx` | Render a business's single active offer: a 'line' under the status in the business-page header (MEH #2659; … |
| `OrderDateRow.jsx` | «למתי?» on the businesses list (MEH-4074): «היום · מחר · תאריך אחר», and a date field after «תאריך אחר». … |
| `OrderRepeatStop.jsx` | «לעצור את ההזמנה הקבועה» behind one confirm step, for the buyer's status page and the business's order card alike (MEH-3933). |
| `OwnerRow.jsx` | OwnerRow — who runs an event or an experience, as one tappable row: initial avatar, the line, and a forward chevron (the Eventbrite «Organized by» / Airbnb … |
| `OwnerSectionEditLink.jsx` | Owner-only per-section edit affordance on the public business page (MEH-1306) — a calm muted pencil beside a mapped section that deep-links into the matching … |
| `PageFillPanel.jsx` | «ספרו לנו על העסק» (MEH-3483). The owner writes about her business in her own words; Claude drafts the page fields; … |
| `PageFillReview.jsx` | The second half of «ספרו לנו על העסק» (MEH-3483): a draft of the page fields shown field by field, each with a checkbox, and the save of only what the owner … |
| `Pagination.jsx` | — אין כותרת — |
| `PartnerStoresField.jsx` | The «נמכר דרך חנויות אחרות» answer (MEH-3977): a checkbox, and under it the store names, comma separated. … |
| `PartnerStoresLine.jsx` | On the business page, name the other stores that sell its products (MEH-3977): «המוצרים נמכרים גם דרך פארמרים, הענתיות ועלה הביתה». … |
| `PasskeyRecoveryPanel.jsx` | PasskeyRecoveryPanel — the second sign-in step when the passkey did not answer (MEH-3305): the admin cancelled the device prompt, or the device is gone. … |
| `PasswordInput.jsx` | MEH-306 — reusable password input with live policy feedback. |
| `PasswordStrength.jsx` | — אין כותרת — |
| `PersonalMatchSheet.jsx` | The «התאמה אישית» quiz: four short questions (diet, allergy, settlement, delivery or pickup) whose answers re-order /producers so the matching businesses come … |
| `PhoneVerifyCard.jsx` | — אין כותרת — |
| `PickupGroupLink.jsx` | «קבוצת וואטסאפ» (or «ערוץ וואטסאפ» for a channel) under one pickup point: the point's own WhatsApp group ('location.pickup_group_url', read by the API from … |
| `PickupSchedule.jsx` | Under a pickup point on the business page: its pickup days («איסוף ביום שלישי»), its own order cutoff («מקבלים הזמנות עד יום רביעי 15:00») and the next pickup … |
| `PlaceWhenField.jsx` | The «can customers come to you?» part of the fulfilment question, asked the Google Business way: one box for the place, and only when it is ticked, «מתי אפשר … |
| `PrehydrationInputReplay.jsx` | — אין כותרת — |
| `PricingCalculator.jsx` | The calculator inside the «איך לתמחר מוצר» guide (MEH-4124): costs in five numbered steps, a suggested price per unit out, updated as the owner types. … |
| `PrimaryContactButton.jsx` | — אין כותרת — |
| `ProducerCard.jsx` | — אין כותרת — |
| `ProducerOAuthButtons.jsx` | <reference path="../types/browser-globals.d.ts" /> |
| `ProducerUpdatesButton.jsx` | — אין כותרת — |
| `ProducersClient.jsx` | — אין כותרת — |
| `ProducersPageLinks.jsx` | The /producers page links for the server-rendered pages: «previous / next» under the grid, and the state for a ?page= past the end. … |
| `ProductDescriptionSuggest.jsx` | «הצעת תיאור» under a product's description field (MEH-3479): asks the server for a short description from what the form holds now, shows it as an editable … |
| `ProductGroupSuggest.jsx` | «הצעת קבוצות» inside the organizer (MEH-3478): asks the server for a group per product that has none, shows the suggestion as a preview the owner edits … |
| `ProductOrganizer.jsx` | Inside the dashboard's products card: the owner sets the order of her products (drag handle or arrows) and sorts them into groups (MEH-3055). … |
| `ProductPrice.jsx` | A product's numeric price with what it is per (MEH-2936): «80₪ לבקבוק». The price sits in its own dir="ltr" span (MEH-1140 bidi isolation); … |
| `ProductPriceUnitField.jsx` | The «לפי מה המחיר?» dropdown in the owner's product form (MEH-2936): unit / kg / 100g / bottle / box, with a line that says where the choice shows. |
| `ProductsSection.jsx` | Producer-self CRUD editor for their product catalog (name, price range, diet flags, image). Self-fetching card — no props. |
| `ProfileCompletenessCard.jsx` | — אין כותרת — |
| `PromotedServiceChips.jsx` | — אין כותרת — |
| `RecipeForm.jsx` | RecipeForm — MEH-590 chunk 3/4 of the producer-recipes epic. |
| `RecipeStatusBadge.jsx` | RecipeStatusBadge — MEH-590 chunk 3/4 of the producer-recipes epic. |
| `RegisterIdentityCheck.jsx` | Under «הבא» on the sign-up form's details step: when this business already has a page (any status, with an account or without), say so before a second one is … |
| `RegisterNameCheck.jsx` | Under the business-name field of the sign-up form: when a live business already carries the typed name, say so and point its owner at the existing page … |
| `RegistrationCta.jsx` | The sign-up block on a public event / workshop page, by the owner's «איך נרשמים?» choice (MEH-2768): site_form → «הרשמה לסדנה/לאירוע» opens the form below it, … |
| `RegistrationMethodField.jsx` | «איך נרשמים?» — the owner picks how visitors sign up to an event or an experience (MEH-2762 chunk 2): on-site form (default), WhatsApp, phone, or an external … |
| `RegistrationOverlays.jsx` | The two phone surfaces of the event / workshop sign-up (MEH-3043, Sapir 13/11 option ב): a sticky bar that keeps the sign-up action in reach while the inline … |
| `RegistrationSessionSelect.jsx` | MEH-3447 — «מועד», the first field of the sign-up form on a recurring workshop with dates (placement option א of the MEH-3264 study; … |
| `RegistrationsList.jsx` | The owner's list of on-site sign-ups for one event / workshop (MEH-2766), as a closed-by-default disclosure on the manage page. … |
| `RemountWhenShown.jsx` | MEH-3987 — a page that stays alive while another page is open (Next 'cacheComponents', React Activity) has its effects cleaned up when it is hidden and run … |
| `ReportButton.jsx` | — אין כותרת — |
| `ReportInfoModal.jsx` | ReportInfoModal — "מצאתן טעות בפרטים?" (MEH-1443) |
| `RevealReady.jsx` | MEH-4135 — tells the <head> reveal gate (lib/reveal-gate-inline.js) that the app's JS runs, on every page, so the gate keeps html[data-reveal] and … |
| `ReviewCardCanvas.jsx` | MEH-1428 chunk B ("ערכת שיתוף") — turns one of the owner's visible reviews into a ready-to-post 1080×1920 story card: stars, the review text, her business … |
| `ReviewInviteCard.jsx` | — אין כותרת — |
| `ReviewReportMenu.jsx` | The ⋮ at the top-end of a review card, with one item «דיווח על הביקורת» that opens the report dialog (MEH-3260). … |
| `ReviewsSection.jsx` | — אין כותרת — |
| `SaveButton.jsx` | — אין כותרת — |
| `SearchCorrectionNote.jsx` | Tell the person that the hero search re-read their query on the other keyboard layout ("sca" -> «דבש»), and let them search for exactly what they typed … |
| `SectionAnchorNav.jsx` | — אין כותרת — |
| `ShareButton.jsx` | — אין כותרת — |
| `ShareMessageActions.jsx` | «שליחה בוואטסאפ» + «העתקת ההודעה» under a ready message the business sends to her customers, with «הועתק» / an error line. |
| `ShareSiteActions.jsx` | — אין כותרת — |
| `Skeleton.jsx` | — אין כותרת — |
| `SmoothScrollProvider.jsx` | — אין כותרת — |
| `SpeedInsightsRedacted.jsx` | — אין כותרת — |
| `StatusPage.jsx` | — אין כותרת — |
| `StoryCardCanvas.jsx` | <reference path="../types/browser-globals.d.ts" /> |
| `SupportContactSheet.jsx` | The one «צרו קשר» sheet for business owners: WhatsApp · email · form, in that order, wherever the dashboard offers to reach the team (help row, rejected / … |
| `ThemePicker.jsx` | the light / dark / automatic picker of the phone account sheet (MEH-4358). Writes the choice through lib/theme-choice.js. |
| `Toaster.jsx` | — אין כותרת — |
| `TrustBadge.jsx` | — אין כותרת — |
| `UnverifiedEmailNotice.jsx` | Inline notice shown in a producer create form when the API rejects the publish with the verified-email 403 — the gate message plus a "שלחו שוב" resend CTA, so … |
| `VerifyBanner.jsx` | — אין כותרת — |
| `VideoChip.jsx` | The «סרטון» chip on a business page's cover (MEH-339). A YouTube video opens in a dialog and plays in the page; … |
| `WebMcpTools.jsx` | MEH-2109 — offers the site's search to an AI agent running in the visitor's browser (WebMCP): one read-only tool, search_businesses, that answers through the … |
| `WhatsAppQuestionChips.jsx` | — אין כותרת — |
| `WhatsAppShareButton.jsx` | — אין כותרת — |
| `WhatsAppUpdatesPill.jsx` | — אין כותרת — |
| `WhatsThis.jsx` | Reusable tap-to-expand "מה זה?" disclosure (MEH-1115). Business owners hit domain terms ("ערוץ ראשי", "טופס הזמנות", "קבוצת רכש") with no explanation at the … |
| `account-menu-icons.js` | The one icon per account-menu row, shared by the phone account sheet and the desktop avatar dropdown, so the two menus show the same picture for the same row … |
| `admin/AccountLinkPanel.jsx` | ONE place on the admin edit page to hand a business to its owner, under one name, «הקישור לשיוך החשבון». … |
| `admin/AdminAboutFieldHints.jsx` | On the admin business edit page, list the facts the «אודות» text holds that a field should hold (payment, pickup, cutoffs, fees, workshops…), so the admin … |
| `admin/AdminAgentUsage.jsx` | The admin analytics card «סוכני AI באתר»: how many times AI assistants (Claude, ChatGPT, …) called the site's MCP servers in the last 30 days, by assistant … |
| `admin/AdminAlcoholPanel.jsx` | — אין כותרת — |
| `admin/AdminBusinessEventsPanel.jsx` | On a business's admin edit page: its events, and the owner's own EventForm to add one or edit one on the business's behalf, with the «בית העסק אישר» box on … |
| `admin/AdminBusinessExperiencesPanel.jsx` | On a business's admin edit page: its experiences (workshops), and the owner's own ExperienceForm to add one or edit one on the business's behalf, with the … |
| `admin/AdminCatalogPlatform.jsx` | One line above the catalog import on the admin edit page: which platform the business's catalog lives on, read from its website link, and which import path … |
| `admin/AdminDeliveryPaymentPanel.jsx` | Lets the admin fill a business's delivery (day + minimum per city), order window and payment info — the same three editors the owner uses on … |
| `admin/AdminDescriptionFields.jsx` | The short and the full description on the admin producer form, with the same caps and counters the owner sees in her dashboard, so a page an admin writes is a … |
| `admin/AdminDuplicateMatches.jsx` | On the admin «new business» form, after the server answered 409 DUPLICATE_BUSINESS, list the businesses we already have that share a phone, email, Instagram, … |
| `admin/AdminFeedbackModal.jsx` | The «request changes» / «reject» dialog of the admin review queues: a title, the item line, a feedback textarea, cancel and send. … |
| `admin/AdminIdentityMatchesPanel.jsx` | On a business's admin edit page, on demand: every other page that shares a phone, email, Instagram, website or Facebook with this one (any status, with an … |
| `admin/AdminKashrutPanel.jsx` | Attach a kashrut certificate the business sent the admin and turn its badge on, from the business's admin edit page. … |
| `admin/AdminLicenceExpiry.jsx` | On /admin, the approved businesses whose producer licence runs out within 30 days, so the admin can chase it before it lapses. |
| `admin/AdminLinkPanel.jsx` | — אין כותרת — |
| `admin/AdminLoadError.jsx` | — אין כותרת — |
| `admin/AdminLogoField.jsx` | The business's logo on the admin producer form (create and edit), for a page the admin builds on the owner's behalf: upload, show, replace, remove. … |
| `admin/AdminMatchLine.jsx` | One line about another business that shares a phone, email, Instagram, website or Facebook with this one: a link to its edit page, its status, «no owner» or … |
| `admin/AdminOrdersOnBehalfPanel.jsx` | «הזמנות מהאתר בשם בית העסק» on the admin edit page: after the owner agreed, the admin turns site orders on (or off) for her, with the pickup days and hours … |
| `admin/AdminOwnerStoryFields.jsx` | The «מאחורי העסק» fields on the admin producer form — the owner's one-line bio and her photo — for a page an admin builds on the owner's behalf. |
| `admin/AdminPackagingStamps.jsx` | «חותמות על אריזות מוצרים» on /admin/kashrut (MEH-4254): every product stamp waiting for review, with its photo, the body's name as the business typed it … |
| `admin/AdminPhotoGrid.jsx` | The admin business form's photo grid. Marks the first photo as the main one (it is the card photo everywhere on the site) and lets the admin promote any other … |
| `admin/AdminProductImageButton.jsx` | Next to one product on the admin edit page: its current photo (if any) and «העלאת תמונה» / «החלפת תמונה». … |
| `admin/AdminProductImagesPanel.jsx` | On the admin edit page of a page whose products the admin may not edit (a page with an owner, or a pending / rejected one), list its products with the photo … |
| `admin/AdminProductImport.jsx` | The admin imports a business's catalog from its existing store as DRAFTS, reviews them, and approves (in the owner's place, Sapir 16.11) or deletes them. … |
| `admin/AdminProductRenameButton.jsx` | «שינוי שם» on one product row of DraftProductsPanel: the admin renames a product on a page with no owner yet (draft or live) without deleting it, so its … |
| `admin/AdminProductSourcePicker.jsx` | «מבית עסק אחר באתר» on one product row of the admin edit page: the admin picks the business on the site that makes the product (Pri Teva's eggs → Ilan … |
| `admin/AdminRescueMetrics.jsx` | On /admin/analytics, the rescue-bag pilot's numbers for the last 30 days: bags offered and reserved, no-shows, repeat buyers. |
| `admin/AdminReviewReply.jsx` | On /admin/reviews, show the business owner's reply under a review, its AI flag, and a «הסירי תגובה» action with a confirm. |
| `admin/AdminRowMenu.jsx` | — אין כותרת — |
| `admin/AdminSearchMisses.jsx` | The admin analytics card «חיפושים שלא מצאו כלום»: what people searched on the results page and got zero businesses for, last 30 days, most frequent first. … |
| `admin/AdminVerifiedPanel.jsx` | — אין כותרת — |
| `admin/BillingCsvButton.jsx` | — אין כותרת — |
| `admin/BillingYearCard.jsx` | — אין כותרת — |
| `admin/BlockUserConfirm.jsx` | MEH-3375 — the confirm step before an admin blocks a user. Blocking the only owner of a live business hides it and cancels its open bookings, each mailed … |
| `admin/ClaimLinkPanel.jsx` | — אין כותרת — |
| `admin/DraftPreviewLinkPanel.jsx` | — אין כותרת — |
| `admin/DraftProductsPanel.jsx` | — אין כותרת — |
| `admin/ExtensionPhotoPicker.jsx` | On the admin «בית עסק חדש» form opened by the «הוסף למהמקור» extension: the photos it brought from Instagram / Maps, to tick and send to the gallery (at most … |
| `admin/KashrutCertReading.jsx` | KashrutCertReading — what the AI read on a certificate, inside the admin's «אישור תג כשרות» dialog (MEH-4238, Sapir 03/12/2026). |
| `admin/OutreachDemoRequest.jsx` | On /admin/outreach, the pieces of the "sample page on request" flow: the «ביקשו עמוד» badge on a lead the business sent itself, and, on an open lead, the … |
| `admin/OwnerDetachControl.jsx` | — אין כותרת — |
| `admin/OwnerInvitePanel.jsx` | — אין כותרת — |
| `admin/ProducerForm.jsx` | — אין כותרת — |
| `admin/PublishWithConsentPanel.jsx` | — אין כותרת — |
| `admin/ReviewLinkPanel.jsx` | On an APPROVED business's admin edit page, mint the business's «request a review» link so the admin can send it to the owner ready-made (MEH-4026) — the same … |
| `admin/TestBusinessTag.jsx` | — אין כותרת — |
| `admin/TestBusinessToggle.jsx` | — אין כותרת — |
| `admin/WhatsappBlockedSection.jsx` | Admin: WhatsApp messages the outbound guard dropped outside production (MEH-3402 follow-up). … |
| `admin/producer-form-initial.js` | Turn the admin producer payload (GET /admin/producers/{id}) into ProducerForm's field state and its page-open seed, so the edit form's FIRST render already … |
| `admin/useDraftImport.jsx` | On a draft's admin edit page: tells the «הוסף למהמקור» extension which draft is open, and when the extension sent details here (#import), fills only the … |
| `admin/useExtensionImport.js` | Reads the «הוסף למהמקור» extension's #import fragment once, clears it from the address bar, and fetches the photos the extension stashed. … |
| `admin/useExtensionPrefill.js` | Puts the «הוסף למהמקור» extension's values on the admin form once: the create form as a draft (MEH-4049), or an existing draft's edit form (MEH-4141). … |
| `admin/useGalleryUpload.js` | Uploads the admin's picked gallery photos one by one and keeps every photo that made it, even when a later one fails; … |
| `auth/AuthHeroPane.jsx` | The photo pane of the account pages' split layout (/login, /register, AuthSplitLayout for /forgot-password and /reset-password): photo, green scrim, «טרי · … |
| `auth/AuthSplitLayout.jsx` | — אין כותרת — |
| `brand/LogoLockup.jsx` | LogoLockup — the site logo in the visitor's language (MEH-4380). |
| `brand/Seed.jsx` | Seed — one seed, as a brand element (MEH-2833). Unlike the logo, a single seed may be rotated, scaled and given any seed colour. … |
| `brand/SeedBurst.jsx` | The seed layer's success moment (MEH-2833, board 5 v2): the logo bloom and two rings of single seeds pointing outward, left open below the bloom (as on the … |
| `brand/SeedMark.jsx` | SeedMark — the full bloom (the logo's five seeds, in place), as decoration. MEH-2833: the logo is never rotated, recoloured or rearranged; … |
| `brand/SeedRain.jsx` | Small delight 15 (MEH-4420): five quick taps on the footer logo and the logo's seeds fall gently down the screen, then go. … |
| `cities-paste.js` | Paste a whole list of cities into a CitiesAutocomplete field: one request checks every name, the known ones become chips, the rest are reported instead of … |
| `dashboard/AvailabilityStillRight.jsx` | «הזמינות עדיין נכונה?» on the dashboard's availability card: one tap tells the site the shown availability is still true, and the business page then prints … |
| `dashboard/CoverageCtaToggle.jsx` | The owner's on/off for the public «לא מגיעים אליך?» CTA on her page. Saves immediately (one field, no form), like the alert switches in AlertPrefsPanel. |
| `dashboard/PackagingStampField.jsx` | «השגחה על האריזה» in the owner's product form (MEH-4254): the supervising body as printed on the package, a photo of the stamp, and where its review stands … |
| `dashboard/ProductMoreFields.jsx` | «פרטים נוספים» in the owner's product form (MEH-4007): everything past image, name, price and description — price unit, sizes, diet tags, ingredients and … |
| `dashboard/ProductVariantsField.jsx` | The «אפשרויות» block of the owner's product editor: sizes or flavours of one product, each with a name, an optional price, an «במלאי» switch and its place in … |
| `dashboard/ProductWeekdaysField.jsx` | «ימים שהמוצר זמין» in the owner's product form (MEH-3618): «כל הימים» (the default) or some of the seven days, as chips. Holds the mask in the form; … |
| `dashboard/RescueItemFields.jsx` | The «סל הפתעה / פריט אחד» choice in the rescue publish form, and the item's own fields: one of the business's products or «פריט אחר» with a name, a short … |
| `dashboard/RescueScheduleForm.jsx` | The weekly surprise-bag routine of every pickup point: days, hours, how many bags and the price, set once; … |
| `dashboard/RescueScheduleStrip.jsx` | One line per pickup point under the counters on the rescue tab: what tomorrow's routine bag is, and «לדלג על מחר» (or «לבטל את הדילוג»). … |
| `dashboard/RescueTab.jsx` | — אין כותרת — |
| `dashboard/google-profile/GoogleProfileCheck.jsx` | Compare what Google shows with the business page, on request (MEH-3641): name, phone and website each get a verdict; … |
| `dashboard/google-profile/GoogleProfileGuide.jsx` | The three steps to open or fix a Google Business Profile, the business page's link to paste into it, and Google's rule on review incentives (MEH-3641). |
| `dashboard/google-profile/GoogleProfileHubTile.jsx` | The «הפרופיל בגוגל» tile in the edit tab's hub, after «קשר» (MEH-3723, Sapir's pick 22/11). … |
| `dashboard/google-profile/GoogleProfileLink.jsx` | Find the business's own Google profile and link it, or unlink it (MEH-3641). The server accepts a link only when the Google name or phone matches the … |
| `dashboard/google-profile/GoogleProfileTool.jsx` | The body of /producer/dashboard/google-profile (MEH-3641): reads whether the business is linked and whether Google can be asked, then shows the link half, the … |
| `dashboard/orders/BusinessIdField.jsx` | The business number field on the order settings card, with a «?» that says why the law asks for it and where buyers see it. |
| `dashboard/orders/DailyLimitField.jsx` | «כמה ביום» in a product row of the orders tab: how many units of a product (or of one of its sizes or flavours) can be ordered for one pickup day. … |
| `dashboard/orders/HoursChoice.jsx` | An hours dropdown with «אחר…»: the owner picks a common value, or types any whole number of hours up to the server's cap. |
| `dashboard/orders/LeadDaysField.jsx` | «כמה זמן מראש צריך להזמין» in a product row of the orders tab (MEH-3932): the product is offered only for pickup days at least that many days off, on the … |
| `dashboard/orders/ManualOrderAdded.jsx` | Right after the owner adds an order she took by phone or WhatsApp (MEH-4200): «ההזמנה נוספה לרשימה», and the ready message with the order page's link: «שליחה … |
| `dashboard/orders/OrderActions.jsx` | The buttons an order's status offers the business, and the one dialog a button opens. … |
| `dashboard/orders/OrderCard.jsx` | One on-site order as the business sees it: who, what, when, how much, and the actions its status allows. |
| `dashboard/orders/OrderCustomerMessagesCard.jsx` | «מה הלקוחות מקבלים» in the «הזמנות» tab: a closed card that, when opened, shows the order as a timeline: one step per moment, its channels as chips; … |
| `dashboard/orders/OrderCustomersCard.jsx` | «הלקוחות שלכם» in the «לקוחות» tab of orders: who ordered through the site, how many times and when last, «לקוח חוזר» from two orders, and a CSV download so … |
| `dashboard/orders/OrderDayRow.jsx` | One order on the day sheet: who, when, what to hand over, and for a delivery where to drive, with a call button and Waze / Google. |
| `dashboard/orders/OrderDaySheet.jsx` | One order day on one page, to pack from and to drive with: what to pack (the day's confirmed counts), the pickups by place, and the deliveries in driving … |
| `dashboard/orders/OrderDialogs.jsx` | The four forms an order action may need: a final price after weighing, a decline reason, a proposed change, a hand-over code, and a cancel note. … |
| `dashboard/orders/OrderHistory.jsx` | «היסטוריית ההזמנה» — a closed disclosure at the foot of the order card; opening it reads who moved the order and when. |
| `dashboard/orders/OrderPaidControl.jsx` | On the business's order card (MEH-3962): «סמנו כשולם», or, once marked, «✓ שולם» with an undo; … |
| `dashboard/orders/OrderPrepList.jsx` | «מה להכין» above the order lists: for each pickup day from today for a week, how many of each product and size to prepare — confirmed, and apart from it what … |
| `dashboard/orders/OrderProductsCard.jsx` | The business's products with the two switches on-site ordering needs every day: «פתוח להזמנה באתר» and «אזל כרגע». |
| `dashboard/orders/OrderQuickReplies.jsx` | «תשובות מוכנות» on the order card: a closed list of fixed WhatsApp replies (ready for pickup, something ran out, running late, thank you). … |
| `dashboard/orders/OrderRepeatControl.jsx` | On the business's order card, for an order of a weekly repeat (MEH-3933): the day and time it repeats on, and the stop button. |
| `dashboard/orders/OrderSettingsAdvanced.jsx` | The order settings most businesses never change — the per-slot cap, the customers' cancel cutoff, Shabbat, the minimum order and the slot length — behind one … |
| `dashboard/orders/OrderSettingsCard.jsx` | The business's on-site ordering settings: on/off, auto-confirm with its per-slot cap, the customers' cancel cutoff, Shabbat and festivals, minimum order, slot … |
| `dashboard/orders/OrderSettingsFields.jsx` | The two row shapes the order-settings card is built from: a labelled switch, and a label with its «?» over a control. |
| `dashboard/orders/OrderSetupChecklist.jsx` | «מה חסר כדי לקבל הזמנות» — the four things a business needs before customers can order, each with a ✓ once done, at the top of the «הזמנות» tab. … |
| `dashboard/orders/OrderStyleQuestion.jsx` | «איך מזמינים אצלכם?» above the order settings: three answers (fixed hours, by arrangement, delivery). … |
| `dashboard/orders/OrderWeekShareCard.jsx` | «מה יש השבוע» in the «הזמנות» tab: a ready message with what can be ordered this week, the open days and the order link, with «שליחה בוואטסאפ» (she picks the … |
| `dashboard/orders/OrderWindowsCard.jsx` | The weekly hand-over windows: on which days and hours a customer can collect (or get a delivery). The order slots are cut from these. |
| `dashboard/orders/OrdersBoard.jsx` | The four order lists of the «הזמנות» tab — מחכות לטיפול / מאושרות / היום / הסתיימו — with a count on each tab, and the empty states: no order ever (approved … |
| `dashboard/orders/OrdersCalendar.jsx` | The owner's orders by date — a day, a week (Sunday to Saturday) or a month — with three numbers on top (orders, their sum, what is still to collect) and each … |
| `dashboard/orders/OrdersCalendarDay.jsx` | One day of the orders calendar: the day's heading with how many orders and their sum, and a row per order (time, who, status, what, how much, paid or not). … |
| `dashboard/orders/OrdersSections.jsx` | The owner orders page in four tabs (Sapir 06/12: «הזמנות» · «מוצרים» · «הגדרות» · «הודעות ללקוחות»): which tab is open, the tab row, and one panel per tab. |
| `dashboard/orders/OrdersViewSwitch.jsx` | «לפי מצב» or «לפי תאריך» above the owner's orders: the status lists she has today (OrdersBoard) or the day / week / month calendar (OrdersCalendar). … |
| `dashboard/orders/OwnerNoteField.jsx` | A business's private note (MEH-4038), closed by default: a small «הוספת …» button when there is no note, the note on one line with «עריכה» when there is, and … |
| `dashboard/orders/PrepToolLines.jsx` | The day's group buys and surprise bags as lines of «מה להכין» and of the day sheet's «מה לארוז»: how many units of a group buy are picked up that day, and how … |
| `dashboard/orders/ProductsBulkBar.jsx` | «בחירת כמה» in the orders tab's products card (MEH-4344): with products ticked, one tap opens, closes, marks sold out or back in stock, or sets how far ahead … |
| `dashboard/orders/StaffLeave.jsx` | MEH-4242 — a staff member of a business (MEH-3526) leaves its team on her own. The server route existed (DELETE /users/me/staff-membership) with no button … |
| `dashboard/orders/ToolItemCard.jsx` | A group buy or a surprise-bag offer as a card on the «היום» and «הסתיימו» lists of the orders tab (MEH-4464): what it is, how many, its status, and a link to … |
| `dashboard/orders/use-products-selection.js` | The orders tab's products list state for MEH-4344: the search text, which products it shows, «בחירת כמה» on or off, and which products are ticked. |
| `dashboard/staff/StaffCard.jsx` | «צוות להזמנות» on the owner's «כלים» tab (MEH-3526): who handles the business's orders, an invite by email, remove, send again. |
| `group-buy/GroupBuyBulkOffer.jsx` | slk item 2, «הנחת כמות» part B (MEH-4446): on a group buy's page, one line that tells a big buyer the lower price for a large single order («מזמינים 10 ק"ג או … |
| `group-buy/GroupBuyBulkPriceFields.jsx` | slk item 2, «הנחת כמות» part B (MEH-4446): one lower unit price for a single order of at least N units (a restaurant or a kindergarten ordering a lot). … |
| `group-buy/GroupBuyCalendarButton.jsx` | MEH-3597 (Sapir 21/11, «תבדוק מה עוד חסר»): a member who joined can put the pickup in her calendar, as an event page allows (MEH-2468). … |
| `group-buy/GroupBuyLineTotal.jsx` | MEH-3592: under the quantity field — what is left (a units cap) and what the order comes to («3 ק"ג × 13₪ = 39₪»). … |
| `group-buy/GroupBuyMemberPanel.jsx` | MEH-3592: what a participant sees on the join card — her confirmation, a quantity she can change until the deadline (Kickstarter: a pledge can change until … |
| `group-buy/GroupBuyOwnerSettings.jsx` | MEH-3592: on the owner's group-buy card — change the caps (never below what already joined, the server refuses that) and stop / reopen joins. … |
| `group-buy/GroupBuyPickupList.jsx` | MEH-3735 — on the owner's card of a group buy that reached its goal: each participant's pickup code and quantity, and after the pickup ended a «נמסר» / «לא … |
| `group-buy/GroupBuyPickupWindowFields.jsx` | MEH-3597: the pickup window on the create form — a day + start time, and an end time that day. … |
| `group-buy/GroupBuyPriceTiers.jsx` | slk item 2, stage C: the price tiers on a group buy's page. Rows of «from N units in total: price» (Alibaba, Faire), the price reached so far in bold, how … |
| `group-buy/GroupBuyPriceTiersFields.jsx` | slk item 2, stage C (MEH-4426 follow-up): up to 3 lower prices by the units the whole group ordered («מ-30 ק"ג בסך הכול: 10₪»). … |
| `group-buy/GroupBuySafetyFields.jsx` | Two things a participant needs to collect safely (MEH-3610): the branch she picks up from, and the allergens the business declares — the same two a rescue bag … |
| `group-buy/GroupBuyWaitlistPanel.jsx` | MEH-3592: a full group buy offers a waitlist instead of a dead end (Eventbrite: a released ticket emails the first in line). … |
| `i18n/MergeMessagesProvider.jsx` | — אין כותרת — |
| `i18n/RouteMessagesProvider.jsx` | — אין כותרת — |
| `icons/FoodGlyphs.jsx` | Vendored line glyphs shared by the category icon set and the badge icons (MEH-4356): the Tabler line shell, the «שמנים» olive-oil bottle and the «דבש» hive, … |
| `join/FeatureTip.jsx` | — אין כותרת — |
| `join/JoinBenefits.jsx` | The «מה מקבלים» section of /join: three plain benefits and one link to the full tool list, so a business owner who is not technical sees what she gets without … |
| `join/JoinFeatures.jsx` | — אין כותרת — |
| `join/JoinStickyBar.jsx` | — אין כותרת — |
| `join/JoinViewBeacon.jsx` | The top of the /join funnel (MEH-4406 item 4): one 'join_viewed' per page load, with the same two coarse fields the business page sends (MEH-4094): the site's … |
| `join/PresenceCheck.jsx` | The free presence check on /join/check (MEH-4407): an intro, then eight tap questions one per screen, then the result (PresenceResult). … |
| `join/PresenceResult.jsx` | The result screen of the presence check (MEH-4407): the score in a ring, a bar per part, a card per gap («חסר» → what Mehamakor already has, free), what … |
| `join/ToolGuide.jsx` | The «how it works» page of one business tool under /join (/join/rescue, /join/group-buys — MEH-4316), and the blocks the orders page (/join/orders, MEH-3981) … |
| `join/ToolGuideLink.jsx` | «איך זה עובד» on a tool's dashboard screen, opening that tool's explainer page under /join (MEH-4316: surprise bags, group buys). … |
| `landing/LandingChipNav.jsx` | The «more pages like this» chip row at the bottom of a landing page (MEH-1204 §B internal linking), for the MEH-4406 category and region pages. … |
| `landing/LandingListingPage.jsx` | The body shared by the MEH-4406 landing pages (a category across the country, a region): JSON-LD, breadcrumb, H1, count line, the business grid, chip rows and … |
| `legal/LegalPage.jsx` | The shell of the three legal pages (privacy, terms, accessibility): the page heading, its date line(s), and one card per section with an h2. |
| `offer-detail/AllergenSection.jsx` | «אלרגנים» on an offer page: what THIS business declares, or — when it declared nothing — a line that says so and tells the buyer to ask. … |
| `offer-detail/HowSteps.jsx` | «איך זה עובד» as numbered steps, one look for every offer page (group buy, rescue bag). Airbnb draws stays and experiences from one set of listing sections; … |
| `offer-detail/PickupLine.jsx` | The pickup time as one line right under an offer's title (clock, bold label, the window): the first thing a buyer decides on, and on a phone the «where» … |
| `offer-detail/WhereSection.jsx` | «איפה ומתי מקבלים» for an offer page: icon rows (when, where, pickup, delivery), then the map with Waze / Google, or — when only a text address is known — the … |
| `owner-assistant/OwnerAssistant.jsx` | The dashboard assistant's entry: one «עוזרת» button in the dashboard's tab row (phone and desktop, the same element), and the panel it opens. … |
| `owner-assistant/OwnerAssistantCard.jsx` | What an assistant answer opens inside the chat: the page-fields review, the product rows read from her text, the menu upload, the photos card, or the WhatsApp … |
| `owner-assistant/OwnerAssistantNudge.jsx` | The assistant speaks first: on the dashboard home of a business in draft that still has items before «שליחה לבדיקה», one line says how many are left and a … |
| `owner-assistant/OwnerAssistantPanel.jsx` | The conversation inside the owner's dashboard assistant: her messages, the answers (with links to the right screen or card), questions to tap for the screen … |
| `owner-assistant/OwnerAssistantPhotoCard.jsx` | The card a product photo opens in the dashboard assistant (MEH-4013): each photo with the suggested name and description to edit and an empty price she must … |
| `owner-assistant/OwnerAssistantText.jsx` | One owner-assistant answer, with the dashboard screens, edit cards and site pages it names turned into links. |
| `pricing/PricingAiFill.jsx` | «ספרו במילים או הדביקו את ההודעה» on the pricing calculator (MEH-4124 v2): the owner writes her costs in her own words, or pastes the message she was asked a … |
| `pricing/PricingResultBar.jsx` | The live price of the pricing calculator (MEH-4124 v2), in a compact bar that sticks to the bottom of the calculator: price per unit, and in an event order … |
| `pricing/PricingStep.jsx` | One numbered step of the pricing calculator (MEH-4124 v2): a native <details> card whose closed row shows the step's values in one line, so five steps fit on … |
| `pricing/PricingSummary.jsx` | Where the price goes (MEH-4124 v2): one row per part of the price, the share that is really profit, and a button that copies a ready quote for a customer … |
| `producer/AlertReachLine.jsx` | MEH-4281 — one line in the add-product form saying who hears about a new product: the customers who asked for updates from this business. … |
| `producer/BusinessQrCard.jsx` | — אין כותרת — |
| `producer/CommunityRow.jsx` | The fixed «קבוצת העדכונים לבתי עסק» row on the dashboard home, right above «מה חדש במהמקור»: a permanent way into the WhatsApp community for an approved … |
| `producer/CounterCardBusinessName.jsx` | The business's own name on the rescue counter card's brand row, so the card by the till says whose card it is (Sapir 04/12). |
| `producer/DashboardSearch.jsx` | MEH-4037 — «מה תרצו לעשות?» on the dashboard home: type a word, get a link to every tool or tab that matches. … |
| `producer/DraftSubmitBanner.jsx` | — אין כותרת — |
| `producer/EmailBouncedBanner.jsx` | Tells a business owner that our emails to her address bounce, and what to do: change the address in /settings, or (a Google / Apple account, whose address … |
| `producer/FeedPostCanvas.jsx` | MEH-3330 — the «פוסט מוכן לשיתוף» card in the owner's share kit. She picks a moment (this week · a new product · an upcoming holiday), sees the 4:5 post built … |
| `producer/FirstMomentCard.jsx` | A once-only «רגע ראשון» card at the top of the dashboard home — first review, first WhatsApp click, 100 views, first follower (MEH-3200 part 2; … |
| `producer/GroupBuyJoinsLine.jsx` | One line on the insights page: how many people joined this business's group buys in the last 30 days, and how many units they took. … |
| `producer/HandoverWeekShareCard.jsx` | «לשתף את הימים הקרובים» on the share screen: a ready message with the next pickup and delivery date of each point and zone, the order cutoff and the page … |
| `producer/InsightLine.jsx` | The one-line stat shape on the insights page: an icon and a sentence. Callers decide whether to render it (hidden at 0). |
| `producer/LinkEverywhere.jsx` | MEH-3331 — «קישור אחד לכל מקום»: the places a business puts its page link once (Instagram bio, Facebook page button, Google profile, WhatsApp Business … |
| `producer/MonthValueLine.jsx` | One line on the dashboard home: what the business got through the site this month, as bookings and their value (MEH-3194 point 1 — the value is shown before … |
| `producer/NewToolPill.jsx` | The «חדש» pill on a «כלים» tile (or an «עריכה» hub tile, MEH-3723) whose tool arrived in a release of the last 14 days (MEH-3200 part 2, copy approved 14/11). … |
| `producer/OrdersIntroCard.jsx` | «חדש: הזמנות מראש מהעמוד שלכם» — tells a business that on-site ordering exists and takes it to the «הזמנות» tab. … |
| `producer/OwnerAttentionCard.jsx` | «מה ממתין לטיפול» — the top of the dashboard home lists what is waiting for the owner right now, each row one tap from the tool that handles it (MEH-3108; … |
| `producer/OwnerGuidesCard.jsx` | The «מדריכים» group on the dashboard's tools tab: one row per business guide, with its reading time. … |
| `producer/OwnerWelcomeCard.jsx` | The «ברוכים הבאים למהמקור» card at the top of the dashboard home for a new business (≤ 30 days old), closed for good on «סגירה». … |
| `producer/PeriodChange.jsx` | MEH-4036 — one line under a «תובנות» number: how it compares with the same-length period just before it («+20% לעומת 30 הימים הקודמים»). … |
| `producer/RequestReviewCard.jsx` | — אין כותרת — |
| `producer/ShareKitSection.jsx` | — אין כותרת — |
| `producer/ShareVisitsLine.jsx` | MEH-3331 — one line on the insights page: how many visits came through links the owner shared (share kit, link-everywhere) in the last 30 days. … |
| `producer/ToolGroupCard.jsx` | One «כלים» card for a group of tools (MEH-3669): «אירועים» holds events + experiences, «הזדמנויות» group buys + surprise bags — the same split the bottom nav … |
| `producer/VanityLinkCard.jsx` | «האתר של העסק» — the business's short public link with «העתקה» and «שתפו» (the phone's own share sheet). |
| `producer/WeeklySummaryToggle.jsx` | The owner's on/off for the weekly summary email, at the bottom of «תובנות» (MEH-3212). … |
| `producer/WhatsNewCard.jsx` | «חדש במהמקור» — the top-of-home card that shows the newest release lines until the owner closes it or opens the archive (MEH-3200, placement א׳ chosen by … |
| `producer/WhatsNewRow.jsx` | The fixed «מה חדש במהמקור» row above «צריכים עזרה?» on the dashboard home — the permanent way into the release archive, with a dot while the newest release is … |
| `producer/feed-post-draw.js` | <reference path="../../types/browser-globals.d.ts" /> |
| `producer/print-kit/PrintKitLayouts.jsx` | The four things a business prints from /producer/dashboard/qr-card: the A6 card, an A4 poster, a folded table sign and a sheet of 12 round stickers. … |
| `public/CustomRequestPhoto.jsx` | The optional photo of a custom request («תמונה לדוגמה»). Every buyer sees the same «צירוף תמונה» button. A signed-in buyer uploads with it; … |
| `public/CustomRequestRow.jsx` | «משהו שלא ברשימה?» after the business page's products: the way into a custom request (an event cake, a tray for 40), shown only when the business takes them … |
| `public/CustomRequestSheet.jsx` | The custom request form («בקשה להזמנה אישית»): which day, how many guests, what she wants in her words, an optional photo, pickup or delivery, her name and … |
| `public/NotAPartyLine.jsx` | One line under a buy / reserve / sign-up button that names who the customer is dealing with, and says Mehamakor is not the seller. |
| `public/OrderBar.jsx` | The bar at the bottom of a business page once the buyer picked at least one product: «להזמנה · {count} פריטים · {total} ₪», which opens the order sheet. … |
| `public/OrderSheet.jsx` | The order request itself, opened from the order bar: how she gets it, when, her name and phone (proved by a WhatsApp code, unless it is her verified account … |
| `public/OrderSheetChoices.jsx` | The tap-to-pick parts of the order sheet: pickup or delivery as two buttons (ui/PillChoice.jsx), and the note behind «+ הוספת הערה». … |
| `public/OrderSheetDayConflict.jsx` | In the order sheet, when the products picked share no day with an offered slot (MEH-3618): names the product that limits it, with its days, and offers to … |
| `public/OrderSheetLines.jsx` | The list at the top of the order sheet: one line per pick, with the product's photo, its name, its unit price and the same − n + stepper as the product row, … |
| `public/OrderSheetPhone.jsx` | The phone and its WhatsApp code inside the order sheet: the number, «שליחת קוד», then the six-digit code field. … |
| `public/OrderSheetRepeat.jsx` | «להזמין את זה שוב כל שבוע» in the order sheet (MEH-3933), with the day and time it will repeat on once a slot is picked. |
| `public/OrderSheetSlots.jsx` | When to collect, in two taps: first the day (a row of day pills, seven shown, «ימים נוספים» for the rest), then the times of that day. … |
| `public/OrderSheetSummary.jsx` | The order sheet's short lines around the send button: the money (products / delivery / total, for a delivery), the last moment to send for the picked slot, … |
| `public/OrderStepper.jsx` | The «הוספה» control at the inline end of one product row on a business page that takes orders: «הוספה» at zero, − n + after, «אזל להיום» when the business … |
| `public/ProductFacts.jsx` | What the owner declared about one product (ingredients, allergens, storage) on the public product sheet. |
| `public/ProductGroupChips.jsx` | The business page's product filter by the owner's own groups (MEH-3055) — «הכל», one chip per group that holds products, and «עוד מוצרים» for products in no … |
| `public/ProductSheet.jsx` | — אין כותרת — |
| `public/ProductStampLine.jsx` | «על האריזה: בהשגחת X» on a packed product (MEH-4254, Sapir's option ב 04/12): one grey line in the product row, and in the product sheet the same line with … |
| `public/ProductVariantsBlock.jsx` | In the product sheet, the product's sizes or flavours, each with its price. When the business takes orders on the site, each one has its own «הוספה», so a … |
| `public/ProductWeekdaysLine.jsx` | «זמין בימי שישי» / «זמין בימים ה׳–ו׳» under a product's name, on the business page row and in the product sheet (MEH-3618). … |
| `public/RecipeCard.jsx` | RecipeCard — one recipe on the business page (MEH-591), linking to /[slug]/recipes/[recipe_id]. |
| `public/RecipeDetail.jsx` | RecipeDetail — MEH-591 chunk 4/4 of the producer-recipes epic. |
| `public/RecipeJsonLd.jsx` | RecipeJsonLd — MEH-591 chunk 4/4 of the producer-recipes epic. |
| `public/RestockControl.jsx` | «לעדכן אותי» where «הוספה» would be, on a product the business marked «אזל כרגע» (MEH-4000 follow-up, Sapir 29/11, placement A): compact in the product row, … |
| `public/RowOrderControl.jsx` | What sits at the inline end of a product row on a business page that takes orders: the «הוספה» stepper, or — for a product with two or more sizes or flavours … |
| `public/SellerDetails.jsx` | «מהמקור לא המוכרת ולא צד לעסקה» in view, and «פרטי המוכר» that opens the seller's name, business number and city, with one line on why the law asks for them … |
| `rescue/BagRow.jsx` | — אין כותרת — |
| `rescue/RescueConfirmation.jsx` | — אין כותרת — |
| `rescue/RescueErrorLine.jsx` | — אין כותרת — |
| `rescue/RescueHomeModule.jsx` | — אין כותרת — |
| `rescue/RescueList.jsx` | — אין כותרת — |
| `rescue/RescueReview.jsx` | — אין כותרת — |
| `rescue/RescueSection.jsx` | — אין כותרת — |
| `rescue/ShareCodeButton.jsx` | «לשלוח לחבר שיאסוף» on a reserved bag (MEH-3704): the pickup code, the business, the day and window, the address and what to say at the counter, through the … |
| `ui/AddToCalendarButton.jsx` | «הוספה ליומן» for one timed slot — an order's pickup or delivery window today; a bag or group-buy pickup next. … |
| `ui/Avatar.jsx` | One circle for the signed-in person everywhere it shows (Header menu button, BottomNav, account sheet, settings): their photo when there is one, otherwise ONE … |
| `ui/BackLink.jsx` | MEH-2728: a client component so a SERVER page can render it too (rescue/page.js). Phosphor icons read React context, which a server component has no access to … |
| `ui/Badge.jsx` | — אין כותרת — |
| `ui/Button.jsx` | — אין כותרת — |
| `ui/Card.jsx` | — אין כותרת — |
| `ui/Checkbox.jsx` | A native <input type="checkbox"> inside its own <label>, so the whole row (box + text) is the hit area: at least 44px tall below md and 32px from md up … |
| `ui/DateTimeField.jsx` | A date and a 24-hour clock time in one field, with the value an <input type="datetime-local"> gives («YYYY-MM-DDTHH:MM»), so the time never reads AM/PM … |
| `ui/Dialog.jsx` | — אין כותרת — |
| `ui/DialogFooter.jsx` | The send row at the bottom of a form Dialog: it sticks to the bottom of the sheet's scroll, so the main button shows without scrolling past the form … |
| `ui/EmptyState.jsx` | — אין כותרת — |
| `ui/ExternalLink.jsx` | The one owner of a hand-written '<a>' to somewhere that is not a page of ours. 'newTab' sets 'target="_blank"' with 'rel="noopener noreferrer"', kept with any … |
| `ui/FactLine.jsx` | The only way a fact line on the business page gets an icon, so every such icon has the same size, colour and spacing. … |
| `ui/GoogleButton.jsx` | Our own «להמשיך עם Google» button (MEH-3690). Drawn by us, so it is on screen with the page or the modal — Google's rendered button arrived about a second … |
| `ui/Heading.jsx` | Render h1-h4 with the project's font tokens so pages stop repeating inline 'font-headline-* text-* font-bold' triplets. Net-new atom. |
| `ui/IconButton.jsx` | The one place an icon-only button is written. 'label' is required and becomes the accessible name ('aria-label'), so a nameless icon button cannot be written … |
| `ui/InlineMessage.jsx` | The one look for a form-level or page-level message that appears in place: a submit error, «נשמר», a load error in a row. … |
| `ui/Input.jsx` | — אין כותרת — |
| `ui/InstantSaveStatus.jsx` | The «נשמר» line and the error line under a field that saves on change (lib/use-instant-profile-save.js). |
| `ui/Link.jsx` | — אין כותרת — |
| `ui/OfferCard.jsx` | — אין כותרת — |
| `ui/PageHeader.jsx` | One skeleton for the top of every business-dashboard page: an optional back link, the page's h1 (PageTitle kind="tool"), one optional action beside it, an … |
| `ui/PageTitle.jsx` | A page's h1 takes its size from what kind of page it is ('kind'), never from classes written at the call site. … |
| `ui/PasswordField.jsx` | — אין כותרת — |
| `ui/PillChoice.jsx` | One choice among a few, shown as pill buttons: the ARIA radio pattern (one tab stop, arrow keys move and pick). … |
| `ui/PillTabs.jsx` | A row of pill tabs inside one page (the selected one filled green), with the APG tabs keyboard layer: arrows move and select, Home / End, one tab stop on the … |
| `ui/Popover.jsx` | — אין כותרת — |
| `ui/PrepayButton.jsx` | «לתשלום» — opens the business's own prepay link (Bit / PayBox / its clearing) in a new tab, with the host printed under it so the buyer sees where she is … |
| `ui/Pressable.jsx` | The shared home for a button whose look is a row, a card, a custom chip or a text link: the caller's 'className' is the whole look, exactly as on the raw … |
| `ui/PreviewBanner.jsx` | The one green «you are looking at a preview» strip, with the eye, above a page shown as someone else would see it. |
| `ui/ProductThumb.jsx` | A product's square photo at thumbnail size, or — when it has none or the photo fails to load — the typographic no-photo cell: the product's initial on a light … |
| `ui/RatingCompact.jsx` | — אין כותרת — |
| `ui/SectionHeading.jsx` | A section's h2 takes its size from a named ROLE, never from classes written at the call site. … |
| `ui/SeedProgressMark.jsx` | — אין כותרת — |
| `ui/Select.jsx` | — אין כותרת — |
| `ui/ShowMore.jsx` | — אין כותרת — |
| `ui/SortSelect.jsx` | One home for the sort control that /map and /producers each wrote by hand (MEH-1110): a static label, a native <select> with no border and no native arrow, … |
| `ui/StruckPrice.jsx` | The one way a crossed-out price is drawn: an <s>, left-to-right so ₪ and the digits keep their order inside RTL, muted, struck. … |
| `ui/Switch.jsx` | Every role="switch" draws the same track: 40×24, a 16px knob that sits at the inline-START when off and the inline-END when on (logical insets, so it moves … |
| `ui/Textarea.jsx` | — אין כותרת — |
| `ui/TimeOfDaySelect.jsx` | A clock time «HH:MM» picked from two selects (hour 00–23, minutes in steps), so it always reads on a 24-hour clock (MEH-3823). … |
| `ui/Timeline.jsx` | The steps of something that happens in order (an order's messages, what happens after a business approves), drawn as one vertical line with a dot per step, so … |
| `ui/ToggleChips.jsx` | Pick several options from a short closed list, as chips that each toggle (aria-pressed), in one labelled group. |
| `ui/Tooltip.jsx` | — אין כותרת — |
| `ui/WeekdayChips.jsx` | Pick days of the week as chips, Sunday first, on the shared mask (Sunday = 1 … Saturday = 64, lib/product-weekdays.js). … |
| `ui/field.jsx` | One source for the look of a compact field (border, radius, focus ring, error border, disabled) and for the label + message wiring around it, so Input, Select … |
| `ui/index.js` | Barrel export for the atomic UI layer (MEH-602). |
| `ui/overlay-icon-button.js` | MEH-3115: one anatomy for every icon-only button that sits ON a photo — the business hero's heart / share / bell, the recipe, event and experience cover … |

### אתר — קבצים שאינם route תחת `frontend/app`

| קובץ | מה הוא עושה (מהכותרת) |
|---|---|
| `[locale]/(whats-on)/HubTop.jsx` | MEH-4338: the scroll target of a navigation into /events or /experiences. |
| `[locale]/[slug]/ProducerGone.jsx` | MEH-2534: what the URL of a DELETED business shows. The backend answers 410 for a slug held by an ownerless 'retired_slugs' tombstone (MEH-2528), so the … |
| `[locale]/[slug]/get-other-businesses.js` | Read the business page's «בתי עסק דומים» and «עוד בתי עסק באזור» rows on the server, with the page, so the band is in the server HTML instead of arriving … |
| `[locale]/about/AboutClient.jsx` | AboutClient — consumer /about page. S8 Direction D "Feature Standfirst": editorial cream longread — hero · founder story (portrait standfirst) · cream … |
| `[locale]/about/badges/BadgesExplainer.jsx` | BadgesExplainer — body of /about/badges (MEH-2701). |
| `[locale]/about/process/AboutProcessClient.jsx` | AboutProcessClient — consumer /about/process page. S11 "תהליך הקבלה" Direction D "Criteria in the Open": editorial cream surface — hero · 4-step personal … |
| `[locale]/account-deleted/AccountDeletedClient.jsx` | MEH-3248 (B3): the confirmation after an account deletion. Replaces the settings-page «grace» panel, which promised a 30-day undo that never existed (deletion … |
| `[locale]/admin/AdminLayoutClient.jsx` | — אין כותרת — |
| `[locale]/admin/copy/CopyScreenClient.jsx` | MEH-3672 (item 6 of MEH-3652). Every string in he.json, one collapsible block per group, each saying which screens read it. … |
| `[locale]/admin/copy/copy-filter.js` | MEH-3672. The pure half of /admin/copy: flatten he.json into rows, and pick the groups and rows that match a search and a screen. … |
| `[locale]/admin/dashboard-data.js` | — אין כותרת — |
| `[locale]/admin/help/topics.js` | MEH-2591 — the ordered list of «איך עושים…» help topics on /admin/help. Each topic is one task, answered in a few steps and closed by a link to the screen … |
| `[locale]/admin/producers/AdminDraftClaimActions.jsx` | — אין כותרת — |
| `[locale]/admin/producers/AdminDraftLinkAge.jsx` | — אין כותרת — |
| `[locale]/admin/producers/AdminDraftMissing.jsx` | — אין כותרת — |
| `[locale]/admin/producers/AdminDraftTwin.jsx` | On a row of the admin producers list, say that a draft the admin prepared and a business its owner registered herself look like one business, why (same phone, … |
| `[locale]/admin/producers/AdminProducersTable.jsx` | — אין כותרת — |
| `[locale]/admin/producers/AdminProducersToolbar.jsx` | — אין כותרת — |
| `[locale]/admin/producers/AdminReviewChecklist.jsx` | AdminReviewChecklist — the pre-approval review checklist for a pending producer, rendered as a sub-row in AdminProducersTable. |
| `[locale]/admin/producers/DeleteProducerDialog.jsx` | The confirm step before DELETE /admin/producers/:id. The delete button stays locked until the admin types the business's name, so a mis-click on a live … |
| `[locale]/admin/producers/GooglePlaceLink.jsx` | GooglePlaceLink — MEH-2582 |
| `[locale]/admin/producers/ProducerDecisionModal.jsx` | ONE admin decision composer for a business awaiting review. The chosen REASON decides the outcome, not the button the admin happened to click: a fixable … |
| `[locale]/admin/producers/QueueSlaSummary.jsx` | One line above the admin producers table — how many businesses are waiting for review, and how long the oldest has waited. … |
| `[locale]/admin/producers/ReviewEvidence.jsx` | ReviewEvidence — MEH-1399 chunk 4, the «תיק בדיקה»: the links an admin needs while working a business, gathered next to the checklist instead of hunted for in … |
| `[locale]/admin/producers/SlugConfirmDialog.jsx` | Before a business with no English address goes live, the admin sees the suggested address, edits it if it reads badly, and confirms (MEH-3914). … |
| `[locale]/admin/producers/sla-statuses.js` | The one answer to "is this row waiting on the admin, and therefore accruing the «עד 3 ימי עסקים» clock". … |
| `[locale]/admin/producers/use-admin-producers.js` | — אין כותרת — |
| `[locale]/admin/producers/use-reject-flow.js` | Controller for the admin decision composer — fetches the canonical reason labels, holds the modal's state, and routes the submit to ONE of two existing … |
| `[locale]/admin/producers/use-review-checklist.js` | State for the pre-approval review checklist. MEH-1399 Phase 2 switched the source from a frozen constant to the API and made the ticks PERSIST per producer, … |
| `[locale]/admin/queues.js` | — אין כותרת — |
| `[locale]/admin/settings/ChecklistSettings.jsx` | ChecklistSettings — MEH-1399 chunk 2. Edit the pre-approval review checklist without a deploy: reword an item, change its hint, reorder, retire, add. |
| `[locale]/admin/settings/PasskeySettings.jsx` | PasskeySettings — the signed-in admin's own passkeys (MEH-3305). |
| `[locale]/claim/ClaimClient.jsx` | — אין כותרת — |
| `[locale]/claim/ClaimPhoneCode.jsx` | The WhatsApp-code step of a claim opened from a /v/ preview link (MEH-4370, Sapir 06/12/2026, «כמו גוגל ו-Yelp»): the code goes to the phone already on the … |
| `[locale]/claim/claim-metadata.js` | — אין כותרת — |
| `[locale]/contact/ContactClient.jsx` | — אין כותרת — |
| `[locale]/delivery-waitlist/host-confirm/HostConfirmClient.jsx` | — אין כותרת — |
| `[locale]/delivery-waitlist/unsubscribe/UnsubscribeClient.jsx` | — אין כותרת — |
| `[locale]/dev/viewport/ViewportProbe.jsx` | MEH-4347: live readout for /dev/viewport. Every value is read on each scroll, resize and visualViewport event, plus 4 times a second, so the panel is current … |
| `[locale]/draft-preview/[token]/DraftPreviewClient.jsx` | — אין כותרת — |
| `[locale]/draft-preview/[token]/draft-preview-metadata.js` | MEH-4376: the WhatsApp / Messenger card of a draft-preview link (/v/<code>, and the old /draft-preview/<jwt>). … |
| `[locale]/events/EventsClient.jsx` | — אין כותרת — |
| `[locale]/events/[id]/EventDetailClient.jsx` | — אין כותרת — |
| `[locale]/experiences/[id]/ExperienceDetailClient.jsx` | — אין כותרת — |
| `[locale]/favorites/FavoritesClient.jsx` | — אין כותרת — |
| `[locale]/favorites/savedItems.js` | savedItems — the non-React half of /favorites' recipes / events / experiences (MEH-2560, chunk 5/5 of MEH-2555): load and parse the GET /users/me/saved … |
| `[locale]/forgot-password/ForgotPasswordClient.jsx` | — אין כותרת — |
| `[locale]/freshness/confirm/ConfirmClient.jsx` | — אין כותרת — |
| `[locale]/group-buys/GroupBuysClient.jsx` | — אין כותרת — |
| `[locale]/group-buys/[id]/GroupBuyDetailClient.jsx` | — אין כותרת — |
| `[locale]/home/ActiveFilterChip.jsx` | — אין כותרת — |
| `[locale]/home/HomeCategoryGrid.jsx` | — אין כותרת — |
| `[locale]/home/HomeClient.jsx` | — אין כותרת — |
| `[locale]/home/HomeHero.jsx` | — אין כותרת — |
| `[locale]/home/HomeHolidayShelf.jsx` | The homepage holiday shelf (MEH-3993): around a holiday, an editorial row of 3–5 businesses that match the holiday's search (chanuka → «שמן זית»), with an … |
| `[locale]/home/HomeHolidayStory.jsx` | The home page's story card (MEH-3994): while a holiday is up and a published story is tied to it, one editorial card — cover, eyebrow, serif heading, one-line … |
| `[locale]/home/HomeProducersGrid.jsx` | — אין כותרת — |
| `[locale]/home/HomeReviewNudge.jsx` | «איך היה אצל X?» on home for a visitor who contacted a business 2–14 days ago, with «כתבו ביקורת» to that business's review form (MEH-4092: 17 of 18 live … |
| `[locale]/home/HomeSeasonalNow.jsx` | The "עכשיו בעונה" homepage module — an editorially curated strip of businesses whose seasonal mark has not expired. … |
| `[locale]/home/HomeSeasonalRecipes.jsx` | The «מתכונים מהעונה» homepage block (MEH-4447): recipes of the businesses whose season mark has not expired, each card naming its business. … |
| `[locale]/home/HomeStaticBlocks.jsx` | — אין כותרת — |
| `[locale]/login/LoginClient.jsx` | — אין כותרת — |
| `[locale]/map/MapClient.jsx` | — אין כותרת — |
| `[locale]/map/components/CityPickerModal.jsx` | — אין כותרת — |
| `[locale]/map/components/DeliveryContextBanner.jsx` | — אין כותרת — |
| `[locale]/map/components/FilterChipsBar.jsx` | — אין כותרת — |
| `[locale]/map/components/MapCardList.jsx` | — אין כותרת — |
| `[locale]/map/components/MapKey.jsx` | — אין כותרת — |
| `[locale]/map/components/MapPane.jsx` | — אין כותרת — |
| `[locale]/map/components/MapPickupPointPanel.jsx` | The action panel under the picked-business card on the phone map, for EVERY pin (one card for all pins, Sapir 25/11 — Google Maps / Apple Maps give every … |
| `[locale]/map/components/MapRescueRow.jsx` | The business's surprise bag today, as one row under the business picked on the map: «סל הפתעה», the pickup window and the price, linking to the bag's own … |
| `[locale]/map/components/MobileSheetSelectedCard.jsx` | — אין כותרת — |
| `[locale]/map/components/NearMePill.jsx` | — אין כותרת — |
| `[locale]/map/components/ServiceChipRow.jsx` | — אין כותרת — |
| `[locale]/map/state/useFirstVisitHints.js` | — אין כותרת — |
| `[locale]/map/state/useMapFilters.js` | — אין כותרת — |
| `[locale]/map/state/useMapSync.js` | — אין כותרת — |
| `[locale]/map/state/useProducersFeed.js` | — אין כותרת — |
| `[locale]/my-orders/GuestOrdersByPhone.jsx` | On «ההזמנות שלי», for an account whose phone is not verified: an order sent without signing in shows up here once the phone it was sent from is verified. … |
| `[locale]/my-orders/MyOrdersClient.jsx` | «ההזמנות שלי»: everything the signed-in buyer ordered on the site — product orders, group buys and surprise bags — in one list, split into «פעילות» and … |
| `[locale]/my-orders/MyOrdersRow.jsx` | MEH-3698 — one row of «ההזמנות שלי»: the business's photo, what was ordered, the business and the date, a kind tag and a status tag, linking to the item's own … |
| `[locale]/newsletter/confirm/ConfirmClient.jsx` | — אין כותרת — |
| `[locale]/newsletter/unsubscribe/UnsubscribeClient.jsx` | — אין כותרת — |
| `[locale]/oauth/authorize/OAuthAuthorizeClient.jsx` | The consent page of the MCP servers: Claude or ChatGPT sends a business owner here to connect to her page, or a customer to connect to her own orders … |
| `[locale]/order/[id]/OrderAccountOffer.jsx` | On the order page of a buyer who ordered as a guest: a short offer to open an account, so her next orders wait in one place and she can repeat an order every … |
| `[locale]/order/[id]/OrderBusinessLinks.jsx` | MEH-3755 — on the buyer's order page: the business's name as a link to its page, its contact button (the channel it chose), and Waze / Google Maps for the … |
| `[locale]/order/[id]/OrderProblemHelp.jsx` | MEH-4118 — «יש בעיה בהזמנה?» on the buyer's order page, closed by default. Open, it sends her to the business first (its own contact button, with a WhatsApp … |
| `[locale]/order/[id]/OrderProgress.jsx` | MEH-4119 — the order's steps on the buyer's order page (נשלחה · אושרה · מוכנה · נמסרה; a delivery has no מוכנה), the current one marked. … |
| `[locale]/order/[id]/OrderRepeatBlock.jsx` | On the buyer's status page, for an order of a weekly repeat (MEH-3933): the day and time it repeats on, and the stop button. Once stopped, it says so. |
| `[locale]/order/[id]/OrderStatusClient.jsx` | The buyer's status page for one on-site order: where it stands, when and where to collect it, the pickup code, what to pay, and the two things she can do — … |
| `[locale]/owner-invite/OwnerInviteClient.jsx` | — אין כותרת — |
| `[locale]/owner-invite/OwnerInviteConsents.jsx` | — אין כותרת — |
| `[locale]/owner-invite/OwnerInviteExistingAccount.jsx` | — אין כותרת — |
| `[locale]/owner-invite/owner-invite-metadata.js` | — אין כותרת — |
| `[locale]/owner-invite/useFreshGoogleCredential.js` | — אין כותרת — |
| `[locale]/producer/[id]/ProducerDetail.jsx` | — אין כותרת — |
| `[locale]/producer/[id]/components/BusinessChatPrompt.jsx` | — אין כותרת — |
| `[locale]/producer/[id]/components/BusinessQuestions.jsx` | The business page's one question block: «שאלות נפוצות», then the AI assistant's box right under it, right after «מוצרים». |
| `[locale]/producer/[id]/components/ContactCard.jsx` | — אין כותרת — |
| `[locale]/producer/[id]/components/ContactSidebar.jsx` | — אין כותרת — |
| `[locale]/producer/[id]/components/OrderWindowStrip.jsx` | The headed, contained Info block that lists WHEN this business accepts orders — days and hours, read from 'order_window'. |
| `[locale]/producer/[id]/components/OtherBusinesses.jsx` | — אין כותרת — |
| `[locale]/producer/[id]/components/OwnerCard.jsx` | — אין כותרת — |
| `[locale]/producer/[id]/components/OwnerEditBar.jsx` | Owner-only affordance on the public business page — the page the owner opens to see how her business looks. … |
| `[locale]/producer/[id]/components/ProducerActivities.jsx` | — אין כותרת — |
| `[locale]/producer/[id]/components/ProducerHeader.jsx` | — אין כותרת — |
| `[locale]/producer/[id]/components/ProducerSections.jsx` | — אין כותרת — |
| `[locale]/producer/[id]/components/ReviewExcerpt.jsx` | — אין כותרת — |
| `[locale]/producer/[id]/components/StickyContactBar.jsx` | — אין כותרת — |
| `[locale]/producer/[id]/hooks/useProducerActivities.js` | The business page's upcoming events, experiences, open group buys and recipes, read together so the page paints them in one go instead of inserting each list … |
| `[locale]/producer/[id]/hooks/useProducerData.js` | — אין כותרת — |
| `[locale]/producer/[id]/hooks/useStickyBar.js` | — אין כותרת — |
| `[locale]/producer/[id]/lib/order-status.js` | Pure mapper + formatters behind the producer page's SINGLE status element — resolves which of the five precedence branches wins and formats the Israel-local … |
| `[locale]/producer/[id]/lib/producer-format.js` | Display-format helpers for ProducerDetail. |
| `[locale]/producer/[id]/lib/section-nav.js` | — אין כותרת — |
| `[locale]/producer/dashboard/ChangesRequestedBanner.jsx` | Surface the admin's completion request ("נשאר להשלים") to the owner when a request-changes was sent (MEH-1011) so she knows exactly what to fix before … |
| `[locale]/producer/dashboard/DashboardLayoutClient.jsx` | Shared shell for the producer dashboard hub (MEH-964 Phase 1). Hosts the ONE UX auth gate for the whole /producer/dashboard/* subtree + the persistent tab nav … |
| `[locale]/producer/dashboard/RejectedBanner.jsx` | The rejected → resubmit loop, owner side (MEH-2210 chunk B). Shows WHAT did not pass, keyed on the admin's structured reason code, with a deep link to the … |
| `[locale]/producer/dashboard/edit/HoursCard.jsx` | The one «שעות» card on the owner's edit page: opening hours for each location, the weekly order window, and dated exceptions (holidays), as three sections of … |
| `[locale]/producer/dashboard/edit/LocationHoursField.jsx` | The opening-hours picker of one location, in the owner's «שעות» card (HoursCard, MEH-3790) and the admin LocationsEditor: seven day rows (א׳–ש׳), each with an … |
| `[locale]/producer/dashboard/edit/LocationsEditor.jsx` | Owner CRUD for producer_locations (branch / pickup / market_stand) in the dashboard — the write UI for the map's per-location pins. … |
| `[locale]/producer/dashboard/edit/OrderCutoffPicker.jsx` | «מקבלים הזמנות עד»: a weekday select + a time input, for a row that has its own order cutoff — a pickup point (MEH-3512) or a delivery zone (MEH-3511). … |
| `[locale]/producer/dashboard/edit/OrderWindowEditor.jsx` | Weekly ORDER-acceptance window editor for the producer dashboard — 7 day rows (א׳–ש׳), a per-day toggle plus open/close time inputs, and a "clear all" action … |
| `[locale]/producer/dashboard/edit/OrganizerCityCard.jsx` | An organizer changes the city shown on her public page. |
| `[locale]/producer/dashboard/edit/PaymentInfoEditor.jsx` | «איך משלמים לעסק?» — the owner picks how customers pay (five tiles with icons + a «בחירת הכל» switch), when they pay (one of three, clearable), and one … |
| `[locale]/producer/dashboard/edit/PickupScheduleField.jsx` | In the location editor, for a pickup point or a market stand: which weekdays it is open for pickup, and (optionally) its own order cutoff — «מקבלים הזמנות עד … |
| `[locale]/producer/dashboard/edit/ReservistOwnedCard.jsx` | — אין כותרת — |
| `[locale]/producer/dashboard/edit/SpecialHoursEditor.jsx` | Per-date overrides ABOVE the weekly order window — "ערב ראש השנה 09:00–13:00", "כיפור: סגור" — for the producer dashboard. … |
| `[locale]/producer/dashboard/edit/TagsCard.jsx` | — אין כותרת — |
| `[locale]/producer/dashboard/edit/cards.jsx` | The self-service editor cards for the producer edit tab — categories, gallery images, map location, and the description card (hero description + tagline + AI … |
| `[locale]/producer/dashboard/edit/cards/BusinessNameCard.jsx` | Business-name change REQUEST form (admin approves; not a direct save). |
| `[locale]/producer/dashboard/edit/cards/CategoriesCard.jsx` | Owner-facing categories editor (saves category_ids via PUT /producers/me). |
| `[locale]/producer/dashboard/edit/cards/ContactChannelsCard.jsx` | Owner-facing contact channels editor (primary method + the value fields), saved via PUT /producers/me. |
| `[locale]/producer/dashboard/edit/cards/ContactPreview.jsx` | Show the owner, while she edits «ערוצי קשר», the business page's contact card exactly as customers will see it: the big primary button and the channel … |
| `[locale]/producer/dashboard/edit/cards/CuisineStylesField.jsx` | The owner's «סגנון מטבח» choice: up to 3 styles from the closed list, saved on each tap. |
| `[locale]/producer/dashboard/edit/cards/CustomQuestionsCard.jsx` | Owner's custom WhatsApp question chips, shown under the live list the public page serves. |
| `[locale]/producer/dashboard/edit/cards/DeliveryBulkDay.jsx` | «אותו יום לכמה ערים» — tick several delivery cities, pick one day, apply it to all of them at once. … |
| `[locale]/producer/dashboard/edit/cards/DeliveryCard.jsx` | Location mode + delivery areas editor. |
| `[locale]/producer/dashboard/edit/cards/DeliveryDefaultTerms.jsx` | The business-wide «מינימום הזמנה למשלוח» and «זמן משלוח (ימי עסקים)» in DeliveryCard's default block (MEH-3511). … |
| `[locale]/producer/dashboard/edit/cards/DeliveryFill.jsx` | «ספרו לנו לאן אתם שולחים» (MEH-4057): the owner writes her delivery terms in a sentence and the delivery card fills itself as a draft (nationwide or cities, … |
| `[locale]/producer/dashboard/edit/cards/DeliveryTimeFields.jsx` | «זמן משלוח (ימי עסקים)»: from–to business days (MEH-3511), for the whole business (DeliveryCard default block) and for a zone (DeliveryZonesEditor). … |
| `[locale]/producer/dashboard/edit/cards/DeliveryZonesEditor.jsx` | «אזורי משלוח» — group several delivery cities into a named zone with its own days (several), minimum, fee and free-delivery threshold, instead of setting each … |
| `[locale]/producer/dashboard/edit/cards/DescriptionCard.jsx` | Hero description + tagline editor with the AI writing assist. |
| `[locale]/producer/dashboard/edit/cards/ImagesCard.jsx` | Owner-facing gallery images editor (upload, remove, the gallery cap of GALLERY_MAX). |
| `[locale]/producer/dashboard/edit/cards/KashrutCard.jsx` | Kashrut certificate requests: approved badges, own requests, request form. |
| `[locale]/producer/dashboard/edit/cards/KashrutKitchenField.jsx` | The owner's «המטבח שלכם» choice (dairy / meat / parve), saved on change. |
| `[locale]/producer/dashboard/edit/cards/KashrutNoneSwitch.jsx` | «בלי תעודת כשרות» — the owner says her business has no kashrut certificate. Saves on toggle (PUT /producers/me/kashrut-none). |
| `[locale]/producer/dashboard/edit/cards/LicenseCard.jsx` | Owner-facing producer licence number editor. |
| `[locale]/producer/dashboard/edit/cards/LogoCard.jsx` | The business's logo (MEH-3611): upload, replace, remove. It shows beside the business name on the business page and the bag page. |
| `[locale]/producer/dashboard/edit/cards/OffersCard.jsx` | Owner-facing offer (deal) editor. |
| `[locale]/producer/dashboard/edit/cards/OwnerStoryCard.jsx` | Owner story editor: bio text and owner photo. |
| `[locale]/producer/dashboard/edit/cards/PricingCard.jsx` | Price editor for the top product. |
| `[locale]/producer/dashboard/edit/cards/VideoCard.jsx` | The business's one video (MEH-339): paste a YouTube, Instagram or Facebook link, see whether it waits for review, is live, was not approved, or stopped … |
| `[locale]/producer/dashboard/edit/cards/ViewOnPageLink.jsx` | The «view on page» back-link shown inside an expanded edit card. |
| `[locale]/producer/dashboard/orders/day/DaySheetClient.jsx` | The day sheet's screen: reads the accepted orders and the week's pack counts, picks the day from '?d=', and lets the owner switch between days that have … |
| `[locale]/producer/dashboard/orders/preview/OrderPreviewClient.jsx` | The owner's business page inside the dashboard, in preview mode, with her own order menu: she picks products and opens the order form to see what a buyer sees. |
| `[locale]/producer/dashboard/preview/PreviewClient.jsx` | — אין כותרת — |
| `[locale]/producers/holiday/[holidaySlug]/HolidayOffers.jsx` | «לקראת {name}» on a holiday page: events and group buys dated around the holiday (lib/holiday-offers.js picks them). … |
| `[locale]/recommend/OwnBusinessRequestClient.jsx` | The form a business owner uses to ask for a sample page of her own business (/recommend?mine=1, linked from the /join draft card). … |
| `[locale]/recommend/RecommendClient.jsx` | The public form a visitor uses to recommend a business that is not on Mehamakor yet. … |
| `[locale]/recommend/RecommendFormParts.jsx` | The pieces the two /recommend forms share (the community recommendation and the business's own «הכינו לי עמוד» request): the page title, the honeypot field … |
| `[locale]/register/RegisterClient.jsx` | — אין כותרת — |
| `[locale]/register/producer/RegisterProducerClient.jsx` | — אין כותרת — |
| `[locale]/register/producer/registerProducerShared.js` | Constants and pure helpers of the business registration wizard. MEH-3294: moved verbatim out of RegisterProducerClient.jsx so the wizard and its step files … |
| `[locale]/register/producer/steps/AccountStep.jsx` | AccountStep — one frame of the business registration wizard. MEH-3294: moved verbatim out of RegisterProducerClient.jsx; … |
| `[locale]/register/producer/steps/CategoryStep.jsx` | CategoryStep — one frame of the business registration wizard. MEH-3294: moved verbatim out of RegisterProducerClient.jsx; … |
| `[locale]/register/producer/steps/ConfirmInboxStep.jsx` | ConfirmInboxStep — one frame of the business registration wizard. MEH-3294: moved verbatim out of RegisterProducerClient.jsx; … |
| `[locale]/register/producer/steps/ConfirmUpgradedStep.jsx` | ConfirmUpgradedStep — one frame of the business registration wizard. MEH-3294: moved verbatim out of RegisterProducerClient.jsx; … |
| `[locale]/register/producer/steps/ConsentSubmit.jsx` | ConsentSubmit — the consent checkboxes, the collection notice and the «הצטרפו» button that end the business registration wizard. … |
| `[locale]/register/producer/steps/DetailsStep.jsx` | guard-ok: moved verbatim out of RegisterProducerClient.jsx (MEH-3294), which was never type-checked; … |
| `[locale]/register/producer/steps/MarketStandsField.jsx` | The «דוכן בשוק» rows of registration step 2 (MEH-4423, business type T9): per stand, the market's name, its town (CitySearch, the same picker as the business … |
| `[locale]/register/producer/steps/ReferralSourceField.jsx` | ReferralSourceField — «מאיפה שמעתם עלינו?» (MEH-1471), optional since MEH-2183. Moved verbatim out of StoryStep.jsx (MEH-3697) so the business path, which … |
| `[locale]/register/producer/steps/StoryStep.jsx` | StoryStep — one frame of the business registration wizard. MEH-3294: moved verbatim out of RegisterProducerClient.jsx; … |
| `[locale]/registration/[token]/CancelRegistrationClient.jsx` | MEH-2768 — «ביטול הרשמה ל-"{title}"». Loads what the token points at (GET /registrations/{token}) and cancels on one explicit tap (POST … |
| `[locale]/rescue/[offerId]/RescueOfferAction.jsx` | — אין כותרת — |
| `[locale]/rescue/[offerId]/RescueOfferDetails.jsx` | — אין כותרת — |
| `[locale]/rescue/[offerId]/RescueOfferPage.jsx` | — אין כותרת — |
| `[locale]/reset-password/ResetPasswordClient.jsx` | — אין כותרת — |
| `[locale]/share/ShareClient.jsx` | — אין כותרת — |
| `[locale]/staff-invite/StaffInviteClient.jsx` | What someone a business invited to its order team opens from the email (MEH-3526): sign in with the invited address, tap once, land on the business's orders … |
| `[locale]/staff-invite/staff-invite-metadata.js` | Page metadata for the order-staff invite page: never indexed, no alternates, no referrer, because on /staff-invite/[token] the path IS the credential. |
| `[locale]/unsubscribe/weekly/UnsubscribeClient.jsx` | — אין כותרת — |
| `[locale]/verify-email/VerifyEmailClient.jsx` | — אין כותרת — |
| `fonts.js` | The four brand typefaces, self-hosted from files committed in this repo. |
| `global-not-found.js` | App Router global 404 boundary (Next 16 experimental.globalNotFound, enabled in next.config.js). … |

<!-- END GENERATED -->
