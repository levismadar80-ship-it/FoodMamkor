> **⏳ Status: PENDING — re-based 23/12/2026.** Neither this patch nor #6813's `backend-filter-readers` was ever applied (Chrome was disconnected), and staging's `pr-checks.yml` moved on (npm audit leg, Postgres mirror, more), so the two older diffs no longer apply cleanly. **Apply `docs/ci/backend-filter-combined.diff` instead: one diff that does both, clean on staging blob `e1dbe8dd8cd4` (file sha256 `cc0f594bb2c73e36…`).** Result must have sha256 `e5b4825a020a282df4643b3de36b6eb512906f0b33c11f1a9041ec8ef1060c00` (= `/mnt/project-files/ci/pr-checks-combined-2026-12-23.yml`). The same commit moves both register rows (`backend-filter-readers`, `backend-filter-inputs`) to `applied`. If staging's blob is no longer `e1dbe8dd8cd4`, re-check with `git apply --check` and re-base by hand. The steps and shas below are the 18/12 version, kept as the record.
> The Chrome keeper route is replaced (security.md, MEH-4766, 21/12): a thread applies the combined diff in an ordinary PR after Sapir approves once on a card.


# `backend` paths filter — the files pytest reads outside `backend/` and `tests/` (MEH-3694)

Target: `.github/workflows/pr-checks.yml`, job `changes`, step `dorny/paths-filter`, filter `backend:`.

## What went wrong (18/12)

PR #6758 changed only frontend files, `frontend/package.json` among them. The
`backend` filter (`backend/**`, `tests/**`, `scripts/check_api_contract.py`,
`Dockerfile`, `.github/**`) did not match, so the pytest legs skipped. But
`tests/test_privacy_recipients.py:73` reads `frontend/package.json` (every npm
dependency must have a row in `docs/privacy/code-markers.tsv`), so the break
showed only after the merge, on staging. `docs/privacy/README.md` said the
check runs on «every PR (pytest)», which was not true.

## How the inputs were found (measured, not grepped)

Every test file that could touch the disk (210 of the files under `tests/`:
those with `read_text`, `open(`, `glob`, `os.walk`, `subprocess`,
`spec_from_file_location`, `parents[` …) was run under `pytest -n 4` with a
scratch `sitecustomize.py` that adds `sys.addaudithook` and logs every `open`,
`os.listdir`, `os.scandir` and `subprocess.Popen` of a path inside the repo but
outside the filter, with the test file that caused it. Child Python processes
load the same hook (`PYTHONPATH`). Result: 3,940 passed, 7 skipped, 60 errors
(DB fixtures in two `_test_*__p01.py` files, which read only `backend/alembic`).
A grep over the remaining files for repo-anchored paths (`ROOT /`,
`parents[1] /`, `"frontend/…"`, `"docs/…"`) found no other reader. This is measured coverage, not proof of every
possible read: some tests errored, whole-tree walks are handled separately,
and the exclusions below remain.

### Single-file readers identified in this audit

| Test | Reads | Realistic break |
|---|---|---|
| `test_privacy_recipients.py:73` | `frontend/package.json`, `docs/privacy/{recipients,code-markers}.tsv`, `frontend/messages/he.json` | yes: a new npm dependency (#6758) |
| `test_privacy_column_ledger.py`, `test_db_schema_doc.py` | `docs/privacy/columns.tsv`, `column-baseline.txt`, `frontend/app/[locale]/privacy/page.js`, `docs/DB_SCHEMA.md` | yes: a ledger or doc edit |
| 14 tests (e.g. `test_meh4210_consent_wording_pinned.py`, `test_site_pages_registry.py`, `test_meh4423_price_units.py`) | `frontend/messages/{he,en}.json` | yes: they pin copy |
| `test_site_pages_registry.py`, `test_owner_assistant.py`, `test_public_cache_and_gzip.py` | `frontend/app/**/page.js*` | yes: a page added or moved |
| 19 mirror tests (`test_meh3179_pricing_mirror.py`, `test_shared_constants.py`, `test_meh4354_badge_registry.py`, `test_indexnow.py` …) | named files in `frontend/lib/`, `frontend/components/`, `frontend/app/` | yes: they compare a frontend copy with the backend |
| `test_meh2109_agent_site.py`, `test_meh2109_mcp_icons.py`, `test_email_logo.py`, `test_indexnow.py` | `frontend/public/.well-known/**`, the two email logos, the IndexNow key `.txt` | yes |
| `test_meh0000_email_frame.py`, `test_meh4270_frontend_image.py`, `test_meh2134_…`, `test_meh3535_email_outbox.py` | `frontend/tailwind.tokens.json`, `frontend/Dockerfile`, `docker-compose.yml`, `.env.example`, `.railway/**` | yes |
| `test_golden_personas_seed.py`, `test_meh2952_is_test_guards.py`, `test_ci_catalog.py` | `frontend/e2e/golden/*.ts`, `frontend/e2e/webkit-core.txt` | yes |
| doc-sync tests (`test_state_machines_doc_sync`, `test_meh4454`, `test_meh3598`, `test_meh3599`, `test_meh3594`, `test_ci_catalog`, `test_meh3604_map_of_maps`, `test_meh3181`, `test_meh4275`, `test_meh4234`, `test_meh4456`, `test_meh2109_mcp_contract`, `test_table_rules`, `test_action_map_complete`, `test_recurring_checks_drift`) | 11 named `docs/*.md`, `docs/*.tsv` / `.toml` / `.json` ledgers, `docs/ci/*.tsv`, `docs/data/retention.tsv`, `docs/release/action-map.md`, `docs/ops/recurring-checks.md` | yes: a hand edit of a generated doc |
| Script tests (`action_map`, `ci_catalog`, `test_related`, `code_index`, `mutation/*`, `ops/*`, `ios-sim/*`, `hooks/token_guard` …) + `test_meh3306`, `test_meh2952` scanning every script | `scripts/**/*.py`, `scripts/anonymize_restored_db.sql`, `scripts/e2e/start-local-backend.sh`, `scripts/checks/code-index-no-header-baseline.txt` | yes: the code under test |
| `test_agent_guardrails.py`, `test_pr_skills_gate.py` | `.claude/hooks/*.py`, `.claude/settings.json` | yes (a human edit; CC is denied these paths) |

Left out on purpose: `frontend/package-lock.json` (no test reads it; only
`package.json`'s `dependencies` are read), and `test_meh2890_super_admin_env.py`
reading one vitest file and one e2e spec for «@gmail.com» (no realistic edit
adds a real address there).

## Coordinate with the pending batch patch

[#6813's staged proposal](backend-filter-readers.patch.md) and this proposal
are documentation only; neither has changed the live workflow. They
overlap on `frontend/package.json`, `docs/privacy/**`, and
`docs/DB_SCHEMA.md`. Apply each selector once. Preserve #6813's independent
full frontend/backend checks for Mergify batches, including
`BATCH_FULL_TESTS=off` and the matching effective `FE`/`BE` values for
same-commit reuse. Preserve this proposal's additional selectors and
frontend-only no-DB leg. When applying both, reconcile on the latest staging
workflow rather than pasting either prepared file over the other. The
single-proposal hashes below do not validate the combined workflow.

Check the filter and gate/reuse together: frontend-only PRs need the no-DB
leg; named backend-reader paths use the full backend legs; a Mergify batch
with the override enabled uses the full legs instead of the no-DB leg.
With the override off, the batch follows the ordinary path filter.
Mark each register row applied only after its workflow behavior lands.

## The change

```diff
--- a/.github/workflows/pr-checks.yml
+++ b/.github/workflows/pr-checks.yml
@@ -277,6 +277,71 @@
               # reads every workflow's cron lines, tests/test_meh2952_is_test_guards.py
               # reads .github/scripts. So any .github change still runs the backend legs.
               - '.github/**'
+              # MEH-3694 (18/12): pytest also reads files outside backend/ and
+              # tests/. PR #6758 changed only frontend/package.json, pytest was
+              # skipped, and test_privacy_recipients.py went red on staging.
+              # Each line below is a file a test reads and a realistic PR can
+              # break; the test is named next to it. Measured by tracing every
+              # open() of a full pytest run (docs/ci/backend-filter-inputs.patch.md).
+              # Tests that walk ALL of frontend/ are not covered here (same doc,
+              # «Not covered»): adding frontend/** would run pytest on every UI PR.
+              - 'frontend/package.json'                 # test_privacy_recipients.py:73 (npm deps vs docs/privacy/code-markers.tsv)
+              - 'docs/privacy/**'                       # test_privacy_recipients, test_privacy_column_ledger, test_db_schema_doc
+              - 'frontend/messages/*.json'              # 14 tests pin he/en strings, e.g. test_meh4210_consent_wording_pinned, test_privacy_recipients (privacy names)
+              - 'frontend/app/**/page.js*'              # test_site_pages_registry (backend page list = page files), test_owner_assistant (dashboard pages), test_privacy_column_ledger (privacy/page.js), test_public_cache_and_gzip (producers/page.jsx)
+              - 'frontend/app/sitemap.js'               # test_indexnow
+              - 'frontend/app/**/AdminDraftLinkAge.jsx'   # test_meh2496_claim_link_sent_at
+              - 'frontend/app/**/ImagesCard.jsx'          # test_meh2911_last_photo_guard
+              - 'frontend/lib/badges.js'                # test_meh4354_badge_registry
+              - 'frontend/lib/brand-profiles.js'        # test_meh297_admin_scan
+              - 'frontend/lib/business-features.js'     # test_meh3012_chat_feature_coverage, test_action_map_complete
+              - 'frontend/lib/dashboard-edit-anchors.js'  # test_owner_assistant
+              - 'frontend/lib/dietary-scope-conflict.js'  # test_meh3982_dietary_scope_conflict
+              - 'frontend/lib/owner-pages.js'           # test_owner_assistant
+              - 'frontend/lib/pricing.js'               # test_meh3179_pricing_mirror
+              - 'frontend/lib/product-price.js'         # test_meh2936_product_unit, test_meh3474_pack_unit, test_meh4423_price_units
+              - 'frontend/lib/producer-path.js'         # test_indexnow
+              - 'frontend/lib/site-region.js'           # test_meh4444_market
+              - 'frontend/lib/slug.js'                  # test_reserved_slugs_cover_site_routes
+              - 'frontend/lib/*.json'                   # ai-assistants, server-constants, signup-field-homes, static-routes, webmcp-search-tool (mirror tests)
+              - 'frontend/components/CategorySelector.jsx'   # test_shared_constants
+              - 'frontend/components/KashrutBadgeStrip.jsx'  # test_meh4354_badge_registry
+              - 'frontend/public/.well-known/**'        # test_meh2109_agent_site, test_meh2109_mcp_icons
+              - 'frontend/public/email-logo.png'        # test_email_logo
+              - 'frontend/public/logo-horizontal-he-no-tagline.svg'  # test_email_logo
+              - 'frontend/public/*.txt'                 # test_indexnow (IndexNow key file)
+              - 'frontend/tailwind.tokens.json'         # test_meh0000_email_frame
+              - 'frontend/Dockerfile'                   # test_meh4270_frontend_image
+              - 'docker-compose.yml'                    # test_meh4270_frontend_image
+              - '.env.example'                          # test_meh2134_approval_email_community
+              - '.railway/**'                           # test_meh3535_email_outbox
+              - 'frontend/e2e/golden/*.ts'              # test_golden_personas_seed (personas.ts), test_meh2952_is_test_guards (session.ts)
+              - 'docs/DB_SCHEMA.md'                     # test_db_schema_doc (generated from the models)
+              - 'docs/STATE_MACHINES.md'                # test_state_machines_doc_sync
+              - 'docs/ROUTE_ACCESS.md'                  # test_meh4454_route_access_map (generated)
+              - 'docs/ENVIRONMENT.md'                   # test_meh3598_env_map (generated)
+              - 'docs/JOBS.md'                          # test_meh3599_jobs_map (generated)
+              - 'docs/NOTIFICATIONS.md'                 # test_meh3594_notifications_map (generated)
+              - 'docs/CI_CATALOG.md'                    # test_ci_catalog (generated)
+              - 'docs/ARCHITECTURE.md'                  # test_meh3604_map_of_maps
+              - 'docs/DATA.md'                          # test_meh3604_map_of_maps
+              - 'docs/PRICING.md'                       # test_meh3179_pricing_mirror, test_meh3181_billing_summary
+              - 'docs/MIGRATIONS.md'                    # test_meh4275_migration_lock_timeout (runs the recipe in the doc)
+              - 'docs/analytics-events.tsv'             # test_meh4456_analytics_events
+              - 'docs/route-access-public.tsv'          # test_meh4454_route_access_map
+              - 'docs/env-registry.toml'                # test_meh4234_env_registry
+              - 'docs/mcp-tool-fingerprints.json'       # test_meh2109_mcp_contract
+              - 'docs/ci/*.tsv'                         # catalog.tsv, test-layers.tsv (test_ci_catalog)
+              - 'docs/data/retention.tsv'               # test_table_rules
+              - 'docs/release/action-map.md'            # test_action_map_complete
+              - 'docs/ops/recurring-checks.md'          # test_recurring_checks_drift
+              - 'frontend/e2e/webkit-core.txt'          # test_ci_catalog
+              - 'scripts/**/*.py'                       # script tests import a script by path (release/action_map, ci_catalog, test_related, code_index, mutation/*, ops/*, ios-sim/*, hooks/token_guard ...); test_meh3306 and test_meh2952 scan every .py here
+              - 'scripts/anonymize_restored_db.sql'     # test_restore_anonymize
+              - 'scripts/e2e/start-local-backend.sh'    # test_reset_staging
+              - 'scripts/checks/code-index-no-header-baseline.txt'  # test_meh3604_code_index
+              - '.claude/hooks/*.py'                    # test_agent_guardrails, test_pr_skills_gate, test_meh2952_is_test_guards
+              - '.claude/settings.json'                 # test_agent_guardrails (install_thread_settings reads it)
             # MEH-3694 (Sapir 22/11): only THIS file. The frontend/backend jobs
             # below are defined here, so an edit here can break them; an edit to
             # e2e.yml, staging-health.yml or any other workflow cannot. Before,
```

The filter only starts the existing pytest legs on more PRs; it changes no job.
Cost: a PR touching only `frontend/messages/*.json` or a mirrored `frontend/lib`
file now runs pytest (about 10 minutes on 3 shards); a PR touching other
frontend source still does not.

## Frontend-reading tests: a no-DB pytest leg (Sapir 18/12)

Nine test files walk all of `frontend/` source (see «Not covered» below), so
no narrow glob covers them, and `frontend/**` in the `backend` filter would run
the whole DB suite on every UI PR. Sapir's decision: a separate light job.

* **Job** `pytest-frontend-readers`, name `Frontend-reading tests (pytest, no DB)`.
  Same checkout, `setup-uv` (pinned by SHA) and `uv sync --frozen` as the
  backend legs; no Postgres service. It runs
  `pytest --noconftest` on exactly these files: `tests/test_privacy_recipients.py`,
  `tests/test_meh3604_code_index.py`, `tests/test_meh4211_referrer_tags_allowlisted.py`,
  `tests/test_meh4456_analytics_events.py`, `tests/test_meh4459_launch_copy_blocker.py`,
  `tests/test_meh3598_env_map.py`, `tests/test_meh2952_is_test_guards.py`,
  `tests/test_one_line_lists_guard.py`, `tests/test_meh3295_test_honesty.py`.
* **Why `--noconftest`:** `tests/conftest.py` has autouse fixtures
  (`_bootstrap_schema`, `_clean_tables`) that open the database for every
  test. Measured 18/12 with no database: without the flag, 61 errors; with it,
  61 passed. None of the nine uses a conftest fixture. `DATABASE_URL` points at
  a closed port, so a test that starts needing the database fails loudly.
* **When:** `frontend == 'true'` and `backend != 'true'` and
  `workflows != 'true'`, not a draft, no reuse. With backend or workflows
  touched the full pytest leg runs these files anyway, so this one skips.
* **Gate:** `CI gate (required)` needs it, and enforces it with `check_ran`
  (a `skipped` is a fail) only on that same frontend-only stack; on any other
  stack its `skipped` is not read. The MEH-4173 reuse step reads it from the
  earlier run (`R_PYTEST_FE_READERS`) and needs it on the same stack, so a
  label or body event never reads `missing`. A run from before this patch has
  no such job, so the first label event after it runs every leg (as before
  MEH-4173), never a false green. `Deploy gate` (`deploy.yml`) and
  `Staging health` do not read the pytest leg, so nothing changes there.
* **Runtime (local, 18/12, one process):** 61 tests, 23 s; per file:
  privacy_recipients 0.8 s, code_index 3.0 s, referrer_tags 2.1 s,
  analytics_events 1.0 s, launch_copy_blocker 1.9 s, env_map 4.2 s,
  is_test_guards 7.2 s, one_line_lists 1.1 s, test_honesty 7.6 s, plus the
  `uv sync` install (cached by `setup-uv`; not measured in CI).
* **Control:** with a made-up dependency added to `frontend/package.json`, the
  same command fails `test_the_real_ledgers_hold` (1 failed, 10 passed); with
  the file restored it passes.
* **Rollback:** delete the `pytest-frontend-readers` job, its line in
  `ci-gate.needs`, its `R_PYTEST_FE_READERS` env line, the `if` block that
  enforces it, and the two lines in the reuse step (`leg(...)` and `need+=`).
  Nothing else depends on it.

The job hunks (the filter hunk is above):

```diff
@@ -344,6 +409,7 @@
               { R_BUILD: leg("Frontend build (Next.js)"),
                 R_AI_SCAN: leg("AI artifact scan (build output)"),
                 R_PYTEST: leg("Backend tests (pytest)"),
+                R_PYTEST_FE_READERS: leg("Frontend-reading tests (pytest, no DB)"),
                 R_LINT_BACKEND: leg("Backend lint (ruff)"),
                 R_SEED_COVERAGE: leg("Seed coverage contract (MEH-1706)"),
                 R_BACKEND_MYPY: leg("Backend mypy (ratchet)"),
@@ -356,6 +422,8 @@
           if [ "$BE" = "true" ] || [ "$WF" = "true" ]; then need+=(R_PYTEST R_LINT_BACKEND R_SEED_COVERAGE R_BACKEND_MYPY); fi
           if [ "$FE" = "true" ] || [ "$WF" = "true" ]; then need+=(R_BUILD R_AI_SCAN R_FRONTEND_KNIP R_FRONTEND_TSC R_FRONTEND_VITEST); fi
           if [ "$DEPS" = "true" ]; then need+=(R_PIP_AUDIT); fi
+          # MEH-3694: the no-DB leg runs only on a frontend-only stack (its `if:`).
+          if [ "$FE" = "true" ] && [ "$BE" != "true" ] && [ "$WF" != "true" ]; then need+=(R_PYTEST_FE_READERS); fi
           first_missing() {
             for k in "${need[@]}"; do
               [ "$(jq -r --arg k "$k" '.[$k]' <<<"$prior")" = "missing" ] && { echo "$k"; return; }
@@ -829,6 +897,60 @@
           SMOKESHOW_GITHUB_PR_HEAD_SHA: ${{ github.event.pull_request.head.sha }}
 
   # ─────────────────────────────────────────────
+  # JOB 2a: pytest-frontend-readers (MEH-3694, Sapir 18/12)
+  # Nine pytest files walk ALL of frontend/ source (new npm deps, outside
+  # hosts, env vars, ?from= tags, analytics events, module headers, test
+  # honesty …), so any UI PR can break them, while the `backend` filter keeps
+  # the full suite skipped on such a PR. This leg runs only those nine, with
+  # no Postgres: `--noconftest` skips tests/conftest.py, whose autouse
+  # fixtures build the schema; none of the nine uses a conftest fixture
+  # (measured 18/12: 61 passed in ~25 s with DATABASE_URL pointing at a
+  # closed port). When backend or workflows match, the full pytest leg runs
+  # these files anyway, so this one skips. The list and the reason:
+  # docs/ci/backend-filter-inputs.patch.md «Frontend-reading tests».
+  # ─────────────────────────────────────────────
+  pytest-frontend-readers:
+    name: Frontend-reading tests (pytest, no DB)
+    needs: changes
+    if: ${{ needs.changes.outputs.frontend == 'true' && needs.changes.outputs.backend != 'true' && needs.changes.outputs.workflows != 'true' && (github.event.pull_request.draft == false || startsWith(github.head_ref, 'mergify/merge-queue/')) && needs.changes.outputs.reuse != 'true' }}
+    runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
+    timeout-minutes: 10
+
+    steps:
+      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
+
+      - name: Set up uv
+        uses: astral-sh/setup-uv@36300bab3f61b84e19f32b6bd26b7897f3c7e951 # v10.4.2
+        with:
+          version: "latest"
+          enable-cache: true
+          cache-dependency-glob: "backend/uv.lock"
+
+      - name: Install dependencies
+        run: uv sync --frozen
+        working-directory: backend
+
+      # DATABASE_URL points at a closed port on purpose: a test that starts
+      # needing the database fails here loudly instead of passing by luck.
+      - name: Run the nine frontend-reading tests (no database)
+        run: |
+          backend/.venv/bin/python -m pytest --noconftest \
+            tests/test_privacy_recipients.py \
+            tests/test_meh3604_code_index.py \
+            tests/test_meh4211_referrer_tags_allowlisted.py \
+            tests/test_meh4456_analytics_events.py \
+            tests/test_meh4459_launch_copy_blocker.py \
+            tests/test_meh3598_env_map.py \
+            tests/test_meh2952_is_test_guards.py \
+            tests/test_one_line_lists_guard.py \
+            tests/test_meh3295_test_honesty.py \
+            --tb=long --timeout=60
+        env:
+          PYTHONPATH: backend
+          SECRET_KEY: ci-test-secret-not-for-production
+          DATABASE_URL: postgresql://postgres:postgres@127.0.0.1:1/no-database
+
+  # ─────────────────────────────────────────────
   # JOB 2b: seed-coverage (MEH-1706 chunk C)
   # Runs backend/scripts/check_seed_coverage.py against the CI-local
   # Postgres, seeded from scratch. Catches code drift — a surface added
@@ -1262,6 +1384,7 @@
       - build
       - ai-artifact-scan
       - pytest
+      - pytest-frontend-readers
       - lint-backend
       - seed-coverage
       - env-drift
@@ -1355,6 +1478,7 @@
           R_BUILD: ${{ needs.build.result }}
           R_AI_SCAN: ${{ needs.ai-artifact-scan.result }}
           R_PYTEST: ${{ needs.pytest.result }}
+          R_PYTEST_FE_READERS: ${{ needs.pytest-frontend-readers.result }}
           R_LINT_BACKEND: ${{ needs.lint-backend.result }}
           R_SEED_COVERAGE: ${{ needs.seed-coverage.result }}
           R_ENV_DRIFT: ${{ needs.env-drift.result }}
@@ -1442,7 +1566,7 @@
           # Only success / failure was carried over; `missing` fails check_ran.
           if [ "$REUSE" = "true" ]; then
             echo "Label / body event — heavy legs read from the earlier run of this commit: $PRIOR"
-            for v in R_BUILD R_AI_SCAN R_PYTEST R_LINT_BACKEND R_SEED_COVERAGE R_BACKEND_MYPY R_FRONTEND_KNIP R_FRONTEND_TSC R_FRONTEND_VITEST R_PIP_AUDIT; do
+            for v in R_BUILD R_AI_SCAN R_PYTEST R_PYTEST_FE_READERS R_LINT_BACKEND R_SEED_COVERAGE R_BACKEND_MYPY R_FRONTEND_KNIP R_FRONTEND_TSC R_FRONTEND_VITEST R_PIP_AUDIT; do
               printf -v "$v" '%s' "$(jq -r --arg k "$v" '.[$k] // "missing"' <<<"$PRIOR")"
             done
           fi
@@ -1491,6 +1615,15 @@
             echo "Frontend stack not touched — frontend checks not enforced."
           fi
 
+          # MEH-3694: mirror the leg's own `if:`. On a frontend-only stack the
+          # full pytest leg is skipped, so the nine tests that read all of
+          # frontend/ must have run here. With backend or workflows touched
+          # the full suite ran them and this leg is `skipped` — not read.
+          if [ "$FRONTEND_TOUCHED" = "true" ] && [ "$BACKEND_TOUCHED" != "true" ] && [ "$WORKFLOWS_TOUCHED" != "true" ]; then
+            echo "Frontend-only stack — enforcing the frontend-reading pytest files:"
+            check_ran "Frontend-reading tests (pytest, no DB)" "$R_PYTEST_FE_READERS"
+          fi
+
           if [ "$BACKEND_TOUCHED" != "true" ] && [ "$FRONTEND_TOUCHED" != "true" ] && [ "$WORKFLOWS_TOUCHED" != "true" ]; then
             echo "Neither stack touched (docs-only) — only the stack-independent legs enforced."
           fi
```

## Evidence

* `git apply --check` of the combined diff (filter + job) against `origin/staging` (`pr-checks.yml` blob `75900a748040`, re-checked 18/12): clean.
* The patched file parses as YAML (21 jobs; `pytest-frontend-readers` in `ci-gate.needs`), and the inner `filters:` block parses too (`backend`: 62 entries).
* `actionlint` 1.x (pip `actionlint-py`, shellcheck off): the same single finding before and after (line 81, `github.head_ref` in a script, pre-existing); nothing new.
* Every single-file read in the trace above, outside the whole-tree walkers listed below, matches a `backend` glob (checked with a glob-to-regex matcher, `**/` = any depth). Control: `frontend/app/[locale]/x/page.jsx` matches, `frontend/components/Foo.jsx` does not.
* sha256 of `pr-checks.yml`: staging `b209228d4f70a5cb…`; after #6813's diff `162e33b8dc4aea7b…`; after this delta `0a496c1684e7c123…f3f451` (full value in step 2). `git apply --check` clean at each step against `origin/staging` blob `75900a748040`; YAML parses (re-checked 18/12).

## How to apply (Chrome keeper) — after #6813's patch, in this order

1. Apply #6813's `docs/ci/backend-filter-readers.diff` first (its own note), on a `feature/meh-3694-*` branch cut from staging. Measured 18/12: that diff gives `pr-checks.yml` sha256 `162e33b8dc4aea7b…`, **not** the `3dd6a8f3…` its original note states (same result with `git apply` and `patch`); #6829 proposes correcting that note.
2. Then `git apply docs/ci/backend-filter-frontend-readers.diff` on the same branch. The final file must have sha256 `0a496c1684e7c123a7d7d7c4f0aa92b89d66ac6073f384b823c4f13e00f3f451` (= `/mnt/project-files/ci/pr-checks-after-readers.yml`; staging's blob stays `75900a748040` until step 1 lands). If the staging workflow blob differs, recheck both patches in order with `git apply --check`; reconcile any failed hunks and recompute the checksum even if both checks pass.
3. Commit with `ci(pr-checks): backend filter lists the files pytest reads outside backend/, plus a no-DB pytest leg for the frontend-reading tests (MEH-3694)`.
4. The thread verifies the committed file byte for byte, moves this register row to `applied` and the banner to APPLIED, and updates the «When pytest runs» note in `docs/privacy/README.md`.

## Not covered

Nine tests walk all of `frontend/` source (and some all of the repo), so any
frontend PR can break them, and no narrow glob covers that:
`test_privacy_recipients` (a new outside host or env var in `frontend/app`,
`components`, `lib`, `hooks`), `test_meh3604_code_index` (a new module without a
header comment), `test_meh4211_referrer_tags_allowlisted` (a new `?from=` tag),
`test_meh4456_analytics_events` (a new event), `test_meh4459_launch_copy_blocker`,
`test_meh3598_env_map`, `test_meh2952_is_test_guards`,
`test_one_line_lists_guard`, `test_meh3295_test_honesty` (the last one also runs
as `scripts/checks/test-honesty-guard.sh` in Repo guards). Covering them by path
means `frontend/**`, which runs the whole DB suite on every UI PR. They are
covered instead by the no-DB leg of this same patch («Frontend-reading tests»
above).
