> **⏳ Status: PENDING — as-of 18/12/2026.** Prepared and checked; waits for the Chrome keeper to commit it. Prepared file: `/mnt/project-files/ci/pr-checks-backend-filter.yml`.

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
`parents[1] /`, `"frontend/…"`, `"docs/…"`) found no other reader.

### Tests that read single files outside the filter (all covered by this patch)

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

## Evidence

* `git apply --check` against `origin/staging` 43cdfd18d2e (`pr-checks.yml` blob `75900a748040`): clean.
* The patched file parses as YAML, and the inner `filters:` block parses too (`backend`: 62 entries).
* Every single-file read in the trace above, outside the whole-tree walkers listed below, matches a `backend` glob (checked with a glob-to-regex matcher, `**/` = any depth). Control: `frontend/app/[locale]/x/page.jsx` matches, `frontend/components/Foo.jsx` does not.
* sha256 of `pr-checks.yml`: before `b209228d4f70a5cbd5c4027c555d65deef1cf8fd913b0f9994b88759ded9996f`, after `eaf7150c5f261b9e1877906f8a6dc569f7384777b44f914dd52b9d5a0d732e8f` (= `/mnt/project-files/ci/pr-checks-backend-filter.yml`). The "after" holds only while staging's `pr-checks.yml` is still blob `75900a748040`; if it moved, apply the hunk by hand and re-measure.

## How to apply (Chrome keeper)

1. Open `.github/workflows/pr-checks.yml` on a `feature/meh-3694-*` branch in the GitHub web editor.
2. Insert the added lines after `              - '.github/**'` in the `backend:` filter, byte for byte (spaces, no tabs), or paste the prepared file whole if staging's blob is still `75900a748040`.
3. Commit with `ci(pr-checks): the backend filter lists the files pytest reads outside backend/ (MEH-3694)`.
4. The thread checks the committed blob's sha256 against the "after" value, then moves the register row to `applied` and this banner to APPLIED, and updates the «When pytest runs» note in `docs/privacy/README.md`.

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
means `frontend/**`, which runs the whole DB suite on every UI PR. The cheaper
fix is a separate decision: a light, DB-free pytest leg that runs only these
files whenever `frontend` matches (they need no Postgres and finish in seconds).
