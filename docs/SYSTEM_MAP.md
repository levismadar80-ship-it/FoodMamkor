# System map

**Last reviewed:** 2026-11-20 · **Owner:** whoever adds a component, a store or an external service ([.claude/rules/system-map.md](../.claude/rules/system-map.md))

One page: what runs, what talks to what, where each kind of data lives, and
what gives first under load. The repo layout is in
[ARCHITECTURE.md](./ARCHITECTURE.md), the statuses in
[STATE_MACHINES.md](./STATE_MACHINES.md), the limits and their measured usage
in [audits/2026-11-quota-inventory.md](./audits/2026-11-quota-inventory.md).
This page links to those and does not repeat their numbers.

## Components

```
 browser ──────────────▶ Vercel (Next.js 16, region fra1)
   │  HTML, JS             │  server components fetch the API directly
   │                       │  /api/* is rewritten to the backend
   │  images               ▼
   ├──────────▶ img.mehamakor.co.il (Worker → R2 copy; none yet → 302 Cloudinary, MEH-4190)
   ├──────────▶ Cloudinary        Railway (FastAPI, one process, us-west2)
   │  map tiles                    │            │
   ├──────────▶ OpenStreetMap      │            ├─▶ Anthropic   (moderation, chat, menus, groups, product text)
   │  sign-in                      ▼            ├─▶ Resend      (email)
   └──────────▶ Google / Apple   Postgres       ├─▶ WhatsApp Cloud API (Meta)
                                 │              ├─▶ Meta Graph  (our Instagram + Facebook Page: the approved brand post)
                                 (Railway)      ├─▶ Cloudinary  (signed upload, delete)
                                                ├─▶ Google Places (rating, owner's profile tool)
                                                ├─▶ Gemini API  (search embeddings, free tier)
                                                └─▶ Web Push services (FCM, Mozilla, Apple: favorite alerts, a business's new orders)
                    WhatsApp ──webhook──▶ backend (delivery receipts, opt-out)
                    Resend   ──webhook──▶ backend (delivered, bounced, clicked → email_events; a bounce → owner WhatsApp, the dashboard/settings banner and the /admin/users badge)
                    Leads Google Sheet (Apps Script, every 30 min) ──GET /internal/leads-sync──▶ backend
```

| Component | What it is | Where |
|---|---|---|
| Frontend | Next.js App Router, JavaScript. Server-renders public pages, proxies `/api/*`. | Vercel · `frontend/` |
| Backend | FastAPI. One process holds the API, the rate limiter's counters and the scheduler. | Railway · `backend/app/` |
| Database | PostgreSQL. Schema changes only through Alembic. | Railway · `backend/alembic/versions/` |
| Outbox worker (MEH-3535) | `python -u -m app.worker`, a second Railway service from the same image (`.railway/railway.ts`, `outboxWorker`). Every 30 s it sends the due rows of `email_outbox`, and every 2 minutes runs the on-site order tick. Owns them only once the web service has `OUTBOX_EXTERNAL_WORKER=true`; until then the web scheduler runs both (one minute / two minutes). Two dispatchers at once are safe: rows are taken with `SKIP LOCKED`. Watched by the web's overdue-job check (MEH-3332), which adds the worker's two slugs once the flag is true, so a dead worker raises an `ops_alert` in Sentry (email to the admin when Sentry is off, MEH-3705). | Railway · `backend/app/worker.py` |
| Scheduler | APScheduler threads inside the backend process (the outbox ticks only while `OUTBOX_EXTERNAL_WORKER` is false): onboarding follow-ups, admin reminder, the nightly duplicate-business scan (03:15 UTC, one admin email naming only pairs not reported before, MEH-4089; the same job then runs the «אולי מבית» scan, below, MEH-3977), analytics roll-up, retention purge, weekly summary, the daily group-buy pickup reminder (17:00 Israel, MEH-3610), the rescue-bag morning reminder (08:00 Israel, pilot-gated, queued to the email outbox, MEH-3702) and its evening-before twin for windows that end by 08:00 (20:00 Israel, MEH-3805), the hourly rescue-routine publish (5 past every hour, pilot-gated, turns each pickup point's weekly schedule into today's and tomorrow's bags, MEH-3703), the hourly weekly-repeat orders (09:00–20:00 Israel, behind the ordering flag: each buyer's «כל שבוע» order makes next week's order once this week's slot has begun, `services/product_order_repeat_job.py`, MEH-3933), «מחר אצלכם», the evening-before email to each business with orders tomorrow (Sunday–Thursday 18:00, Friday 12:00, Saturday 21:00 Israel, never on Shabbat; queued to the email outbox once a day, `services/owner_tomorrow_email.py`, MEH-3962), the hourly holiday campaigns (5 past, 10:00–19:00 Israel: sends an approved campaign by email to newsletter subscribers with recorded consent, never on Shabbat or a festival, at most 2 in 30 days; since MEH-4406 it first writes and approves the coming holiday's campaign itself, a week ahead, when the holiday page has at least 3 businesses, `services/holiday_campaigns_job.py`, `services/holiday_campaign_auto.py`, MEH-4210), cart reminder (20 past, 09:20–19:20 Israel: one email about a cart a signed-in buyer left 3–48 h ago, only with her consent row, «פרסומת:» first, never on Shabbat or a festival, at most one per account a week; `services/cart_reminder_job.py`, Refs MEH-4069), monthly page-freshness email, the licence and kashrut expiry email (09:00 Israel daily, never on Shabbat or a festival; a missed day is covered by the next run, at most 7 days back: one email to the owner 30 and 7 days before the date she entered, `services/document_expiry_email.py`, MEH-4406), the pre-holiday hours email (daily tick; once per festival season per business, in the first week of the ten days before it, never on Friday, Shabbat or a festival, `services/holiday_hours.py`, MEH-4568), the monthly billing-start signal (1st of the month, email to the admin, MEH-3413), (production only) the Sunday 04:00 Israel delete of sample-page request photos older than 60 days, except one a business page uses (`services/request_photo_purge.py`, MEH-4399), the Sunday stale-pages admin digest and the Sunday signup fill-rate check (a Sentry warning, MEH-3699), watchdog and rescue digest when enabled, and (production only) a 30-minute check that reports to Sentry (tag `ops_alert`, read by the daily Claude check; email to the admin only when Sentry is off, MEH-3705) when one of those jobs has no recent success (MEH-3332 — last success in `admin_settings` `job_ok:<slug>`; Sentry's $0 plan monitors only the watchdog). On staging only, a weekly wipe + re-seed of the database (Saturday 23:00 UTC, `services/staging_reset_job.py` → `backend/scripts/reset_staging.py`, MEH-3630). Every job with its exact schedule: [JOBS.md](./JOBS.md), generated from the code. | `backend/app/startup.py` |
| CI | GitHub Actions: the two required gates, E2E, uptime probe (site, API, the Google Places key and — once docs/ci/ai-health-probe.patch.md is applied — the Anthropic client via `/api/health/ai`, and — once docs/ci/meh-4132-credential-probes.patch.md is applied — the WhatsApp token and the Resend key via `/api/health/whatsapp` and `/api/health/email`, every 30 minutes), backup-restore check, weekly placeholder-search check (opens an issue when a search placeholder returns nothing), and — once docs/ci/scheduled-failure-alert.patch.md is applied — a `ci-alert` issue assigned to Sapir (email plus GitHub Mobile push) when a scheduled run or a push to `main` fails, closed by the next green run. Two modes per run (MEH-3453): public repo → GitHub-hosted `ubuntu-latest`; private repo or repo variable `CI_MODE=private` → one `self-hosted` runner on Sapir's PC, with E2E only on `run-e2e` PRs + nightly and 1 test shard. The uptime probe is the exception: always `ubuntu-latest`, in both modes, so it never waits in the self-hosted queue (MEH-4071). | `.github/workflows/` |

## What talks to what

| From | To | For | If it fails |
|---|---|---|---|
| Browser | Vercel | pages, `/api/*` | — |
| Vercel (server components) | Backend | page data (`lib/server-fetch.js`) | 404 only for "not found"; anything else is a 5xx page, never a de-indexing 404 |
| Browser | Cloudinary | images, through `next/image` | broken images, page still renders |
| Browser | `img.mehamakor.co.il` (Cloudflare Worker `image-cache`, reads R2) | our images in the stored shapes and widths up to 1200 (plus w1920 of 16:9 and uncropped site photos wider than 1920, the home and hub heroes, `wide` in `optimizeCloudinary`), through `next/image` (`lib/cloudinary.js`, MEH-4190), also the admin and dashboard thumbnails and the MCP result card (`image_mirror.r2_image_url`), and the image URLs in JSON-LD, which crawlers fetch (`structuredImageUrl` in `lib/seo.js`, 14/12); no copy yet → 302 to Cloudinary | an R2 error also falls back to Cloudinary; the Worker down = broken images |
| Browser | OpenStreetMap | map tiles (needs a Referer) | grey map |
| Browser | Google Identity / Apple | sign-in tokens | password login still works |
| Browser | Google Places or Nominatim | address autocomplete (`lib/places.js`) | falls back to settlement only |
| Browser | Nominatim (reverse) | the city of the device location, rounded point only (`lib/locate-city.js`: the home city picker and «המיקום שלי» in the delivery checker) | the visitor types the city |
| Browser | PostHog, Clarity, Sentry | analytics and errors, after consent. The Sentry SDK loads after the page (`load` + idle, or at once on the first error), MEH-4277: errors and `lib/sentry-capture.js` calls made before then are queued and sent; the first page's load span and Web Vitals are not recorded. A 5xx report carries the backend's `X-Request-ID` as the `request_id` tag, the same tag as the backend event; the error toast shows its first 8 characters as «קוד תקלה» (MEH-1943) | nothing visible |
| Browser | YouTube (`www.youtube-nocookie.com`, iframe) | a business's video, only after the visitor taps «סרטון» (`components/VideoChip.jsx`, MEH-339); Instagram / Facebook videos are plain links out | the dialog shows YouTube's own error; the page is untouched |
| Admin's Chrome extension «הוסף למהמקור» (`extensions/add-to-mehamakor/`, MEH-4049, unpacked, one admin) | Instagram / Google Maps page (read) · their image CDNs (photos, the profile picture for the logo, MEH-3611) · the admin «בית עסק חדש» page and a draft's edit page (MEH-4141) | reads the open profile or place on a click, opens the new form or a chosen draft's edit page with the details in the `#fragment`, hands the photos over by `postMessage`; a draft's edit page tells it which draft is open | a field comes back empty; the form still opens; no photos |
| Backend | Postgres | everything; the app may log in as `app_runtime` (rows only) while the boot migration step uses the schema owner (`MIGRATION_DATABASE_URL`, MEH-3307, DEPLOYMENT.md §1.3) | 5xx |
| Backend | Anthropic | moderation of reviews, recipes, workshops, owner replies; a photo a customer adds to her review, before it is stored (MEH-3034, vision; outside the daily ceiling like all save moderation); chat (with one business's public page facts, named in the question or the page it was opened from, MEH-3481 / MEH-3489; MEH-3510 adds its public events, workshops, open group buys and reviews); reading an uploaded menu into product rows (MEH-3430); suggesting product groups from product names (MEH-3478); suggesting a product description (MEH-3479) or a reply to a review (MEH-3480); drafting the page fields from the owner's text (MEH-3483); filling the public pricing calculator from a visitor's text or a photo of it, and short answers to her questions about it (MEH-4124, open without sign-in like the chat: 5/hour and 15/day per IP, 300/day for all visitors together, the photo 3/hour, 6/day and 40/day; then the shared ceilings; nothing stored); suggesting a product name and description from a photo the owner attached in her dashboard assistant (MEH-4013; the photo is stored in her Cloudinary upload folder first); drafting a dashboard form from the owner's text (MEH-3740), and reading the text off a photo or PDF of a post for it (04/12, `/ai-fill-image`, nothing stored, the menu reader's daily ceiling); on a text search that neither the words nor the meaning step matched, up to three search phrases from the visitor's text (MEH-4341, Haiku, 500/day `search` tier, cached per process; only the search text is sent) | **fails open**: content publishes unchecked, chat answers offline, a 0-result search stays 0; the workshop form's live hint (`/experiences/validate`) shows nothing, also over its 500-a-day share or the shared daily ceiling (MEH-4457); a menu read, a group suggestion, a description / reply suggestion or a page draft answers 503 and the owner does it by hand; a photo in the assistant is kept with an empty name for her to type |
| Outbox worker (or the web scheduler, until it takes over) | Postgres + Resend + WhatsApp | the queued emails (`email_outbox`) and the order messages (`product_order_notifications`, MEH-3535, and their copies to a business's extra destinations, `product_order_destination_deliveries`, MEH-4424) | a Resend error is retried 4 more times over ~30 minutes and ends that batch; a dispatcher without the Resend key leaves the rows untouched (the worker refuses to start without it); a worker that is down leaves rows pending, sent when it is back (dropped as `stale` after 2 days) |
| Backend | Resend | every email, including the monthly page-freshness email (`services/page_freshness.py`) and its Sunday admin digest (`services/page_freshness_digest.py`, sent to Sentry as `ops_alert` instead when Sentry is active, MEH-3705), off until `PAGE_FRESHNESS_ENABLED`) | verification and reset emails stop |
| Outbox worker (the new order's `new_order`/`email` row, first attempt only, MEH-4650) and Backend (favorite alerts, MEH-54) | Web Push services (the browser's own push service: FCM for Chrome, Mozilla autopush, Apple; VAPID keys `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`) through `services/push.py`, production only | «הזמנה חדשה» on every browser the business's owner or active order staff turned it on (`services/business_push.py`); a follower's alert | no retry: the push service itself keeps an order push 12 h for an offline device; 404/410 deletes that browser's row; any other error is logged and the email and WhatsApp of the same order go out as before |
| Backend | WhatsApp Cloud API | codes, alerts, digests; reads our own display number for the destination wa.me link (cached 1 h, MEH-4432) | message not delivered, logged; no number → the screen shows the code without a link |
| Backend | Cloudinary | upload signature, deletes; daily usage read (MEH-4189) | upload fails with a message; no usage alert that day |
| Backend, after a commit that changes a public business row (MEH-4637) | Vercel, `POST {FRONTEND_URL}/revalidate.json` with header `x-revalidate-secret` = `REVALIDATE_SECRET` | drops the `producers` cache tag, so business pages, the listing and the category pages show the change on the next visit; a global SQLAlchemy listener (`services/page_revalidate.py`) watches the public tables only, one call per 5 s burst | the change shows up when the hourly cache expires; no secret = no call, and in production an ops alert at boot |
| Backend | Cloudflare R2 (bucket `mehamakor-images`) | after each upload, and nightly at 03:30 Israel (production only), WebP copies of the stored image: uncropped and centred 4:3, 16:10, 1:1, 16:9 crops, each at widths 320/640/1200, plus 1920 for the wide shapes of a wider source, and one 1200x630 JPEG for og:image link previews (`og/w1200`, made from the R2 copy for images finished before it existed) (`services/image_mirror.py`, MEH-4190). A copy is deleted with its original (`cloudinary_utils.destroy_image`) and by the nightly run when the original is gone, but one night deletes at most 100 keys or a tenth of the bucket (more is refused whole and reported to Sentry; `sweep_missing(max_delete=N)` is the way out after a person checks); the nightly run copies at most 400 missing images and emails the admin past 8GB (free tier is 10GB). Needs the four `R2_*` variables | no copy: the image keeps loading from Cloudinary |
| Backend | Google OAuth token endpoint | swaps the one-time code from our own Google button for an ID token (`POST /auth/google/code`, MEH-3690); needs `GOOGLE_CLIENT_SECRET` | Google sign-in fails with a message (502, or 503 without the secret); email and Apple sign-in are unaffected |
| Backend | Google Places | a business's Google rating | the rating line disappears |
| Backend | Google Sheets CSV export (`docs.google.com` → `*.googleusercontent.com`, ADR-044 phase 2) | an owner's catalog sheet, read when they connect it or press «run now» (`services/catalog_sources.py`): https only, docs.google.com and doc-…-sheets.googleusercontent.com only, each redirect re-checked, 5 MB, 10 s per read and 20 s in all, no DB connection held while it runs | the owner gets «לא הצלחנו לקרוא את הגיליון»; the failure is counted on the connection; products keep their values |
| Backend | A business's own website (any public https host) | `services/site_scan.py` `scan_site`: one page, read for its schema.org JSON-LD, OpenGraph and contact links (MEH-297); through the shared guard `services/outside_fetch.py` (ADR-044 §6: https only, public addresses only, every redirect re-checked, 5 MB, 10 s a read and 20 s for the whole fetch, the robots.txt of every host on the way obeyed, one request per host every 3 s per process); nothing stored. Called by `POST /register/producer/import/scan` (the signup opener, MEH-297 + MEH-3457, and the /join/check link prefill, MEH-4407) and the admin connector scan | the scan answers `ok: false` with a reason and the form stays empty for the owner to fill |
| Backend | Google Places | the owner's «הפרופיל שלכם בגוגל» tool (MEH-3641): search, link check, live comparison; only the place_id is stored; 10/hour per route | the tool says «לא זמין» (503); nothing else depends on it |
| Backend | Gemini API (`gemini-embedding-001`, free tier, MEH-4369) | hourly: an embedding of each changed business page; on a text search with 0 results: one embedding of the query (cached; 1,000 Gemini requests per Israel day, refresh included) | the meaning-based fallback is off; a 0-result search stays 0 |
| Backend | Gemini API (`gemini-2.5-flash` with Google Search grounding, same key) and Anthropic API (web search), AI-visibility test | only when an admin starts a test (`POST /admin/ai-visibility/runs`): a daemon thread asks each business's customer questions, one call at a time, and stops each model at its hard day/month call limit summed from `ai_visibility_runs` (`services/ai_visibility_runner.py`); Claude calls also spend the global `fast` tier | the test stops that model or fails the run; nothing a visitor or owner uses changes |
| AI assistants (any MCP client: Claude, ChatGPT and others) | Backend, `POST /mcp` via `https://mehamakor.co.il/api/mcp` (MEH-2109) | read-only search of the approved businesses, one business, the categories, and their events, experiences, open group buys, rescue bags and recipes, a business's order menu and a price quote (protocol by the official SDK, `services/mcp_sdk.py`; tools in `services/mcp_protocol.py`, `services/mcp_directory.py`, `services/mcp_activities.py`, `services/mcp_orders.py`); 60/min per IP; hosts with MCP Apps also read one `ui://` card view (MEH-2109), whose fullscreen map loads Leaflet from unpkg.com and tiles from tile.openstreetmap.org inside the host's iframe | the assistant gets no answer from us; nothing else depends on it |
| AI apps a business owner connected (Claude, ChatGPT, Perplexity, Gemini) | Backend, `POST /mcp/owner` via `https://mehamakor.co.il/api/mcp/owner`, after OAuth 2.1 (`/oauth/*`, `/.well-known/oauth-*`) | the owner MCP server: only the connected owner's own business (`services/mcp_owner_tools.py`); reads her orders and confirms, declines or proposes a change to one, which writes `product_orders` and queues the customer's message like the dashboard (`services/mcp_owner_orders.py`); edits her page through the dashboard's own saves (`services/mcp_owner_page_writes.py`: `producers`, `products`, `product_tags`, with the same AI review of changed text, admin pings and follower alerts, which run right after the save, before the answer; 60 applied writes an hour per business); and, through the same shared route helpers, her opening hours, events, workshops, group buys (`group_buys`, participant emails and refunds on a cancel), rescue bags (`rescue_offers`, `rescue_orders` on a cancel), recipes (`producer_recipes`) and replies to reviews (`reviews`), reading her reviews and page stats too; a tool whose dashboard route has its own limit counts every try against it (`_apply` `attempts`, MEH-2109); token checked against the owner on every call (`services/oauth_server.py`); 120/min per connection (keyed on the token hash, since every owner's calls share the vendor's IPs); at most 10 connected apps per business | the owner's assistant cannot reach her page; the site and dashboard are unaffected |
| AI apps a customer connected to her account (Claude, ChatGPT, Perplexity, Gemini) | Backend, `POST /mcp/customer` via `https://mehamakor.co.il/api/mcp/customer`, after the same OAuth 2.1 server (customer `resource`) | the customer MCP server (`services/mcp_customer_tools.py`, MEH-2109): her own account only; reads her orders, sends one, cancels one or accepts a change, which writes `product_orders` and queues the business's message like the site (`services/mcp_customer_orders.py`, every write after a preview and a confirm token); token checked on every call; 120/min per connection; at most 10 apps per customer; off unless `MCP_CUSTOMER_ENABLED` | the customer's assistant cannot reach her account; the site is unaffected |
| Claude, connected by the admin to her own admin account (admin MCP, 10/12/2026) | Backend, `POST /mcp/admin` via `https://mehamakor.co.il/api/mcp/admin`, after the same OAuth 2.1 server (admin `resource`) | the admin MCP server (`services/mcp_admin_tools.py`): reads the review queue, businesses in every status, outreach leads, the admin audit log and the counters; writes (chunk 3a, `services/mcp_admin_writes.py`, scope `admin:write`) add and update outreach leads, make a prefill link, and create or edit a draft page with no owner (its sections, products, events, and its logo and gallery from picture links that Cloudinary fetches), each a preview then a confirm; only an admin account with a passkey may connect; token 15 min, refresh capped at 7 days from the approval; checked on every call (role, passkey, switch); 120/min per connection; at most 2 admin apps; off unless `MCP_ADMIN_ENABLED` | threads go back to the Chrome keeper for admin work; the site is unaffected |
| Backend | Claude / ChatGPT client metadata documents (CIMD) | reads an AI app's `client_id` document, only from claude.ai, claude.com, chatgpt.com, openai.com; 5 s timeout, 16 KB cap, no redirects, cached an hour (`services/oauth_clients.py`) | that app cannot start a new connection; existing ones keep working |
| An AI agent in the visitor's browser (WebMCP) | Browser, `document.modelContext` → the same `POST /api/mcp` (MEH-2109) | one read-only tool, `search_businesses`, registered on every page by `frontend/components/WebMcpTools.jsx`; discovery: `frontend/public/.well-known/mcp/server-card.json`, `frontend/public/.well-known/ard.json` (+ `ai-catalog.json` alias), `/llms.txt` and `/llms-full.txt` |
| Meta | Backend | WhatsApp webhook (HMAC-checked): delivery receipts, «הסר», and the code that confirms an order destination (MEH-4432) | delivery status stays "accepted"; a destination stays unconfirmed until a later message |
| Backend scheduler, every 15 minutes 12:00–14:45 Israel (`social-publish-noon`, MEH-3327) | Meta Graph API (`graph.facebook.com`) | the brand post Sapir approved on /admin/social-posts: an image container with the caption and a Collab invite on our Instagram, then a photo post on our Facebook Page; production only, with `META_PUBLISH_TOKEN` | Instagram refused → the row is `failed` and Sapir gets an email; Facebook refused → `published` with a note. Nothing retries; an approved post whose day passed moves to the next free day |
| Backend, after `POST /webhook/resend` commits (Refs MEH-4259) | Meta WhatsApp Cloud API | one template `owner_email_failing_v1` to the business phone when the owner's email fails, at most once a day per business (the digest line's dedupe); a background task, fail-open | the owner learns only from the dashboard banner; the webhook still answers 200 |
| Apps Script in the leads Google Sheet (Sapir's Google account, time trigger every 30 minutes, MEH-4310) | Backend, `GET /internal/leads-sync` via `https://mehamakor.co.il/api/internal/leads-sync`, header `X-Leads-Sync-Token` = `LEADS_SYNC_TOKEN` | a read-only snapshot of every business (status, phones, owner yes/no, claim-link state, live URL) plus every outreach lead without its suggester (MEH-4536); the script writes site columns of tab «לידים» and rebuilds tab «מהאתר» | the sheet stops following the site; nothing on the site changes. Unset secret = 404 |
| A business owner's calendar app (Google Calendar, iPhone, Outlook), subscribed to her private link (MEH-3962) | Backend, `GET /calendar/orders/{token}.ics` via `https://mehamakor.co.il/api/calendar/orders/…` | her confirmed, ready and handed orders from 7 days back to 90 ahead as iCalendar: time, the buyer's first name, items; no phone, address, note or price (`services/product_order_feed.py`). The token is the key; only its hash is stored (`producer_order_feeds`); 60/min per IP. Google re-reads a subscribed link every few hours | her calendar stops updating; nothing on the site changes. A new link or «הפסקת הקישור» turns the old one off (404) |
| A pickup host or a driver, with the link the owner sent (MEH-4232) | Site page `/order/handover#t=…`, which calls Backend `POST /product-orders/handover-list` with the token in the body | one day's list for one pickup place (first name, code, items, sum to collect) or one delivery zone (name, phone, address, items, sum); never the buyer's notes (`services/order_handover.py`). The token is the key; only its hash is stored (`order_handover_links`); 60/min per IP; ends 24 h after the last handover | the holder sees «הקישור לרשימה כבר לא פעיל» or a retry; the owner still has the day sheet, and can print it |
| Resend (via Svix) | Backend | `POST /webhook/resend`, signature-checked, MEH-3839: delivery, bounce, spam-complaint, suppression and click events of the emails we sent | no new rows in `email_events`, no morning-digest line for a business owner whose mail fails (MEH-4259), no owner WhatsApp and no dashboard banner (`GET /users/me/email-status` reads these rows); email still goes out. Off (503, Resend keeps retrying) until `RESEND_WEBHOOK_SECRET` is set |
| Grafana Cloud k6, or a GitHub runner (`.github/workflows/load-test.yml`, manual only, MEH-3564) | Staging backend | k6 load test (`scripts/load-test.js`); results kept in Grafana Cloud when `K6_CLOUD_TOKEN` is set | the run goes red; nothing else depends on it. Refuses any URL but the staging backend |
| Scheduled Claude Code task «בדיקת בריאות שבועית לריפו» (Thursday 09:00 Israel, MEH-3615; **turned off 16/12/2026**, workflow rule 49: its checks moved to `recurring-checks.yml` below) | GitHub (read the repo) · Linear (cards) · Sapir (one Hebrew report) | runs `scripts/health/weekly-repo-health.sh`: orphan folders, due `Re-check:` dates, Python dead code, knip totals, expiry dates; one card per new finding | no report that week; nothing in the product depends on it |
| GitHub Actions (`.github/workflows/recurring-checks.yml`, weekly / monthly / quarterly, always GitHub-hosted, workflow rule 49, 16/12/2026) | GitHub Issues (`GITHUB_TOKEN`, `issues: write`) · PyPI (`pypi.org/pypi/mcp/json`, monthly) | weekly: `scripts/checks/run-all.sh` + `scripts/ops/recurring_checks_drift.py`; monthly: the MCP SDK major version + a reminder issue; quarterly: a reminder issue. One open issue per title, a repeat adds a comment | no issue: the run goes red and `scheduled-failure-alert.yml` reports it once applied |
| GitHub Actions (`.github/workflows/recurring-checks.yml` job `ai_golden`, Sundays) | Staging backend (`/api/auth/login` as the demo owner, then the owner AI-fill routes; secrets `DEMO_OWNER_PASSWORD`, `VERCEL_AUTOMATION_BYPASS_SECRET`) | `scripts/ai_golden/run.py --staging`: six real owner texts through staging's AI readers, about six model calls a week on staging's key | an issue «סט הזהב של ה-AI: …» (wrong answer, or no answer from staging) |
| Apps Script «Linear backup» (Sapir's Google account, Tuesday and Saturday night, `infra/apps-script/linear-backup.gs`) | Linear GraphQL (read-only personal key in Script Properties) → Google Drive folder | a CSV of the cards changed in the last 5 days | an email to Sapir «גיבוי Linear נכשל» |
| Apps Script «outreach queue» in the leads Google Sheet (Sunday–Thursday 08:00–09:00, `infra/apps-script/outreach-queue.gs`) | The leads sheet (read) → one email to Sapir | the open leads, grouped by the next step of the follow-up cadence, age counted from column O (MEH-4776) | no email that day; a failure sends «תור הפניות נכשל» |
| Better Stack Uptime (free plan, team t647674, MEH-4071) | Production site (GET): `/he`, `/api/producers?limit=1`, `/api/health/readiness`; since 09/12 (MEH-2109) also a keyword check on `GET /llms.txt` every 30 min and a `POST /api/mcp` `tools/list` keyword check (`search_businesses`) every 10 min | external uptime check every 3 minutes from several regions (the two agent checks less often), email alert to the account owner. Its MCP check is excluded from `agent_usage_daily` by the documented monitor user-agent (MEH-4593). Before the exclusion, checks were counted as «Other» and the interval was set to 10 min rather than 3. Sits outside GitHub Actions, so a full CI queue cannot delay it (the `uptime.yml` probe waited up to 74 min on 03/12). The Sentry uptime monitor on `/api/producers?limit=1` (every 5 min) stays | no outside alert when the site goes down; `uptime.yml` and Sentry still check |
| Cloudflare Worker `uptime-probe` (cron :15 and :45, `infra/cloudflare/uptime-probe/`, MEH-2202, 15/12) | Production site (GET): `/`, `/api/health/readiness`, `/api/health/ai`, `/whatsapp`, `/email` (not Places: one billable Google call a hit); one OSM tile · GitHub REST (issues, fine-grained token, Issues only) | the deep probes of `uptime.yml` without the user journey, outside GitHub's runner queue; opens and closes the issue `uptime: mehamakor.co.il core probes failing` after two failing ticks in a row | no outside alert for a dead AI / WhatsApp / email key; a dead `GITHUB_TOKEN` silences it (expiry in docs/ACCESS.md); `uptime.yml` still checks when its runner gets a slot |
| GitHub Actions (`.github/workflows/e2e.yml` job `e2e-report`, push / nightly / manual runs only, MEH-4374 — once docs/ci/meh-4374-flaky-to-linear.patch.md is applied) | Linear API (`api.linear.app`, secret `LINEAR_API_KEY`) | one card per flaky test (`scripts/ci/flaky-to-linear.mjs`), due in 14 days, or a comment on its open card; at most 5 new cards a run | no key or API down: the step logs what it would open and the run stays green (`continue-on-error`); cards are opened by hand as before |
| GitHub Actions (`.github/workflows/staging-health.yml`) | GitHub commit statuses | `Staging health` on every open PR into staging, rule 41 (`scripts/ci/staging_health.py`) | posts failure («could not read staging runs»); a PR labeled `fixes-staging-red` gets green, and so does a Mergify batch draft whose every member PR has that label |
| GitHub Actions (`.github/workflows/post-deploy-checks.yml`, production releases, MEH-4134) | Vercel API (`api.vercel.com`, secret `VERCEL_TOKEN`) | reads production deployments; on a render-check red, instant rollback to the deployment live before the release (`scripts/checks/vercel_rollback.mjs`) | no token or API down: no rollback, the job goes red with a warning; production is left as it is |
| GitHub Actions (`.github/workflows/ios-safari-check.yml`, every release PR to `main` + manual, GitHub-hosted macOS runner in both CI modes, MEH-4167) | Staging on a release PR (GET, public pages; the Vercel bypass secret in a request header of the host app), production on a manual run | `scripts/ios-sim/swipe_host.py` drives the native swipe Back in a small WKWebView app on an iOS Simulator and reads WebKit's snapshot-removal log; it warms the app up first and cuts and retries a launch that stays silent for 45 s (a cold runner simulator hung the first launches, 11/12); a manual run also adds iOS 26 and Safari rounds (`scripts/ios-sim/back_check.py`); video + findings kept 14 days as an artifact | a red or inconclusive `ios-safari` check on the release PR, with the video; nothing in the product depends on it |
| GitHub Actions (`.github/workflows/iphone-real-device.yml`, manual, MEH-4167) | BrowserStack Automate (real iPhone; secrets `BROWSERSTACK_USERNAME` / `BROWSERSTACK_ACCESS_KEY`) and the production site (GET) | `scripts/ios-sim/browserstack_swipe.py`: four swipe Backs on a real iPhone, the session video searched for a black frame | nothing when the secrets are missing; a video under 50 fps exits «proves nothing»; nothing in the product depends on it |

## Where each kind of data lives

| Data | Lives in | Notes |
|---|---|---|
| Accounts, businesses, products, events, workshops, sign-ups, reviews, bags, group buys, billing ledger | Postgres | the only system of record |
| Passwords | Postgres, bcrypt hash | never logged |
| Search embeddings of each business page (MEH-4369) | Postgres, `producers.search_embedding` (+ `search_embedding_hash`) | derived from the public page text only; rebuilt hourly when the text changes; the query text is sent to Gemini, nothing else about the visitor |
| AI-visibility test results | Postgres, `ai_visibility_runs` | the questions asked and what Gemini and Claude answered about a business's public page; read by its owner's insights card; no visitor data |
| A business's delivery zones (MEH-3484) | Postgres, `producers.delivery_zones` (the zone) + `delivery_areas.zone_name` (which cities) | each zone's days, minimum, fee and free-delivery threshold are copied onto its cities' `delivery_areas` rows by `services/delivery_zones.py`, the one writer, so every reader of a city row is unchanged |
| Admin audit log (who changed what, when, from which IP) | Postgres, `admin_audit_log` | append-only: one INSERT per successful change by an admin account, scheduled in `auth.get_current_user` and written by `services/admin_audit.py`; no update or delete in the code. Reduced before/after only, no names or contact details (MEH-3306) |
| An admin's passkeys and recovery codes (MEH-3305) | Postgres, `admin_passkeys` + `admin_recovery_codes` | public keys only (the private key never leaves her device); recovery codes as hashes, shown once; both go with the account |
| An owner's connection of an AI app (owner MCP) | Postgres, `oauth_grants` | one row per owner × business × app; the one-time code and the access (1 h) and refresh (30 days, rotated) tokens as SHA-256 only; deleted on disconnect, sign-out-everywhere, password change, block or leaving the business, and by the retention purge once it can never act again |
| A customer's connection of an AI app (customer MCP, MEH-2109) | Postgres, `oauth_grants` (`audience = 'customer'`, `producer_id` NULL) | one row per customer × app, at most 10 per customer; tokens as SHA-256 only, as the owner's; deleted on disconnect, sign-out-everywhere, password change or block, and on refresh while `MCP_CUSTOMER_ENABLED` is off |
| The admin's connection of an AI app (admin MCP, 10/12/2026) | Postgres, `oauth_grants` (`audience = 'admin'`, `producer_id` NULL) | one row per admin × app, at most 2; tokens as SHA-256 only; access 15 min, refresh at most 7 days from the approval (rotation does not extend it); deleted on disconnect, sign-out-everywhere, password change, block, demotion, removing her passkeys, and on any call while `MCP_ADMIN_ENABLED` is off |
| The browsers that hear a business's new orders by Web Push (MEH-4650) | Postgres, `business_push_subscriptions` | one row per browser: its push-service URL and keys, the business, the account that turned it on; at most 20 per business; deleted when she turns it off, when the push service answers 404/410, and with the business or the account. The browser keeps the subscription itself (one per site, shared with the favorite alerts) |
| Access token (15 minutes) | browser `localStorage` | sent as a Bearer header |
| Refresh token (14 days) | httpOnly cookie | rotated by `/auth/refresh` |
| "This device proved this phone" for a guest's orders (30 days) | httpOnly cookie `order_phone`, sent only to `/api/product-orders*` | a signed pointer to the spent row in `product_order_phone_codes`; holds no phone (`services/product_order_device.py`, MEH-3684) |
| A copy of each business's status and phone numbers, and of each outreach lead that came in through the site, for outreach (MEH-4310, MEH-4536) | The leads Google Sheet (Sapir's Google Drive), written by its Apps Script from `GET /internal/leads-sync` | read-only pull; Postgres stays the system of record; no email or owner name leaves |
| A copy of the Linear cards changed in the last 5 days (titles, status, labels, a 500-character slice of the description) | A Google Drive folder in Sapir's account, written by Apps Script `infra/apps-script/linear-backup.gs` twice a week | Linear stays the system of record; the copy is lossy by design and only for the free plan's archive limit |
| An unpublished draft page | Postgres; readable by anyone who holds its preview link (`/v/<code>` since MEH-3896, a hash in `share_links`; 14 days, MEH-3377; the older signed `/draft-preview/<token>` links stopped opening in MEH-4072) | read-only, except that since MEH-4370 a short `/v/` code also claims the ownerless draft (the `/c/` flow); the link dies when the draft is published, claimed or deleted; the browser scrubs the token from analytics and error events (`lib/claim-token.js`) |
| An email the site owes (business approved / rejected / changes requested, event and workshop sign-up confirmations, MEH-3535); and the lines of the admin's morning digest (`kind="admin_digest"`, MEH-4148: held, never sent alone by the dispatcher, sent together by the 08:00 Israel job and closed only when that email was sent) | Postgres, `email_outbox` | written in the same transaction as its cause (the approval email through `_persist_approval(before_commit=…)`, re-queued on its slug retry); address and words cleared the moment the row is sent, skipped or failed; the bare row deleted after 30 days by the retention purge |
| What happened to each email we sent (delivered, bounced, marked as spam, suppressed, clicked), MEH-3839 | Postgres, `email_events` | written only by the Resend webhook; the recipient's domain and account id, never the address or the words; deleted after 30 days by the retention purge |
| Duplicate-business pairs already reported to the admin (morning-digest lines since MEH-4148) by the nightly scan | Postgres, `admin_settings` key `identity_scan_reported` (a JSON list of `id:id` keys) | replaced by each run, in the same commit as its digest lines, or when nothing is new, by `services/identity_nightly_scan.py` (MEH-4089); bounded by tonight's pairs |
| «אולי מבית» cases already put in the admin's morning digest (a product, a business description or a «נמכר גם דרך» list that names another live business) | Postgres, `admin_settings` key `product_source_scan_reported` (a JSON list of `seller:maker` keys) | written by each run, in the same commit as its digest lines: the cases named tonight plus the earlier ones still current, so a case only counted under «ועוד» is named on a later night (`services/product_source_scan.py`, MEH-3977); bounded by tonight's cases |
| Who asked an owner for access to her page this week, and today's count | Postgres, `admin_settings` key `access_request:<producer id>` (`{day, count, asked: {email: day}}`) | written on each sent «בקשת גישה» by `services/access_request.py` (MEH-4096); only this week's askers are kept, one row per business |
| Last successful run of each background job, and the day its overdue email went out | Postgres, `admin_settings` keys `job_ok:<slug>` / `job_stale_alerted:<slug>` | written by `@heartbeat` and `services/job_staleness.py`, production only (MEH-3332); bounded by the number of jobs |
| How often AI assistants call the MCP servers (07/12/2026, refs MEH-2109) | Postgres, `agent_usage_daily` | one count per Israel day × MCP server × assistant family (folded from the user-agent into a fixed list) or tool, and since 12/12 each `initialize` (`connect`) and each tool call by family (`call`); counted in memory on MCP POSTs and tool calls other than documented monitor and internal-script user-agents (MEH-4593) and upserted at most once a minute by `services/agent_usage.py` on its own one-connection pool, fail-open (up to a minute of counts lost on a restart); no IP, no arguments, no raw user-agent; bounded by the fixed names, no purge |
| Images | Cloudinary (the original); Cloudflare R2 `mehamakor-images` (WebP copies, key `<crop>/w<width>/<path after /upload/>`, crop one of `o`/`4x3`/`16x10`/`1x1`/`16x9`, or `og` for the JPEG link preview, MEH-4190) | Postgres holds the Cloudinary URL only; the R2 key is derived from it |
| Photos with a sample-page request (MEH-4399) | Cloudinary `mehamakor/requests/` (re-encoded JPEG, no EXIF/GPS, UUID name); the URLs only in `outreach_leads.notes` | at most 3 per request; never shown on the site, but reachable by anyone who holds its URL; deleted 60 days after upload by a weekly job (production only, `services/request_photo_purge.py`), unless a business page uses it |
| Photos on a customer review (MEH-3034) | Cloudinary `mehamakor/u/<owner_key>/reviews/` (re-encoded JPEG, no EXIF/GPS/comments; a HEIC is transcoded by Cloudinary, whose incoming transformation drops metadata by default, check in RELEASE_CHECKLIST § ד׳) + R2 copies; Postgres `review_photos` holds the URL, order and the admin's hide | at most 3 visible per review; freed from Cloudinary when the author removes one, deletes the review or deletes her account, and when the business is deleted (a customer's photo is personal data, unlike the business's own images kept by MEH-4224); an admin hide removes it from the page only |
| A business's video (MEH-339) | YouTube / Instagram / Facebook; Postgres holds the provider and the video id only (`producers.video_*`) | never a file of ours |
| Screenshot of a business's written consent (MEH-3377, optional) | Cloudinary; URL in `producers.consent_screenshot_url` | shown to admins only; the image is reachable by anyone who holds its unguessable URL |
| Spent passkey sign-in tickets (MEH-3305) | backend process memory | a ticket is single-use for its 5 minutes; a restart forgets the set, so a ticket issued just before a deploy could be used once more within those minutes. The ticket itself, while the login page waits for a recovery code, lives in React state only (no browser storage) |
| The last pages of the public business list, `GET /producers` (MEH-3625) | backend process memory (`backend/app/services/listing_cache.py`) | public catalog data only, no searches; at most 64 pages, 15 s each, all dropped when a public row is saved (the list in `services/page_revalidate.py`); a change to a table not in that list (orders, favourites, kashrut badge requests) or by raw SQL waits up to 15 s |
| Rate-limit counters | backend process memory | reset on every deploy, not shared between processes |
| Scheduler state | backend process memory | a job that was due during a restart does not run late |
| Secrets | Railway and Vercel environment variables | none in the repo ([SECURITY.md](./SECURITY.md)) |
| Product analytics | PostHog (EU), Clarity | consent-gated, no account data. Every event and what it measures: `docs/analytics-events.tsv` (kept equal to the code by `tests/test_meh4456_analytics_events.py`, MEH-4456); the names below are examples. Sign-in funnel events since MEH-3661: `login_prompt_shown`, `login_prompt_action`, `consumer_signup_submitted` (reason / method only); «להזמין שוב» since MEH-3794: `order_again_clicked` (order status / line count only); visitor journey since MEH-4094: `business_page_viewed` (the site's own `?from=` tag, else `other` / `none`; came from inside the site / another site / nowhere), `contact_clicked` (channel only), `map_pin_opened` (phone / desktop); free presence check since MEH-4407: `presence_check_completed`, `presence_check_cta`, `presence_check_help` (score and band only, no answers); /join funnel since MEH-4406: `join_viewed` (the same `from` / `entry` as `business_page_viewed`), `join_cta_clicked` (placement slug only), `own_page_requested` (no form content) |
| Errors, traces and technical alerts (`ops_alert` tag, `services/ops_alert.py`, MEH-3705) | Sentry | the backend strips tokens from event URLs before sending (`backend/app/sentry.py`). Also the Sunday signup fill-rate warning (`services/signup_fill_digest.py`, MEH-3699): a `warning` tagged `signup_fill_zero` only when a share is 0%, read by Claude's daily morning round instead of an email to the admin |
| Email and WhatsApp content | Resend, Meta | Postgres keeps a send ledger (`outbound_messages`), not the bodies of emails; outside production only, a WhatsApp send the guard dropped is kept with its content (`blocked_nonprod`, /admin/whatsapp/blocked) |
| Backups | Railway volume + the backup job (each run reports to Sentry: a Crons check-in to `production-db-backup`, and an error event on failure; the time of the last good backup is written to `admin_settings`, and the API alerts when it is over 26 hours old, MEH-3533) | restore is checked by `backup-restore-verify.yml` ([BACKUPS.md](./BACKUPS.md)); a copy restored anywhere but production has its personal details replaced by `scripts/anonymize_restored_db.sql` (MEH-3406) |
| Draft of a registration form, recent searches, chosen city | browser storage | never on the server |
| The owner's name, email and WhatsApp phone typed into the business sign-up wizard (MEH-2915 follow-up, 09/12) | browser `sessionStorage`, `producer_registration_contact`: those three fields only, never the password | kept out of the 7-day draft in `localStorage`; offered back with it after a reload in the same tab; cleared with the tab, on «לא», on sign-out and account deletion, and after a signed-in registration succeeds (`frontend/lib/register-draft.js`) |
| The visitor's colour theme, light / dark / automatic (MEH-4353) | browser `localStorage`, `theme` (`frontend/lib/theme-choice.js`): `dark` or `system`; light, the default, is no value | never on the server; copied to `<html data-theme>` by the pre-paint inline script. Written by the appearance picker in the account menus (`frontend/components/ThemePicker.jsx`, the desktop menu in `Header.jsx`, MEH-4358) |
| Whether an owner's open «הזמנות» tab plays a sound on a new order (MEH-4651) | browser `localStorage`, `mehamakor.orderRing` (`frontend/lib/order-ring.js`): `1` when on, no value when off | never on the server; set by the switch on the orders page; per browser, so a tablet and a computer each choose |
| Products read from a business's site, menu or Wolt screenshots at signup, before she approves them (MEH-297 + MEH-3457, MEH-4590) | browser `localStorage`, `mehamakor.signup_import` (`frontend/lib/signup-import.js`): the rows, the source link, the time of the ownership tick, and for Wolt screenshots the source and how the read went (merged, a batch failed, past 20) | 14 days, or until she publishes or cancels the review on the dashboard's products card; never on the server until she publishes |
| An unfinished presence check on /join/check, and the last score (MEH-4407) | browser `localStorage`, `mehamakor.presence_check` (answers, the question, the opening picks and the website link) and `mehamakor.presence_score` (one number) (`frontend/lib/presence-saved.js`) | the check: 14 days, or until it is finished or started over; the score: a year; never on the server |
| Which businesses this browser contacted and when (last 5), and which ones the home review card was closed for (MEH-4092) | browser `localStorage`, `contact_history` + `review_nudge_done` (`frontend/lib/contact-history.js`) | never on the server; written on any contact tap, read only by the home card «איך היה אצל X?», which asks 2–14 days after the contact and never again once closed |
| The pages she just left (MEH-3987: Next `cacheComponents` keeps up to three routes mounted and hidden, React Activity) | browser tab memory | their DOM, scroll position and component state come back on Back; their effects are cleaned up while hidden and run again when shown; gone on reload |
| Photos the «הוסף למהמקור» extension took from a profile, and its profile picture offered as the logo (MEH-3611), waiting for the admin form (MEH-4049) | the extension's `chrome.storage.local`, `photos:<one-time key>` | handed to the form once and deleted; anything never taken is deleted after 1 hour. Never on our server until the admin ticks it into the gallery |
| The drafts the admin opened lately, for the extension's «הוספה לטיוטה» menu (MEH-4141) | the extension's `chrome.storage.local`, `drafts` | the last 6: id, name, Instagram handle, site. Never sent anywhere; replaced as new drafts are opened |
| The food types in the site chat's intro (MEH-4459, `backend/app/services/top_categories.py`) | backend process memory, per worker | the top 4 categories by live-business count, counted at most once an hour per worker; a failed count is not kept, the chat then uses its fixed list. Workers can disagree for up to an hour after the ranking changes |
| Answers to client-side reads made through `frontend/lib/use-api.js` (MEH-3536; SWR) | browser tab memory | one cache per tab, gone on reload; reads that depend on the signed-in account (`useUserApi`) are keyed by the user id, so the next account in the same tab never reads the previous one's entries. A logout does not empty it: the previous account's entries stay in memory, unread, until the tab reloads |
| The visitor's «התאמה אישית» answers (MEH-4360): diet, allergens, settlement, delivery or pickup | browser `localStorage`, `personal_match_v1` (`frontend/lib/personal-match.js`) | until «ניקוי» or the browser's storage is cleared; never stored on the server. The answers go to the server only as the existing `GET /producers` filter params (plus `allergen_free`), like any filter tap |
| A signed-in customer's saved delivery address, only when she ticked «לשמור את הכתובת בדפדפן הזה להזמנות הבאות» | browser `localStorage`, `mehamakor:delivery-address:v1:<user id>`: city and street only (`frontend/lib/saved-delivery-address.js`) | written only after a delivery request was sent; until she taps «למחוק את הכתובת השמורה», signs out or deletes her account (every saved address on the device goes), or clears the browser's storage; never on the server beyond the order itself |
| Which «קישור אחד לכל מקום» rows the owner ticked (MEH-3331) | browser `localStorage`, `mehamakor.link-everywhere.<producer id>` | a per-device reminder; never on the server, lost with the browser's storage |
| Whether the business's Google profile name, phone and website match its page (MEH-4463, 15/12) | browser `localStorage`, `mehamakor:google-check:<place id>`: the Israel day and three verdicts (same / different / missing), or the time of a failed check, never a value from Google (Places terms) | re-checked once per Israel day (an hour after a failure) by `frontend/components/producer/GoogleDetailsCheck.jsx` from `GET /producers/me/google-profile/check`, and rewritten by every run of the full check; lost with the browser's storage |
| The page a customer signed up from by email (MEH-3661) | browser `localStorage`, `post_auth_return`: an internal path and when it was stored | 24 hours (the verify link's own life); read by /verify-email to send her back, then cleared; only paths `isReturnablePath` allows (no auth screens, no token flows) |
| The owner's conversation with the dashboard assistant (MEH-3902) | browser `localStorage`, `mehamakor:owner-assistant:<user id>`: her messages and the answers, text only | 7 days from the last message, or until «שיחה חדשה»; each signed-in user has her own key. The messages also go to the Anthropic API with each question (POST /chat/owner), which keeps nothing for the site. A product photo she attaches (POST /chat/owner/product-photo, MEH-4013) is stored in her Cloudinary upload folder like any dashboard upload and sent to the Anthropic API once for a name; the chat keeps only its URL and the rows she is editing |
| Whether the account menus show «ההזמנות שלי» (MEH-3525; since MEH-3698: whether the person has an order, a group buy or a bag, from `GET /users/me/orders/any`) | browser `sessionStorage`, `meh_my_orders_nav`: the account id, on/off, and when it was asked | 30 minutes, cleared with the tab; a cached answer for another account id is ignored; dropped after an order, a group-buy join or leave, or a bag reservation (`frontend/lib/my-orders-nav-cache.js`) |
| Whether the nav shows the supply-gated links «אירועים», «חוויות», «קבוצות רכישה», «סלי הפתעה» (MEH-4060) | first the server: the `[locale]` layout reads the four public feeds (`getNavSupply` in `frontend/lib/listing-supply.js`) and renders the answers into the page HTML, the same for every visitor; then browser `sessionStorage` (`meh_events_upcoming_any`, `meh_experiences_count`, `meh_group_buys_any`, `meh_rescue_offers_any`), each hook's own read | the server answer can be about 2 hours old (the feed read is cached 1 hour and the page another hour), older on a page nobody opened; the browser read confirms or corrects it once per tab and is kept 1 hour (rescue 10 minutes), cleared with the tab; when the server had no answer the link starts hidden and only the browser decides (the read waits 2.5 s on a visitor's request and 15 s during `next build`, so one slow moment of the backend does not bake «no answer» into every prerendered page) |
| Who waits for a sold-out product to come back, «לעדכן אותי» (MEH-4000 follow-up, 29/11) | Postgres `product_restock_requests`: the account and the product | a row means "still waiting": it is deleted when its one email goes out (the owner's save that puts the product back in stock, `services/product_restock.py`, owed through `email_outbox` in the same transaction and sent by its drain; a request kept while ordering was off goes out when ordering reopens) and with the account or the product (CASCADE) |
| Who waits for a full order time to free up, «לעדכן אותי במייל אם יתפנה» (MEH-3216 follow-up, 15/12) | Postgres `product_order_slot_alerts`: the account, the business, the time (start, end, pickup or delivery, place) | a row means "still waiting": it is deleted when its one email is owed (the 2-minute order tick finds the time open again, `services/product_order_slot_alerts.py`, owed through `email_outbox` in the same transaction) or when the time begins, and with the account or the business (CASCADE) |
| Who handles a business's orders besides its owner (MEH-3526) | Postgres `producer_staff`; the invite link's token only as a sha256 hash | read on every request (`services/order_access.py`), never put in the JWT; removal or leaving takes effect on the next request |
| An order-staff invite link on its way through sign-in (MEH-3526) | browser `sessionStorage`, `mehamakor.staffInviteToken` | moved out of the address on first load; cleared after a successful accept or with the tab; scrubbed from analytics and error events (`lib/claim-token.js`) |
| How a buyer reached a business page, for the order she sends from it (MEH-4575) | browser `sessionStorage`, `meh_order_channel`: business id → `qr` · `wa` · `ig` · `fb`, from `?src=` / `?utm_source=` or, when the visit began on that page, an Instagram or Facebook referrer | read into that business's order (`channel`, stored as `product_orders.channel`); cleared with the tab; never sent anywhere else (`frontend/lib/order-channel.js`) |
| A finished order's lines on their way back to the cart, «להזמין שוב» (MEH-3764), or a waiting order's lines after «לשנות את ההזמנה» cancelled it (MEH-4125) | browser `sessionStorage`, `meh_order_again`: the business id, each line's product (and variant) id, quantity and name, and when it was stored | read once by that business's page and removed on read; ignored after 30 minutes or for another business; cleared with the tab |
| A cart link to a business page, `?cart=` (MEH-2109), handed over by an AI assistant | the page URL: product (and variant) ids and quantities; no name, phone or price | read once by the business page's cart when the menu loads, then removed from the address bar (`history.replaceState`); kept in the URL while the menu cannot be read (`frontend/lib/order-link.js`) |
| The buyer's picks on a business page before the order is sent (saved cart, 30/11/2026) | browser `localStorage`, `meh_cart_<producer id>`: product (and variant) keys, quantities, and when it was saved; no name, phone or address | 7 days from the last change; removed when the order is sent or the cart is emptied; checked against the live menu on restore; never read or written in the owner's preview (`frontend/lib/order-cart-saved.js`) |
| The same picks for a signed-in buyer, and whether she asked for the cart reminder (Refs MEH-4069) | Postgres `saved_carts` (one row per buyer × business, at most 30) and `cart_reminder_consents` | mirrored from the browser copy 1.5 s after the last change (`frontend/lib/saved-cart-server.js`), only while she has a live consent row; deleted when the order is sent, the cart is emptied, an order to that business is found, she withdraws, or 14 days after its last change (`services/retention_purge.py`); read only by the hourly reminder job. The consent row is kept as proof of consent: withdrawing (in /settings or from the email's link) sets `withdrawn_at`, and `last_reminded_at` holds the one-a-week cap |
| The extra pages of «כל בתי העסק» the reader scrolled through, and her place, on her way to a business card and back (MEH-3810) | browser `sessionStorage`, `list-return:producers`: the query string, the scroll offset, the loaded rows (public catalog data only), the next page number, the total | read only on a Back/Forward step to the same query; written on a link click or `pagehide`; not written above 240 rows or with a filter or sort on; cleared with the tab (`frontend/lib/use-list-return.js`) |

## What gives first under load

In the order it is likely to happen. Sources and measurements are in the quota
inventory.

1. **Resend's daily cap.** On the free plan, 100 emails a day. A launch-day
   burst of sign-ups plus the daily follow-ups crosses it, and then
   verification and password-reset emails stop.
2. **Database connections.** The pool is 10 + 5 overflow per process. Slow
   requests that hold a connection (an external call inside a route) exhaust
   it; the DB bulkhead middleware sheds load with a 503 before the process
   deadlocks. A new external call inside a route closes its DB session first
   (the Haiku search rewrite, MEH-4341, commits its read transaction before
   it asks, and gives up after 8 s).
   An open «הזמנות» tab adds one light read a minute while it is visible
   (MEH-3964, `frontend/lib/use-orders-live.js`), and a full board reload only
   when the pending set changed. With the sound switch on (MEH-4651) it keeps
   that read going while the tab is hidden, still one a minute.
   The public chat reads one business before its model calls and rolls the
   session back right after (MEH-3481), so a chat holds no connection while
   Claude answers.
   A request body above 6 MB is refused with 413 before it reaches the
   bulkhead (`backend/app/body_limit.py`), so it never holds a slot.
   An anonymous GET answered 200 carries an ETag, and a repeat with
   `If-None-Match` gets an empty 304 (`backend/app/etag.py`, MEH-2109). That
   saves bandwidth only: the handler still runs and still holds its slot.
   Every statement on the app's connections is cancelled after 15 s
   (`STATEMENT_TIMEOUT_MS` in `backend/app/database.py`, MEH-4223), so one
   stuck query frees its slot instead of holding it. A connection that sits
   inside an open transaction doing nothing is closed after 10 minutes
   (`IDLE_IN_TRANSACTION_TIMEOUT_MS`, MEH-4443), so a leaked session cannot
   keep its row locks; every outside call that runs inside one is bounded
   below that (AI 60 s a try, Cloudinary 60 s, web push 10 s). The migrations connect
   through their own engine and have no statement cap, but wait at most 5 s
   for a lock (MEH-4275, `backend/alembic/env.py`): on a busy table the deploy
   fails and retries rather than freezing the table's reads and writes.
   MCP calls (`/mcp`, `/mcp/owner`, `/mcp/customer`) may hold at most 3
   slots, one more waits up to 3 s for an MCP place (holding no slot, at most
   16 waiting) before it is shed (MEH-4560), and one still running after 20 s is cancelled
   (`MCP_MAX_IN_FLIGHT`, `MCP_WAIT_SECONDS`, `MCP_DEADLINE_SECONDS` in
   `backend/app/db_bulkhead.py`):
   on 07/12/2026 hung MCP calls filled every slot and the whole site answered
   503 for minutes at a time.
   Building a page of `GET /producers` is mostly Python time, and one process
   does one at a time, so a burst of list reads makes each of them wait for the
   others (production p95 about 2 s on 20–21/12, with 34 businesses). Since
   MEH-3625 identical reads share one computation and its answer is kept for
   up to 15 s (`backend/app/services/listing_cache.py`). Different filters
   still cost one computation each: the sitemap's and the landing pages'
   count reads are the burst that is left.
   `GET /producers?order_date=` (MEH-4074, «למתי?») runs the slot engine in
   the request for every business that takes site orders and could open that
   day (`backend/app/services/order_date_filter.py`): six queries whatever the
   count, then CPU per business. Businesses closed that day, or with no window
   on its weekday, are skipped before the engine. Only the 15 s list cache
   above covers it; at a few hundred such businesses, cache the answer per date
   and fulfilment.
   `GET /producers?available_on=` (`backend/app/services/available_on.py`) asks
   the same engine and then reads every live business with its delivery areas
   and places (three more queries) and decides in Python, so it grows with the
   whole catalog, not only with the businesses that take site orders.
3. **Per-IP rate limits behind one address.** Limits are per IP and held in
   memory. Many real users behind one NAT, or the whole CI run, share one
   bucket and get 429s on ordinary reads.
   Server-side reads from Vercel share one egress address too: a business
   page on its slug route (`/{slug}`) reads `/events`, `/experiences` and
   `/group-buys` by `producer_id` (MEH-3819) and `/producers/{slug}/recipes`
   (MEH-3836) on the server, plus page 1 of `/producers/{id}/reviews` for a
   business with reviews (the quote under the header, MEH-3950, and since
   MEH-4452 the first rows and rating bars of the reviews list), plus two
   `/producers` list reads for the «similar» and «nearby» band under the fine
   print (by category and by city, MEH-4452): up to seven reads cached 60 s
   per business. Under a crawl across many slugs these can hit the 120/min
   limit, and the reviews read its own 60/min first; the page then falls back
   to reading the lists, the quote, the reviews, or the band in the browser.
   The landing pages `/producers/<category>` and `/producers/region/<key>`
   (MEH-4406) add one or two uncached middleware counts per request (the
   category list is memoized 5 min) and about 24 sibling counts per page
   render, cached an hour. A 429 there drops chips, never the page.
4. **Server-rendered pages on Vercel.** Almost every public page renders on
   each request, about 140 ms of CPU each. Traffic raises cost linearly; there
   is no cache to absorb a spike. The exceptions are ISR pages such as `/` and
   the `/events` + `/experiences` hub (MEH-2233): the server reads the first
   `/events` and `/experiences` lists at most once a minute per locale, and
   every visit in between gets the cached HTML. `/group-buys` does the same
   with its open list and the counts (MEH-2233). Each visit still makes one
   quiet client refresh after the page paints, so the backend load per visit
   is unchanged; only the first paint stops waiting for it.
   The same holds for the first frame of the filter rows (MEH-4063): `/`
   also reads `/stats` once a minute, and `/producers`, which renders on each
   request, reads `/categories` and the unfiltered `/producers` on the server,
   both cached 30 s, so its two extra reads reach the backend at most twice a
   minute each whatever the traffic.
   Since MEH-4110 `/` also reads the four lists of its «מה קורה» strip
   (`/events/upcoming`, `/experiences`, `/group-buys`, and `/rescue/offers`
   when the pilot is on) once a minute, so the strip is in the first HTML.
   The strip still makes its one read from the browser when it nears the
   viewport, as before.
   While a holiday window is up, `/` also reads the holiday shelf's
   businesses on the server (`/categories`, then `/producers` by category and
   by `?q=`, `frontend/lib/holiday-shelf-ssr.js`, 05/12), once a minute, with
   one 2.5 s budget for the three. The shelf then does not read them again;
   when the server read fails, the browser reads them as before.
   Since MEH-4637 business pages (`/[slug]`), their listing reads and the
   category links cache for an hour under the `producers` tag and are dropped
   on a public change (see «What talks to what»), not every 60 s.
   Since MEH-3987 the frontend builds with Next `cacheComponents`. A
   prerendered page still takes its lifetime from the shortest `revalidate`
   among its fetches (the home page, `/events`, `/experiences`, `/group-buys`
   and the stories at 60 s in the route table of 01/12; `/about` at an hour).
   A `"use cache"` function adds its own (`cacheLife`): the sitemap and
   `/llms.txt`, its Markdown twins, `/llms-full.txt` (MEH-4556) and the Schema Feed (`/schema-feed.jsonl`,
   MEH-2109) for an hour, the top-categories line of the home, `/producers`
   and region descriptions (`frontend/lib/top-categories.js`, MEH-4459; one
   walk of every business per locale) for an hour, and in the locale layout the nav supply and the
   render time for an hour (the supply a minute while an answer is unknown).
   The render time is the "now" every client component draws with on the
   server (`RenderTimeProvider`, `frontend/lib/use-israel-today.js`): a
   component that reads the clock while a page is prerendered is left out of
   the server HTML. An unknown first segment or story slug gets a real 404
   that is kept per path (60 s, an hour for a story); `dynamicParams = false`,
   which refused them unrendered, is not supported in this mode. In the route table of the first build, 79 static pages stayed
   static, 33 pages that rendered on each request now send a prerendered
   shell and stream the rest, and 48 still render on each request.
   `/map` is prerendered per locale since MEH-3628 and regenerated hourly
   (its sr-only index reads `/producers`; the pins load in the browser).
   Since MEH-4109 the same hourly render reads `/producers` a second time,
   for the counts that decide which filter chips the first frame draws; if
   that read fails the chips wait for the browser, as before. A failed
   regeneration keeps the last good page.
5. **Anthropic credit or rate limit.** Moderation fails open and chat goes
   offline. Nobody is told unless they look at Sentry. Before the account
   runs dry, the site's own daily ceiling usually comes first (MEH-3498,
   `backend/app/services/ai_budget.py`): 3,000 fast-model calls and 200
   Opus calls per Israel day, shared by the chat and every owner AI tool.
   The open workshop pre-check (`POST /experiences/validate`) spends it too,
   behind its own share of 500 a day (`ai_budget.allow_share`, MEH-4457), so
   a flood of it cannot drain what the chat and the owners use; over either,
   the form simply shows no hint. Above the ceiling those tools answer as if
   the key were missing, moderation on save keeps running, and an ERROR goes to Sentry at 80% and at the ceiling. The count
   is in the limiter's memory (one process): a deploy or restart starts the
   day again, and a second replica would double the ceiling. Sentry groups
   the ERROR into one issue, so whether the admin is told every day depends
   on the project's alert rule, not on this code.
6. **Sentry's monthly error quota.** Past it, new errors are dropped silently,
   which is when they are needed.
7. **Cloudinary credits.** Past the plan's allowance the account is disabled
   and every image returns 401. A daily job (09:00 Israel, production only)
   reads the Admin API usage report and emails the admin at 75% of the
   credits (MEH-4189, `backend/app/services/cloudinary_usage_alert.py`).
   Measured 02/12/2026: Free plan, 62.9% of 25, about 1.3–1.5 credits a day.
   Cloudinary's AUP §4.2 forbids a cache or CDN in front of it on this plan,
   so the fix is copies in R2 (MEH-4190), not a proxy.
   **Google Places, the rating on a business page.** Each view is one billed
   call. A daily cap of 25 (MEH-4061, `routers/google_rating.py`) keeps it in
   the free tier: past it the rating does not show until the next Israel day.
   Anyone reloading a page can spend the day's 25; that is accepted.
8. **One backend process.** The scheduler, the rate limiter and the API share
   it. A second replica would double every scheduled email and split the rate
   limits, and the Google rating's daily cap counter; scaling out needs them
   moved out of process first. The two outbox
   ticks are the first to move (MEH-3535, the outbox worker); the daily jobs
   and the rate limiter have not.
   The brand-post publisher (MEH-3327) is already safe with two: it claims a
   row in the database before it calls Meta, so a second replica, or a
   restart mid-send, never posts twice.
   The nightly duplicate-business scan (MEH-4089) compares every business
   with every other one in pure Python, inside this process: about 1 s at
   1,000 businesses and 8 s at 3,000 (measured 01/12), growing with the square.
   It runs at 03:15 UTC, when traffic is lowest. An advisory lock keeps a
   second process from sending the same email. Past ~10,000 businesses it
   needs an index by key instead of the full comparison.
   Right after it, the «אולי מבית» scan (MEH-3977) reads every product and
   every business description against every live business: about 4 s at
   5,000 products × 1,000 businesses (measured 03/12, each text read once),
   growing with products × businesses. Its own advisory lock and its own
   `try`, so a crash in one scan never skips the other.
   Image copies to R2 (MEH-4190) also run here, on one thread of their own
   (not the pool the uploads use): about 1 s of CPU per image, ~15 MB of
   memory for a 1200-wide upload and up to ~160 MB for the largest source it
   accepts (40 MP). A burst of uploads queues copies behind
   each other, never uploads behind copies.
9. **The Postgres volume.** 0.5 GB. Far from full today; the analytics tables
   are what grow.
10. **CI in private mode.** With the repo private (or `CI_MODE=private`), every
    job queues on one self-hosted runner on Sapir's PC (MEH-3453). With the PC
    off nothing runs, and the two required gates stay pending.
