# Patch: fewer CI runs cancelled halfway (MEH-4226)

**Targets:** `.github/workflows/e2e.yml` and `.github/workflows/pr-checks.yml`. `.github/**` is denied to CC edits (security.md), so the change is prepared here as full files (`docs/ci/meh-4226-e2e.yml`, `docs/ci/meh-4226-pr-checks.yml`) and committed through the web editor (Claude in Chrome) on this PR's branch. After the commit: compare sha256, delete the two staged copies, regenerate `docs/CI_CATALOG.md`.

## Why (measured 02/12 19:45Z → 03/12 19:45Z, Actions runs and jobs API)

1,937 workflow runs in 24 hours. `E2E Tests`: 138 of 296 runs cancelled. `PR Checks`: 74 of 367 cancelled. The jobs that were still running when their run was cancelled add up to about 1,450 runner-minutes.

| Cause | Runs | Cancelled job-minutes | Changed here? |
|---|---|---|---|
| A new push to the same PR cancels the older run (`cancel-in-progress`) | 51 E2E + 29 PR Checks | ≈ 975 | No. This is the standard setting (GitHub docs, every large repo): the old commit's result is worthless once a newer one is pushed. Fewer pushes per PR is the only lever. |
| E2E runs on a **draft** PR, then the next push or the `run-e2e` label cancels it | 53 E2E | ≈ 156 | **Yes, part A** |
| A label or body edit lands while the code run of the same commit is still going; the reuse step (MEH-4173) finds nothing finished, so the edit's run starts all ~20 jobs beside the code run, and the next edit cancels it | 54 extra full `PR Checks` runs on an already-running commit (cancelled or not) | ≈ 1,400 job-minutes of heavy legs | **Yes, part B** |
| A push to staging while an E2E staging run is queued: the queued one is replaced | 26 | 0 (never started) | No: intended coalescing (MEH-2779). |

## Part A — `e2e.yml`: no E2E on a draft PR; marking it ready starts the one full run

- `ready_for_review` added to `pull_request.types`.
- `!github.event.pull_request.draft` added to the `if:` of `e2e`, `e2e-webkit-core` and `e2e-gate`. For a non-PR event the expression is `!null` = true, so push, nightly and manual runs are unchanged.
- The `Paths filter` job still runs on a draft (seconds). `ready_for_review` falls in the `-code` concurrency bucket, like `synchronize`.
- Same shape as `pr-checks.yml` since MEH-926, and what workflow rule 46 already tells every thread: open as a draft with every label, then mark ready once.

## Part B — `pr-checks.yml`: a label or body event waits for the code run of the same commit instead of running beside it

In the `reuse` step of `Paths filter` (MEH-4173), on `labeled` / `unlabeled` / `edited` only:

- If a leg is missing, wait (every 30 s, at most 35 minutes) until every **earlier-created** run of `pr-checks.yml` on the same head commit has finished, then look again. Only earlier runs, so two waiting runs never wait for each other.
- If the PR head moves while it waits, the run stops red on that old commit (the newer push's run is the one that counts; nothing merges an old head).
- A lookup error, or 35 minutes with no end → every leg runs here, exactly as before.
- `Paths filter` timeout 5 → 45 minutes. New env `PR_NUMBER`.

No gate is loosened (rule 32): a leg is still taken from another run only when that run tested the same head on the same base; in every other case it runs here.

## Checked

- `yaml.safe_load` on both files; `diff` below is the whole change.
- The reuse script, extracted from the patched file, against a fake `gh` (scratch dir, not in the tree):

| Case | Result |
|---|---|
| `edited`, code run of the commit finishes after 3 polls, backend legs present | waited, `reuse=true` |
| `labeled`, code run already finished | no wait, `reuse=true` |
| `edited`, frontend also touched, finished run has no frontend legs | waited, `reuse=false` (all legs run) |
| `edited`, PR head moves while waiting | exit 1, error names the newer push |
| `edited`, earlier run never finishes | 70 polls, then `reuse=false` |
| `synchronize` | `reuse=false` at once (code event) |
| a LATER run of the same commit still in progress | ignored (no mutual wait) |

**Expected sha256 after applying:**

- `.github/workflows/e2e.yml`: `a451be0d33ee5befd7fda8f357ee0c4979a211b09a7e5392fcefbe3dbe83cea2`
- `.github/workflows/pr-checks.yml`: `bd556aa21cdb00daf86d7796ecc5c22b93b3d624f345ddca5871ffcefde35c88`

Prepared on staging `b3cb52052`.

```diff
--- a/.github/workflows/e2e.yml
+++ b/.github/workflows/e2e.yml
@@ -41,7 +41,12 @@
     # MEH-2779: `labeled` is load-bearing — adding the `run-e2e` label is what
     # starts the suite on a PR (see the e2e job's `if:`). The other three are
     # the GitHub defaults, listed because naming `types` replaces them.
-    types: [opened, synchronize, reopened, labeled]
+    # MEH-4226: `ready_for_review` too. The suite skips on a draft PR (the
+    # `!github.event.pull_request.draft` clause in the e2e, e2e-webkit-core and
+    # e2e-gate `if:`), so marking the PR ready is what starts its one full run,
+    # as in pr-checks.yml (MEH-926). Measured 02–03/12: 53 E2E runs on drafts
+    # were cancelled mid-run by the next push or the run-e2e label.
+    types: [opened, synchronize, reopened, labeled, ready_for_review]
   push:
     branches: [staging]
   # MEH-1712 — manual run, for the MEH-1712 diagnostics artifact (the step
@@ -286,6 +291,7 @@
        github.event.schedule == '30 1 * * *') &&
       github.actor != 'dependabot[bot]' &&
       (github.event.action != 'labeled' || github.event.label.name == 'run-e2e') &&
+      !github.event.pull_request.draft &&
       needs.filter.outputs.nightly_unchanged != 'true'
 
     # MEH-2973: PR runs test against a throwaway backend on localhost:8080,
@@ -1160,7 +1166,8 @@
        (github.event_name == 'pull_request' && contains(github.event.pull_request.labels.*.name, 'run-e2e') &&
         (github.event.action != 'labeled' || github.event.label.name == 'run-e2e')) ||
        github.event_name == 'workflow_dispatch') &&
-      github.actor != 'dependabot[bot]'
+      github.actor != 'dependabot[bot]' &&
+      !github.event.pull_request.draft
 
     steps:
       - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
@@ -1291,6 +1298,7 @@
       (!(vars.CI_MODE == 'private' || github.event.repository.private) || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' ||
        (github.event_name == 'pull_request' && contains(github.event.pull_request.labels.*.name, 'run-e2e'))) &&
       needs.filter.outputs.nightly_unchanged != 'true' &&
+      !github.event.pull_request.draft &&
       !(github.event_name == 'push' && needs.e2e.result == 'skipped' && needs.filter.result == 'success')
     # MEH-1799: on a push to staging that skipped the suite (no frontend
     # change), publish no gate status at all instead of a fresh `success` on
--- a/.github/workflows/pr-checks.yml
+++ b/.github/workflows/pr-checks.yml
@@ -225,7 +225,9 @@
   changes:
     name: Paths filter
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
-    timeout-minutes: 5
+    # MEH-4226: 45, not 5 — on a label or body event the reuse step may wait up
+    # to 35 minutes for the code run of the same commit (see that step).
+    timeout-minutes: 45
     outputs:
       frontend: ${{ steps.filter.outputs.frontend }}
       backend: ${{ steps.filter.outputs.backend }}
@@ -299,6 +301,7 @@
           HEAD_SHA: ${{ github.event.pull_request.head.sha }}
           MERGE_SHA: ${{ github.sha }}
           THIS_RUN_ID: ${{ github.run_id }}
+          PR_NUMBER: ${{ github.event.pull_request.number }}
           GH_TOKEN: ${{ github.token }}
           GH_REPO: ${{ github.repository }}
         run: |
@@ -333,15 +336,52 @@
                 R_FRONTEND_VITEST: leg("Frontend unit tests (vitest)"),
                 R_PIP_AUDIT: leg("Backend dependency audit (pip-audit)") }' <<<"$jobs"
           }
-          prior=$(lookup) || no_reuse "::warning::Reuse lookup failed — running every leg here."
-          echo "Earlier results for $HEAD_SHA on this base: $prior"
           need=()
           if [ "$BE" = "true" ] || [ "$WF" = "true" ]; then need+=(R_PYTEST R_LINT_BACKEND R_SEED_COVERAGE R_BACKEND_MYPY); fi
           if [ "$FE" = "true" ] || [ "$WF" = "true" ]; then need+=(R_BUILD R_AI_SCAN R_FRONTEND_KNIP R_FRONTEND_TSC R_FRONTEND_VITEST); fi
           if [ "$DEPS" = "true" ]; then need+=(R_PIP_AUDIT); fi
-          for k in "${need[@]}"; do
-            [ "$(jq -r --arg k "$k" '.[$k]' <<<"$prior")" = "missing" ] && no_reuse "No earlier result for $k on this commit and base — running every leg here."
-          done
+          first_missing() {
+            for k in "${need[@]}"; do
+              [ "$(jq -r --arg k "$k" '.[$k]' <<<"$prior")" = "missing" ] && { echo "$k"; return; }
+            done
+          }
+          # MEH-4226: a label or body edit usually lands while the code run of
+          # the same commit is still going (measured 02–03/12: those runs found
+          # nothing to reuse, ran all ~20 jobs beside the code run, and the next
+          # edit cancelled them). So wait for every EARLIER run of this commit
+          # to finish, then look again. Only earlier runs (created before this
+          # one), so two waiting runs never wait for each other. If the PR head
+          # moves meanwhile, this run tests a commit nobody will merge: it stops
+          # red on that old commit and the new push's run decides. A lookup
+          # error or 35 minutes without an end → every leg runs, as before.
+          wait_for_earlier() {
+            local mine busy head_now
+            mine=$(gh api "repos/$GH_REPO/actions/runs/$THIS_RUN_ID" --jq '.created_at | fromdate') || return 1
+            for _ in $(seq 1 70); do
+              busy=$(gh api "repos/$GH_REPO/actions/workflows/pr-checks.yml/runs?head_sha=$HEAD_SHA&event=pull_request&per_page=100" \
+                --jq "[.workflow_runs[] | select(.id != $THIS_RUN_ID and .status != \"completed\" and (.created_at | fromdate) < $mine)] | length") || return 1
+              [ "$busy" = "0" ] && return 0
+              head_now=$(gh api "repos/$GH_REPO/pulls/$PR_NUMBER" --jq '.head.sha') || return 1
+              [ "$head_now" != "$HEAD_SHA" ] && return 2
+              echo "Waiting for $busy earlier run(s) of $HEAD_SHA…"
+              sleep 30
+            done
+            return 1
+          }
+          prior=$(lookup) || no_reuse "::warning::Reuse lookup failed — running every leg here."
+          echo "Earlier results for $HEAD_SHA on this base: $prior"
+          if [ -n "$(first_missing)" ]; then
+            wait_for_earlier; rc=$?
+            if [ "$rc" = "2" ]; then
+              echo "::error::The PR head moved past $HEAD_SHA while this run waited; the newer push's run is the one that counts."
+              exit 1
+            fi
+            [ "$rc" = "0" ] || no_reuse "Earlier run did not finish in time (or lookup error) — running every leg here."
+            prior=$(lookup) || no_reuse "::warning::Reuse lookup failed — running every leg here."
+            echo "Earlier results after waiting: $prior"
+          fi
+          k=$(first_missing)
+          [ -n "$k" ] && no_reuse "No earlier result for $k on this commit and base — running every leg here."
           echo "reuse=true" >> "$GITHUB_OUTPUT"
           echo "prior=$prior" >> "$GITHUB_OUTPUT"
 
```
