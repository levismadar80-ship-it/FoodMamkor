# מהמקור — Production Deployment Guide

> **Target stack:** Frontend → Vercel · Backend → Railway · Database → Railway Postgres (**stock, no PostGIS**)
> **Domain:** production is `mehamakor.co.il` (the canonical origin since MEH-1322 — `SITE_URL` in `frontend/lib/env.client.js`, `email_from_address` in `backend/app/config.py`). Staging is `staging.mehamakor.co.il` since 2026-11-20 (MEH-3405); `staging.mehamakor.online` stays only as a legacy alias until it redirects there. _This line read `mehamakor.online` until 2026-10-26 (MEH-2345)._
>
> **Distance queries** use the Haversine formula directly in SQL against
> `producers.lat` / `producers.lng` float columns — no PostGIS extension is
> required. This is a hard requirement because Railway's default Postgres
> doesn't ship PostGIS and enabling it on their community template is
> unreliable.

This guide walks through a full cold-start deploy. Follow the steps in order
— each section ends with a ✅ **Verify** checkpoint. Do not move on until the
checkpoint passes.

---

## Branch Strategy

| Branch | Role | Deploys to | Who can push |
|---|---|---|---|
| `main` | Production | mehamakor.co.il (Vercel) + Railway production env | Nobody directly. PR-only, from `staging`. |
| `staging` | Non-prod testing | staging.mehamakor.co.il (Vercel) + Railway staging env | Nobody directly. PR-only, from `feature/*`. |
| `feature/*` | New features and fixes | None — local + a Vercel preview for a `[preview]` commit only (MEH-2845; every push spends one of the 100/day deployments) | Branch owner. **Always created from `staging`**, never from `main`. |

### The flow

```
feature/your-thing  ──PR──▶  staging  ──PR──▶  main
       │                       │                 │
       │                       ▼                 ▼
   local + PR        staging.mehamakor.co.il   mehamakor.co.il
   evidence                 (test here)           (live)
```

### Rules

1. **Always branch from `staging`**, not from `main`. `staging` is the
   integration line — branching from it means your feature merges back
   cleanly when you're done.
2. **Never push directly to `main` or `staging`.** Both are PR-only.
   The only path to `main` is `staging → main` via PR review.
3. **`feature/*` is the only naming convention for new work.** Use short,
   descriptive slugs: `feature/whatsapp-share`, `feature/event-rsvp`.
   Avoid `claude/*`, `wip/*`, personal-name prefixes — they litter the
   branch list and obscure intent.
4. **Test on `staging` before merging to `main`.** Open the change at
   `staging.mehamakor.co.il`, click through the flow you touched, then
   approve the PR to `main`.
5. **Every `staging → main` cut gets an annotated tag on the merge commit.**
   Semver, bumped by the shape of the CHANGELOG entry: a breaking change is a
   **major**, a new feature is a **minor**, a fix-only cut is a **patch**. No
   GitHub Release object and no automation — the tag is the whole mechanism.

   ```bash
   git tag -a vX.Y.Z <merge-commit-sha> -m "release: vX.Y.Z"
   git push origin vX.Y.Z
   ```

   Ruled 2026-09-07; the first tag is `v1.0.0` on `8e69ff1e`, the 07/09 release
   merge (PR #3494). Releases before it are deliberately untagged and stay that
   way — this starts the convention, it does not backfill it.

   > **CC cannot complete the second line from the sandbox today, and it is not
   > a permissions decision.** `.claude/hooks/check-branch-name.sh` does not
   > exempt `refs/tags/`, so it reads a tag ref as a branch name and refuses it
   > — measured on both the bare tag name and the fully-qualified
   > `refs/tags/v1.0.0:refs/tags/v1.0.0`. The GitHub git-data API is the other
   > route and is proxy-denied (`403`, write access not permitted through the
   > proxy). The hook enforces branch naming (MEH-1141), which does not govern
   > tags, so this is a false positive rather than a rule — a one-line fix is
   > staged at [`docs/ci/meh-2285-tag-push-hook.patch.md`](./ci/meh-2285-tag-push-hook.patch.md).
   > Until it is applied, tagging is a human step.

### Day-to-day workflow

```bash
# 1. Start a new feature
git checkout staging
git pull --ff-only origin staging
git checkout -b feature/short-description

# 2. Work, commit, push
git add ...
git commit -m "feat: short description"
git push -u origin feature/short-description

# 3. Open PR: feature/short-description → staging
#    GitHub UI, or:  gh pr create --base staging

# 4. After the staging PR is merged, test on staging.mehamakor.co.il

# 5. When you're confident, open the promotion PR: staging → main
#    This is the "ship to production" step.
```

### Hotfixes

If something is broken in production and you need to ship a fix immediately:

```bash
git checkout main
git pull --ff-only origin main
git checkout -b hotfix/short-description
# fix, commit, push, open PR straight to main (skip staging)

# Then immediately back-merge main → staging so the two don't drift:
git checkout staging
git pull --ff-only origin staging
git merge origin/main
git push origin staging
```

Hotfixes are the only time direct-to-`main` is allowed. Use sparingly — every
hotfix is a story you'll have to tell during the post-mortem.

### Branch cleanup

The previous workflow created a wave of `claude/*` branches (one per session).
All work from those branches has been merged into `main` via PR #5, and they
have been deleted. Going forward:

- **Delete the feature branch immediately after the PR merges.** GitHub has a
  one-click button on the merged PR; use it.
- **Local branches:** `git fetch --prune` removes stale tracking refs;
  `git branch -d feature/foo` deletes the local branch (it refuses if there
  are unmerged commits — that's a feature).
- **Never create `claude/*` branches.** Use `feature/*`.

---

## Branching Strategy — One-Time Platform Setup

The `staging` branch was created in code (commit on this PR). The platform-side
configuration below requires manual clicks in the Railway, Vercel, and GitHub
UIs — there is no API access from the codebase to do it automatically.

### A. Railway — add a `staging` environment alongside production

The Railway production environment already exists and deploys from `main`.
Add a parallel `staging` environment that deploys from the `staging` branch.

1. Open <https://railway.app/dashboard> → mehamakor project.
2. Click the environment selector (top-left dropdown next to the project name)
   → **+ New environment**.
3. Name: `staging`. Choose **"Empty Environment"** — do **not** fork production,
   you want a clean DB so test data doesn't pollute real records.
4. Inside the new `staging` environment:
   - Click **+ New** → **Database** → **PostgreSQL** (gives you a
     `DATABASE_URL` for staging only — see §1 of this doc for the full
     PostgreSQL setup; same steps, separate instance).
   - Click **+ New** → **GitHub Repo** → select `levismadar80-ship-it/FoodMamkor`.
     - **Service settings → Source → Branch:** `staging`
     - **Build → Builder:** Dockerfile (same as production)
5. Copy these env vars from `production` → `staging` (Variables tab; "Add
   Reference" works for the DB URL, others need fresh values):

   | Variable | How to set on staging |
   |---|---|
   | `DATABASE_URL` | Auto-injected from the staging Postgres service via Add Reference — don't override. |
   | `MIGRATION_DATABASE_URL` | **Optional (MEH-3307).** The schema owner's URL for the boot migration step only, when the app URL logs in as `app_runtime`. Unset = migrations use the app URL. Order: §1.3. |
   | `JWT_SECRET_KEY` | **Generate fresh:** `python -c "import secrets; print(secrets.token_hex(32))"`. Do NOT reuse production. |
   | `ANTHROPIC_API_KEY` | Same key as production (it's the same Anthropic account). |
   | `GOOGLE_PLACES_API_KEY` | **Optional (MEH-1490).** Server-side Google Maps Platform key for the quiet Google-rating trust line (Places API New, Enterprise SKU: `rating`/`userRatingCount`). **Distinct from the frontend `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`** (address autocomplete) — this one is server-side only, never sent to the client. **Unset by default → the feature is dormant and free** (`GET /producers/{id}/google-rating` fail-quiets to 204). ⚠️ Setting a value turns on a **billed** SKU — needs explicit sign-off before adding it here. |
   | `CORS_ORIGINS` | `https://staging.mehamakor.co.il,http://localhost:3000` |
   | `FRONTEND_URL` | `https://staging.mehamakor.co.il` — **override per environment. NEVER copy from production.** Used by backend to build email links (verify-email, reset-password, welcome, producer-dashboard, admin notifications). Misconfiguration sends staging users to production (MEH-332). **In production the backend refuses to boot when it is empty or contains `localhost`, `127.0.0.1` or `staging`** (MEH-3388; production = `ENV=production` or `RAILWAY_ENVIRONMENT=production`), so a wrong value fails the deploy instead of sending every email link to the wrong site. |
   | `RESEND_API_KEY` | **Required for any email to send.** Resend HTTP API key from an account where the sending domain is verified (SPF+DKIM) — `mehamakor.co.il` for production (the `email_from_address` default), not `mehamakor.online`, which can no longer send (its DKIM key is revoked and SPF is `-all`, measured 22/12/2026); staging's move to `staging.mehamakor.co.il` is MEH-3405. **The two domains were set up in two different Resend accounts** (`docs/ACCESS.md`); a key from the wrong account fails every send with 422 (MEH-2341, 24/10). **If unset, every verification / reset / welcome email is silently skipped** (fail-open at `backend/app/services/email.py`) — the user still sees a "check your email" ack but nothing sends. Boot fails loud when this is missing on staging/production (MEH-1164 guard in `backend/app/startup.py`), so set it before the next deploy. |
   | `EMAIL_FROM_ADDRESS` | Optional. Sender header; defaults to `מהמקור <noreply@mehamakor.co.il>` (`config.py:115`). Override only if staging should send from a different verified address — the domain must be verified in the same Resend account as `RESEND_API_KEY`. |
   | `EMAIL_MARKETING_FROM_ADDRESS` | Optional, production. Sender of holiday campaigns only, on its own subdomain; unset = `EMAIL_FROM_ADDRESS`. Set it only after the domain is Verified in Resend: `docs/audits/2026-08-email-dns-deliverability.md`. |
   | `ENV` | `staging` |
   | `ADMIN_EMAIL` | **Set it on staging (MEH-3402).** Outside production every email to an address that is not `ADMIN_EMAIL` / `CONTACT_EMAIL` / `SUPER_ADMIN_EMAIL` (or a `+alias` of one) is **redirected here**, subject `[STAGING → ***@domain] …`, full original recipient on the first body line. Unset on staging = those emails are not sent at all (logged at WARNING). Register test businesses as `you+biz1@…` to receive their mail directly. Timed jobs (daily digests, reminders) send nothing outside production, to staff or anyone (MEH-4146). |
   | `SUPER_ADMIN_EMAIL` | **Required in production — the backend refuses to boot without a valid address** (MEH-2890; production = `ENV=production` or `RAILWAY_ENVIRONMENT=production`). The owner's login email, **exactly as it appears in `/admin/users`** (the match is case-sensitive). That account cannot be demoted, blocked or deleted from `/admin/users`, and only it gives or removes admin rights: if the value matches no admin account, nobody can until it is corrected here. Set the same value on staging; unset on staging only means nobody is protected there (logged). |
   | `CLOUDINARY_*` | Same as production for MVP (same media bucket). |
   | `R2_ACCOUNT_ID` / `R2_IMAGES_ACCESS_KEY_ID` / `R2_IMAGES_SECRET_ACCESS_KEY` / `R2_IMAGES_BUCKET` | Same as production (same Cloudinary cloud, same bucket `mehamakor-images`). Any one unset = no image copies to R2, the site keeps loading business photos from Cloudinary (MEH-4190, `docs/SECRETS.md`), and uploading a profile photo or a review photo fails (MEH-4837: they are stored only in R2, staging's under `people/test/`). A new business photo then goes to Cloudinary, as before MEH-4225. Set = new business photos live only in R2 and only the `image-cache` Worker shows them, so a Worker change for them is deployed before the backend. |
   | `WHATSAPP_PHONE_NUMBER_ID` | Phone Number ID from Meta WhatsApp Manager (see HANDOFF.md → "WhatsApp Cloud API"). Use staging value or leave unset to skip WhatsApp sends on staging. Outside production the backend sends WhatsApp only to `ADMIN_WHATSAPP_TO` and `OTP_TEST_NUMBERS` whatever is configured here (MEH-3402); prefer Meta's free test number for staging (MEH-3405). And even to those numbers, a template whose Meta-registered text links to `mehamakor.co.il` is not sent outside production (MEH-3414 — the link would open production); only templates marked `sends_outside_production` (today: the OTP) go. The matching email still arrives, with staging's own link. Replaces `TWILIO_WHATSAPP_FROM` (MEH-508). |
   | `WHATSAPP_ACCESS_TOKEN` | Never-expiring System User token from Meta Business Suite. Store in Railway variables, never in `.env` files. |
   | `WHATSAPP_BUSINESS_ID` | WhatsApp Business Account ID (WABA). |
   | `WHATSAPP_API_VERSION` | Not read since MEH-4467 (01/01/2027). The Graph version of every Meta call is `GRAPH_VERSION` in `backend/app/services/whatsapp.py`; change it there, in a PR. |
   | `OTP_TEST_NUMBERS` | **Staging only, optional.** Comma-separated `producer.phone` values (exact match) that receive a fixed OTP instead of a WhatsApp send; also the only numbers, with `ADMIN_WHATSAPP_TO`, that any WhatsApp from staging may reach (MEH-3402 — digits compared, `0…` = `972…`), so a harness can pass the `phone_verified` gate (MEH-2231). Empty = feature OFF. Refused outright when `ENV=production`, and on a remote DB host unless `RAILWAY_ENVIRONMENT=staging` — set the values in Railway variables, never in a committed file. |
   | `OTP_TEST_CODE` | Exactly 6 digits; the fixed code handed to the numbers above. Anything else turns the feature OFF rather than half-on. Every issue is logged at WARNING with the producer id (never the phone or the code). |
   | `GOOGLE_CLIENT_ID` / `APPLE_CLIENT_ID` | Same client IDs, but add `staging.mehamakor.co.il` to the OAuth app's authorized origins/redirect URIs in the Google + Apple consoles first. |
   | `GOOGLE_CLIENT_SECRET` | The same Google OAuth client's secret (MEH-3690). Without it `POST /auth/google/code` answers 503 and every Google sign-in fails. See `docs/SECRETS.md`. |

6. Production environment — verify the GitHub source is pinned to `main`.
   If it's pinned to anything else (e.g. `claude/setup-documentation-sQ6Sw`),
   change it to `main` now.

### B. Vercel — add `staging.mehamakor.co.il`

Vercel auto-deploys every branch to a preview URL. The two named deploys are:

- `main` → **Production** → `mehamakor.co.il`
- `staging` → **Preview** with custom domain → `staging.mehamakor.co.il`

Steps:

1. Open <https://vercel.com/dashboard> → mehamakor project.
2. **Settings → Git → Production Branch:** confirm it's `main`. Change it
   if not.
3. **Settings → Domains:**
   - `mehamakor.co.il` → **Production** (main) — already configured.
   - Click **Add** → enter `staging.mehamakor.co.il`.
   - When prompted, choose **"Git Branch"** → `staging`.
   - Vercel will give you a CNAME record: `staging` → `cname.vercel-dns.com`.
     Add it at your DNS provider.
   - `business.mehamakor.co.il` → **Production**, no branch and no Vercel redirect
     (MEH-4467): a short address for business owners. The app itself answers it
     (`frontend/lib/business-host.js`, called from `frontend/middleware.js`):
     `/` → 307 to `/join`, any other page path → 307 to the same path on
     `mehamakor.co.il`. Its CNAME goes in Cloudflare as "DNS only". Add both
     only after the code is on production; before that the host would show a
     second copy of the site. To undo: remove the DNS record.
   - `admin.mehamakor.co.il` → **Production**, the same way (MEH-4467). It serves
     `/admin`, the sign-in screens and the admin's previews; any other page goes to
     the main domain (`frontend/lib/admin-host.js`). The order matters, because a
     step skipped can lock the admin out:
     1. The code is on production.
     2. Cloudflare CNAME "DNS only" + the Vercel domain.
     3. `https://admin.mehamakor.co.il` is added in the Google client ("Authorized
        JavaScript origins"), as a referrer of the Google Maps browser key (without
        it the address field shows no suggestions there) and, if Apple sign-in is
        on, in the Apple Services ID. `NEXT_PUBLIC_APPLE_REDIRECT_URI`, when set, is
        one address, so Apple sign-in may work only on the main domain.
     4. `WEBAUTHN_ORIGIN` on Railway production lists both origins, comma-separated.
        `WEBAUTHN_RP_ID` stays `mehamakor.co.il`, so an existing passkey keeps working.
     5. The Chrome extension is updated to 1.3.2 or later.
     6. Sign in on the new address, passkey included, and open one waiting business.
     7. Only then a PR sets `ADMIN_MOVED = true`, and `/admin` on the main domain
        sends to the new address. Links in admin emails follow that redirect.

     Until step 7 both addresses work. To undo step 7: set it back to `false` (or
     roll the frontend back). The sign-in is separate per address.
4. **Settings → Environment Variables** — add a `staging` (Preview) scope
   for variables that differ from production:

   | Variable | Production | Preview (staging) |
   |---|---|---|
   | `BACKEND_URL` | `https://foodmamkor-production.up.railway.app` | `https://foodmamkor-staging.up.railway.app` |
   | `NEXT_PUBLIC_API_URL` | same as production `BACKEND_URL` | same as staging `BACKEND_URL` |
   | `NEXT_PUBLIC_SITE_URL` | `https://mehamakor.co.il` | `https://staging.mehamakor.co.il` |
   | `NEXT_PUBLIC_SENTRY_DSN` | Production DSN | Empty during MVP, or a separate Sentry project. Empty also means the CSP carries no `report-uri`, so CSP violations are not reported anywhere (MEH-3286; the Report-Only header of MEH-3304 was removed in MEH-4280). |
   | `NEXT_PUBLIC_CLARITY_PROJECT_ID` | Production Clarity ID | Empty (don't pollute heatmaps). |

   With a DSN set, `next.config.js` wraps the build with `withSentryConfig` from `@sentry/nextjs/config`, which is the v11 path. From the 11 upgrade until #4827 the old import returned `undefined`, so the wrap was skipped silently: no tunnel route, no debug stripping. With no `SENTRY_AUTH_TOKEN` set, the wrap skips source-map upload and the build continues.

   Mark each variable as **Production** or **Preview** in the Vercel UI. Don't
   mark anything as **Development** unless you also use `vercel dev` locally.

5. Trigger the first staging deploy: Vercel **Deployments tab** → find the
   latest `staging` build → if it didn't auto-trigger, click **Redeploy**.

### C. GitHub branch protection

Branch protection requires admin access — it can't be set via the GitHub API in
this codebase. Open:

**<https://github.com/levismadar80-ship-it/FoodMamkor/settings/branches>**

> **After merging `.github/workflows/pr-checks.yml`**, push a test PR to `staging`
> and let the three jobs run once. GitHub only shows a check in the "Required status
> checks" autocomplete AFTER it has seen the check run at least once. Do not
> configure the rules below until the first run has completed.

#### Required checks (authoritative — verified 2026-05-23)

**Branch protection on this repo is enforced via Rulesets** (Settings → Rules),
NOT classic Branch Protection (Settings → Branches). This has a critical API
consequence:

> **`GET /repos/{owner}/{repo}/branches/{branch}/protection` returns `404`**
> when only Rulesets are configured (no classic Branch Protection rule). This is
> the post-2024 GitHub model. **Do NOT read the 404 as "no protection"** — the
> branch IS protected; the classic-BP endpoint just can't see Rulesets. Read the
> real config from Settings → Rules in the UI, or `GET /repos/{owner}/{repo}/rulesets`.
> _(Source: 2026-05-23 — a session note briefly claimed "branch protection absent"
> off this 404 before it was corrected from the Rulesets UI.)_

> ## ⚠️ CORRECTED 2026-08-31 (MEH-1907) — there are **2** required contexts, not 6, and the `*-noop` twins do not exist
>
> Everything this section used to say about six per-job required checks, about
> renaming a `name:` breaking branch protection, and about docs-only twin jobs was
> **measured false on 2026-08-31**. It is replaced below rather than annotated,
> because a reader who skims inherits the old model. The 2026-05-23 list was
> accurate for its date; the rulesets changed and this file did not.

**The 2 required status checks — identical on `protect-main` and `protect-staging`.**
Live `gh api repos/levismadar80-ship-it/FoodMamkor/rulesets/{id}`, 2026-08-31:

```
=== protect-main · enforcement=active · target=branch
CI gate (required)
Deploy gate (required)
--- other rules: deletion · non_fast_forward · pull_request · required_status_checks

=== protect-staging · enforcement=active · target=branch
CI gate (required)
Deploy gate (required)
--- other rules: deletion · non_fast_forward · required_status_checks · pull_request
```

1. `CI gate (required)` — `pr-checks.yml` job key `ci-gate` (aggregator)
2. `Deploy gate (required)` — `deploy.yml` job key `deploy-gate` (aggregator)

**Both are aggregators. No individual job is a required context.** `Frontend build
(Next.js)`, `Backend tests (pytest)`, `Backend lint (ruff)`, `Env drift
(.env.example)`, `Frontend lint (RTL + Next.js rules)` and `API contract audit
(static)` — the old list of six — are **blocking jobs feeding an aggregator**, not
required checks. They reach the ruleset only through `ci-gate`/`deploy-gate`.

> **The `*-noop` docs-only twins described here previously DO NOT EXIST.**
> Measured 2026-08-31:
>
> ```
> $ grep -rn "noop" .github/workflows/*.yml
> $                       # zero matches, exit 1
> ```
>
> They were never needed. A skipped leg is absorbed by the aggregator's own
> `ok()` helper (`success|skipped` → pass), so a docs-only PR goes green through
> `ci-gate` with no twin and no admin override. `.claude/rules/testing.md`
> § *Required status checks + docs-only merge (MEH-716)* has said this since
> 2026-07-04 and is the correct source; this file contradicted it for ~8 weeks.

**What identifies a required check, and what actually breaks it.** GitHub still
matches by the human-readable `name:` string — but since the only two names in the
ruleset belong to the aggregators, the practical consequences invert:

- Renaming **any other job's `name:`** is now **safe** for branch protection. It is
  not a context. _(This section previously said such a rename "silently breaks
  branch protection"; that was true under the 6-context ruleset and is false now.)_
- Renaming **`CI gate (required)` or `Deploy gate (required)`** still breaks it
  outright — those two strings are the contexts. Update the ruleset in the same
  change.
- **The real fragility moved inside the aggregator.** Deleting or merging a job
  means updating `ci-gate`'s `needs:` list **and** its `R_*` env block
  (the `ci-gate` job in `pr-checks.yml`). A `needs:` entry naming a job that no longer exists
  fails the workflow outright; an `R_*` reference to a removed job resolves empty,
  and `check_ran` treats empty as "did not run" → **every PR red**. That, not the
  Settings list, is what must change with any job merge (MEH-2212's
  consolidation proposal) — and `scripts/checks/gate-wiring-guard.sh` now fails
  the PR when the two drift (MEH-3192).
- **Label and body events may read legs from an earlier run (MEH-4173).** On
  `labeled` / `unlabeled` / `edited`, `ci-gate` takes the heavy legs from
  `needs.changes.outputs.prior` when the `reuse` step of `Paths filter` found
  an earlier run on the same head and base; those jobs are `skipped` in that
  run. The lookup needs `actions: read`. A renamed heavy job must also be
  renamed in that step's `leg(...)` list, or reuse never fires (fail-safe:
  every leg runs). Patch: `docs/ci/meh-4173-meta-event-ci.patch.md`.
  A Mergify batch is the exception (MEH-4440, 23/12): `edited` there starts no
  job, because the queue would wait for its new checks instead of the green ones.

#### A third ruleset: only the merge queue writes to `staging`

Ruleset `s taging-queue-only` (id 29897824; the name has a typo), created
18/12/2026. Read live 22/12/2026: active, on `refs/heads/staging`, rules
`deletion` · `non_fast_forward` · `update`. The one bypass actor is the Mergify
app, mode `exempt`; no person is on the list. Nobody recorded who added it or why.

- **What it does.** Only Mergify can move `staging`, so every PR passes the
  queue's full E2E on the current tip. A direct merge (`PUT pulls/N/merge`,
  GitHub auto-merge, the green button) answers 405 "Cannot update this
  protected ref". The way in is the `merge-queue` label.
- **Keep it on.** It is the setup Mergify documents for a queue-only branch
  (docs.mergify.com/merge-queue/github-rulesets). Do not add a person or role to
  the bypass list: the threads work through the owner's GitHub account, so they
  would all get the bypass.
- **Staging is red.** The PR that fixes it carries `fixes-staging-red`. That one
  label puts it first in the queue and makes `Staging health` pass, on the PR and
  on Mergify's draft (`effective_labels` in `scripts/ci/staging_health.py`). It
  skips no test: the draft still needs `CI gate`, `Deploy gate` and `E2E gate`
  green.
- **After the fix merged.** Staging's own run takes about 35 minutes. Since
  30/12/2026 (Sapir's card "כן, לבדוק מראש") PRs are tested in that time:
  `Staging health` is `pending` while a newer staging run is going with no failed
  job, and the queue takes such a PR. A batch reads `pending`, never `failure`, on
  a red staging, so it waits and is not thrown out. Only `success` merges
  (`merge_conditions`). On a red staging with no such run, PRs stay outside: a
  batch would fail on staging's own fault.
- **The queue itself is down** (Mergify outage). The owner sets the ruleset to
  Disabled in Settings → Rules, the PR is merged by hand under the two gates, and
  the ruleset goes back to Active the same hour.
- **`protect-staging` also requires an up-to-date branch** (`strict`, since some
  time before 22/12). Mergify's docs say to leave that off with a queue. Here it
  held nothing back: #7119, #7120 and #7094 merged on 22/12 while behind staging,
  with no update commit.

**Decision rule — skipping a check on docs-only PRs:**

| Check is… | How to skip on docs-only PRs | Why it's safe |
|---|---|---|
| **A leg of an aggregator** (every job in `ci-gate`/`deploy-gate` `needs:`) | Plain `needs: changes` + `if: <paths>` on the job. **No twin.** | The aggregator's `ok()` maps `skipped` → pass, so the required context still reports `success`. But check which helper guards it first: a leg enforced by `check_ran` treats `skipped` as **failure** — that is the PR #2794 stranded-red class, and it is why `Env drift` must not gain a paths skip. It does skip on a draft payload (`draft == false`), and MEH-4178 relies on that: an executed `Env drift` is how `CI gate` tells a run with the PR ready from a draft-time run. |
| **Not required and not a leg** (e.g. `Adversarial review (calibration)`, `skills-audit.yml`, `E2E gate`) | **Trigger-level `paths-ignore`** on the `pull_request:` trigger. | The workflow doesn't trigger → no check is expected. Worked example: **#812 (F3)** — `paths-ignore` on `claude-review.yml`. Safe here precisely because none of these is a context; do NOT apply `paths-ignore` to `pr-checks.yml` or `deploy.yml`, whose aggregators ARE the contexts. |

> **✅ Enforcement is live — measured, and this caveat is now closed.** The rulesets
> API reports `enforcement=active` for both, and that report has been corroborated
> against *behaviour* rather than trusted on its own: under MEH-1907 a PR was
> observed **blocked and then clean on the same head**, which is the reading that
> separates a truthful `active` from a decorative one. The required set is **two
> contexts on both rulesets** — `CI gate (required)` and `Deploy gate (required)`,
> both aggregators. **No individual job is required.**
>
> **Visibility, as of 2026-09-01: public.** The private reading below described a
> window that has since closed. Corroborated here rather than asserted: the
> `pr-checks` run on `96d29c7d` at 06:40Z was assigned real runners and reported
> real per-job durations (`Repo guards` 16s, `Env drift` 10s) — the opposite of the
> `runner_id: 0` / no-`steps` / 2-second signature that budget exhaustion produced
> on 31/08. Standard-runner minutes are unlimited again, and rulesets apply.
>
> **The history below is kept because the as-of is the point, not the answer.**
> Visibility moved at least twice on 31/08 — `"private": false` at 21:47Z,
> `"private": true` at 22:15Z, CI dying on quota at 15:48Z and recovering ~20:53Z.
> In a **private** repo on **Free**, rulesets are kept but **stop applying**
> (MEH-2212), so a future flip makes this block stale the moment it happens. Re-read
> `GET /repos/{owner}/{repo}` before relying on either direction; the **plan**
> (Free vs Pro) is a separate fact and has never been measured from here.
>
> **One instrument explicitly ruled out.** `get_workflow_run_usage` returning
> `total_ms: 0` does **not** prove the repo is public. Measured 22:14Z: run
> `33443341578`, executed at 21:50Z, reports `total_ms: 0` for all 17 jobs while
> the repo measures private. That zero has at least two causes — no billing because
> public, and billing data absent or lagging — so it does not discriminate, in
> either direction. Recorded because it was used as evidence for "public" earlier
> in this repo's notes and should not be again.

#### Rule 1: `main`

| Setting | Value |
|---|---|
| Branch name pattern | `main` |
| Require a pull request before merging | ✅ |
| Required approvals | **1** |
| Dismiss stale approvals on new commits | ✅ |
| Require status checks to pass before merging | ✅ |
| → Required checks | `CI gate (required)` — the ONLY two, measured 31/08 |
| → Required checks | `Deploy gate (required)` |
| Require branches to be up to date before merging | ✅ |
| Require linear history (squash or rebase only) | ✅ |
| Do not allow bypassing the above settings | ✅ (applies to admins too) |
| Allow force pushes | ❌ disabled |
| Allow deletions | ❌ disabled |

#### Rule 2: `staging`

| Setting | Value |
|---|---|
| Branch name pattern | `staging` |
| Require a pull request before merging | ✅ |
| Required approvals | **0** (self-merge OK — review happens at `staging → main`) |
| Require status checks to pass before merging | ✅ |
| → Required checks | `CI gate (required)` — the ONLY two, measured 31/08 |
| → Required checks | `Deploy gate (required)` |
| Require branches to be up to date before merging | ✅ |
| Allow force pushes | ❌ disabled |
| Allow deletions | ❌ disabled |

> **Check names must match exactly — but only two names matter.** The contexts are
> the `name:` fields of the `ci-gate` and `deploy-gate` jobs, i.e. the literal
> strings `CI gate (required)` and `Deploy gate (required)`. Renaming either breaks
> branch protection and the ruleset must be updated in the same change. Renaming any
> **other** job's `name:` does not touch branch protection — but does require
> updating that job's `needs:` consumers and `ci-gate`'s `R_*` env block. Corrected
> 2026-08-31 (MEH-1907).

> **`Adversarial review (calibration)` is intentionally NOT a required check.**
> Wired via `.github/workflows/claude-review.yml`
> (`anthropics/claude-code-action@v1`, MEH-487). Runs with
> `continue-on-error: true` during the calibration window so findings are
> informational. After the calibration tally crosses >70% useful (see
> [docs/CLAUDE-REVIEW.md](./CLAUDE-REVIEW.md) → "Calibration plan"), a
> follow-up PR flips it to blocking. **It would NOT be added to the required-checks
> list** — that list holds only the two aggregators. To give it a vote, add the job
> to `ci-gate`'s `needs:` + `R_*` block. (Corrected 2026-08-31, MEH-1907.)

> **`Backend lint (ruff)` is a required check (MEH-488 / MEH-448 /
> MEH-505).** Wired via `.github/workflows/pr-checks.yml` `lint-backend`
> job. MEH-488 added the gate in calibration mode against the dirty
> baseline (18 ruff `check` violations + 56 format files). MEH-448
> cleaned the baseline to zero. MEH-505 flipped `continue-on-error: true
> → false` (blocking posture) AND fixed the format-step flag from
> `--extend-exclude` to `--exclude` (only `ruff check` accepts the
> `extend-` form). After the MEH-505 PR merges, add `Backend lint
> (ruff)` to the required-checks lists for both `staging` and `main`
> via `Settings → Branches`. **That last instruction is obsolete** — `Backend lint
> (ruff)` is not a context; it is a `check_ran` leg of `ci-gate`
> (`pr-checks.yml:799`), which is how it actually blocks. (Corrected 2026-08-31,
> MEH-1907.)

> **`Backend dependency audit (pip-audit)` and `Frontend dependency audit
> (npm audit)` are blocking jobs, but NOT `protect-main` required checks**
> (corrected 2026-05-23 — see "Required checks (authoritative)" above). Both
> run with `continue-on-error: false` in `dependency-audit.yml`, so a real
> high/critical CVE fails that workflow run (MEH-336; MEH-330 baseline —
> frontend 13 high / 6 moderate, backend 8 vulns at 2026-04-26 — cleared and
> flipped to blocking 2026-05-01). However, they are NOT in the `protect-main`
> ruleset's required-status-checks list: an earlier revision of this section
> wrongly listed them as required and claimed the tables reflected that. The
> tables above now show the ruleset-authoritative **2** (corrected 2026-08-31,
> MEH-1907 — they read "6" until then). **"Blocking job" (fails its own workflow
> run) ≠ "required check" (gates the PR via the ruleset).** That distinction is
> now the single most important line in this section: **15 of the ~17 jobs on a PR
> are blocking jobs with no vote of their own**, and `pip-audit` and `npm-audit`
> (20/12) are the ones that reach the ruleset anyway — as `check_ran` legs of
> `ci-gate`, each enforced only when its stack's dependency manifests changed.

After saving both rules, verify by attempting a direct push from a feature branch
to `staging` — it should be rejected with "protected branch" error.


### D. Rate-limiter `TRUSTED_PROXY` flag (MEH-256) — **REQUIRED**

Set `TRUSTED_PROXY=1` on the backend service in **both** Railway
environments (staging + production). Without it, the rate limiter
falls back to `request.client.host` which on Railway is the edge-proxy
IP (`100.64.0.X` CGN range). All users share one bucket — a single
attacker burning the 5/min login limit denies login for the whole site.

1. Railway dashboard → backend service → **Variables → New Variable**
2. Name: `TRUSTED_PROXY`, Value: `1`
3. Save. Railway restarts the container automatically.

With `TRUSTED_PROXY=1` the rate limiter reads `X-Real-IP` (set by
Railway's edge from its own view of the TCP peer — unspoofable),
falling back to `X-Forwarded-For[-2]` if X-Real-IP is missing. Full
canonical implementation: [`backend/app/rate_limit.py`](../backend/app/rate_limit.py)
+ security rationale in [docs/SECURITY.md](./SECURITY.md) §2.

**Never enable `TRUSTED_PROXY` on a deploy that is directly exposed to
the public internet** — without a known proxy stripping/overwriting
`X-Real-IP`, attackers can set the header themselves and rotate
identities at will.

**Verification — curl with spoofed headers to staging:**

Because `X-Real-IP` is set by Railway's edge (not readable from
outside), the best verification is to make requests from two different
real IPs and confirm the limiter counters isolate. The simplest proxy
for "different real IPs" is a laptop on Wi-Fi + a phone on cellular.

```bash
# From laptop A (one real IP):
for i in 1 2 3 4 5 6; do
  curl -X POST https://staging.mehamakor.co.il/auth/login \
    -d '{"email":"no@one.com","password":"x"}'
done
# attempt 6 → 429

# From phone B (distinct real IP) same minute:
curl -X POST https://staging.mehamakor.co.il/auth/login \
  -d '{"email":"no@one.com","password":"x"}'
# → 401 (bucket isolates), not 429
```

If both IPs land in the same bucket, `TRUSTED_PROXY` is unset or mis-typed
(check case: `1` / `true` / `yes` / `on` are accepted, nothing else).

Assumes exactly one trusted proxy hop (Railway edge). If Cloudflare
is ever added in front of Railway, revisit the XFF fallback path
(`X-Real-IP` primary stays correct — Railway still sets it).


### D-bis. Single-replica invariant (MEH-1319) — **keep workers at 1**

The backend is designed to run as a **single Railway replica with a
single Uvicorn worker.** Several mechanisms live in process memory with
no cross-worker coordination and would misbehave if a second worker
were ever started:

| Mechanism | Second worker breaks it by… |
|---|---|
| APScheduler jobs — onboarding follow-ups (MEH-539) + auto-reply watchdog | Each worker runs its own scheduler → **duplicate emails** and double watchdog runs |
| slowapi rate limiter (in-memory store) | Per-worker counters → effective limit multiplied by the worker count (login/abuse limits weaken ×N) |
| Analytics request-metrics deque | Fragmented per worker → the admin dashboard sees only one worker's slice |
| JWKS cache | Redundant fetches; no correctness break, but wasted work |

Because Railway's worker/replica count is a platform setting (Sapir
domain), the app does **not** crash on a misconfiguration — instead a
boot-time guard (`_check_single_replica` in
[`backend/app/startup.py`](../backend/app/startup.py)) reads
`WEB_CONCURRENCY` / `UVICORN_WORKERS` and logs a loud **ERROR** naming
these consequences whenever the count parses to `>1`. It fail-opens on
unset/garbage values (the platform default is one worker). If you ever
genuinely need horizontal scale, move the scheduler to a leader-elected
/ locked job and the rate limiter + metrics to a shared store (Redis)
**before** raising the worker count — do not silence the guard.


### D-ter. Cities dataset seed (MEH-1343) — one-time per environment

The `cities` table exists everywhere (Alembic baseline `ef8fb1858f5b`) but
starts **empty**; the official ~1,270 data.gov.il localities are loaded by a
one-time, idempotent seed (`ON CONFLICT DO NOTHING` — safe to re-run):

- **From the admin panel / API:** `POST /admin/seed-cities` (admin JWT).
- **From a local checkout** (repo root, `DATABASE_URL` set):
  `cd backend && python scripts/seed_cities.py`.
- **From the Railway Console** (`cwd=/app`, which already *is* `backend/` —
  `Dockerfile:40`): `/app/.venv/bin/python scripts/seed_cities.py` — **no**
  `cd backend`, there is no `/app/backend/`. A bare `python` there is the
  system interpreter and fails with `No module named 'sqlalchemy'`
  (measured 12/11/2026, MEH-2995); the packages live in `/app/.venv`.

Run it once on **staging** and once on **production**. Until an env is
seeded, `GET /cities` falls back to the ~100-entry static list
(`backend/app/data/cities.py`), so autocomplete works but small localities
(מושבים/כפרים) are missing. Verify: `GET /cities?q=פוריידיס` returns a result
on a seeded env. Local dev: same script against the local DB.


### D-quater. Google Cloud billing behind the Places keys (MEH-2482) — recurring

Both Places keys — the browser's `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` (address
autocomplete in registration and the dashboard) and the server's
`GOOGLE_PLACES_API_KEY` (the Google-rating line, MEH-1490) — live in ONE Google
Cloud project, **`mehamakor`** (project number `591935721343`, the same one
that holds the "Sign in with Google" OAuth client), on the billing account
**"Mehamkor"**. Look it up by that id, never by name: the same Google login
also owns several projects called "My First Project", and one of them holds
a key named `mehamakor-backend-places` on an ended free trial. That key was
put in Railway on 20/11/2026 and turned `/api/health/places` red within a
minute (MEH-3517). When that
account stops (trial ended, card declined, budget cap), **every** lookup answers
`403 PERMISSION_DENIED` and nothing in the UI says why.

**What breaks, measured 28/10/2026:** address search returns no suggestions;
a business that gave only a town used to get no coordinates at all, so
"שליחה לבדיקה" stayed locked for every new registration. MEH-2480 made the
town's seeded centre an acceptable approximate point, so registration survives
a Google outage — but address search itself is still Google's.

**Where to look, in order:**

1. `curl -s https://mehamakor.co.il/api/health/places` — `{"status":"ok"}` or
   `{"status":"error","http":403,"code":"PERMISSION_DENIED"}`. This is the one
   call that uses the real key against the real endpoint. The uptime workflow
   probes it on every 30-minute tick (`.github/workflows/uptime.yml`) and
   opens the `uptime` issue after two failures in a row; `disabled` (no key
   on the server) counts as a failure there.
2. [Billing overview](https://console.cloud.google.com/billing) — is the
   account active, and is the project linked to it?
3. [Places API (New)](https://console.cloud.google.com/apis/library/places-backend.googleapis.com)
   — "API enabled".
4. [Credentials](https://console.cloud.google.com/apis/credentials) → the key →
   *API restrictions* must list Places API (New); *Website restrictions* on the
   browser key must cover `mehamakor.co.il/*` and `staging.mehamakor.co.il/*`.

**Before putting any Google key in Railway or Vercel** (MEH-3517):
(1) open the key's project and check that it is `mehamakor`; (2) open
*Billing* for that project and check that it is not an ended trial; (3) after
the redeploy, `curl -s https://mehamakor.co.il/api/health/places` must still
answer `{"status":"ok"}`, and an admin `google-place-candidates?q=שוק הכרמל תל אביב`
must answer 200. If either is red, put the previous value back first, then
investigate.

**Cost control that is in place:** the key is API-restricted to Places API (New)
only; a ₪30/month budget with alerts at 50/90/100/150% (alerts only — Google's
hard Spend Caps were still in preview when last checked). Re-check both when
anything here changes. Card: MEH-1495.


### D-quinquies. The Anthropic client behind every AI feature (MEH-3724)

AI fails open: chat, moderation, bio writing, menu reading and risk scoring go "offline" with no 5xx when the client cannot be built or cannot answer. `GET /api/health/ai` builds it as the product does and lists models (no tokens), cached 60 s.

- `200 {"status":"ok"}` — fine. `200 {"status":"disabled"}` — `ANTHROPIC_API_KEY` is missing in Railway; set it.
- `503 stage=init` — the SDK rejected our client (a library bump changed its HTTP layer, as anthropic 2.x did, #5154). Check `http_client=` in the factories against `.claude/rules/backend.md`.
- `503 stage=call` — the API did not answer: `AuthenticationError` = key revoked/rotated; `RateLimitError` = org limit; `APIConnectionError`/`APITimeoutError` = network or Anthropic outage (status.anthropic.com).

### D-sexies. The WhatsApp and Resend keys (MEH-4132)

WhatsApp and email fail open: a dead key makes `send_*` return False and log an ERROR, and no business is told its order never arrived. `GET /api/health/whatsapp` reads our own phone-number object from Graph (`?fields=id`), and `GET /api/health/email` lists Resend domains. Neither sends anything. Each is cached 10 minutes per process, and a failure goes to Sentry once per code.

- `200 {"status":"ok"}` — the key works. `200 {"status":"disabled"}` — not configured, outside production only.
- `200 code=version_moved` (WhatsApp only) — Meta answered with `served`, not the `GRAPH_VERSION` we ask (`backend/app/services/whatsapp.py`). Messages still go out. Move `GRAPH_VERSION` to a current version in a PR, send one message of each kind on staging, then release.
- `503 code=missing_config` — production is missing `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_ACCESS_TOKEN`, or `RESEND_API_KEY`. Set it in Railway.
- `503 code=token_invalid` — the token expired or was revoked (Graph code 190; Resend 401/403). Issue a new system-user token in Meta Business Manager, or a new Resend key, and replace it in Railway.
- `503 code=graph_<n>` / `http_<n>` / `graph_unknown` / `not_json` / an exception name — the provider answered something else, or did not answer. Check status.fb.com or resend-status.com first.
- A Resend 429 reads `200 {"status":"ok","code":"rate_limited"}` on purpose: a rate limit says nothing about the key. A sending-only Resend key counts as ok; the probe does not check that the sending domain is still verified.

### E. Verify deploys actually ran (MEH-260)

Merging to `staging` or `main` does not guarantee the runtime changed.
Two failures have been seen in the wild (2026-04):

1. **Source-branch drift.** Railway's environment-level GitHub source
   was silently pointing at the wrong branch (`main` instead of
   `staging`). Every merge to `staging` was a no-op at runtime for
   several weeks. Fix is in the Railway UI — no code change.
2. **Dockerfile BuildKit mismatch.** Railway's build runner rejects
   `--mount=type=cache,target=...` unless the `id=` is present AND
   in Railway's `s/<service-uuid>-<name>` format. Either hardcode the
   id (couples the Dockerfile to a service) or drop the cache mount
   (~20-30s slower cold build).

**After every merge to `staging` or `main`, verify the runtime matches
the code, not just that CI went green:**

```bash
# 1. Health check — confirms the container is up at all
BACKEND=https://foodmamkor-staging.up.railway.app   # or foodmamkor-production
curl -s "$BACKEND/health"
#   Expect: {"status":"ok","db_init":"ready"}

# 2. Contract probe — hits every frontend call-site against the live backend
python scripts/check_api_contract.py --probe "$BACKEND"
#   Expect: 0 frontend orphans
#   If any endpoint returns 404 that exists in the code, the runtime
#   is stale. Go to the incident runbook below.
```

**Signs of deploy drift:**

- Contract probe shows endpoints returning 404 that exist in
  `git log origin/staging:backend/app/routers/<file>.py`.
- Railway's Deployments tab shows an "Active" deployment from days ago,
  not the latest commit.
- Bug fixes merged "days ago" still reproduce.

**If drift is suspected:**

1. Railway dashboard → the affected service → **Settings → Source →
   Branch**. Confirm it matches the expected branch (`staging` for
   staging env, `main` for production env).
2. Railway dashboard → the affected service → **Deployments**. Check
   for FAILED deploys between the last Active one and now. Copy the
   build log error.
3. Check `.github/workflows/deploy.yml` runs for recent commits —
   does the "Trigger Railway redeploy" job show `skipped` (correct:
   only runs on push to the protected branches) or `success` (since the
   change of 26/12/2026: every service is up on that commit)?
4. If it is red, its log names the service and the reason. Railway → the
   service → Ctrl+K → "Deploy Latest Commit" deploys the branch by hand.
5. See `docs/INCIDENTS/2026-04-staging-deploy-drift.md` for a full
   diagnostic walkthrough.


### Sanity checks before promoting `staging → main`

Moved to [docs/RELEASE_CHECKLIST.md](./RELEASE_CHECKLIST.md) on 2026-11-07 (MEH-2796). There is one list, and it lives there.

---

## Testing workflow — Vercel preview URLs

> **14/11/2026 (MEH-3151): nobody tests by hand.** Sapir's decision: "לא עושים
> בדיקות ידניות יותר". Everything below that once said "the user tests on a
> phone" is done by the thread: screenshots of the preview at 390×844 WebKit +
> 1280 Chromium that the thread reads itself (workflow rule 38), 375/1440 linked from
> the PR, never committed (rule 23, MEH-3534), and the release-time rows in
> [RELEASE_CHECKLIST.md](./RELEASE_CHECKLIST.md) § ד׳.

A feature branch gets a Vercel preview only for a `[preview]` commit (rule 9).
The thread screenshots it — mobile first, since the phone is the dominant
viewport for mehamakor.co.il.

### How preview URLs are generated

Once the Vercel + GitHub integration is enabled (per §B above), every push to
any branch — `feature/*`, `staging`, `main` — triggers a Vercel deployment.
Production-branch pushes deploy to `mehamakor.co.il`; everything else
deploys to a unique preview URL.

The preview URL pattern is:

```
https://food-mamkor-<commit-hash>-<vercel-org-slug>.vercel.app
```

`food-mamkor` is the Vercel project slug (matches the GitHub repo name lowercased
with non-alphanumeric chars replaced). The `<commit-hash>` is the short Git SHA
of the latest commit on the branch. The full URL is also commented onto the PR
automatically by the Vercel bot within ~60 seconds of the PR opening.

### The end-to-end flow

```
1. open feature/* branch from staging
2. push commits
3. open PR feature/* → staging
4. Vercel auto-builds + comments preview URL on the PR (~60s)
5. assistant screenshots the preview (390 WebKit + 1280 Chromium) and reads them
6. full self-check of workflow rule 38 (gates, reviewer, copy table)
7. assistant merges to staging (rule 38)
8. Vercel auto-deploys staging to staging.mehamakor.co.il
9. final smoke test on staging subdomain
10. open PR staging → main
11. merge to main
12. Vercel auto-deploys main to mehamakor.co.il
```

### What every PR description must include

- **Vercel preview URL** — either pasted directly into the PR description, or
  a placeholder line (`Vercel preview: posted as a comment by @vercel below`)
  with the bot comment serving as the source of truth.
- **A test plan checklist** — the specific things the thread verified on
  the preview URL, each with its evidence (screenshot, run link). At minimum: "loads on mobile", "no console
  errors", "the changed flow works end-to-end".
- **A list of behavioral changes** — anything that affects what users see or
  how they interact. Doc-only PRs can say "no functional changes" and skip
  the test plan.

### Critical rule

**Never merge a PR to `staging` without the rule-38 self-check** — gates green,
preview screenshots read, fresh reviewer, copy diffed. There is no human
phone check to wait for (MEH-2302, MEH-3151). What a simulator cannot show
(real iOS keyboard, felt smoothness) is written in the release PR as residual
risk, not handed to a person.

### What the thread looks at in the 390 screenshots

- [ ] Homepage hero loads, search pill is tappable
- [ ] Category icons render correctly (no font fallback to box characters)
- [ ] Map markers visible and tappable
- [ ] Bottom navigation works, icons sized correctly
- [ ] WhatsApp button on a producer page has a `wa.me` link with the right text (opening the app itself = residual risk)
- [ ] Form inputs have computed `font-size` ≥ 16px (the iOS Safari zoom-on-focus
  quirk; checked in the DOM, since a screenshot cannot show the zoom)
- [ ] Hebrew text aligns right, no LTR leakage
- [ ] No horizontal scroll
- [ ] Sticky elements (header, BottomNav) don't overlap content
- [ ] Skeleton loaders appear briefly, then real content

For deeper coverage, see the smoke checklist in [TESTING.md](./TESTING.md).

---

## GitHub Actions auto-deploy

**The problem this solves.** Vercel deploys every push to `main` *and*
`staging` by itself. Railway does too, usually within seconds, but it has
missed releases: on v1.5.6 and v1.5.51 it opened no deployment at all, and the
new pages ran against the old server until someone deployed by hand. Of the
releases since 15/11/2026, the four that Railway started late or not at all
were v1.5.1, v1.5.6, v1.5.11 and v1.5.51, and three of them are the only ones
with more than 2,000 changed files. That is a pattern, not a proven cause.
Smaller releases are the other half of the fix.

**The fix.** [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml)
runs on every push to `main` *or* `staging` and calls
`scripts/ci/railway_ensure_deployed.py` for every service of that environment.
It waits up to two minutes for Railway's own deployment of the commit. A
service that got none is told to deploy exactly that commit
(`railway redeploy --commit <sha>`). A plain `railway redeploy` rebuilds the
last deployment, so the old commit: that is why the step before 26/12/2026 did
not help. If the branch has moved on, nothing is asked: an older commit never
replaces a newer one. By hand, the same is Railway → the service → Ctrl+K →
"Deploy Latest Commit". Two jobs, gated by branch: production and staging each
have **their own environment-scoped Railway token** (`RAILWAY_PRODUCTION_TOKEN`
and `RAILWAY_STAGING_TOKEN`). This workflow does **not** touch Vercel.

**The machine it lands on.** Railway picks a machine for every deployment and has
no setting for it (30/12/2026). When it is far from Postgres, every query waits
on the way: that day staging answered in 1.8 seconds instead of 0.03 and nothing
could merge. The next step of the same job, `scripts/ci/railway_server_near_db.py`,
measures the way to the database and deploys the same build again on staging, twice
at most, only when two measurements half a minute apart are both far. Any other
deployment that shows up meanwhile ends it. On production it only warns; a restart there is Sapir's decision.

> **Why CLI instead of Deploy Hooks?** Railway's Deploy Hooks feature
> isn't available on our plan. The CLI works on every plan.
>
> **Why two tokens?** Railway project-scoped tokens on our plan are
> restricted to a single environment within the project — one token can
> redeploy production OR staging, never both. So the workflow needs two
> secrets, one per environment. Both come from the same Railway project
> (`believable-tenderness`), generated from the matching environment view.

```
merge PR → main                        merge PR → staging
   │                                       │
   ├──▶ Vercel GitHub integration          ├──▶ Vercel GitHub integration
   │    ──▶ mehamakor.co.il                │    ──▶ staging.mehamakor.co.il
   │    (already wired, no workflow)       │    (already wired, no workflow)
   │                                       │
   └──▶ .github/workflows/deploy.yml       └──▶ .github/workflows/deploy.yml
        production job, gated by ref            staging job, gated by ref
        env:                                    env:
          RAILWAY_TOKEN=$PROD_TOKEN               RAILWAY_TOKEN=$STAGING_TOKEN
          RAILWAY_ENVIRONMENT=production          RAILWAY_ENVIRONMENT=staging
        npm i -g @railway/cli                   npm i -g @railway/cli
        railway_ensure_deployed.py $SHA $SVC…   railway_ensure_deployed.py $SHA $SVC…
```

Both jobs read the same `RAILWAY_SERVICE_NAME` variable (defaults to
`FoodMamkor` if unset). Each job sources its own token secret as the
local `RAILWAY_TOKEN` env var because the Railway CLI auto-reads
whatever is in `RAILWAY_TOKEN` — only the source secret name differs
per job. Environment selection is plumbed through the
`RAILWAY_ENVIRONMENT` env var rather than a `--environment` CLI flag,
because the current Railway CLI does not accept `--environment` as a
flag on `redeploy` (it errors with `unexpected argument '--environment'
found`). Same end result, just plumbed via env instead of flag.

### One-time setup

There are **two secrets** to add (one per environment) and **one
variable** (the service name, optional — defaults to `FoodMamkor`).

#### 1. Generate the production token

1. Open <https://railway.app/dashboard> → **believable-tenderness**
   project → switch to the **production** environment (top-left
   environment selector).
2. **Settings → Tokens → New Token**.
3. Name it `github-actions-deploy`.
4. Copy the token immediately — Railway shows it once.

This token is scoped to the believable-tenderness project AND the
production environment only. It cannot touch staging or any other
project. Small blast radius.

#### 2. Generate the staging token

1. Same project — switch to the **staging** environment via the
   top-left environment selector.
2. **Settings → Tokens → New Token**.
3. Name it `github-actions-deploy` (same name is fine — Railway scopes
   them by environment, not by name).
4. Copy the token immediately.

#### 3. Add both tokens as GitHub repository secrets

> ⚠️ **Repository secrets, not Environment secrets.** GitHub has two
> secret scopes that look similar. The workflow only sees Repository
> secrets (no `environment:` declaration on either job). If you put
> these under Settings → Environments → `<env>` → Environment secrets,
> the workflow will see empty strings and fail-soft. Make sure both
> tokens are added as Repository secrets, not Environment secrets.

1. Open <https://github.com/levismadar80-ship-it/foodmamkor/settings/secrets/actions>.
2. **New repository secret** → Name: `RAILWAY_PRODUCTION_TOKEN`. Value:
   paste the production token from step 1. Save.
3. **New repository secret** again → Name: `RAILWAY_STAGING_TOKEN`.
   Value: paste the staging token from step 2. Save.
4. The secret names **must** match exactly — the workflow reads
   `${{ secrets.RAILWAY_PRODUCTION_TOKEN }}` and
   `${{ secrets.RAILWAY_STAGING_TOKEN }}`.

#### 4. (Optional) Set the Railway service name as a GitHub *variable*

The CLI's `--service` flag needs the **service name** as it appears in
Railway. The service is the deployable thing inside the project (the
backend FastAPI service, not the Postgres database). Defaults to
`FoodMamkor`; only set this variable if your service is named
something else.

1. Same page as above, switch to the **Variables** tab:
   <https://github.com/levismadar80-ship-it/foodmamkor/settings/variables/actions>.
2. **New repository variable** → Name: `RAILWAY_SERVICE_NAME`. Value: the
   exact service name from Railway → believable-tenderness project →
   service list.
3. Why a *variable* instead of a secret: service names aren't sensitive,
   and variables are visible in the Actions log which makes debugging
   easier ("did we target the right service?").
4. **If your service is named `FoodMamkor`** (the default), skip this
   step entirely.

#### 5. Verify it works

The two deploy jobs run only on a push, so the next merge is the test:

1. Open <https://github.com/levismadar80-ship-it/foodmamkor/actions/workflows/deploy.yml>
   and the run of that push.
2. The job of the matching environment ends after a few minutes, with one line
   per service:
   ```
   FoodMamkor: up on <short-sha>
   ```
3. Repeat for the *other* branch — both tokens need an independent test.
   A working production token tells you nothing about whether the staging
   token works, because they're separately scoped.

If the CLI step fails with `Service "FoodMamkor" not found` (or similar),
the `RAILWAY_SERVICE_NAME` variable doesn't match the actual service.
Update it in **Settings → Variables** and re-run — no code edit needed.

If the CLI step fails with an auth error like `403 Forbidden` or
`token does not have access to environment <env>`, the wrong token is
in the wrong slot. Verify each secret value matches the environment it
was generated for in Railway.

If the CLI step fails with `error: unexpected argument '--environment'
found`, you're on a Railway CLI version that doesn't accept
`--environment` as a `redeploy` flag. The current workflow already
plumbs environment selection through the `RAILWAY_ENVIRONMENT` env var
instead, so this error shouldn't surface — but if it does, check that
the workflow file actually uses the env-var pattern and not the flag
pattern. We hit this exact failure mode early in the wire-up; the fix
was to drop `--environment` from the CLI command and set the env var
on each job.

### Behavior details

- **Fail-soft when a token is missing.** Each job has its own missing-secret
  guard: the production job fail-softs on missing `RAILWAY_PRODUCTION_TOKEN`,
  the staging job on missing `RAILWAY_STAGING_TOKEN`. Either job can be
  unconfigured without affecting the other — useful if you want to wire up
  one environment first and the other later.
- **Fail-loud when the CLI errors.** A CLI error (bad token, wrong service
  name, Railway outage, network failure) is tried again for up to eight
  minutes. A service that is still not up on the commit by then, or whose build
  failed, ends the job red with the reason. Re-running does not rebuild a
  failed build: fix it and use "Deploy Latest Commit", or push the fix.
- **Branch gating.** Each job has an `if: github.ref == 'refs/heads/<branch>'`
  guard. A push to `main` runs only the production job; a push to
  `staging` runs only the staging job. The other job is skipped — no
  wasted runner minutes, and the Actions log shows exactly which
  environment ran.
- **PR runs cancel superseded ones (MEH-3200, 09/12/2026).** A
  workflow-level `concurrency:` block groups `pull_request` runs per PR
  (`deploy-pr-<number>`, cancel-in-progress), so a new commit cancels the
  old commit's run instead of queueing behind it. Push and manual runs get
  `deploy-<run_id>` and are never cancelled. Patch:
  `docs/ci/deploy-pr-concurrency.patch.md`.
- **Per-job concurrency (MEH-485).** Each of the 5 jobs also declares
  its own concurrency group:
  - `production` → `${{ github.workflow }}-production-${{ github.ref }}`,
    `cancel-in-progress: false` — back-to-back `main` pushes serialize,
    they do **not** abort an in-flight Railway deploy (data integrity).
  - `staging` → same shape, scoped to `staging` ref, also
    `cancel-in-progress: false`.
  - `lint`, `api-contract-static`, `api-contract-probe-staging` →
    `${{ github.workflow }}-<job>-${{ github.head_ref || github.ref }}`
    with `cancel-in-progress: true` (CI checks; fresh run wins on
    force-push or back-to-back pushes).
  Production and staging are still in different groups, so promoting
  `staging → main` doesn't lose the in-flight staging deploy. The
  practical change vs. the pre-MEH-485 single workflow-level block:
  back-to-back same-branch deploys now queue serially instead of
  cancelling the in-flight one.
- **No manual trigger.** "Run workflow" skips both deploy jobs: they run only
  on a push. To deploy by hand use "Deploy Latest Commit" in Railway, or
  re-run the job of the push itself.
- **`--yes` flag** is passed to `railway redeploy` to skip the
  interactive confirmation prompt. Without it the CLI hangs in CI
  forever (no TTY to confirm against).

### Disabling temporarily

If Railway is having an outage on a specific environment and you want
to stop the matching job from spamming errors on every merge, **delete
the matching token secret** in GitHub Settings → Secrets and variables →
Actions:

- Outage on production only → delete `RAILWAY_PRODUCTION_TOKEN`
- Outage on staging only → delete `RAILWAY_STAGING_TOKEN`
- Both → delete both

The matching job(s) fall back to fail-soft warning, leaving merges alone.
Re-add the secret(s) once Railway is healthy. **You can disable just one
environment without affecting the other** — that's the main reason for
two separate secrets. Don't disable the workflow at the file/UI level —
re-enabling later usually slips through the cracks.

### Rotating a token

Generate a new token in Railway (from the matching environment view),
then update the corresponding secret (`RAILWAY_PRODUCTION_TOKEN` or
`RAILWAY_STAGING_TOKEN`) in GitHub Settings → Secrets and variables →
Actions. Old token continues to work until you delete it in Railway,
so there's a brief overlap window.

### Why not run pytest / playwright in this workflow?

This workflow is intentionally **only** about kicking Railway. CI for tests
will live in a separate workflow file when it's set up, so the deploy
trigger keeps a single, obvious responsibility. Conflating "run tests" and
"trigger redeploy" in one job means a flaky test would block legitimate
deploys, which is exactly the opposite of what we want.

---

## E2E CI — Playwright against Vercel preview

The workflow at [`.github/workflows/e2e.yml`](../.github/workflows/e2e.yml)
runs Playwright tests against each PR's Vercel preview URL.

### Two CI modes — public / private (MEH-3453)

Every job in `.github/workflows/` picks its runner per run. **Private** = the
repo is private, or the repo variable `CI_MODE` is `private` (Settings →
Secrets and variables → Actions → Variables); **public** otherwise.

| | Public | Private |
|---|---|---|
| Runner | `ubuntu-latest` | `self-hosted` (the runner on Sapir's PC) |
| E2E on a PR | by paths or `run-e2e`, 4 shards | only with `run-e2e`, 2 shards |
| E2E on push to staging | the main paths, 1 shard; the whole suite, 3 shards, while staging is not green (MEH-4467) | none |
| Nightly 01:30 UTC | Chromium + WebKit, skipped when staging is unchanged since a green run (MEH-3507) | Chromium, same skip |
| WebKit | nightly | weekly, Sunday 02:30 UTC |
| WebKit core, blocking (MEH-3153) | nightly + every `run-e2e` PR; after a push to staging only the main paths (MEH-4467) | every `run-e2e` PR only |
| Burn-in of changed specs, non-blocking (MEH-4371) | every PR: the specs it adds or changes (at most 3) ×10, desktop + mobile, retries 0 | none |
| pytest / vitest | 3 pytest shards, 4 vitest shards | 1 shard each |
| Uptime probe (`uptime.yml`) | `ubuntu-latest` | `ubuntu-latest` too (MEH-4071): a probe must not wait behind CI or depend on the PC being on |

In private mode a red staging is seen only by the nightly run, so
`Staging health` (rule 41) can lag a staging break by up to a day. The jobs'
`if:` conditions match the two cron strings verbatim: changing a cron in
`e2e.yml` means changing the conditions that name it.

### Resetting staging data (MEH-3630 · MEH-3631)

`backend/scripts/reset_staging.py` empties every table except reference data
(`KEEP_TABLES`: `alembic_version`, `alembic_lineage`, `categories`, `cities`,
`admin_checklist_items`, `admin_settings`, `static_pages`) in one `TRUNCATE`,
then runs the same seed chain as a PR's E2E backend
(`scripts/e2e/start-local-backend.sh:66-72`). It refuses unless the database
is local, or `RAILWAY_ENVIRONMENT=staging` with neither `ENV` nor
`RAILWAY_ENVIRONMENT` set to `production`.

Railway → backend service (staging) → Console, `cwd=/app`:

```bash
/app/.venv/bin/python scripts/reset_staging.py            # dry run: rows per table
/app/.venv/bin/python scripts/reset_staging.py --confirm  # wipe + seed
```

It also refuses when the database URL is the one in `DATABASE_URL_PRODUCTION`,
and refuses to wipe while any `DEMO_*_PASSWORD` is unset. **What the guard
cannot see:** a tunnel (`railway connect`, ssh) to another database shows up
as `localhost` and passes the host check — never point a local
`DATABASE_URL` at a tunnel and run this.

The last step copies the published businesses from the live site's public pages
(docs/SEED_COVERAGE.md "Copies of the published businesses"). When the live site
does not answer, the reset still ends well, with the demo businesses alone.

Before the first `--confirm`, take a backup of staging (`docs/BACKUPS.md`).
If a seed step fails after the wipe, the script says so and exits 1: the
database is empty or half-seeded until `--confirm` runs again cleanly.

What disappears with the wipe: every account and session (the E2E run logs in
again by itself), admin passkeys and recovery codes, and every id (`RESTART
IDENTITY`). The admin from `ADMIN_EMAIL` comes back with `ADMIN_PASSWORD` only
when both are set (seed_data.py); the three QA accounts come back with the
`DEMO_*_PASSWORD` values. Cloudinary images are not deleted
(`backend/scripts/cleanup_cloudinary_orphans.py`).

**Weekly, by itself (MEH-3630).** On staging only (`RAILWAY_ENVIRONMENT=staging`,
`ENV` not `production`) the backend's scheduler runs the same `--confirm`
every Saturday 23:00 UTC (Sunday 01:00/02:00 Israel, 2.5 h before the nightly
E2E run) — `backend/app/services/staging_reset_job.py`. A Postgres advisory
lock lets one process run it when several replicas or workers registered the
job. A failure is reported to Sentry (`task=staging_weekly_reset`) and leaves
the database as the script left it (see above). Nothing registers it locally,
in CI or in production.

### Staging QA auth fixtures (MEH-1241 · MEH-1528)

Playwright can drive a logged-in **producer**, **consumer**, and **admin**
session against staging, so UI behind login (e.g. the account menu, the admin
panel) is QA'd automatically instead of manually. Three moving parts:

1. **Seed accounts (staging DB).** `backend/scripts/seed_demo_business.py`
   owns three known-password QA users — `demo-owner@example.com` (role
   `producer`, linked to the `/ruach-hasadeh` demo), `demo-consumer@example.com`
   (role `consumer`), and `demo-admin@example.com` (role `admin`, **no**
   producer linkage — MEH-1528). The every-state seed (MEH-3761,
   `_seed_every_state.py`) also creates `state-*@example.com` accounts (blocked,
   unverified, buyers, reviewers, business owners) with random passwords that
   nobody signs in with; they exist only so each status has a row. Their passwords come from the env vars
   **`DEMO_OWNER_PASSWORD`** / **`DEMO_CONSUMER_PASSWORD`** /
   **`DEMO_ADMIN_PASSWORD`** (set on the Railway staging backend + GitHub Actions
   secrets, same values). To (re)apply them **non-destructively** — no
   producer/review/product rows touched, unlike `--refresh` — run by Sapir
   against staging only. **Two routes, pick one:**

   > **Path rule — the `backend/` prefix belongs to exactly one of these two.**
   > `Dockerfile:40` is `COPY backend/ .` into `WORKDIR /app` (`Dockerfile:14`),
   > so **inside the container `/app` *is* `backend/`** — there is no
   > `/app/backend/`. In the console drop the prefix; from a local checkout keep
   > it. Pasting route B into the console gives
   > `python: can't open file '/app/backend/scripts/…': No such file or directory`.

   **A. Railway Console (in-container, `cwd=/app`)** — no `backend/` prefix, and
   the `railway` CLI does not exist inside the container:

   ```bash
   # Railway → service → Console (already at /app). The packages live in
   # /app/.venv; a bare `python` fails with No module named 'sqlalchemy'.
   /app/.venv/bin/python scripts/seed_demo_business.py --sync-users
   ```

   **B. Local machine with the Railway CLI, from the repo root:**

   ```bash
   railway run python backend/scripts/seed_demo_business.py --sync-users
   ```

   Both hit the staging DB (route B via the CLI's env injection; route A is
   already inside the staging service). The script's `_assert_not_production()`
   refuses any non-staging host. Idempotent; aborts loudly if **any** of
   `DEMO_OWNER_PASSWORD` / `DEMO_CONSUMER_PASSWORD` / `DEMO_ADMIN_PASSWORD` is
   unset. Expected output:
   `Synced QA users: demo-owner@example.com (password reset),
   demo-consumer@example.com (created), demo-admin@example.com (created). …`

   **Golden-path personas (MEH-2897).** The Playwright `golden` project
   (docs/TESTING.md) logs in as seven separate accounts, `golden-*@example.com`.
   They use the **same three secrets** (no new one): businesses and the
   organizer `DEMO_OWNER_PASSWORD`, the customer `DEMO_CONSUMER_PASSWORD`, the
   admin `DEMO_ADMIN_PASSWORD`. Sapir seeds them on staging, by the same two
   routes, with `--golden` instead of `--sync-users`:

   ```bash
   # A. Railway Console (staging backend service, cwd=/app)
   /app/.venv/bin/python scripts/seed_demo_business.py --golden
   # B. Local machine with the Railway CLI linked to staging, from the repo root
   railway run python backend/scripts/seed_demo_business.py --golden
   ```

   It creates only what is missing and resets the seven passwords, so it is safe
   to re-run. It does not touch the demo business, and the default seed run
   (CI's) never creates the personas. Same `_assert_not_production()` guard;
   aborts if any of the three secrets is unset. Expected output:
   `Golden personas: created 7, re-dated 4 events/experiences, password reset on 0 existing (…)`. Every run also moves the golden markets, the G2 event and the experience back to today + their offset, so their dates never go stale.

2. **globalSetup provisions storageState.** `frontend/e2e/global-setup.ts` logs
   each role in via `POST /api/auth/login` and writes
   `frontend/e2e/.auth/{producer,consumer,admin}.json` — **one file per role,
   never shared** (the JWT lands in `localStorage["token"]`, where the SPA reads
   it). These files embed a **live JWT** and are **gitignored**
   (`frontend/.gitignore` → `e2e/.auth/`) — never committed. globalSetup
   **no-ops on a localhost baseURL _only when no `DEMO_*_PASSWORD` is set_** (the
   default unauthenticated suite); with the passwords set against a **seeded
   local full stack** it provisions all three roles locally too (MEH-1528, the
   end-to-end verification path). On a **remote** target it **throws** on a
   missing password env, a missing Vercel bypass secret, or a failed login.
   After the owner login it also refills the demo group buy: when
   `GET /group-buys` is empty it creates one as the owner, deadline 14 days
   ahead (`frontend/e2e/live-group-buy.ts`, MEH-4065). That is the only write in
   globalSetup; a failure is a warning, never a throw. Two shards that start
   together can both see the list empty and both create one; that is accepted.

   > **File-name note (MEH-1528):** the state files live at `e2e/.auth/`, not a
   > separate `playwright/.auth/`, and the owner file is `producer.json` (its app
   > `role` is `producer`; the account is `demo-owner@example.com`). The existing
   > MEH-1241 setup already owns this location/naming and is gitignored + wired
   > into `playwright.config.ts`; MEH-1528 extends it (adds `admin.json`) rather
   > than forking a parallel directory.

3. **A spec opts into a role** — no per-spec login code:

   ```ts
   import { test } from "@playwright/test";
   test.use({ storageState: "e2e/.auth/admin.json" }); // or producer.json / consumer.json
   ```

   The proof spec `frontend/e2e/flows/25-role-reachability.spec.ts` uses all
   three: it asserts **admin reaches `/admin`**, the **owner is bounced to
   `/login` from `/admin` yet reaches `/producer/dashboard`**, and the
   **consumer is bounced from both** — proving the roles are distinct identities,
   not three copies of one login.

**Where these run:** only against a real staging/preview target —

```bash
cd frontend
TEST_URL=https://staging.mehamakor.co.il \
DEMO_OWNER_PASSWORD=… DEMO_CONSUMER_PASSWORD=… DEMO_ADMIN_PASSWORD=… \
VERCEL_AUTOMATION_BYPASS_SECRET=… \
npx playwright test e2e/flows/25-role-reachability.spec.ts
```

> **⚠️ Sapir action (MEH-1528):** `DEMO_ADMIN_PASSWORD` is a **new** secret. It
> must be set (a) on the Railway **staging** backend service and (b) as a GitHub
> Actions secret **and wired into the E2E job env** in `.github/workflows/e2e.yml`
> (CC-deny, MEH-671), alongside the existing `DEMO_OWNER_PASSWORD` /
> `DEMO_CONSUMER_PASSWORD`. Until it is wired, `global-setup` throws on the
> staging/preview E2E run (the admin login has no password) — the non-required
> E2E gate goes red, no required gate is affected.

#### Role → env var → state file (MEH-1528)

| Role | Seed account | Password env var | storageState file |
|---|---|---|---|
| producer (owner) | `demo-owner@example.com` | `DEMO_OWNER_PASSWORD` | `e2e/.auth/producer.json` |
| consumer | `demo-consumer@example.com` | `DEMO_CONSUMER_PASSWORD` | `e2e/.auth/consumer.json` |
| admin | `demo-admin@example.com` | `DEMO_ADMIN_PASSWORD` | `e2e/.auth/admin.json` |

All three are **staging-only** (dev/local seeding is fine; the seed's
`_assert_not_production()` refuses production, and ADR-029's
`check_no_demo_data.py` flags any `@example.com` / `DEMO`-marked row that leaks
to prod). Passwords are read from env at setup time only — never written to a
file, commit, log, or test output.

#### Dietary-scope demo producers (MEH-1528, Component B)

The same seed inserts three **approved, public** demo producers so the dietary
QA checks have data with **no login at all** (they populate the MEH-1508 scope
columns; `_assert_not_production()` + the `DEMO` admin-note keep them
staging-only). Idempotent per-slug; obviously demo (`דמו QA — …`):

| Slug | `gluten_free_facility` | `vegan_scope` | `vegetarian_scope` |
|---|---|---|---|
| `demo-diet-dedicated` | `dedicated` | `all` | `all` |
| `demo-diet-shared` | `shared` | `some` | `some` |
| `demo-diet-unknown` | `unknown` | `all` | `some` |

→ the public gluten row is testable across **all three** facility states, and
the chunk-3 "100%" vegan/vegetarian chips have both an `all` and a `some`
producer to gate on.

**`VERCEL_AUTOMATION_BYPASS_SECRET` is required for any `TEST_URL` staging/preview
run.** `staging.mehamakor.co.il` sits behind **Vercel Deployment Protection** —
without this header a request 302-redirects to `vercel.com/sso-api` and never
reaches the backend (so both the globalSetup login and the spec's page
navigations would fail). Get it from **Vercel → Settings → Deployment Protection
→ Protection Bypass for Automation** (it's the `VERCEL_AUTOMATION_BYPASS_SECRET`
system env var). `globalSetup` sends it once, with no redirects, to get Vercel's host-only
`_vercel_jwt` bypass cookie. It writes the cookie to `e2e/.auth/bypass.json`, the
default `storageState` in `playwright.config.ts`, and into each role's state, so
the browser never sends the secret (MEH-3629). It used to sit in
`extraHTTPHeaders`, which reaches every host a page loads (MEH-3607).
globalSetup **throws** on a remote target when it's unset. **Rotating** the secret
(regenerate in that same Vercel setting) requires a **redeploy** before the new
value takes effect. Never commit or log the value.

> **Env-name (MEH-1241):** `VERCEL_AUTOMATION_BYPASS_SECRET` is the **canonical**
> name (globalSetup reads it; `playwright.config.ts` no longer does, MEH-3607). The legacy job-export alias `VERCEL_BYPASS_SECRET` is still read as
> a **fallback**, so older CI wiring keeps working — but export the
> canonical name for new setups.

They do **not** run in the default CI E2E job, which targets a local
`next start` (`PLAYWRIGHT_BASE_URL=http://localhost:3000`, MEH-1044) where the
seeded accounts don't exist — there globalSetup logs a skip and returns. The
existing admin fixture (`SMOKE_ADMIN_*` → `POST /auth/login` in
`e2e/flows/19,20`) is separate and unchanged.

### How it works (current: `deployment_status` trigger)

GitHub Actions fires **only after Vercel signals the preview is ready**
(`deployment_status.state == 'success'` and
`deployment_status.environment` starts with `"Preview"`). The preview URL
is a first-class event field — no polling, no comment-regex parsing:

```yaml
TEST_URL: ${{ github.event.deployment_status.target_url }}
```

The job checks out `github.event.deployment.sha` (the exact deployed commit,
not HEAD) and runs Playwright with Chromium only (`timeout-minutes: 15`).
Production deployments (`environment: "Production"`) are skipped by the
`if:` condition.

### Why we switched from the previous `pull_request` trigger

The previous trigger polled for the Vercel bot PR comment and extracted the
URL with a regex (`\[Preview\]\(https://...\)`). The regex never matched the
actual Vercel comment format, so all 20 poll attempts (5 min each ×15 s)
exhausted silently — every job exited 1 regardless of PR content. This
produced a permanent `failure` status on every PR in 5 min 55 s, mistaken
for a stuck/hung job (MEH-212, confirmed on PRs #234 and #236).

### Fallback: `repository_dispatch` if `deployment_status` stops firing

Vercel 2026 recommendation for repos where `deployment_status` events don't
appear in Actions (e.g. certain GitHub App integration modes): configure a
**Vercel deployment webhook** that fires a `repository_dispatch` event.

**To switch to the fallback:**

1. **Vercel → Project → Settings → Webhooks → Add:**
   - URL: `https://api.github.com/repos/levismadar80-ship-it/FoodMamkor/dispatches`
   - Event: `deployment-ready`
   - Header: `Authorization: Bearer <GitHub PAT with `repo` scope>`
   - Body template (Vercel webhook variables):
     ```json
     {
       "event_type": "vercel.deployment.success",
       "client_payload": {
         "url": "{DEPLOYMENT_URL}",
         "branch": "{GIT_BRANCH}"
       }
     }
     ```

2. **Change the trigger in `e2e.yml`:**
   ```yaml
   on:
     repository_dispatch:
       types: [vercel.deployment.success]
   ```

3. **Replace `TEST_URL` and `if:` condition:**
   ```yaml
   # in the job-level if:
   if: github.event.client_payload.branch != 'main'

   # in the Run E2E tests step env:
   TEST_URL: ${{ github.event.client_payload.url }}
   ```

4. **Checkout the right commit** — `github.event.deployment.sha` is
   unavailable on `repository_dispatch`; use `github.sha` or parse the
   commit from the payload.

**Required secret:** a GitHub PAT with `repo` scope. Add it in
Vercel's webhook configuration (`Authorization` header). The
`deployment_status` approach needs only `GITHUB_TOKEN` — no PAT.

---

## 0. Prerequisites

- [ ] GitHub repo pushed, with branch `main` as the deploy branch
- [ ] Accounts: [Vercel](https://vercel.com), [Railway](https://railway.app),
      [Cloudinary](https://cloudinary.com), [Google Cloud Console](https://console.cloud.google.com)
- [ ] Domain purchased: `mehamakor.co.il` (nameservers on Vercel)
- [ ] Google OAuth Client ID:
      `591935721343-jjrco2vpmok72to1fm8rq1ss0i2s0cj7.apps.googleusercontent.com`

---

## 1. Railway — PostgreSQL (stock, no PostGIS)

Railway's default Postgres plugin is **all you need**. The backend uses the
Haversine formula in plain SQL (`cos`, `sin`, `acos`, `radians`) against
the `producers.lat` / `producers.lng` float columns — no PostGIS, no
geometry types, no manual extension step.

### 1.1 Create the database service

1. Railway Dashboard → **New Project** → **Deploy PostgreSQL**.
2. Rename the service to `mehamakor-db`.
3. Open the service → **Variables** tab — confirm `DATABASE_URL` exists.

### 1.2 Enable `uuid-ossp` (auto-handled)

The only extension we need is `uuid-ossp`, and the backend creates it
automatically on first boot from `backend/init_db.sql`. You don't have to
run anything manually.

`pg_trgm` (search spelling correction, MEH-1665) comes from an Alembic revision
(`b7d3e9a1c5f2`), applied on boot like every other one. It is a trusted extension
(PostgreSQL 13+), so the app's own role can create it; nothing to run by hand.

### ✅ Verify

- Service status is **Active** in the Railway dashboard.
- `DATABASE_URL` is visible under **Variables**.

> **Why not PostGIS?** We used to have a `location GEOMETRY(POINT, 4326)`
> column. It was dead code — never read, never written — and blocked
> deployment on vanilla Railway. It has been removed. See commit history
> for the Haversine migration.

### 1.3 Two database roles — the app cannot change the schema (MEH-3307)

The backend and the migrations can connect as two different Postgres roles:

| Who | Variable | Role | Can |
|---|---|---|---|
| The app (every request, every job) | `DATABASE_URL_<ENV>`, else `DATABASE_URL` | `app_runtime` | read and write rows, `SET ROLE mcp_reader` for the chat tools |
| The migrations at boot (`backend/scripts/migrate_on_boot.py`, `alembic/env.py`) | `MIGRATION_DATABASE_URL` | the schema owner (Railway's `postgres`) | everything |

`MIGRATION_DATABASE_URL` unset → the migrations use the app's URL, as before
(`app/database.py::migration_database_url`). It must be a direct connection
with no `options` of its own: `alembic/env.py` sends `-c lock_timeout=5s`
(MEH-4275), which replaces any in the URL and which a transaction pooler would
refuse. **A boot can now fail with `canceling statement due to lock timeout`**:
a migration waited more than 5 s for a table lock. Railway keeps the previous
deployment serving and retries the boot (`.railway/railway.ts`, up to 10 times); the
fix for a revision that must wait is in docs/MIGRATIONS.md "נעילות". The SQL for the role is printed by
`python backend/scripts/app_runtime_role.py`; `tests/test_meh3307_app_runtime_role.py`
runs that same SQL on a database migrated to head and checks that the role
writes rows and that every kind of DDL is refused.

**Order, per environment (staging first, then production).** Each step can be
undone by restoring the previous variable value in Railway. `<db>` below is the
Postgres service's name as Railway shows it in that environment (§1.1 names it
`mehamakor-db`); a wrong name in a `${{…}}` reference resolves to nothing, so
copy it from the service.

1. The code is deployed with no variable changed. Nothing changes.
2. On the backend service, add `MIGRATION_DATABASE_URL` as a reference to the
   owner URL the service uses today (`${{<db>.DATABASE_URL}}`). Redeploy, and
   do not go on until the boot log shows `running \`alembic upgrade head\``
   (or `database at <head>`) and the app is up: that is the proof the new
   variable connects.
3. On the Postgres service, add `APP_RUNTIME_PASSWORD` with Railway's
   generator (`${{secret(40)}}`). In the Postgres service's query tab, run the
   printed SQL with that value in place of the placeholder. The value is never
   pasted anywhere else. Run it as the same role `MIGRATION_DATABASE_URL`
   logs in as (Railway's `postgres`, which is what the query tab uses): the
   default privileges below cover only tables that role creates later.
4. On the backend service, change the app URL variable (the one it has set:
   `DATABASE_URL_STAGING` / `DATABASE_URL_PRODUCTION`, else `DATABASE_URL`) to
   `postgresql://app_runtime:${{<db>.APP_RUNTIME_PASSWORD}}@${{<db>.PGHOST}}:${{<db>.PGPORT}}/${{<db>.PGDATABASE}}`.
   Redeploy.
5. Check: `/health` 200, a sign-in, one write (a favourite). A
   `permission denied` in the backend log is the role missing a grant: put
   the old URL back (step 4) and report it.

**What stays on the owner URL:** the backup cron service
(`scripts/backup_production_db.py`) has its own variable and is not changed.
**Connections:** the migration step opens its connections once at boot, so
the split does not change how many the app holds; `SHOW max_connections` in
production is recorded on MEH-3307.

**A new migration needs nothing extra:** the grants include
`ALTER DEFAULT PRIVILEGES`, so a table or sequence the owner creates later is
readable and writable by `app_runtime` at once, as long as the migrations log
in as the role that ran the SQL (step 3). A migration that creates a table as
some other role would need its own `GRANT`. Staging and production are
separate Postgres services, so each has its own `app_runtime` and password.

---

## 2. Railway — Backend (FastAPI)

### 2.1 Why the previous build failed (historical)

The error `Error creating build plan with Railpack` used to happen because:

1. The repo root contains **both** `frontend/` and `backend/`, so Railway's
   auto-detector couldn't decide which project to build.
2. Railpack (Railway's new default) doesn't understand monorepo layouts.
3. Our Dockerfile + `railway.json` were nested under `backend/`, which
   Railway only finds if you set Root Directory = `backend` manually.

**Fix (now committed):** `/Dockerfile` lives at
the **repo root**. The Dockerfile uses `COPY backend/ .` so the
backend-only image is built from a repo-root build context — deps are
installed via `uv sync --frozen` from `backend/uv.lock` (see §9). You
do **not** need to set a Root Directory in Railway anymore — just import
the repo and it works.

### 2.2 Create the backend service

1. In the same Railway project → **New** → **GitHub Repo** → select
   `levismadar80-ship-it/foodmamkor`.
2. After the service is created, open **Settings**:
   - **Root Directory:** leave blank (use the repo root)
   - **Branch:** `main` (or your deploy branch)
   - **Watch Paths:** leave empty (`.railway/railway.ts` sets none).
3. Under **Build**:
   - **Builder:** `Dockerfile` — set by `.railway/railway.ts` (`railway config
     apply`); no manual setting required.
4. Save. Do **not** redeploy yet — set env vars first.

### 2.3 Backend environment variables

Open **Variables** tab. Add each of these (paste as key=value pairs using
"Raw Editor"). See [`backend/.env.example`](../backend/.env.example) for the
authoritative list.

```bash
# Auto-linked — do NOT set manually if you click "Add Reference → Postgres"
DATABASE_URL=${{mehamakor-db.DATABASE_URL}}

# Generate locally:  python -c "import secrets; print(secrets.token_urlsafe(64))"
SECRET_KEY=<paste generated secret>
ALGORITHM=HS256
# MEH-326: 15-min access token (was 1440/24h pre-MEH-326). Paired with a
# 14-day HttpOnly refresh cookie; the frontend interceptor rotates silently.
# Changing these values requires a Railway service restart:
# Settings → Variables → save → container auto-restarts within seconds.
ACCESS_TOKEN_EXPIRE_MINUTES=15
REFRESH_TOKEN_EXPIRE_DAYS=14

GOOGLE_CLIENT_ID=591935721343-jjrco2vpmok72to1fm8rq1ss0i2s0cj7.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=<the same client's secret; MEH-3690>

CLOUDINARY_CLOUD_NAME=<from cloudinary dashboard>
CLOUDINARY_API_KEY=<from cloudinary dashboard>
CLOUDINARY_API_SECRET=<from cloudinary dashboard>

# MEH-4190: image copies in Cloudflare R2. Token: R2 → Manage API tokens,
# Object Read & Write on mehamakor-images only. Unset = no copies.
R2_ACCOUNT_ID=<cloudflare account id>
R2_IMAGES_ACCESS_KEY_ID=<from the R2 API token>
R2_IMAGES_SECRET_ACCESS_KEY=<from the R2 API token>
R2_IMAGES_BUCKET=mehamakor-images

# Anthropic (home-product moderation + chat widget). Required for the
# moderation flow to actually hit Claude — without it, moderation
# fail-opens to APPROVED and the chat widget returns a friendly Hebrew
# "offline" message (see CLAUDE.md AI fail-open rule). ANTHROPIC_MODEL
# defaults to claude-opus-4-6 in config.py; override only if Opus is
# unavailable and you want to fall back to Haiku.
ANTHROPIC_API_KEY=<from console.anthropic.com>
ANTHROPIC_MODEL=claude-opus-4-6

# Public contact-form inbox (POST /contact). The April 2026 canonical
# value is levismadar80@gmail.com — the founder's Gmail, which also
# hosts the SMTP_USER credentials so the From: header matches. Falls
# back to ADMIN_EMAIL when unset. If SMTP is unconfigured, the
# submission is still persisted to contact_messages (fail-open).
CONTACT_EMAIL=levismadar80@gmail.com

# Email — Resend HTTP API (Railway blocks SMTP ports 25/465/587, so all mail
# goes through Resend). REQUIRED for any email to send. The key must belong to
# a Resend account where the sending domain (mehamakor.co.il) is verified
# (SPF+DKIM). If unset, every verification/reset/welcome email is SILENTLY
# skipped (fail-open in backend/app/services/email.py) — the user still sees a
# "check your email" ack but nothing sends. Boot fails loud when this is missing
# on staging/production (MEH-1164 guard in backend/app/startup.py).
RESEND_API_KEY=<from resend.com — account with mehamakor.co.il verified>
# Optional sender header; defaults to "מהמקור <noreply@mehamakor.co.il>".
# Override only to send from a different address on the same verified domain.
EMAIL_FROM_ADDRESS=מהמקור <noreply@mehamakor.co.il>

# LEGACY / removable — SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASSWORD are
# DEAD: no code reads them since the smtplib→Resend migration (MEH-150 / PR #335,
# ADR-002) deleted the SMTP_* fields from config.py. Verified 2026-07-17 (MEH-1164
# docs step): zero consumers under backend/. If they still exist in Railway they
# can be removed (do this yourself in the Railway UI — CC never touches Railway).

FRONTEND_URL=https://mehamakor.co.il
```

> Twilio / SMTP / Apple keys are optional for first launch — leave blank and
> the matching features degrade gracefully.

**Linking DATABASE_URL_PRODUCTION properly (MEH-408 Phase 3):**

The backend now reads `DATABASE_URL_PRODUCTION` (production) and
`DATABASE_URL_STAGING` (staging) instead of the bare `DATABASE_URL`. The old
`DATABASE_URL` name is still accepted as a deprecated fallback (a warning is
logged at startup if the env-specific var is missing).

To link the DB reference for production:
1. Click **+ New Variable** → **Add Reference**.
2. Pick `mehamakor-db` → `DATABASE_URL`. Railway will template it as
   `${{mehamakor-db.DATABASE_URL}}`.
3. **Rename the key** from `DATABASE_URL` to `DATABASE_URL_PRODUCTION`.
4. Repeat for the staging environment using the key name `DATABASE_URL_STAGING`.

**Migration order** (prevents production DB outage during the transition):

- **Step 1:** Merge this PR — the fallback to `DATABASE_URL` stays in place,
  so the existing Railway variable keeps working with no downtime.
- **Step 2:** Add `DATABASE_URL_PRODUCTION` (production env) and
  `DATABASE_URL_STAGING` (staging env) in the Railway dashboard, pointing at
  the same DB reference as the current `DATABASE_URL`.
- **Step 3:** Verify startup logs show no deprecation warning (`"falling back
  to DATABASE_URL"`). Confirm `db_url = …` log line shows the correct host.
- **Step 4:** Only after verification — remove the old `DATABASE_URL` variable
  from Railway. The deprecated fallback is no longer needed.

### 2.4 Deploy

Click **Deploy** (or push a commit to `main`). Watch the build logs — you
should see:

```
[build] Using Dockerfile: Dockerfile
[build] Successfully built image
[deploy] Starting: uvicorn app.main:app --host 0.0.0.0 --port ${PORT}
[deploy] Uvicorn running on http://0.0.0.0:8080
```

### 2.5 Generate a public domain

Service → **Settings** → **Networking** → **Generate Domain**. You'll get
something like `https://foodmamkor-production.up.railway.app`.
**Copy this URL — you'll need it for Vercel.**

> ⚠️ **Critical: also verify the Target Port.** While you're in
> **Settings → Networking**, check the **Target Port** field on the
> public domain row. **It must be `8080`**, not `8000`. Railway injects
> `$PORT=8080` into the container at runtime, the Dockerfile CMD binds
> uvicorn to `${PORT:-8000}` (i.e., `8080` in Railway), and Railway's
> internal router uses the Target Port setting to decide which container
> port to forward traffic to. If Target Port is `8000` (the value
> someone copy-pasted from the Dockerfile's `EXPOSE 8000`, which is
> documentation-only and misleading), traffic hits a port nothing is
> listening on and Railway returns `502` with `X-Railway-Fallback: true`
> on every request — even though the container is healthy and uvicorn
> is running fine on `8080`. We hit this exact failure mode end-to-end
> in production once; it's a 30-second fix in the Railway UI but it can
> burn an hour to diagnose because the symptoms (`502` everywhere, no
> useful logs in the deploy panel since the container itself is fine)
> point at code or env vars instead of network config.

### ✅ Verify

Open in a browser or curl:

```bash
curl https://<your-backend>.up.railway.app/
# → {"message":"מהמקור API - ברוכים הבאים"}

curl https://<your-backend>.up.railway.app/producers
# → [...array of producers...]
```

If the root endpoint returns the welcome JSON **and** `/producers` returns a
(possibly empty) array, the backend is live and the DB connection works.

**Troubleshooting:**
- `502 Bad Gateway` with response header `X-Railway-Fallback: true` →
  Railway's networking Target Port is wrong (probably `8000`). Set it
  to `8080` in **Settings → Networking → Target Port**. See the
  callout above and the §6 gotchas table.
- `500 Internal Server Error` on `/producers?lat=...&lng=...&radius_km=...`
  → the Haversine query tripped on NULL lat/lng; the router already filters
  these out, so check that your producers seed has valid coordinates.
- Cold start hangs → lifespan hook is creating tables + seeding; first boot
  takes ~20 s.
- `psycopg2.OperationalError` → `DATABASE_URL` reference is wrong; re-link
  via **Add Reference**.
- `column "location" does not exist` (old deployments) → the startup
  migration in `app/main.py` drops it automatically; a single restart
  cleans it up.

### 2a. Outbox worker (MEH-3535) — one-time setup, per environment

A second service from the same image that sends the queued emails
(`email_outbox`) and runs the on-site order tick, so a web deploy or crash no
longer drops them and the web service can later run more than one replica.
Staging first, production after a day of clean staging logs.

1. Railway → the environment → **+ New** → **GitHub Repo** → `FoodMamkor`,
   same branch as the backend service (`staging` / `main`).
2. Service name: `outbox-worker`.
3. Its settings come from `.railway/railway.ts` (`outboxWorker`; `railway config
   apply`). It builds the same `Dockerfile` and starts `python -u -m app.worker` — no
   migrations (the backend's boot runs them) and no port.
4. **Settings → Networking**: no public domain.
5. **Variables**: all of the backend service's own variables (reference each
   one, `${{FoodMamkor.NAME}}`, so a rotated key reaches both). The worker
   loads the same `app.config`, so a production boot without `SECRET_KEY`
   stops it exactly as it stops the web; email needs `RESEND_API_KEY` +
   `EMAIL_FROM_ADDRESS`, the order tick the `WHATSAPP_*` ones and
   `PRODUCT_ORDERS_ENABLED`. Not `PORT`, and not `OUTBOX_EXTERNAL_WORKER`.
   **A worker without `RESEND_API_KEY` refuses to start** (log
   `worker_refused_no_resend_key`, exit 1, so Railway shows it crash-looping):
   a keyless dispatcher would leave every row to someone else, unseen. A web
   process without the key leaves each row untouched and stops its batch, so
   a dispatcher that has the key takes it at once. **Outside production also
   set `ADMIN_EMAIL`** (the same reference): there every non-staff recipient is
   redirected to it (MEH-3402), and without it the row is closed as `skipped`.
6. Deploy. **Logs** should show `worker_started`, then `worker_tick` every
   30 s (`ran: ["email_outbox"]`). A redeploy's SIGTERM ends the email batch
   after the row in flight (one Resend call, at most 10 s); the order tick, if
   running, finishes its own batch first.
7. Only then, on the **backend** service: `OUTBOX_EXTERNAL_WORKER=true` and
   redeploy. Its log says `[OUTBOX] OUTBOX_EXTERNAL_WORKER=true — the worker
   service runs them`. Until this step both run the queue, which is safe
   (`SKIP LOCKED`), just redundant.

**Rollback:** remove `OUTBOX_EXTERNAL_WORKER` from the backend (the web
scheduler takes the queue back on its next boot), then stop the worker.
Never the other order: a moment with neither leaves emails waiting, not lost.

---

## 3. Vercel — Frontend (Next.js)

### 3.1 Import the project

1. Vercel Dashboard → **Add New** → **Project** → import
   `levismadar80-ship-it/foodmamkor`.
2. **Framework Preset:** Next.js (auto-detected).
3. **Root Directory:** set to **`frontend`** ← **critical**
4. **Build & Development Settings:** leave everything at **Default** — do NOT
   override Install Command, Build Command, or Output Directory. Vercel's
   Next.js preset handles all of them automatically from
   `frontend/package.json`.

> **Why `frontend`?** The Next.js app lives in `frontend/`. With Root
> Directory = `frontend`, Vercel `cd`s in there, reads `frontend/vercel.json`
> for headers + framework hints, and uses default `npm install` + `next build`
> from that cwd. This is the canonical Vercel monorepo pattern.
>
> **Warning:** Vercel's `rootDirectory` is NOT a valid field inside
> `vercel.json` — it's strictly a Project Setting in the dashboard. Don't try
> to set it in a config file; you have to click it in the UI once per project.
>
> **If you see `cd: frontend: No such file or directory` in the build log:**
> you have a leftover custom Install Command in **Settings → General → Build
> & Development Settings**. Reset it to Default.

### 3.2 Frontend environment variables

Paste these into **Environment Variables** (scope: *Production, Preview,
Development*). See [`frontend/.env.example`](../frontend/.env.example).

```bash
# Use the live Railway backend URL — no trailing slash
BACKEND_URL=https://foodmamkor-production.up.railway.app
NEXT_PUBLIC_API_URL=https://foodmamkor-production.up.railway.app

NEXT_PUBLIC_GOOGLE_CLIENT_ID=591935721343-jjrco2vpmok72to1fm8rq1ss0i2s0cj7.apps.googleusercontent.com
NEXT_PUBLIC_SITE_URL=https://mehamakor.co.il
```

> **Why both `BACKEND_URL` and `NEXT_PUBLIC_API_URL`?** `next.config.js`
> reads `BACKEND_URL` at **build time** to set up the `/api/*` proxy
> rewrite. `NEXT_PUBLIC_API_URL` is used by server components (`sitemap.js`,
> `producer/[id]/page.js`) for direct fetches. They must match.

### 3.3 Deploy

Click **Deploy**. First build takes ~2 min. Watch the build log — you
should see:

```
[next.config] /api/* → https://<your-backend>.up.railway.app
Route (app)
  ○ /
  ○ /map
  ƒ /producer/[id]
  ...
```

### 3.4 Attach the domain

1. Vercel Project → **Settings** → **Domains** → **Add** → `mehamakor.co.il`.
2. Also add `www.mehamakor.co.il` (redirect to apex).
3. Since nameservers are already on Vercel, the DNS records are created
   automatically. SSL cert issues within a few minutes.

### ✅ Verify

```bash
# DNS resolves
dig mehamakor.co.il +short

# Frontend is live
curl -I https://mehamakor.co.il
# → HTTP/2 200

# The proxy to the backend works
curl https://mehamakor.co.il/api/producers
# → [...same array as step 2.5...]
```

Open `https://mehamakor.co.il` in a browser. You should see the homepage
with producer cards loaded from Railway.

---

## 4. Google OAuth — production origins

The OAuth client id exists, but it needs the production URL whitelisted.

1. Open [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials).
2. Click the OAuth 2.0 Client ID
   `591935721343-jjrco2vpmok72to1fm8rq1ss0i2s0cj7...`.
3. Under **Authorized JavaScript origins** add:
   - `https://mehamakor.co.il`
   - `https://www.mehamakor.co.il`
4. Under **Authorized redirect URIs** add (if your flow uses a callback):
   - `https://mehamakor.co.il/login`
5. Save. Changes propagate within ~5 min.

### ✅ Verify

- Visit `https://mehamakor.co.il/login`, click "Sign in with Google".
- Login completes without `redirect_uri_mismatch` or `origin_mismatch`
  errors.

---

## 5. Post-deploy smoke test

Automatic since MEH-2749: `post-deploy-checks.yml` runs
`scripts/checks/smoke_production.py` (pages, sitemap, images, WhatsApp link
preview) after a push to `main` that touched frontend/backend — non-blocking
(`continue-on-error`), so the release thread also runs it and reads the lines. The rows it cannot see are run by the
thread (Google login via Claude in Chrome, admin via the demo admin account),
never by hand (MEH-3151). Since MEH-4134 the same workflow also opens 3
business pages in a browser (`scripts/checks/render_smoke.mjs`) and rolls the
Vercel frontend back when one renders wrong
(`scripts/checks/vercel_rollback.mjs`, needs the `VERCEL_TOKEN` secret;
`docs/release/ROLLBACK.md`). Historical list:

- [ ] `https://mehamakor.co.il` loads the homepage with producer cards
- [ ] `/map` shows the Leaflet map with markers
- [ ] Clicking a producer card opens `/producer/<id>`
- [ ] Google login works end-to-end (check that a user row appears in the DB)
- [ ] Admin login works at `/admin` (create the first admin manually in the DB
      — see `ADMIN.md`)
- [ ] Image upload from `/admin` succeeds (requires Cloudinary env vars)
- [ ] PWA installable — Chrome → Install app

---

## 6. Common gotchas

| Symptom | Cause | Fix |
|---|---|---|
| Railway: `Error creating build plan with Railpack` | Railway can't find `/Dockerfile` | Make sure you're deploying from a commit that has it at the **repo root** (not `backend/`). Clear build cache + redeploy if the commit looks right. |
| `ModuleNotFoundError: geoalchemy2` | Stale image from before the Haversine migration | Clear Railway build cache and redeploy |
| `COPY failed: file not found in build context: backend/...` | Custom Root Directory set to `backend/` | Clear Root Directory in Railway Settings — build context must be the repo root for the new Dockerfile |
| `column "location" does not exist` | Old schema had a dead PostGIS column | Startup migration drops it; restart the service once |
| `/producers?lat=...&radius_km=...` returns `[]` unexpectedly | Producers seeded with NULL lat/lng | They're filtered out by design — add coords in admin or seed |
| `502 Bad Gateway` from Railway with response header `X-Railway-Fallback: true` on every request | **Railway networking Target Port mismatch.** Railway injects `$PORT=8080` into the container, the Dockerfile binds uvicorn to `${PORT:-8000}` (= `8080` in Railway), but Railway's Settings → Networking → Target Port is set to `8000` (someone copy-pasted from `EXPOSE 8000` in the Dockerfile, which is documentation-only). Container is healthy on `8080`; Railway routes traffic to `8000`; nothing answers; fallback page. | Railway → service → **Settings → Networking** → click the public domain row → set **Target Port** to `8080`. Saves automatically; no redeploy needed. The 502 stops within seconds. |
| Frontend `/api/*` returns HTML (404) | `BACKEND_URL` not set at build time | Set env var in Vercel → **Redeploy** (not just restart) |
| Google login: `redirect_uri_mismatch` / `origin_mismatch` | Production domain not whitelisted in Google Cloud Console | §4 — add `https://mehamakor.co.il` to **Authorized JavaScript origins** AND, if your flow uses a callback, to **Authorized redirect URIs** |
| Chat widget returns "משהו השתבש 🌱" | `ANTHROPIC_API_KEY` not set in Railway production env | Railway → backend service → **Variables → New Variable** → `ANTHROPIC_API_KEY` = your key. Container restarts automatically on env var change. |
| `CORS policy: No 'Access-Control-Allow-Origin'` | Backend CORS closed | Set `CORS_ORIGINS` env var on Railway (comma-separated) to include `https://mehamakor.co.il,https://www.mehamakor.co.il` |
| Seed runs every boot | `seed()` in lifespan hook | Seeding is idempotent; safe but noisy — remove once live |

---

## 7. Updating the deployment

- **Backend changes:** push to `main`. Railway rebuilds automatically.
- **Frontend changes:** push to `main`. Vercel rebuilds automatically.
- **Env var changes on Vercel:** you **must redeploy** — env vars are baked
  into the build.
- **Env var changes on Railway:** the service auto-restarts within seconds.

---

## 8. What's in this repo that supports the deploy

| File | Purpose |
|---|---|
| `Dockerfile` *(repo root)* | Railway build image; installs deps via uv from lock file; uses `$PORT` at runtime |
| `.railway/railway.ts` | Railway settings as code for both environments (builder, healthcheck, restart policy, worker start command, backup cron). Applied with `railway config plan` / `railway config apply`, not on deploy. Replaced `railway.json`, `railway.worker.json` and `railway.backup-cron.json` (MEH-2955, 13/12/2026). |
| `.dockerignore` *(repo root)* | Prunes `frontend/`, docs, `.env`, and caches from the build context |
| `frontend/vercel.json` | Next.js framework hint + security headers. Imported by Vercel when Root Directory is set to `frontend`. No custom install/build commands — Vercel's defaults handle Next.js. |
| `backend/pyproject.toml` | Direct Python dependencies (replaces requirements.txt); source of truth for dep versions |
| `backend/uv.lock` | Full transitive lock file with hashes — committed so CI and Railway install identical packages |
| `backend/.env.example` | All backend env vars, documented |
| `backend/app/services/producer_queries.py` | Haversine-in-SQL distance filter (`haversine_min_km`) — the nearest `producer_locations` row per business; no fallback to the legacy `producers.lat/lng` mirror since MEH-1938 chunk 5a |
| `backend/init_db.sql` | Stock Postgres schema, no PostGIS |
| `frontend/.env.example` | All frontend env vars, documented |
| `frontend/next.config.js` | `/api/*` → `BACKEND_URL` rewrite |
| `frontend/app/sitemap.js` | Uses `NEXT_PUBLIC_SITE_URL` for dynamic sitemap |

---

## 9. Dependency management (uv)

Backend dependencies are managed with **[uv](https://github.com/astral-sh/uv)** — a fast, reproducible Python package manager.

### Key files

| File | Role |
|---|---|
| `backend/pyproject.toml` | Direct deps only (was `requirements.txt`) |
| `backend/uv.lock` | All transitive deps, pinned with SHA-256 hashes — **always commit this** |

### Local workflow

```bash
# Install uv (one-time, macOS/Linux)
curl -LsSf https://astral.sh/uv/install.sh | sh

# Install backend deps (creates backend/.venv automatically)
cd backend
uv sync

# Add a new dep
uv add some-package

# Upgrade a dep
uv lock --upgrade-package some-package

# Run pytest with the project venv
uv run python -m pytest ../tests/test_api.py -v
```

### Why uv

The previous `requirements.txt` had no transitive pins, so CI resolved packages
fresh each run. `slowapi`'s transitive deps resolved to versions incompatible
with `fastapi==0.115.6` in CI, causing an `ImportError` on `PYDANTIC_V2` before
any test ran. `uv.lock` pins every transitive dep with a SHA-256 hash, so CI
installs byte-for-byte what was tested locally — the conflict cannot recur.

### Dockerfile cache

The Dockerfile uses BuildKit cache mounts so the `~/.cache/uv` wheel cache
survives across Railway builds. When only app code changes (not deps), the
`uv sync` layer is a cache hit and the build skips re-downloading packages
entirely.

### The image runs without root, from a pinned uv (MEH-4270, 17/12/2026)

- The root `Dockerfile` builds both the Railway web service `FoodMamkor`
  and the outbox worker. Both default to `USER app` (uid 10001). `/app`
  stays root-owned and the Python bytecode is compiled at build time.
- `FoodMamkor` uses the image's default command to run migrations and
  start the web server. The outbox worker overrides it with
  `python -u -m app.worker`; it does not run that boot sequence and has
  no HTTP health check. The declared app and worker services mount no
  volume. If one is added later, grant `app` access to its mount path
  rather than silently running the service as root.
- `uv` is copied from `ghcr.io/astral-sh/uv:<version>@sha256:<digest>`, never
  `:latest`. To update it, take the version from pypi.org/project/uv and
  the index digest of that tag. This pins the `uv` input only; the base
  image tag and apt packages remain mutable.
- After this change reaches staging, confirm both service deployments
  reference the expected commit. Check `/health/readiness` for `FoodMamkor`
  and a fresh `worker_started` and `worker_tick` in the staging
  `outbox-worker` deployment logs. The web check alone does not verify
  the worker; do not enqueue a real notification to test it.

## 10. MEH-408 Phase 2 — Backup Operations

Daily off-Railway snapshot of the production DB to Cloudflare R2.
Independent failure mode from Railway's managed backups (which die
with the volume if it is deleted — the PocketOS lesson).

The cron is a **separate Railway service** built from `Dockerfile.cron`
in this repo, scheduled via the Railway dashboard. The main API service
is unchanged.

### A. Railway cron service — one-time setup

Create the cron service once after this PR merges to staging.

1. Railway dashboard → existing project → **+ New** → **GitHub Repo** → select `FoodMamkor`.
2. Service name: `backup-cron` (the name it carries in Railway today; this step once said `cron-backup`).
3. **Settings → Build**:
   - Builder: `Dockerfile`
   - Dockerfile Path: `Dockerfile.cron`
4. **Settings → Service Variables** — add:
   - `DATABASE_URL` → use the **internal** form (`postgresql://…@postgres.railway.internal:5432/…`), NOT the public proxy host. Internal networking is faster and removes the egress cost.
   - `R2_ACCOUNT_ID`, `R2_BACKUP_ACCESS_KEY_ID`, `R2_BACKUP_SECRET_ACCESS_KEY`, `R2_BACKUP_BUCKET`, `R2_ENDPOINT` — copy from the backup-cron service, production (MEH-4234; until the rename finishes the old names `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET_NAME` still work).
   - `ENV=production`
   - `SENTRY_DSN` → the reference `${{FoodMamkor.BACKEND_SENTRY_DSN}}`. The backend service has no variable named `SENTRY_DSN`; its DSN is `BACKEND_SENTRY_DSN` (`backend/app/sentry.py`). A reference keeps the two equal. Without it the run reports nothing to Sentry (MEH-3533, [BACKUPS.md](./BACKUPS.md)). Set in production on 21/11/2026.
5. **Settings → Cron Schedule**: `0 23 * * *` (UTC).
   - That is **02:00 IST in summer (DST)** and **01:00 IST in winter**. The 1-hour seasonal shift is acceptable for v1 — backup runs at a quiet hour either way (see Known Limitations).
6. **Settings → Networking**: leave default. Cron services don't expose ports.
7. Deploy. Watch the first scheduled run in **Deployments → Logs**:
   - Expect: `Backup OK — mehamakor_production_<timestamp>.dump (<bytes> bytes)`.

### B. R2 lifecycle rule — 28-day retention

Configure once in Cloudflare. Independent of the script: backup creation
and retention are deliberately separate failure modes (one breaking does
not break the other).

1. Cloudflare dashboard → **R2** → bucket `mehamakor-backups`.
2. **Settings** → **Object lifecycle rules** → **Add rule**.
3. Action: **Delete objects after a number of days** → `28` (it was `7` until
   27/12/2026: a fault found after a week had no copy to restore from; 28 plus
   the rule's own day stays inside the 30 days below).
4. Prefix filter: leave blank (apply to all objects in the bucket).
5. Save.

`/privacy` promises that deleted details leave the backups within 30 days
(MEH-4841). Any other copy of the production database (a manual Railway
backup, a dump on a computer) is deleted within 30 days too. Checked
25/12/2026: Railway holds one manual backup, expiring 30 days after it was
taken; this R2 rule was not read live.

Cloudflare runs the rule within ~24h of the trigger time; expired objects
disappear without manual intervention.

### C. Manual backup (any time, locally)

Sapir runs this from her own Git Bash on Windows when she wants a
backup outside the cron schedule (e.g., before a risky deploy).

```bash
# Build the cron image once (re-runs only when Dockerfile.cron changes)
docker build -f Dockerfile.cron -t meh-cron-test .

# .env.staging template — fill in real values, NEVER commit this file
# (.env.* is in .gitignore)
cat > .env.staging <<'EOF'
DATABASE_URL=postgresql://postgres:<password>@<public-host>:<port>/<db>
R2_ACCOUNT_ID=<from Cloudflare dashboard>
R2_BACKUP_ACCESS_KEY_ID=<from R2 → Manage R2 API tokens>
R2_BACKUP_SECRET_ACCESS_KEY=<from R2 → Manage R2 API tokens>
R2_BACKUP_BUCKET=mehamakor-backups
R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
ENV=staging
EOF

# Run the backup
docker run --rm --env-file .env.staging meh-cron-test
# Expect: exit 0, log shows "Backup OK — mehamakor_staging_<timestamp>.dump"
```

For a manual backup against the **production** DB from your laptop, swap
the `.env.staging` values for the production public URL + `ENV=production`.
**Never commit either file.** The `--env-file` form keeps secrets out of
your shell history.

### D. Restore procedure (DR drill prep)

`scripts/restore_from_backup.py` downloads from R2 and runs `pg_restore`
against the target DB. The script **refuses** any target URL containing
the substring `production` (case-insensitive) or matching `$DATABASE_URL_PRODUCTION`
when set — production restore is a manual operation, not a script invocation.

**Personal details are replaced after every restore (MEH-3406).** Right after
`pg_restore`, the script runs `scripts/anonymize_restored_db.sql` in one
transaction: emails become `user-<id>@example.com` (a reserved domain that
`send_email` skips), phones become `+97250000xxxx`, names and street
addresses are replaced or cleared, and codes, push endpoints, raw WhatsApp
traffic and admin passkeys are deleted. Every account is rewritten, the
seeded demo logins too, so re-seed them after a restore to staging. Columns a
dump older than the newest migration does not have are skipped and logged,
not failed on. Then it counts what survived and
exits `4` if any real email, phone or push endpoint is left — in that case drop the
target database. `--keep-pii` skips this, only when typed, and logs a
warning. `tests/test_restore_anonymize.py` fails when a new email / phone /
address-like column is neither handled in the SQL nor exempted with a reason.

```bash
# Set R2 creds in your shell (no DATABASE_URL needed; the target is an arg)
export $(grep -v '^DATABASE_URL=' .env.staging | xargs)

# Make sure pg_restore is on PATH (Windows PostgreSQL 18 install)
export PATH="/c/Program Files/PostgreSQL/18/bin:$PATH"

# Create a clean target DB
createdb mehamakor_dr_test

# Restore the most recent backup
python scripts/restore_from_backup.py --latest postgresql://localhost/mehamakor_dr_test
# Expect: exit 0, "Anonymized" + eight "…: 0" lines, then row counts for producers/users/categories/cities

# Or restore a specific file
python scripts/restore_from_backup.py mehamakor_production_20260507T230000Z.dump \
    postgresql://localhost/mehamakor_dr_test
```

The script restores to this computer only, because it drops what is in the
target. Another host has to be typed again in `--allow-host <host>`. With
`DATABASE_URL_PRODUCTION` set, the production database is refused even then;
without it, only an address that contains the word "production" is (MEH-4467).
Write the address as `postgresql://user:password@host:port/name`; any other
form is refused.

Full DR drill checklist (run end-to-end at least once before MEH-408 closes):
[docs/runbooks/dr-drill.md](./runbooks/dr-drill.md).

### E. Known limitations (v1, accepted)

- **Alerting on cron failure (MEH-3533).** Each run sends a Sentry Crons
  check-in to `production-db-backup`, and a failed run (any non-zero exit,
  including an unexpected raise → exit 4) sends an error event to the
  project's issue alerts. The Crons
  monitor is disabled (no free seat), so a run that never starts is caught by
  the backend: `job_staleness.py` alerts when the last recorded backup is over
  26 hours old ([BACKUPS.md](./BACKUPS.md)).
- **Railway log retention is 7 days on the free tier.** If a backup error
  occurs and is not noticed within a week, the post-mortem trail is gone.
  Phase 2.5 follow-up: stream cron logs to Sentry or to R2 itself.
- **UTC cron + DST shift.** Schedule `0 23 * * *` UTC = 02:00 IST in summer
  and 01:00 IST in winter. Both are quiet hours; not worth implementing
  per-region cron logic for an hour drift.
- **Image size 250 MB (down from 321 MB, MEH-468).** Multi-stage build:
  builder installs PGDG `postgresql-client-18` and is discarded; runtime
  copies only `pg_dump` + `pg_restore` + `libpq.so.5*`, plus Kerberos/LDAP
  auth-support libs (`libgssapi-krb5-2` + `libldap-2.5-0`) from Debian main.
  Build-time `pg_dump --version` smoke test catches missing `.so` at build
  time rather than Railway runtime. 250 MB = `python:3.12-slim-bookworm`
  base (~130 MB) + Kerberos/LDAP stack (~25 MB) + boto3 (~25 MB); the
  MEH-408 <250 MB target is met. Stretch goal of 180–220 MB not reached
  — distroless/alpine base deferred to a future phase.
- **Two `DATABASE_URL` forms.** The Railway-internal host
  (`postgres.railway.internal`) only resolves inside Railway's private
  network — it is the value the cron service uses. The public proxy host
  is the value Sapir uses for local `docker run` tests. Both point at
  the same DB; do not mix them up. MEH-408 Phase 3 introduced the
  `DATABASE_URL_PRODUCTION` / `DATABASE_URL_STAGING` env var names to make
  this distinction explicit; see §2.3 "Migration order" for the transition
  steps.
- **Base image pinned to `python:3.12-slim-bookworm`.** Plain
  `python:3.12-slim` rolled forward to Debian 13 (trixie) on 2026-05-06,
  breaking the PGDG `bookworm-pgdg` apt source (libldap-2.5-0 vs 2.6-0).
  Bookworm support runs through ~2028; revisit when planning the trixie
  jump (also bump the pgdg sources line in the same commit).
