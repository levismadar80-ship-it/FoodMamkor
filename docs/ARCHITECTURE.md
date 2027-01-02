# מהמקור — Architecture

> Single-page repo map. Read this first in every session — it points to
> the right deeper doc instead of duplicating them.

---

## 1. Repo tree (3 levels, top-level only)

```
mehamakor/
├── backend/                    FastAPI app, Alembic migrations
│   ├── app/                    routers, models, schemas, services, auth, config
│   ├── alembic/versions/       migration revisions (sole schema authority — ADR-003)
│   └── scripts/                backend ops scripts
├── frontend/                   Next.js 16 App Router (JavaScript)
│   ├── app/                    routes — one dir per page (server + client)
│   ├── components/             shared React components
│   ├── lib/                    auth-context, api, cloudinary, schemas
│   ├── __tests__/              Vitest component tests
│   └── e2e/                    Playwright flows
├── docs/                       long-form context (this file lives here)
│   └── decisions/              ADRs — permanent decisions (see §4)
├── .ai/diagrams/               Mermaid: auth flow, DB schema, API routes
├── .claude/                    rules, hooks, agents, skills allowlist, settings
├── .agents/skills/             canonical skill content (symlinked into .claude/)
├── .github/workflows/          CI gates + Vercel/Railway redeploy triggers
├── scripts/                    repo-level helpers (smoke_test, etc.)
└── tests/                      top-level fixtures / screenshots
```

---

## 2. Where to look for X

| If you need to... | Look in... |
|---|---|
| Add an API endpoint | `backend/app/routers/<domain>.py` (register in `router_registry.py`) |
| Modify DB schema | the model module under `backend/app/models/` (core tables in `models.py`, the rest one file per area) + new Alembic revision (`docs/MIGRATIONS.md`) |
| Change API I/O shape | the area module under `backend/app/schemas/` (shared validators in `schemas.py`) |
| Tweak auth / JWT | `backend/app/auth.py` + `backend/app/config.py` |
| Add a backend service | `backend/app/services/<name>.py` |
| Add a frontend page | `frontend/app/<route>/page.js` |
| Modify shared component | `frontend/components/<Component>.jsx` |
| Add a client utility | `frontend/lib/<name>.js` |
| Tweak design tokens or copy | `docs/DESIGN.md` |
| Read auth flow | `.ai/diagrams/auth-flow.md` |
| Read every table, column, type, constraint (generated from models) | `docs/DB_SCHEMA.md` |
| Read DB schema diagram (relationships only) | `.ai/diagrams/db-schema.md` |
| Read endpoint map | `.ai/diagrams/api-routes.md` |
| Check past decisions | `docs/decisions/README.md` (ADR index) |
| See every scheduled job and when it runs (generated from code) | `docs/JOBS.md` |
| See every automated check (CI workflow): what it checks, when it runs, whether it blocks a merge, who acts on a red | `docs/CI_CATALOG.md` |
| Measure what our reviewers catch on past bugs, before changing their brief or model | `docs/evals/reviewer.md` |
| See every status and who can move it | `docs/STATE_MACHINES.md` |
| See every message the site sends, by channel | `docs/NOTIFICATIONS.md` |
| See what talks to what, where data lives, what breaks first under load | `docs/SYSTEM_MAP.md` |
| See every environment variable and where it is read (generated from code) | `docs/ENVIRONMENT.md` |
| Look up a workflow rule | `.claude/rules/workflow.md` |
| Add an Alembic migration | `backend/alembic/versions/` (`docs/MIGRATIONS.md`) |

---

## 3. Central components — extra caution

Files in `.claude/central-components.json` get adversarial review even
if `npm run build` fails (workflow rule 20). Logic risk > syntax risk.
Current set: `MapClient.jsx`, `MapComponent.jsx`, `producers/page.jsx`,
`app/page.js`, `app/layout.js`, `ProducerCard.jsx`,
`Header.jsx`, `BottomNav.jsx`, `Footer.jsx`, `backend/app/main.py`,
`backend/app/routers/auth.py`, `backend/app/routers/auth_register_producer.py`, `backend/app/config.py`. Refactor planned: MEH-407.

---

## 4. Linkouts (single source of truth)

- **What we have and where it sits, outside services and Drive included, and every place that says what Mehamakor is → [`docs/MAP.md`](./MAP.md)**
- DB schema + endpoints → [`docs/DATA.md`](./DATA.md)
- Branch strategy + deploy → [`docs/DEPLOYMENT.md`](./DEPLOYMENT.md)
- Security model → [`docs/SECURITY.md`](./SECURITY.md)
- Who/what has access (apps, bots, tokens, external accounts) → [`docs/ACCESS.md`](./ACCESS.md)
- Migrations workflow → [`docs/MIGRATIONS.md`](./MIGRATIONS.md)
- Known technical debt we chose not to fix yet, with when each is due → [`docs/TECH_DEBT.md`](./TECH_DEBT.md)
- Design tokens + voice → [`docs/DESIGN.md`](./DESIGN.md)
- Bug patterns → [`docs/BUG_PATTERNS.md`](./BUG_PATTERNS.md)
- **Permanent decisions → [`docs/decisions/README.md`](./decisions/README.md)** (NOT `LOCKED_DECISIONS.md` — deprecated, migrating into ADRs)
- Services worth adding later, when, and why not now (backup, payments, email, Redis, photo space) → [`docs/FUTURE_SERVICES.md`](./FUTURE_SERVICES.md)
- Roadmap + features → [`docs/ROADMAP.md`](./ROADMAP.md)
- Diagrams → [`.ai/diagrams/`](../.ai/diagrams/)
- Sapir's standing working rules, for every Claude account → [`docs/STANDING_RULES.md`](./STANDING_RULES.md)
- Apex project context (DNA, stack, working model) → [`docs/CONTEXT.md`](./CONTEXT.md) · brand → [`docs/BRAND.md`](./BRAND.md)
- Tests + release checklist + E2E locators → [`docs/TESTING.md`](./TESTING.md) · [`docs/RELEASE_CHECKLIST.md`](./RELEASE_CHECKLIST.md) · [`docs/E2E-LOCATORS.md`](./E2E-LOCATORS.md)
- Reliability target, speed in visitors' browsers, error budget, slowness alerts → [`docs/SLO.md`](./SLO.md)
- Whole-site page checks (sweep script + checklist) → [`docs/qa/discovery-page-checklist.md`](./qa/discovery-page-checklist.md)
- Before a change to orders: the whole order, buyer to driver → [`docs/qa/order-journey-checklist.md`](./qa/order-journey-checklist.md)
- Moderation + admin pages → [`docs/MODERATION.md`](./MODERATION.md) · [`docs/ADMIN.md`](./ADMIN.md)
- Feature status + session log → [`docs/FEATURES.md`](./FEATURES.md) · [`docs/CHANGELOG.md`](./CHANGELOG.md)
- Prompt templates (Linear issues, CC tasks, design) → [`docs/templates/`](./templates/README.md)
- Central-component guardrails + emergency skips → [`docs/CENTRAL_COMPONENTS.md`](./CENTRAL_COMPONENTS.md) · [`docs/EMERGENCY_OVERRIDE.md`](./EMERGENCY_OVERRIDE.md)
- Security checklist (past-incident traps) → [`docs/SECURITY-CHECKLIST.md`](./SECURITY-CHECKLIST.md)
- Opening the site in another country (everything Israel-specific, and what each needs) → [`docs/NEW_COUNTRY_CHECKLIST.md`](./NEW_COUNTRY_CHECKLIST.md)
- Privacy-law compliance and legal papers: in a private Drive folder, not in this repo → [`docs/legal/README.md`](./legal/README.md)

### Kept for the reason, the measurement or the incident

Not rules, and not kept up to date: each says what was true on its day.

- [`LOGGING.md`](./LOGGING.md): backend structlog convention: levels, kwargs, redaction, env vars
- [`SMOKE-TEST.md`](./SMOKE-TEST.md): manual for the six-check security smoke script
- [`audits/2026-06-perf-audit.md`](./audits/2026-06-perf-audit.md): june Lighthouse and bundle baseline, mobile
- [`audits/2026-08-ci-signal-audit.md`](./audits/2026-08-ci-signal-audit.md): measured which CI gates can fail, with durations
- [`audits/2026-08-meh-1844-ci-reviewer-outage-history.md`](./audits/2026-08-meh-1844-ci-reviewer-outage-history.md): incident history of intermittent CI adversarial reviewer
- [`audits/2026-08-prod-test-entity-audit.md`](./audits/2026-08-prod-test-entity-audit.md): incident: whole production catalog was seed fixtures, measured 11/08
- [`audits/2026-10-legacy-contracts-phase0.md`](./audits/2026-10-legacy-contracts-phase0.md): census and drop order for legacy columns with LEGACY markers
- [`audits/2026-11-performance.md`](./audits/2026-11-performance.md): performance review: N+1, bundle size, images, over-fetch
- [`audits/cloudinary-401-scope.md`](./audits/cloudinary-401-scope.md): production incident: all Cloudinary images returned 401, measured
- [`audits/meh999-dogfood-chunk2.md`](./audits/meh999-dogfood-chunk2.md): dogfood chunk: stale build kills hydration; dashboard gating observations
- [`audits/meh999-feature-matrix.md`](./audits/meh999-feature-matrix.md): owner-dashboard feature matrix, QA closeout, Cloudinary quota numbers
- [`audits/sandbox-egress.md`](./audits/sandbox-egress.md): measured sandbox egress by channel, 26/08
- [`audits/undeclared-contract-fields.md`](./audits/undeclared-contract-fields.md): classification of backend fields missing from frontend Zod schemas
- [`ci/adversarial-review-blocking.patch.md`](./ci/adversarial-review-blocking.patch.md): unapplied gate failing CI on reviewer Must Fix findings; review disabled
- [`ci/advisor-security-guidance.patch.md`](./ci/advisor-security-guidance.patch.md): advisor and security-guidance plugin settings, with why
- [`ci/local-pr-evidence-preflight.md`](./ci/local-pr-evidence-preflight.md): how to run PR evidence guards locally before opening a PR
- [`ci/meh-1873-checkout-timeout.patch.md`](./ci/meh-1873-checkout-timeout.patch.md): checkout hang incidents; raise two job timeouts to 10 minutes
- [`ci/meh-3308-pin-actions-sha.patch.md`](./ci/meh-3308-pin-actions-sha.patch.md): pin every GitHub action to a full SHA, with why
- [`ci/meh-784-protected-path-gate.patch.md`](./ci/meh-784-protected-path-gate.patch.md): declined server-side protected-path label gate, with reason
- [`ci/page-weight-gate.patch.md`](./ci/page-weight-gate.patch.md): page weight gate, with measured before/after bytes
- [`ci/postgres-mirror.patch.md`](./ci/postgres-mirror.patch.md): CI Postgres from mirror.gcr.io after Docker Hub 429 incident
- [`ci/release-check.patch.md`](./ci/release-check.patch.md): hourly post-release check: order, why hourly, private-repo cost note
- [`ci/sync-generated-conflicts.md`](./ci/sync-generated-conflicts.md): sync bot setup steps and why conflict fixes are never pushed
- [`ci/uptime-30min.patch.md`](./ci/uptime-30min.patch.md): uptime cron 10 to 30 minutes: reasons and detection-time math
- [`decisions/rulings-pending-2026-09-02.md`](./decisions/rulings-pending-2026-09-02.md): decision sheet with measured reasons and a staging data fix
- [`overnight/session-se-2xk7m.md`](./overnight/session-se-2xk7m.md): sweep log: inverted CI review, unexplained build failure, flaky spec
- [`research/2026-11-ai-inside-the-site.md`](./research/2026-11-ai-inside-the-site.md): research on AI features and prompt caching
- [`research/2026-11-code-knowledge-freshness.md`](./research/2026-11-code-knowledge-freshness.md): research on keeping code knowledge current, with options and sources
- [`research/2026-11-data-freshness-source-of-truth.md`](./research/2026-11-data-freshness-source-of-truth.md): research on data freshness, scraping law, Amendment 13
- [`research/2026-11-design-tools.md`](./research/2026-11-design-tools.md): evaluation of external design tools; recommends installing nothing new
- [`research/2026-11-personalization.md`](./research/2026-11-personalization.md): research on user settings, saved search, spam law
- [`research/2026-11-review-process.md`](./research/2026-11-review-process.md): research on code review and blocking security checks
- [`research/2026-11-where-to-buy.md`](./research/2026-11-where-to-buy.md): research on showing which shops sell a business's products
- [`research/argon2id-migration-evaluation.md`](./research/argon2id-migration-evaluation.md): decision to defer Argon2id password hashing, with triggers and plan
- [`synthesis/2026-07-programmatic-seo-inventory.md`](./synthesis/2026-07-programmatic-seo-inventory.md): inventory count of category-by-geography pages, real businesses

---

## 5. Every inventory in the repo — what lists each kind of thing, and what keeps the list true

Before adding a page, route, table, flag, job, message, component or helper,
find its kind here and read its list: something like it may already exist, and
the list is where the new one is registered. **A list whose guard is «—» is
kept by hand and can be stale** — check the code before trusting it. Built
under MEH-3604 after a session-day of near-duplicates (two offer cards, 49 of 73
emails without the house layout, an assistant unaware of new tools) whose common
cause was that the existing thing could not be found.

| Kind of thing | The list (one home) | What fails when the list and the code part |
|---|---|---|
| Code module (helper, hook, component, service, router) | `docs/CODE_INDEX.md` — how to search; the rows are computed from each file's header by `scripts/code_index.py` (not kept in git, MEH-4440) | `tests/test_meh3604_code_index.py` |
| Which shared UI component to use | `frontend/components/CLAUDE.md` «Shared components» | `frontend/__tests__/ComponentCatalogGuard.test.js` |
| Central components (extra review) | `.claude/central-components.json` | `scripts/validate-registry-paths.py` |
| Page on the site | `docs/FEATURES.md` «route inventory» | `scripts/checks/features-route-guard.sh` |
| What was checked on the site, when, and what was not | `docs/checks/README.md`; read it with `scripts/ops/check_tracker.py report` | `scripts/checks/checks-tracker-guard.sh` |
| The order of the parts on a page, and what stays out | `docs/page-skeletons/README.md`, one file per page | `scripts/checks/whole-screen-guard.sh`, `tests/test_page_skeletons.py` |
| Pages a check walks («every page») | `frontend/e2e/axe-routes.ts`; what each sweep leaves out: `frontend/e2e/sweep-pages.ts` | `frontend/__tests__/AxeRouteCoverage.test.js`, `frontend/__tests__/SweepPages.test.js` |
| Closed list the server and the site share (statuses, kinds, units) | the backend module named in `scripts/server_lists.py` → `frontend/lib/server-lists.js` — generated | `tests/test_shared_constants.py`, `tests/test_meh4821_server_lists.py`, `frontend/__tests__/ServerCodesHaveCopy.test.js` |
| Towns, their everyday and English names, the towns of a region | `backend/app/data/` (`scripts/server_places.py` names each owner) → `frontend/data/cities-from-server.js`, `frontend/data/regions-from-server.js`, `frontend/data/place-names-en.json`, `frontend/lib/towns-holding-a-town.json` — generated | `tests/test_shared_constants.py`, `scripts/checks/server-constants-guard.sh` |
| Number the server and the site share (a cap, a limit) | `scripts/shared_constants.py` → `frontend/lib/server-constants.json` — generated | `tests/test_shared_constants.py`, `frontend/__tests__/ServerNumbersNotTyped.test.js`; in the texts: `frontend/__tests__/TextFactsMatchCode.test.js` |
| Document nothing points to | — printed weekly by `scripts/health/unlinked_docs.py` | — (warns in the weekly issue) |
| Page the site assistant may link | `backend/app/site_pages.py` (+ `frontend/lib/site-pages.js`) | `tests/test_site_pages_registry.py` |
| Business tool (what a business can use) | `frontend/lib/business-features.js` | `frontend/__tests__/DashboardPlacementGuard.test.js`, `frontend/__tests__/ChatKnowledgeSync.test.js` |
| Feature (what it does, routes, files, flags, tests) | `docs/features/README.md` | `scripts/checks/feature-docs-guard.sh` (paths only, not prose) |
| API path | `docs/DATA.md` «API Endpoints» | `scripts/checks/api-docs-route-guard.sh` |
| Catalog sync contract (snapshot shape, open Catalog API, not served yet) | `docs/api/catalog-v1.openapi.yaml` (ADR-044) | — (reviewer question: a catalog connector or ingest change matches the spec) |
| Who may call each API path (anyone · signed in · owner · admin), and why each open write is open | `docs/ROUTE_ACCESS.md` — generated from the mounted app; reasons in `docs/route-access-public.tsv` (MEH-4454) | `tests/test_meh4454_route_access_map.py` |
| API path with no caller on the site | `scripts/checks/unwired-route-baseline.txt` | `scripts/checks/unwired-route-guard.sh` |
| Field the server accepts that no screen sends | `scripts/checks/unwired-field-baseline.txt` | `scripts/checks/unwired-route-guard.sh` |
| Which exception lists exist, and who holds each | `scripts/checks/exception-lists.tsv` | `scripts/checks/exception-lists-guard.sh` |
| DB table | `docs/DATA.md` «DB Schema» | `tests/test_meh3604_map_of_maps.py` |
| DB column, type, CHECK, index, privacy category | `docs/DB_SCHEMA.md` — generated (MEH-3929) | `tests/test_db_schema_doc.py` |
| Status column and its values | `docs/STATE_MACHINES.md` | `tests/test_state_machines_doc_sync.py` (columns only, not transitions) |
| Per-business cap on a table | `backend/app/limits.py` | `tests/test_meh3022_resource_caps.py` |
| Env var / feature flag (`*_ENABLED`) | `docs/ENVIRONMENT.md` — generated (MEH-3598, PR #5056); owner, purpose, secret, where set: `docs/env-registry.toml` (MEH-4234) | `tests/test_meh3598_env_map.py`; `tests/test_meh4234_env_registry.py`; `scripts/check_env_drift.sh` (`.env.example`) |
| Scheduled job (server + GitHub cron) | `docs/JOBS.md` — generated (MEH-3599, PR #5058) | `tests/test_meh3599_jobs_map.py` |
| CI workflow (`.github/workflows/`) | `docs/CI_CATALOG.md` — generated from the workflows + `docs/ci/catalog.tsv` (MEH-4226); its test-layers table (L0–L3) from `docs/ci/test-layers.tsv` (MEH-4248) | `tests/test_ci_catalog.py` |
| Email / WhatsApp / push a user receives | `docs/NOTIFICATIONS.md` — generated (MEH-3594, PR #5052) | `tests/test_meh3594_notifications_map.py` |
| Analytics event sent to PostHog, and what it measures | `docs/analytics-events.tsv` (MEH-4456) | `tests/test_meh4456_analytics_events.py` |
| External service, store, what breaks first | `docs/SYSTEM_MAP.md` | — (reviewer question, `.claude/rules/system-map.md`) |
| Place that says what Mehamakor is (site, AI, emails, outreach) | `docs/MAP.md` §2 | — (kept by hand; the sentences themselves: `frontend/__tests__/adr011-tagline.test.js`) |
| Permanent decision | `docs/decisions/README.md` | `scripts/checks/adr-citation-guard.sh` |
| Repo guard | `docs/CI_CATALOG.md` «כל שומרי הקוד» — generated from each script's `Purpose:` header; how to write one: `scripts/checks/README.md` | `scripts/checks/ci-catalog-guard.sh` |
| Workflow / domain rule | `.claude/rules/` | `scripts/checks/rules-inventory-guard.sh` (no rule silently dropped) |

**Where each code folder is listed.** `tests/test_meh3604_map_of_maps.py` fails
when a tracked folder directly under `backend/app/` or `frontend/` is not named
here, so a new kind of code cannot arrive without someone deciding where its
list lives: `backend/app/routers/`, `backend/app/models/`,
`backend/app/schemas/`, `backend/app/services/`, `backend/app/utils/`,
`backend/app/data/` (code index; tables in DATA.md) · `frontend/app/` (pages →
FEATURES.md; other files → code index) · `frontend/components/`,
`frontend/lib/`, `frontend/hooks/` (code index) · `frontend/messages/` (copy,
`docs/COPY_BANK.md`) · `frontend/i18n/` (locale routing) · `frontend/data/`
(static data files) · `frontend/types/` (JSDoc types) · `frontend/public/`
(static assets) · `frontend/scripts/` (build helpers) · `frontend/__tests__/`,
`frontend/e2e/` (tests, `docs/TESTING.md`) · `frontend/.storybook/`, `frontend/stories/`
(Storybook of the shared parts, `docs/DESIGN.md`) · `frontend/eslint-rules/` (house lint
rules, `frontend/components/CLAUDE.md`) · `frontend/qa-artifacts/` (QA text
evidence, never images) · `frontend/.ds-sync-css/` (Tailwind input for the
design-system sync).
