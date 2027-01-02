# Access register — what can act on Mehamakor

> **Last reviewed: 2026-10-26**. Next review: **2027-01-26** (quarterly, §6).
> The rows marked `unchecked` wait for the live review of §6.

**This repo is public, so this file holds names and dates only** (Sapir
30/12/2026). Which login holds an account, IDs, permissions, plans, balances and
open items live in one place: `ACCESS.md` in the private Drive folder
«מהמקור · מסמכים פרטיים», subfolder «3 · חשבונות וגישות». A fact is written in one
of the two, never in both. `scripts/checks/private-docs-guard.sh` checks this
file for IDs and addresses.

**The rule:** every grant gets a row here **in the same session it is granted**:
a GitHub App, a collaborator, a token, a third-party account. That includes grants
Sapir makes herself. In a security review, anything that appears in a log or
settings page but has no row in either copy is a finding until someone explains it.

Secret **values** never go in either copy.

---

## 1. GitHub: accounts with access to the repo

In the Drive copy.

## 2. GitHub Apps installed on the account

<!-- last-checked:start -->
| App | Purpose | Last checked |
|---|---|---|
| Claude | Claude Code cloud sessions, `claude-review.yml` | 2026-12-20 |
| Claude Design Import | Design import; not in the installed list on 20/12 | 2026-12-20 |
| Linear, Linear Code | Issue ↔ PR linking, auto-close | 2026-12-20 |
| Railway App | Auto-deploy on push | 2026-12-20 |
| Vercel | Frontend deploys | 2026-12-20 |
| `mehamakor-cc` | Deleted 2026-12-03 | 2026-12-20 |
| `mehamakor-sync` | `sync-generated-conflicts.yml` (MEH-4440) | 2026-12-20 |
| `mehamakor-vrt-bot` | `vrt-update.yml`, `recurring-checks.yml` (MEH-4249, MEH-4407) | unchecked |
| Mergify | The staging merge queue (`.mergify.yml`) | 2026-12-20 |
| ChatGPT Codex Connector | Sapir uses it from ChatGPT | 2026-12-20 |
| ~~Cursor~~ | Uninstalled 2026-12-20 | 2026-12-20 |
<!-- last-checked:end -->

## 3. OAuth apps and personal tokens

In the Drive copy. The dates that matter are in §9.

## 4. GitHub Actions secrets (names only)

Derived, not typed: `grep -rhoE "secrets\.[A-Z_0-9]+" .github/workflows | sort -u`, held by `scripts/checks/access-register-guard.sh`.

| Secret | Used for | Rotated |
|---|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | CI adversarial reviewer (`claude-review.yml`, off until MEH-569); the fallback of `Visual review` | 2026-12-22 |
| `ANTHROPIC_API_KEY_CI` | The visual reviewer in `pr-screenshots.yml` (`scripts/ci/visual_review_api.py`) | 2026-12-22 |
| `RAILWAY_PRODUCTION_TOKEN`, `RAILWAY_STAGING_TOKEN` | `deploy.yml` redeploys | 2026-10-24 |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | E2E against protected staging; `deploy.yml` contract probe (MEH-2404). Also on the staging API (MEH-4758): rotate both together | — |
| `DEMO_ADMIN_PASSWORD`, `DEMO_OWNER_PASSWORD`, `DEMO_CONSUMER_PASSWORD` | E2E logins (staging) | — |
| `SMOKE_ADMIN_EMAIL`, `SMOKE_ADMIN_PASSWORD` | `staging-smoke.yml` | — |
| `SMOKESHOW_AUTH_KEY` | Backend coverage upload (`pr-checks.yml`) | — |
| `LINEAR_API_KEY` | Weekly PR ↔ Linear sweep (`pr-reconcile.yml`); a Linear card for each flaky E2E test on staging (`e2e.yml`, MEH-4374); a card for each test close to its time limit (`recurring-checks.yml`, job slow_tests) | — |
| `STAGING_DATABASE_URL_READONLY` | `backup-restore-verify.yml` — restore drill against staging, read-only (5 uses in that one workflow); `migration-timing.yml` — a PR's migrations on a copy of staging, read-only (3 uses) | — |
| `MEH_SYNC_APP_ID`, `MEH_SYNC_APP_PRIVATE_KEY` | `sync-generated-conflicts.yml`. Without both the workflow exits with a notice | 2026-12-20 |
| `VERCEL_TOKEN` | `post-deploy-checks.yml`: rolls production back when the post-deploy render check fails twice (`scripts/checks/vercel_rollback.mjs`) | unchecked |
| `SENTRY_RELEASE_READ_TOKEN` | `release-check.yml`: request counts per release (`scripts/release/release_check.py`, MEH-4448) | 2026-12-23 (created) |
| `BROWSERSTACK_USERNAME`, `BROWSERSTACK_ACCESS_KEY` | `iphone-real-device.yml`: a real iPhone run at BrowserStack, by hand only (free minutes, MEH-4167) | unchecked |
| `K6_CLOUD_TOKEN`, `K6_CLOUD_PROJECT_ID`, `K6_CLOUD_STACK_ID` | `load-test.yml`: k6 load test against staging, by hand only, results in Grafana Cloud (MEH-3564) | unchecked |
| `VRT_BOT_APP_ID`, `VRT_BOT_PRIVATE_KEY` | `vrt-update.yml` (MEH-4249), `recurring-checks.yml` (MEH-4407), `product-shots.yml` (MEH-4467; push, and since MEH-4821 the PR), `release-check.yml` (MEH-4821: opens the back-merge PR) | by 2026-12-20 |
| ~~`ANTHROPIC_API_KEY`~~ | Deleted 2026-12-20; no workflow read it since PR #842. The site's key is the Railway one | 2026-12-20 |

GitHub Actions variables (Settings → Variables; not secret, set by hand). Held by the same guard (`vars.NAME`):

| Variable | Used for | Set |
|---|---|---|
| `CI_MODE` | `private` moves the jobs to the self-hosted runner (ci-and-merge.md «Two CI modes», MEH-3453) | unchecked |
| `BATCH_FULL_TESTS` | `off` keeps a merge-queue batch on the paths filter (`pr-checks.yml`, MEH-4467) | unchecked |
| `RAILWAY_SERVICE_NAME` | The Railway service `deploy.yml` and `staging-smoke.yml` wait for; `FoodMamkor` when unset | unchecked |

Backend runtime variables (Railway) are listed in `backend/app/config.py` and
`backend/.env.example`. This file does not repeat them.

## 5. External accounts

<!-- last-checked:start -->
| Service | Holds | Last checked |
|---|---|---|
| Cloudflare | DNS for mehamakor.co.il; edited here only (Vercel shows inert copies) | 2026-10-26 |
| Vercel | Frontend, staging protection (config `frontend/vercel.json`) | 2026-10-26 |
| Railway | Backend, Postgres, backup cron | 2026-10-26 |
| Resend | Transactional email | 2026-11-20 |
| Anthropic | `ANTHROPIC_API_KEY` (Railway), CI reviewer token | 2026-12-16 |
| Cloudflare R2 | Database backups | 2026-10-26 |
| Cloudinary | Images | 2026-10-26 |
| Google Cloud | Places API key (rating line) | 2026-10-26 |
| Meta (WhatsApp) | Webhook, WhatsApp sends | 2026-11-22 |
| Linear, Sentry, PostHog | Tasks, errors (`frontend/sentry.server.config.js` and its siblings), analytics. Sentry plan limits: `docs/audits/2026-11-sentry-crons.md` | 2026-10-26 |
| ~~UptimeRobot~~ | Nothing. `.github/workflows/uptime.yml` is a GitHub Actions probe with no account (MEH-2202) | 2026-10-26 |
| Cloudflare Worker `uptime-probe` | Uptime checks and the public status page; code in `infra/cloudflare/uptime-probe/`. Secret `GITHUB_TOKEN` (the token in §9), KV namespace `STATUS` | unchecked |
| Cloudflare Worker `image-cache` | Image copies and the map background; code in `infra/cloudflare/image-cache/`. R2 bucket `mehamakor-images`, bound as `IMAGES` | unchecked |
| Cloudflare Turnstile (MEH-4467) | The hidden robot check on public forms (`backend/app/services/human_check.py`, `frontend/lib/human-check.js`). Turning it off: remove the Railway variable first | unchecked |
| Google Apps Script | `outreach-queue.gs`, and the leads-sheet sync that calls `/internal/leads-sync` (`docs/SECRETS.md`, `infra/apps-script/README.md`) | unchecked |
| Google Apps Script `linear-backup.gs` | Copies every Linear card to Drive. Script properties `LINEAR_API_KEY` (its own copy, not the Actions secret) and `DRIVE_FOLDER_ID` (`infra/apps-script/README.md`) | unchecked |
| Google Postmaster Tools | Gmail delivery data (MEH-3842). Keep its TXT record in Cloudflare | 2026-12-22 |
| Dependabot | GitHub built-in (`.github/dependabot.yml`), dependency PRs. Commands are posted by a person, never by Claude (workflow rule 35) | unchecked |
| BrowserStack | Real iPhone runs (§4) | unchecked |
| Grafana Cloud (k6) | Load test results (§4) | unchecked |
| Cloudflare API connector | A Claude connector (`mcp.cloudflare.com`) for reading the Cloudflare account; direct R2 calls are refused | 2026-12-31 |
| Google AI Studio (Gemini API) | Key `mehamakor-claude`, a second opinion for threads: send no customer data. Not the site's own key (`docs/SYSTEM_MAP.md`) | 2026-12-30 |
| Better Stack | Seen as a Claude connector on 20/12 | unchecked |
| Crunchbase | Public profile (MEH-3008). If the site definition changes, update the text there too | 2026-12-23 |
| easy.co.il | Listing (MEH-3008). If the site definition changes, update the text there too | 2026-12-23 |
| B144 (Bezeq) | Business card (MEH-3008). If the site definition changes, update the text there too | 2026-12-23 |
| Google Business Profile | The Maps / Search business card | 2026-12-18 |
| YouTube channel | The channel and its links | 2026-12-18 |
| Instagram, Facebook Page, Threads | Handle `mehamakor` (was `meha_makor` until 18/12/2026) | 2026-12-27 |
| TikTok, Pinterest, X, LinkedIn | The profiles in `frontend/lib/brand-profiles.js` | 2026-12-18 |
| Wikidata item `Q142448483` | The item behind `sameAs`. Nothing is saved signed out: that records an IP address | 2026-12-27 |
| Metricool | Instagram / Facebook post scheduling (MEH-3324). Nothing posts automatically | unchecked |
| Claude cloud environments | Setup script (`scripts/hooks/thread-setup.sh`), allowed hosts, environment secrets | unchecked |
| claude.ai connectors | Linear, Google, Vercel, Railway, Cloudinary, Canva, Figma, Sentry, Notion and others | unchecked |
<!-- last-checked:end -->

### 5b. Meta: business portfolios and assets (MEH-3710)

In the Drive copy: the portfolios, the assets, who holds access and the traps.
The secret names are `META_PUBLISH_TOKEN`, `WHATSAPP_BUSINESS_ID` and
`WHATSAPP_PHONE_NUMBER_ID` (Railway). Before any automation toward Meta is
switched back on, it goes through MEH-3324 / MEH-3327, not a scheduled task.

### 5c. Anthropic: accounts and Console orgs

In the Drive copy. Health of the site's AI: `/api/health/ai`. No automatic
switch between keys (Sapir, 16/12).

### 5a. Wired in the code, and missing from this register until 17/11

Found by reconciling every service the code actually reaches against §5. None
is a secret; these are names and where they are read.

| Service | Read at | Variable / file (names only) |
|---|---|---|
| Google Sign-In | `frontend/lib/use-google-code-sign-in.js`, `frontend/lib/use-google-sign-in.js`, `backend/app/services/google_code_exchange.py`, `backend/app/services/oauth_verifiers.py` | `GOOGLE_CLIENT_ID` · `GOOGLE_CLIENT_SECRET` · `NEXT_PUBLIC_GOOGLE_CLIENT_ID` |
| Apple Sign-In | `frontend/lib/env.client.js`, same verifier module | `APPLE_CLIENT_ID` · `NEXT_PUBLIC_APPLE_CLIENT_ID` · `NEXT_PUBLIC_APPLE_REDIRECT_URI` |
| Microsoft Clarity | `frontend/app/[locale]/layout.js` | `NEXT_PUBLIC_CLARITY_PROJECT_ID` |
| Web Push (VAPID) | `backend/app/config.py:147-153`, `backend/app/services/push.py` | `VAPID_PRIVATE_KEY` · `VAPID_PUBLIC_KEY` · `VAPID_SUBJECT` |
| IndexNow (Bing) | `backend/app/services/indexnow.py` | key file `frontend/public/640fd9eef761fabe8424763a99f11067.txt` |
| Google Search Console | verification file | `frontend/public/google1657d3e5988f50c0.html` |
| OpenStreetMap tiles | `frontend/lib/basemap.js`, only when our own tiles do not load | no key. ODbL attribution applies, and the tile server may block the domain without notice (MEH-3077) |
| Edge → backend proxy, and the pages our own server renders | `backend/app/rate_limit.py`, `frontend/middleware.js`, `frontend/lib/site-server-headers.js` | `EDGE_PROXY_SECRET`: the same value on Railway and Vercel. Without it the site's pages share one visitor's request limit (MEH-4467) |
| Cloudflare Turnstile | `backend/app/services/human_check.py`, `frontend/lib/human-check.js` | `TURNSTILE_SECRET_KEY` · `NEXT_PUBLIC_TURNSTILE_SITE_KEY` |
| Backend → site page refresh (MEH-4637) | `backend/app/services/page_revalidate.py`, `frontend/app/revalidate.json/route.js` | `REVALIDATE_SECRET`: the same value on Railway and Vercel, one per environment (production set 22/12/2026). On staging the call also needs `VERCEL_AUTOMATION_BYPASS_SECRET`, or Vercel's login wall answers 401 first (MEH-4758). To rotate: a new value in both, then a deploy of both |

**‏`R2_*` and the other script variables are in the env registry (MEH-4234).**
`docs/env-registry.toml` lists every variable with its owner service, purpose,
secret flag and where it is set, and `tests/test_meh4234_env_registry.py` fails
on a variable read in `scripts/`, `backend/scripts/`, `.github/scripts/` or a
workflow without an entry. `scripts/check_env_drift.sh` still checks only the
`.env.example` files and still does not scan repo-root `scripts/`; making the
`.env.example` files come from the registry is MEH-4236.

## 6. Quarterly review (≈15 minutes, Claude in Chrome)

The prompt is in §6 of the Drive copy, because it compares that copy with the
live settings pages. Every row checked gets today's date in its «Last checked»
cell here; a row nobody could check keeps `unchecked`. Then Claude Code updates
this file (a docs-only PR), including `Last reviewed:`.

## 7. Open items

In the Drive copy.

## 8. Repo visibility: Sapir switches it by hand

Nothing in the code changes it. What a private window looks like from a session:
every Actions job fails in about 2 seconds with `runner_id: 0`, no steps, and "an
Actions budget is preventing further use". This is not a fault to debug: check
`GET /repos/levismadar80-ship-it/FoodMamkor` → `"visibility"`, and if it says
private, tell Sapir CI is waiting on it and stop. Rulesets also stop applying
while private on Free ([DEPLOYMENT.md](./DEPLOYMENT.md), search "Visibility").

## 9. Expiry dates (read by the weekly maintenance job)

Everything that stops working on a date unless someone acts. The job
`weekly` of `recurring-checks.yml` (Mondays) runs
`scripts/checks/expiry-register-check.sh`, which reads the table between the two markers and warns **60 days ahead**, and also
warns about every row whose date is still `unknown`. A date is `YYYY-MM-DD`.
When an item is renewed, change its date here in a docs-only PR.

<!-- expiry-register:start -->
| Item | Expires | Who renews | How |
|---|---|---|---|
| Domain `mehamakor.co.il` | 2027-05-05 | Sapir | Production: if it lapses the site goes down. Check the auto-renew and its payment before the date |
| Domain `mehamakor.com` | 2027-05-05 | Sapir | Redirects to `mehamakor.co.il`. Renew by hand |
| Domain `mehamakor.online` | 2027-04-08 | Sapir | Renew once, then let it lapse about April 2028 (MEH-3490). Redirects to `mehamakor.co.il` |
| Classic token `git-bash` (§3) | 2027-05-02 | Sapir | GitHub → Settings → Developer settings → Tokens → Regenerate |
| `CLAUDE_CODE_OAUTH_TOKEN` (§4) | 2027-12-22 | Sapir | `claude setup-token`, then replace the Actions secret |
| `frontend/public/.well-known/security.txt` `Expires` (MEH-3303) | 2027-10-31 | Claude | Set a new `Expires` less than a year ahead (RFC 9116); the test in `SecurityTxt.test.js` fails once it lapses |
| עוסק פטור yearly ceiling (admin billing screen, pricing calculator; MEH-3739) | 2028-01-01 | Claude | Each January, once the Tax Authority's VAT amounts table shows the new year, add the year's row in `backend/app/pricing.py` (`EXEMPT_DEALER_CEILINGS_AGOROT`) and update the amount and year in `frontend/lib/pricing-calculator.js` (`EXEMPT_DEALER_CEILING_*`) together (`PricingCeilingSync.test.js` fails when they differ), then move this date a year on. Until then the copy names the year it is for |
| VAT rate 18% in the pricing calculator (`frontend/lib/pricing-calculator.js`, `VAT_RATE`; MEH-4407) | 2028-01-01 | Claude | Checked 01/01/2027: the Tax Authority's rate page (gov.il/he/pages/vat-history) lists no change after 18% on 1/1/2025. A VAT change has usually started on 1 January. Check the rate on the Tax Authority's site, change `VAT_RATE` if it moved, and move this date a year on |
| `WHATSAPP_ACCESS_TOKEN` (Railway, production + staging; MEH-4132) | unknown — a System User token does not expire; a user token lasts 60 days. Staging's expired on 01/12/2026 | Sapir (Meta Business Settings → System users) | Generate a new token, replace it in Railway. `/api/health/whatsapp` (uptime, every 30 min) answers `token_invalid` the hour it dies |
| `RESEND_API_KEY` (Railway; MEH-4132) | none (does not expire; can be revoked) | Sapir (resend.com → API Keys) | Create a key, replace it in Railway. `/api/health/email` answers `token_invalid` if it is revoked |
| Fine-grained token `uptime-probe` (GitHub, for the Worker) | 2027-12-15 | Sapir | Regenerate, then replace the Worker's secret `GITHUB_TOKEN` (`infra/cloudflare/uptime-probe/README.md`) |
| Meta business assets, re-check (MEH-3710) | 2027-03-16 | Claude (Chrome keeper) | Quarterly, with the §6 review: compare the Drive copy with the screen, then move this date three months on |
| `SENTRY_RELEASE_READ_TOKEN` (§4) | none (Sentry shows «Expires: Never», 23/12/2026; it can be revoked) | Sapir | Only if it leaks: create a new token, replace the Actions secret, revoke the old one. A dead token opens an issue within the hour |
| `META_PUBLISH_TOKEN` (Railway production; system-user token, 16/12/2026) | none (a system-user token does not expire; it can be revoked) | Sapir | Regenerate and replace it in Railway only if it leaks. Never put the value in the repo |
| Anthropic plan credit, the site | 2026-12-29 | Sapir (claude.ai → Billing) | The site's AI fails open without it. Check the balance in the Console |
| Anthropic plan credit, second account | 2027-01-16 | Sapir | See the Drive copy |
| WhatsApp API version `v21.0` (`backend/app/config.py` `whatsapp_api_version`, and `WHATSAPP_API_VERSION` in Railway, which wins over it; production called `v21.0` on 30/12/2026 by its own log) | 2027-01-21 (from vendor calendars, 30/12/2026; Meta's own page was not reachable) | Claude | Move both to the version `services/social_publisher.py` uses, staging first, and the webhook version in the Meta App Dashboard, which is set apart; send one message of each kind on staging, then put the new version and its end date here. After the date Meta answers with the next version by itself |
| Graph API version `v26.0` of the social posts (`services/social_publisher.py` `GRAPH`) | unknown: Meta had not set an end date for it (30/12/2026) | Claude | Read Meta's version table each quarter and write the date here once it exists |
| Gemini model `gemini-2.5-flash-lite` (`services/ai_visibility_runner.py`, the AI-visibility test an admin starts) | no date announced (Google's deprecations page, read 01/01/2027) | Claude | The one Flash model whose free tier still has Google Search (500 a day). Open only to keys that used Gemini 2.5 before. When Google sets a date: no newer model has free Google Search, so the Gemini half needs another free way or stays off (the check stays free) |
| Gemini model `gemini-embedding-001` (`services/semantic_search.py`, search by meaning) | 2028-05-14 (the earliest date, from vendor calendars, 30/12/2026) | Claude | Move `MODEL` to `gemini-embedding-2` and rebuild every stored embedding; the two do not mix |
| Claude model `claude-haiku-5-5` (`AI_FAST_MODEL` in `config.py`) | 2027-10-07 (the earliest date, platform.claude.com model deprecations, 30/12/2026) | Claude | Anthropic gives at least 60 days' notice; move to the replacement it names. A retired model answers 404 and the AI features fail open |
| Claude model `claude-opus-5-5` (`AI_MENU_MODEL` in `config.py`; the CI visual reviewer) | 2027-09-22 (the earliest date, same page) | Claude | Same |
| Claude model `claude-opus-4-6` (`anthropic_model` in `config.py`; no code calls it) | 2027-02-05 (the earliest date, same page) | Claude | Delete the unused setting |
| GitHub REST API version `2022-11-28` (`infra/cloudflare/uptime-probe/worker.js`, `scripts/ci/staging_health.py`) | 2028-03-10 (docs.github.com, API versions, 30/12/2026) | Claude | Change the header to a newer version |
| Node 22 (`frontend/Dockerfile`, workflows) | 2027-04-30 (the Node.js release schedule) | Claude | Move to the next long-term version in the Dockerfile, every workflow and Vercel's project setting together. Vercel had set no end date for 22 (its docs, 30/12/2026) |
| Outside services with no end date known: Google Places `v1`, Google and Apple sign-in scripts, Cloudinary `v1_1`, Turnstile `v0`, data.gov.il `api/3` | 2027-05-30 (our own re-check, warned about from the end of March; no end date was found on 30/12/2026, by search) | Claude | Read each vendor's deprecations page again; give a service that has a date a row of its own, then move this date a year on |
| Python 3.11 (some workflows) | 2027-10-31 (PEP 664: October 2027) | Claude | Move those workflows to the version the backend runs |
| Python 3.12 (`Dockerfile`, workflows) | 2028-10-31 (PEP 693: October 2028) | Claude | Move the Dockerfile and workflows together |
<!-- expiry-register:end -->

## 10. How this file stays current (20/12/2026, Sapir: «שנהיה בבקרה על זה»)

Three layers, all free. Same idea as GitLab's single `tech_stack.yml` and a
quarterly access review: one list, a machine check where the code can see the
thing, a person where it cannot.

| Layer | What it catches | Where |
|---|---|---|
| **PR guard** (blocking) | A workflow that reads a GitHub secret or variable, a new Worker under `infra/cloudflare/` or a secret or binding it reads, a new `infra/apps-script/*.gs` or a Script property it reads, or a vendor config file (Mergify, Dependabot, Vercel, Sentry …) with no entry in a table row here; and a §4 secret row that no workflow reads any more | `scripts/checks/access-register-guard.sh` (Repo guards). It prints the file and line and the name to add |
| **Weekly issue** (warning) | A row in §2 or §5 whose «Last checked» is `unchecked` or older than 120 days | `scripts/checks/access-staleness.sh`: on the Monday run of `recurring-checks.yml` it prints WARNING, and the job files it in the issue «בדיקה שבועית: אזהרות בריפו». On a PR it only prints counts |
| **Quarterly review** (person + Claude in Chrome) | What leaves no trace in the repo: an app installed by hand, a connector, a collaborator, a token | §6 |

**When you add something** (a session or Sapir by hand): add its row the same
day, in the section it belongs to, with the date in «Last checked». Names only,
never a value. Details (which login, IDs, scopes, plan, balance) go in the Drive
copy, never here. A secret's value lives in the platform that uses it, nowhere
else (OWASP Secrets Management Cheat Sheet).
