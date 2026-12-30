# Access register — who and what can act on Mehamakor

> **Last reviewed: 2026-10-26** (after the Railway incident of 21–22/10).
> Next review: **2027-01-26** (quarterly; procedure in §6).
> **Filled from the repo: 2026-12-20** (secrets, apps and services added since
> October; §10). The rows marked `unchecked` wait for the live review of §6.

**The rule:** every grant gets a row here **in the same session it is granted**:
a GitHub App, a collaborator, a token, a third-party account. That includes grants
Sapir makes herself. In a security review, anything that appears in a log or
settings page but has no row here is a finding until someone explains it.

Why this file exists: on 26/10 the security-log review found `mehamakor-cc`
and `mehamakor-bot` with write access. Neither was mentioned anywhere in the
repo or in Linear. Both were Sapir's, but nothing on record said so, and the
review could not tell an owner's grant from an intruder's.

Secret **values** never go here. Names, scopes and owners only.

---

## 1. GitHub: accounts with access to `levismadar80-ship-it/FoodMamkor`

| Account | Role | Owner | Purpose | Added |
|---|---|---|---|---|
| `levismadar80-ship-it` | Owner | Sapir | Repo owner. Merges, settings, secrets | — |
| `sapirschnapp` | Collaborator | Sapir | The account Claude Code sessions open and merge PRs as. Author ≠ owner is a condition the review gate relies on (`docs/CHANGELOG.md`, search `sapirschnapp`) | — |
| `mehamakor-bot` | Collaborator (write) | Sapir (confirmed 26/10) | **Not recorded.** Empty profile, no activity in 10/2026 | Unknown: the security log doesn't record collaborator adds |

## 2. GitHub Apps installed on the account

<!-- last-checked:start -->
| App | Owner | Repos | Permissions | Purpose | Last checked |
|---|---|---|---|---|---|
| Claude | Anthropic | All repositories (installation 130800958) | — | Claude Code cloud sessions + `claude-review.yml` | 2026-12-20 |
| Claude Design Import | Anthropic | — | — | Design import. **Not in the installed list on 20/12**: removed, or never on this account | 2026-12-20 |
| Linear, Linear Code | Linear | All repositories (123966444, 129644364) | — | Issue ↔ PR linking, auto-close | 2026-12-20 |
| Railway App | Railway | All repositories (122444075) | — | Auto-deploy on push | 2026-12-20 |
| Vercel | Vercel | All repositories (122439498) | — | Frontend deploys | 2026-12-20 |
| **`mehamakor-cc`** | Sapir (`levismadar80-ship-it`), created 2026-09-02 | **All repositories, current and future** | Contents RW · Pull requests RW · **Workflows RW** · Metadata R. No webhook | **Deleted 2026-12-03** on Sapir's word (purpose never recorded; held Workflows RW on all repos). Not in the installed list on 20/12 | 2026-12-20 |
| **`mehamakor-sync`** | Sapir (`levismadar80-ship-it`), created 2026-12-20 by the Chrome thread | **FoodMamkor only** (installation 195147619; first saved as "All repositories" by a misclick and switched back before any key existed) | Contents RW · Metadata R. No webhook. App ID 6309312 | Pushes the staging merge into queued PRs whose only conflicts are generated files (`sync-generated-conflicts.yml`, MEH-4440). Secrets `MEH_SYNC_APP_ID` and `MEH_SYNC_APP_PRIVATE_KEY` (both set 20/12) | 2026-12-20 |
| `mehamakor-vrt-bot` (App ID 6049358) | Sapir (owned by the account), created 2026-12-03 | Selected repositories, FoodMamkor only (installation 188802354) | Contents RW · Pull requests RW · Metadata R. No webhook, no Workflows | `vrt-update.yml` push token, so the gates run on a baseline regen (MEH-4249, PR #5806); `recurring-checks.yml` job `site_pictures`, to open the weekly pictures PR with CI (MEH-4407). Secrets `VRT_BOT_APP_ID`, `VRT_BOT_PRIVATE_KEY`. The only other GitHub App on the account on 20/12, so `mehamakor-sync` is not a duplicate | unchecked |
| Mergify | Mergify | Selected repositories (installation 190496710) | unchecked | The staging merge queue since 13/12/2026 (`.mergify.yml`, MEH-4440) | 2026-12-20 |
| ChatGPT Codex Connector | OpenAI | All repositories (installation 192523650) | Read and write on actions, code, issues, pull requests, **workflows** | Sapir uses it from ChatGPT and keeps it as is (20/12). Not recorded until 20/12. It can edit `.github/workflows/**` | 2026-12-20 |
| ~~Cursor~~ | Anysphere | **Uninstalled by Sapir 2026-12-20** (was all repositories, installation 192063497) | unchecked | Sapir's editor. Not recorded until 20/12 | 2026-12-20 |
<!-- last-checked:end -->

## 3. OAuth apps and personal tokens (account `levismadar80-ship-it`)

| Item | Scope | Purpose | Expires |
|---|---|---|---|
| Classic token `git-bash` | (see settings) | git over HTTPS from Sapir's Windows machine | 2027-05-02 |
| ~~Classic token `git-bash-cleanup`~~ | — | Deleted 2026-10-26 (expired June) | — |
| GitHub iOS | includes `admin:org` | Mobile app, authorized 2026-10-23 | — |
| Copilot Chat, Copilot SWE Agent | GitHub-managed | Authorized 2026-10-21 | — |

No fine-grained tokens, no SSH/GPG keys, no deploy keys, no repo webhooks (26/10).

## 4. GitHub Actions secrets (names only)

Derived, not typed: `grep -rhoE "secrets\.[A-Z_0-9]+" .github/workflows | sort -u`, held by `scripts/checks/access-register-guard.sh`. Compared with the repo's Settings page on 2026-12-20: 23 secrets, no environment secrets; 22 after `ANTHROPIC_API_KEY` was deleted the same day.

| Secret | Used for | Rotated |
|---|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | CI adversarial reviewer (`claude-review.yml`, off until MEH-569), and `Visual review` when `ANTHROPIC_API_KEY_CI` gave no answer (its cap is used up) or is not set. Runs on Smadar's Claude account (Sapir, 2026-12-22) and uses that account's quota | 2026-12-22 |
| `ANTHROPIC_API_KEY_CI` | The visual reviewer in `pr-screenshots.yml` (`scripts/ci/visual_review_api.py`), one Claude API request per run. A key of the Console workspace `ci-visual-review` in the levismadar80 org (§5c), with its own monthly cap so it cannot use up the site's credit. Created by Sapir | 2026-12-22 |
| `RAILWAY_PRODUCTION_TOKEN`, `RAILWAY_STAGING_TOKEN` | `deploy.yml` redeploys | 2026-10-24 |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | E2E against protected staging; `deploy.yml` "Probe staging" API contract probe (MEH-2404). Also the staging API on Railway, for the page refresh (set 2026-12-26, MEH-4758): rotate both together | — |
| `DEMO_ADMIN_PASSWORD`, `DEMO_OWNER_PASSWORD`, `DEMO_CONSUMER_PASSWORD` | E2E logins (staging) | — |
| `SMOKE_ADMIN_EMAIL`, `SMOKE_ADMIN_PASSWORD` | `staging-smoke.yml` | — |
| `SMOKESHOW_AUTH_KEY` | Backend coverage upload (`pr-checks.yml`) | — |
| `LINEAR_API_KEY` | Weekly PR ↔ Linear sweep (`pr-reconcile.yml`); a Linear card for each flaky E2E test on staging (`e2e.yml`, MEH-4374) | — |
| `STAGING_DATABASE_URL_READONLY` | `backup-restore-verify.yml` — restore drill against staging, read-only (5 uses in that one workflow); `migration-timing.yml` — a PR's migrations on a copy of staging, read-only (3 uses) | — |
| `MEH_SYNC_APP_ID`, `MEH_SYNC_APP_PRIVATE_KEY` | GitHub App `mehamakor-sync` (§2): `sync-generated-conflicts.yml`. Without both the workflow exits with a notice | both set 2026-12-20 |
| `VERCEL_TOKEN` | `post-deploy-checks.yml`: rolls production back when the post-deploy render check fails twice (`scripts/checks/vercel_rollback.mjs`) | unchecked |
| `SENTRY_RELEASE_READ_TOKEN` | `release-check.yml`: reads request counts per release from Sentry (`scripts/release/release_check.py`, MEH-4448). Token of the Sentry service account `github-release-check`: project `mehamakor-backend` only, Organization: Read, nothing else. Sapir approved it on 23/12/2026 | created 23/12/2026, no expiry date (§9) |
| `BROWSERSTACK_USERNAME`, `BROWSERSTACK_ACCESS_KEY` | `iphone-real-device.yml`: a real iPhone run at BrowserStack, by hand only (free minutes, MEH-4167) | unchecked |
| `K6_CLOUD_TOKEN`, `K6_CLOUD_PROJECT_ID`, `K6_CLOUD_STACK_ID` | `load-test.yml`: k6 load test against staging, by hand only, results in Grafana Cloud (MEH-3564) | unchecked |
| `VRT_BOT_APP_ID`, `VRT_BOT_PRIVATE_KEY` | GitHub App `mehamakor-vrt-bot` (§2): `vrt-update.yml` once PR #5806 (MEH-4249) merges, and `recurring-checks.yml` job `site_pictures` (MEH-4407); until then no workflow on staging reads them | set by 2026-12-20 |
| ~~`ANTHROPIC_API_KEY`~~ | Leftover: `claude-review.yml` stopped reading it in PR #842 (switch to `CLAUDE_CODE_OAUTH_TOKEN`) and no workflow has read it since. Deleted 2026-12-20 on Sapir's word. The site's key is the Railway one (§5c) | 2026-12-20 |

Backend runtime variables (Railway) are listed in `backend/app/config.py` and
`backend/.env.example`. This file does not repeat them.

## 5. External accounts: where each thing lives

<!-- last-checked:start -->
| Service | Account / location | Holds | Trap | Last checked |
|---|---|---|---|---|
| **Cloudflare** | Nameservers `ernest`/`gina.ns.cloudflare.com` | **DNS for mehamakor.co.il** (incl. DMARC `p=reject` since 15/12/2026, rua `dmarc@mehamakor.co.il` + Cloudflare DMARC Management) | Vercel also shows copies of the email records. They are **inert**; edit DNS in Cloudflare only | 2026-10-26 |
| Vercel | team `levismadar80-ship-its-projects` | Frontend, staging protection (config `frontend/vercel.json`) | — | 2026-10-26 |
| Railway | project `believable-tenderness` (staging + production) | Backend, Postgres, backup cron | Audit log only goes back to ~24/10 2026 | 2026-10-26 |
| **Resend: two accounts** | `sapir000s` = **mehamakor.co.il verified, production key**; a second account (`levismadar80`) held only `mehamakor.online` and is empty since 20/11/2026 (MEH-3490) | Transactional email | A key made in the wrong account sends nothing from `.co.il`. That is what broke production email on 24/10 | 2026-11-20 |
| Anthropic | three Claude accounts, three separate Console orgs: **§5c** | `ANTHROPIC_API_KEY` (Railway), CI reviewer token, plan API credits | Credits cannot be moved or pooled between orgs. Which org and key: §5c | 2026-12-16 |
| Cloudflare R2 | token scoped to Object R/W on `mehamakor-backups` only | DB backups | — | 2026-10-26 |
| Cloudinary | `Root` key disabled; app key rotated 24/10 | Images | — | 2026-10-26 |
| Google Cloud | project "My First Project" | Places API key (rating line) | Needs 2-step verification on the Google account before the console opens | 2026-10-26 |
| Meta (WhatsApp) | developers.facebook.com app | Webhook | Verify token is checked only on re-verification. Copy it from Railway if the webhook is ever edited · **Who owns which Meta asset: §5b** | 2026-11-22 |
| Linear, Sentry, PostHog | Sapir | Tasks, errors (`frontend/sentry.server.config.js` and its siblings), analytics | Sentry: the Developer ($0) plan allows **one** cron monitor and **one** uptime monitor, and both are full — see `docs/audits/2026-11-sentry-crons.md` | 2026-10-26 |
| ~~UptimeRobot~~ | — | **Nothing.** No code or workflow uses it | `.github/workflows/uptime.yml:5` says so in as many words: *«No account»*. It is a GitHub Actions probe that opens an issue on failure (MEH-2202). If an UptimeRobot account exists, nothing here depends on it | 2026-10-26 |
| Cloudflare Workers | Sapir's Cloudflare account | `uptime-probe` (uptime checks that open GitHub issues; the public status page `status.mehamakor.co.il`, KV namespace `uptime-status`), `image-cache` (serves R2 image copies and the map background on `img.mehamakor.co.il`); code and deploy steps in `infra/cloudflare/` | A Worker's secrets live only in the Cloudflare dashboard; the `uptime-probe` token is in §9 | unchecked |
| Cloudflare Turnstile (MEH-4467, 23/12/2026) | Sapir's Cloudflare account | the hidden robot check on public forms (`backend/app/services/human_check.py`, `frontend/lib/human-check.js`) | `TURNSTILE_SECRET_KEY` (Railway) and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (Vercel, public). No expiry. Turning it off: remove the Railway one first | unchecked |
| Google Apps Script | Sapir's Google account | `linear-backup.gs` (Linear cards to Drive), `outreach-queue.gs` (daily outreach queue, in the leads sheet's script project), and the leads-sheet sync that calls `/internal/leads-sync` (`LEADS_SYNC_TOKEN`, `docs/SECRETS.md`) | Values sit in each project's Script properties, never in the repo (`infra/apps-script/README.md`) | unchecked |
| Google Postmaster Tools | levismadar80 Google account | Gmail spam-complaint and delivery data for `mehamakor.co.il` (verified 22/12/2026, MEH-3842) | Verified by a `google-site-verification` TXT at the domain root in Cloudflare; keep the record. Low volume can leave the graphs empty | 2026-12-22 |
| Dependabot | GitHub built-in (`.github/dependabot.yml`) | Dependency update PRs | Commands are posted by a person, never by Claude (workflow rule 35) | unchecked |
| BrowserStack | unchecked | Real iPhone runs (§4) | Free plan: 100 minutes at sign-up | unchecked |
| Grafana Cloud (k6) | unchecked | Load test results (§4) | — | unchecked |
| Better Stack | unchecked | Seen as a Claude connector on 20/12; what it monitors is unchecked | — | unchecked |
| Crunchbase | levismadar80 Google account | The public profile `crunchbase.com/organization/mehamakor` (free, made 23/12/2026, MEH-3008) | Sign-in is by Google, no password of its own. If the site definition changes, update the text there too | 2026-12-23 |
| easy.co.il | Sapir, sign-in by a code to Sapir's phone | An unpublished listing, id `10170885` (free, started 23/12/2026, MEH-3008) | Not live until easy verifies the business WhatsApp line. The listing shows that line, never the sign-in number. If the site definition changes, update the text there too | 2026-12-23 |
| B144 (Bezeq) | Sapir, sign-in by a code to Sapir's phone | The business card at `b144.co.il/b144_sip/401D0D1A4370655D4013051747/` (free, MEH-3008), edited at `app.b144.co.il` | Name, main phone and address are locked; only B144 changes them (`admin144@bezeq.co.il`). The sign-in number must never show on the card. If the site definition changes, update the text there too | 2026-12-23 |
| Google Business Profile «מהמקור» | **Smadar Levi** Google account (`business.google.com/u/2/`), not levismadar80 | The Maps / Search business card: address אינשטיין 3 תל אביב, website `mehamakor.co.il`, Instagram link `instagram.com/mehamakor` (both set 18/12/2026) | Status «Verification required»: not public until Google verifies it. Edits wait until then | 2026-12-18 |
| YouTube channel «מהמקור \| אוכל מקומי» (`@Mehamakor`) | levismadar80 Google account (not Sapir's personal channel) | The channel, its 5 links (Instagram link set to `mehamakor` 18/12/2026) | Edited in YouTube Studio › Customization › Profile › Links | 2026-12-18 |
| Instagram, Facebook Page, Threads | Meta: **§5b** | Handle `mehamakor` since 18/12/2026 (was `meha_makor`). The Facebook Page's About › contact links to `instagram.com/mehamakor` (read 27/12/2026) | The old handle frees about 14 days after the change; a placeholder account keeps it from a stranger | 2026-12-27 |
| TikTok `@mehamakor`, Pinterest `mehamakor`, X `@mehamakor`, LinkedIn `company/mehamakor` | Sapir | The profiles in `frontend/lib/brand-profiles.js`. TikTok and Pinterest bios carry no Instagram link | LinkedIn has no footer icon (Sapir 10/12/2026) | 2026-12-18 |
| Wikidata item `Q142448483` | Wikidata account **Levismadar** (Sapir signs in; Claude never types the password) | The item behind `sameAs`; P2003 (Instagram username) `mehamakor` since 27/12/2026 | An edit made while signed out is recorded under an IP address, so nothing is saved signed out | 2026-12-27 |
| Metricool | Sapir | Instagram / Facebook post scheduling (MEH-3324) | Nothing posts automatically; see §5b | unchecked |
| Claude cloud environments | Sapir's Claude accounts | Setup script (`scripts/hooks/thread-setup.sh`), allowed hosts, environment secrets for threads | A secret set there is not in any repo file; list the names in the next review | unchecked |
| claude.ai connectors | Sapir's Claude accounts | Linear, Google Drive / Gmail / Calendar, Vercel, Railway, Cloudinary, Canva, Figma, Sentry, Notion and others | Each account has its own set; an expired sign-in shows in the app, not here | unchecked |
<!-- last-checked:end -->

### 5b. Meta: business portfolios and assets (MEH-3710; remapped 16/12/2026)

One row per asset: what it is, which portfolio owns it, who holds access,
where its secret lives (a name, never a value), when it expires, and when
someone last looked. This is the shape asset inventories use in big companies
(owner · location · access · secret location · rotation · last verified;
NIST SP 800-53 CM-8). Fill a row only from the owner's login in Meta Business
settings, never from the API.

**Verified 16/12/2026**, read on screen in Sapir's Chrome (Business settings).
The 22/11 version of this section said Sapir was not a member of
`1814713552900594` on her own login. That is no longer true: she is a member
with full access. All three portfolios are under her Facebook account.
Meta restricted `1814713552900594` on 22/11 (ads and audiences only; Instagram
and WhatsApp kept working). No portfolio marks a single «owner»: people with
full access are Sapir and one more person on `meha_makor` and `מהמקור`;
Sapir alone on the empty one.

**Portfolios (3)**

| Portfolio | ID | Owns | Notes |
|---|---|---|---|
| **«meha_makor»** | `1814713552900594` | Facebook Page, Instagram account | **Restricted: ads + audiences** (Meta mail 22/11). Content publishing works |
| **«מהמקור»** | `1422363846599298` | The 4 apps, system user «Mehamakor API», WhatsApp account (WABA) | Partner on the Page; since 16/12 also partner on the Instagram account (content only) |
| «מהמקור \| אוכל מקומי» | `2686992615091560` | Nothing (0 assets) | Sapir alone. Candidate for deletion; nothing depends on it |

**Assets**

| Asset | ID | Owned by | Access | Secret (name only) |
|---|---|---|---|---|
| Facebook Page «מהמקור» | `1088677131001002` | `meha_makor` | 1 partner (`מהמקור`); system user: partial (content, messages, community activity, data, ads, creator content and management) | none |
| Instagram `mehamakor` (`meha_makor` until 18/12/2026) | IG user `17841427777150370`, asset `1300734263133377` | `meha_makor` | Partner `מהמקור`, **content only**, since 16/12; system user: partial (content) | none |
| App «Mehamakor Publishing» | `1157611323396208` | `מהמקור` | System user: full. The publish token is made from this app | none |
| App «Mehamakor» | `1486385133267161` | `מהמקור` | System user: full | WhatsApp webhook verify token: Railway |
| App «Mehamakor Staging» | `1494220749556011` | `מהמקור` | none seen | none |
| App named after a person | `1519847949874203` | `מהמקור` | none seen | none. Purpose unknown; check before deleting |
| System user «Mehamakor API» | `61589193733530` | `מהמקור` | Page, Instagram, the two apps above, WhatsApp accounts | `META_PUBLISH_TOKEN` |
| WhatsApp Business account (WABA) | `2030655854463347` | `מהמקור` | Sends from `backend/app/services/whatsapp.py` | `WHATSAPP_BUSINESS_ID`, `WHATSAPP_PHONE_NUMBER_ID`: Railway |

**`META_PUBLISH_TOKEN`**: set in Railway **production** by Sapir on 16/12 (the
service was reported as `FoodMamkor`; an earlier note said `api`, so check the
service before relying on either). A system-user token from the app «Mehamakor
Publishing», **no expiry**, 13 scopes. Meta locks the scopes of earlier tokens,
so they cannot be narrowed: rotate only if it leaks or the system user changes.
Sapir generates and pastes it herself (Business settings › System users ›
«Mehamakor API» › generate token). Claude never sees or types it, and it never
goes in the repo.

**Traps**

- The app offers no `pages_*` permission (`pages_manage_posts`,
  `pages_read_engagement`, `pages_show_list`) in the token dialog until a use
  case that adds them is enabled on the app in developers.facebook.com.
- «Add Instagram profile» started from an automated click hangs (the popup is
  blocked). Sapir clicks it herself.
- Undo of the 16/12 share: meha_makor › Instagram profiles › Partners › remove
  `מהמקור`.
- Not done, on purpose: moving everything into one portfolio (the clean
  long-term shape). Moving the Page and Instagram needs the Instagram login and
  is the riskiest path.
- Still unknown: what the fourth app and «Mehamakor Staging» are used for.

**What reached Meta automatically** (scheduled tasks in the Claude project, not repo code):

| What | How | State |
|---|---|---|
| «בית עסק חדש ← פוסט» (IG + FB Page) | Graph API, system-user token | Off since 19/11 |
| Two scheduled reels (24/11, 1/12) | Graph API | Off since 19/11 |
| Weekly social review, week-1 prep | read / drafts | Off since 19/11 |
| Comment scout | Chrome, read-only; posting only on approval | Off |
| Repeated reel upload + delete on 20/11 (by hand, on request) | Graph API; Meta refused the delete twice | Done |
| WhatsApp sends from the site | WhatsApp Cloud API, `backend/app/services/whatsapp.py` | **Live**, not part of the restriction |

Before any automation toward Meta is switched back on, it goes through
MEH-3324 / MEH-3327, not a scheduled task.

### 5c. Anthropic: three accounts, three Console orgs (16/12/2026)

Read-only from platform.claude.com on 16/12/2026. Key **names** only, never values.
Plan API credits (Max $100, Ultra $200) work only for the API, Agent SDK and Batch
of the **one** org the plan is linked to; they expire at the end of each billing
cycle, cannot be transferred, and are not covered by Claude Code or project threads
([credit docs](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers),
[credit terms](https://www.anthropic.com/legal/credit-terms)). With auto-reload off,
an empty credit stops requests; it never bills.

| Claude account | Console org | Credit on 16/12 | Card | Used for |
|---|---|---|---|---|
| levismadar80 | Smadar's Individual Org | $87.17 of $100, expires 2026-12-29 | Amex on file, auto-reload off | **The site** (decided by Sapir 16/12): key `mehamakor-site-2`, set as `ANTHROPIC_API_KEY` in Railway production by Sapir on 16/12 (deploy defc1d2c, `/api/health` 200). The unused first key `mehamakor-site` was deleted by Sapir on 16/12. Older key `SMADAR` (user key, expires 2027-01-11). About $13 a month. Planned 22/12, waits for Sapir: workspace `ci-visual-review` with a monthly cap, for `ANTHROPIC_API_KEY_CI` (the CI visual reviewer), so CI cannot spend the site's credit |
| topaz000s | Mehamakor | $100, expires 2027-01-16 | none | Key `topaz-api-key`: $200.90 in December, **what runs on it is not yet identified**. Not the site |
| sint12345 | not read yet | unknown | unknown | unknown |

Linking a plan's credit to an org: claude.ai → Settings → Billing → API credits
(Sapir by hand; Chrome is refused there). Health of the site's AI: `/api/health/ai`.
No automatic switch between keys (Sapir's decision 16/12, decision card in the
credits thread); plan doc: https://claude.ai/artifact/HA3a6sZL7t43Raz8jtwy5X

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

Paste into Claude in Chrome on Sapir's browser:

> Read-only; change nothing; never display secret values. For each section of
> `docs/ACCESS.md` in github.com/levismadar80-ship-it/FoodMamkor, compare it with
> the live settings page: GitHub collaborators, installed GitHub Apps (and their
> repo scope), authorized OAuth apps, personal tokens, SSH keys, deploy keys,
> webhooks, Actions secret names; the GitHub security log and the Railway audit
> log for the last 3 months. Report every item that is live but missing from
> the file, every row that is no longer live, and any sign-in or action from an
> IP or device that is not Sapir's usual one.
>
> Also read, the same way: the Cloudflare Workers list, the Mergify dashboard,
> BrowserStack and Grafana Cloud accounts, each Claude account's connectors and
> cloud environments (secret names only), and the Apps Script projects. Report
> each as live / missing from the file / in the file but gone.

Every row checked gets today's date in its «Last checked» cell; a row nobody
could check keeps `unchecked`.

Then Claude Code updates this file (a docs-only PR), including `Last reviewed:`.

## 7. Open items (26/10)

- [ ] `mehamakor-bot`: record its purpose, or remove it as a collaborator if unused.
- [ ] GitHub iOS holds `admin:org`. Fine if intentional; revoke if the app isn't used.
- [x] `mehamakor-cc`: deleted 2026-12-03 (Sapir; confirmed again 20/12). Replaced, for the one job a
  bot needs, by `mehamakor-vrt-bot` (FoodMamkor only, no Workflows permission).
- [x] (20/12) ChatGPT Codex Connector: Sapir's, kept on all repositories. Cursor: uninstalled by Sapir 2026-12-20.
- [x] (20/12) `ANTHROPIC_API_KEY` repo secret: unused since PR #842, deleted on Sapir's word 2026-12-20 (22 secrets remain). `VRT_BOT_*` stay for PR #5806.

## 8. Repo visibility: Sapir switches it by hand

**The cause, in her words (26/10).** Sapir flips the repo between public and
private herself, on purpose, to control what the Actions runs cost. Nothing else
does it: `git grep -iE "visibility|private"` over `.github/`, `scripts/` and
`.claude/` finds only a comment in `claude-review.yml`. Collaborators
(`sapirschnapp`, `mehamakor-bot`) cannot change visibility on a personal-account
repo, and `mehamakor-cc` has no Administration permission (§2).

**What a private window looks like from a session.** Every Actions job fails in
about 2 seconds with `runner_id: 0`, no steps, and "an Actions budget is
preventing further use". Measured windows: 31/08, 25/10 (until 16:23Z), 26/10
15:44Z–21:05Z. Rulesets also stop applying while private on Free
([DEPLOYMENT.md](./DEPLOYMENT.md), search "Visibility"). This is not a fault to
debug: check `GET /repos/levismadar80-ship-it/FoodMamkor` → `"visibility"`, and if
it says private, tell Sapir CI is waiting on it and stop.

**Where to confirm a flip.** The account security log, filtered to visibility
changes: <https://github.com/settings/security-log?q=action%3Arepo.access>.
Claude Code cannot read it (account-level), and the repo events API records only
the private → public direction.

## 9. Expiry dates (read by the weekly maintenance job)

Everything that stops working on a date unless someone acts. The job
`weekly` of `recurring-checks.yml` (Mondays) runs
`scripts/checks/expiry-register-check.sh`, which reads the table between the two markers and warns **60 days ahead**, and also
warns about every row whose date is still `unknown`. A date is `YYYY-MM-DD`.
When an item is renewed, change its date here in a docs-only PR.

<!-- expiry-register:start -->
| Item | Expires | Who renews | How |
|---|---|---|---|
| Domain `mehamakor.co.il` | **2027-05-05** (Galcomm panel, 20/11/2026) | Sapir (Galcomm account) | **Production. If it lapses the site goes down.** Auto-renew set 20/11/2026 ("Renew Method: Auto Renewal"), **but Galcomm charges it from prepaid account credit**, and the balance was ₪0 that day. Load credit before 2027-05-05 or renew by hand. Transfer lock is on. DNS stays in Cloudflare (§5) |
| Domain `mehamakor.com` | 2027-05-05 (Galcomm panel, 20/11/2026) | Sapir (Galcomm account) | Not in this register until 20/11/2026 (MEH-3492). Nameservers are Vercel's; it was a lame delegation with no zone in our team, a takeover gap, until it was added to project `food-mamkor` as a 308 redirect to `mehamakor.co.il` (apex + `www`). Auto-renew not configured. Transfer lock is on |
| Domain `mehamakor.online` | 2027-04-08 (RDAP, registrar Galcomm / Communigal) | Sapir (Galcomm account) | **Renew once**, before 2027-04-08, then turn auto-renew off so it lapses about April 2028 (decided 20/11/2026, MEH-3490). It only 308-redirects to `mehamakor.co.il`; its email DNS is locked (SPF `-all`, null MX, DMARC `p=reject`). Transfer lock is on (Galcomm panel, 20/11/2026); auto-renew is not configured |
| Classic token `git-bash` (§3) | 2027-05-02 | Sapir | GitHub → Settings → Developer settings → Tokens → Regenerate |
| `CLAUDE_CODE_OAUTH_TOKEN` (§4, Smadar's Claude account, replaced 2026-12-22) | 2027-12-22 (a `setup-token` token lasts one year; the exact day was not read) | Sapir | `claude setup-token`, then replace the Actions secret |
| `frontend/public/.well-known/security.txt` `Expires` (MEH-3303) | 2027-10-31 | Claude | Set a new `Expires` less than a year ahead (RFC 9116); the test in `SecurityTxt.test.js` fails once it lapses |
| עוסק פטור yearly ceiling (admin billing screen, pricing calculator; MEH-3739) | 2027-01-01 | Claude | Each January, once the Tax Authority's VAT amounts table shows the new year, add the year's row in `backend/app/pricing.py` (`EXEMPT_DEALER_CEILINGS_AGOROT`) and update the amount and year in `frontend/lib/pricing-calculator.js` (`EXEMPT_DEALER_CEILING_*`) together (`PricingCeilingSync.test.js` fails when they differ), then move this date a year on. Until then the copy names the year it is for |
| VAT rate 18% in the pricing calculator (`frontend/lib/pricing-calculator.js`, `VAT_RATE`; MEH-4407) | 2027-01-01 | Claude | A VAT change has usually started on 1 January. Check the rate on the Tax Authority's site, change `VAT_RATE` if it moved, and move this date a year on |
| `WHATSAPP_ACCESS_TOKEN` (Railway, production + staging; MEH-4132) | unknown — a System User token does not expire; a user token lasts 60 days. Staging's expired on 01/12/2026 | Sapir (Meta Business Settings → System users) | Generate a new token, replace it in Railway. `/api/health/whatsapp` (uptime, every 30 min) answers `token_invalid` the hour it dies |
| `RESEND_API_KEY` (Railway; MEH-4132) | none (does not expire; can be revoked) | Sapir (resend.com → API Keys) | Create a key, replace it in Railway. `/api/health/email` answers `token_invalid` if it is revoked |
| Fine-grained token `uptime-probe` (Cloudflare Worker secret `GITHUB_TOKEN`, Issues read+write on FoodMamkor only; 15/12/2026) | 2027-12-15 | Sapir (GitHub → Settings → Developer settings → Fine-grained tokens) | Regenerate, then Cloudflare → Workers → `uptime-probe` → Settings → Variables and Secrets → `GITHUB_TOKEN`. A dead token alerts nothing: the Worker's log shows `GitHub GET … -> 401` and `uptime.yml` stays the only probe that writes issues (`infra/cloudflare/uptime-probe/README.md`) |
| Meta business assets, re-check of §5b (MEH-3710) | 2027-03-16 | Claude (Chrome keeper) | Quarterly, with the §6 review. Open Business settings, compare every row of §5b with the screen, fix it, then move this date three months on. Also decide then what to do with the empty portfolio `2686992615091560` and the app named after a person (`1519847949874203`) |
| `SENTRY_RELEASE_READ_TOKEN` (§4) | none (Sentry shows «Expires: Never», 23/12/2026; it can be revoked) | Sapir (Sentry → Settings → Service Accounts → `github-release-check`) | Only if it leaks: create a new token there, replace the Actions secret, revoke the old one. A dead token opens the issue «בדיקה אחרי גרסה: אין תשובה מ-Sentry» within the hour |
| `META_PUBLISH_TOKEN` (Railway production; system-user token, 16/12/2026) | none (a system-user token does not expire; it can be revoked) | Sapir (Business settings › System users › «Mehamakor API») | Regenerate and replace it in Railway only if it leaks or the system user changes. Never put the value in the repo |
| Anthropic plan credit, org «Smadar's Individual Org» (§5c) | 2026-12-29 | Sapir (claude.ai → Billing) | The site's credit. A new monthly grant arrives with the plan cycle; if it does not, the site's AI answers fail open (no moderation, offline chat). Check the balance in the Console, never click Add funds |
| Anthropic plan credit, org «Mehamakor» (§5c) | 2027-01-16 | Sapir | $100 granted 16/12; key `topaz-api-key` burns it. No card on the org, so nothing can be charged |
| WhatsApp API version `v21.0` (`backend/app/config.py` `whatsapp_api_version`, and `WHATSAPP_API_VERSION` in Railway, which wins over it; production called `v21.0` on 30/12/2026 by its own log) | 2027-01-21 (from vendor calendars, 30/12/2026; Meta's own page was not reachable) | Claude | Move both to the version `services/social_publisher.py` uses, staging first, and the webhook version in the Meta App Dashboard, which is set apart; send one message of each kind on staging, then put the new version and its end date here. After the date Meta answers with the next version by itself |
| Graph API version `v26.0` of the social posts (`services/social_publisher.py` `GRAPH`) | unknown: Meta had not set an end date for it (30/12/2026) | Claude | Read Meta's version table each quarter and write the date here once it exists |
| Gemini model `gemini-2.5-flash` (`services/ai_visibility_runner.py`, the AI-visibility test an admin starts) | 2026-12-01 (Google's deprecations page, read through a search on 30/12/2026) | Claude | **Past.** Older keys are passed on to `gemini-3.5-flash-lite`; a newer key got 404 on 30/12/2026. That replacement has no free Google Search, so the Gemini half needs another free way or stays off (the check stays free) |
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
| **PR guard** (blocking) | A workflow that reads a GitHub secret, a new Worker under `infra/cloudflare/`, a new `infra/apps-script/*.gs`, or a vendor config file (Mergify, Dependabot, Vercel, Sentry …) with no entry in a table row here | `scripts/checks/access-register-guard.sh` (Repo guards). It prints the file and line and the name to add |
| **Weekly issue** (warning) | A row in §2 or §5 whose «Last checked» is `unchecked` or older than 120 days | `scripts/checks/access-staleness.sh`: on the Monday run of `recurring-checks.yml` it prints WARNING, and the job files it in the issue «בדיקה שבועית: אזהרות בריפו». On a PR it only prints counts |
| **Quarterly review** (person + Claude in Chrome) | What leaves no trace in the repo: an app installed by hand, a connector, a collaborator, a token | §6 |

**When you add something** (a session or Sapir by hand): add its row the same
day, in the section it belongs to, with the date in «Last checked». Names only,
never a value. A secret's value lives in the platform that uses it, nowhere
else (OWASP Secrets Management Cheat Sheet).
