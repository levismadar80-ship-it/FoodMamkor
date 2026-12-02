# Patch: label and body events reuse the code run in PR Checks (MEH-4173)

**Target:** `.github/workflows/pr-checks.yml`. `.github/**` is denied to CC edits (security.md), so the change is prepared here and committed through the web editor, on this PR's branch.

**Why:** measured 02/12/2026. 87 runs were queued, all waiting for `ubuntu-latest`: the repo is public, so the limit is the account's cap on concurrent GitHub-hosted jobs (Free 20, Pro 40, [GitHub docs](https://docs.github.com/en/actions/reference/limits)). One code push is about 37 jobs. `PR Checks` ran 2.2 times per commit, because `labeled`, `unlabeled` and `edited` each have their own concurrency bucket (MEH-1523, MEH-1653) and each ran all 24 jobs, although none of them changes the code.

**What changes:**

- On `labeled` / `unlabeled` / `edited`, the heavy jobs skip: build, AI artifact scan, pytest (shards and aggregator), seed coverage, ruff, mypy, Knip, tsc, vitest (shards and aggregator), pip-audit. The light jobs that read labels and the body still run: branch name, DO-NOT-MERGE marker, repo guards (pr-evidence-guard reads the body), qa size, env drift, paths filter, Linear mentions.
- In those runs, `CI gate` reads each heavy leg from the latest earlier run of `pr-checks.yml` on the same head commit (Actions jobs API, so a same-named job in another workflow, e.g. `dependency-audit.yml`, is never read). Only a completed `success` or `failure` counts; a leg still running, cancelled or never run reads `missing`, which `check_ran` fails. The code run's own gate lands later and is the newer `CI gate` on the commit. This is stricter than before for that run: a cancelled leg is not passed as SUPERSEDED.
- New permission `actions: read`, for that lookup.
- Code events (`opened`, `synchronize`, `reopened`, `ready_for_review`) and `workflow_dispatch` are unchanged (`github.event.action` is empty on a dispatch).

No gate is loosened (rule 32): every leg the gate enforced before is still enforced, from the run that measured it.

**Expected file sha256 after applying:** `bd715257f354e54f95d43fc4ab9d8dceac100e6429252ad5169d9d115f1d196f`

**Checked:** `git apply --check` on staging `c45bdec77`; `yaml.safe_load` on the result; `bash -n` on the gate script; the lookup block run against three real commits:

| Commit | What its code run did | Lookup read |
|---|---|---|
| `c45bdec7` (run 46889447232) | all green | build, pytest, ruff, vitest… = `success` |
| run 46868872824 | `Backend lint (ruff)` red | ruff = `failure`, pytest = `success` |
| `a24521be` (run 46902993294, still queued) | not run yet | every leg = `missing` |

```diff
--- a/.github/workflows/pr-checks.yml
+++ b/.github/workflows/pr-checks.yml
@@ -41,6 +41,9 @@
 permissions:
   contents: read
   pull-requests: read
+  # MEH-4173: the CI gate of a label/body-edit run reads the heavy legs'
+  # results from the code run of the same commit (Actions jobs API).
+  actions: read
 
 concurrency:
   # MEH-1653: ready_for_review מקבל group נפרד כדי שלא יבטל ריצת synchronize
@@ -275,7 +278,7 @@
   build:
     name: Frontend build (Next.js)
     needs: changes
-    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && !contains(fromJSON('["labeled","unlabeled","edited"]'), github.event.action) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 15
     defaults:
@@ -332,7 +335,7 @@
   ai-artifact-scan:
     name: AI artifact scan (build output)
     needs: [changes, build]
-    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && !contains(fromJSON('["labeled","unlabeled","edited"]'), github.event.action) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 15
     defaults:
@@ -407,7 +410,7 @@
   pytest-shard:
     name: Backend tests (pytest ${{ matrix.shard }}/${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 1 || 3 }})
     needs: changes
-    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && !contains(fromJSON('["labeled","unlabeled","edited"]'), github.event.action) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 30
     strategy:
@@ -605,7 +608,7 @@
   pytest:
     name: Backend tests (pytest)
     needs: [changes, pytest-shard]
-    if: ${{ !cancelled() && (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ !cancelled() && (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && !contains(fromJSON('["labeled","unlabeled","edited"]'), github.event.action) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
     steps:
@@ -696,7 +699,7 @@
   seed-coverage:
     name: Seed coverage contract (MEH-1706)
     needs: changes
-    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && !contains(fromJSON('["labeled","unlabeled","edited"]'), github.event.action) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
 
@@ -766,7 +769,7 @@
   lint-backend:
     name: Backend lint (ruff)
     needs: changes
-    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && !contains(fromJSON('["labeled","unlabeled","edited"]'), github.event.action) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 5
 
@@ -843,7 +846,7 @@
   backend-mypy:
     name: Backend mypy (ratchet)
     needs: changes
-    if: ${{ needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true' }}
+    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && !contains(fromJSON('["labeled","unlabeled","edited"]'), github.event.action) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
 
@@ -876,7 +879,7 @@
   frontend-knip:
     name: Frontend Knip (dead-code ratchet)
     needs: changes
-    if: ${{ needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true' }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && !contains(fromJSON('["labeled","unlabeled","edited"]'), github.event.action) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
     defaults:
@@ -913,7 +916,7 @@
   frontend-tsc-strict:
     name: Frontend tsc strict (warn-only)
     needs: changes
-    if: ${{ needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true' }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && !contains(fromJSON('["labeled","unlabeled","edited"]'), github.event.action) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
     continue-on-error: true
@@ -945,7 +948,7 @@
   frontend-vitest-shard:
     name: Frontend unit tests (vitest ${{ matrix.shard }}/${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 1 || 3 }})
     needs: changes
-    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && !contains(fromJSON('["labeled","unlabeled","edited"]'), github.event.action) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 15
     strategy:
@@ -982,7 +985,7 @@
   frontend-vitest:
     name: Frontend unit tests (vitest)
     needs: [changes, frontend-vitest-shard]
-    if: ${{ !cancelled() && (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ !cancelled() && (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && !contains(fromJSON('["labeled","unlabeled","edited"]'), github.event.action) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
     defaults:
@@ -1089,7 +1092,7 @@
   pip-audit:
     name: Backend dependency audit (pip-audit)
     needs: changes
-    if: ${{ needs.changes.outputs.deps == 'true' && github.event.pull_request.draft == false }}
+    if: ${{ needs.changes.outputs.deps == 'true' && github.event.pull_request.draft == false && !contains(fromJSON('["labeled","unlabeled","edited"]'), github.event.action) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
     permissions:
@@ -1158,6 +1161,14 @@
           R_FRONTEND_VITEST: ${{ needs.frontend-vitest.result }}
           R_PIP_AUDIT: ${{ needs.pip-audit.result }}
           DEPS_TOUCHED: ${{ needs.changes.outputs.deps }}
+          # MEH-4173: a label or body edit does not change the code, so the
+          # heavy legs are skipped in that run (`if:` above) and their result is
+          # read from the code run of the same commit instead.
+          EVENT_ACTION: ${{ github.event.action }}
+          HEAD_SHA: ${{ github.event.pull_request.head.sha }}
+          THIS_RUN_ID: ${{ github.run_id }}
+          GH_TOKEN: ${{ github.token }}
+          GH_REPO: ${{ github.repository }}
         run: |
           set -euo pipefail
           fail=0
@@ -1216,6 +1227,39 @@
             exit 1
           fi
 
+          # MEH-4173: label / unlabel / body edit → the code did not change.
+          # The heavy legs did not run here; take each one's result from the
+          # latest earlier run of THIS workflow on the same head commit. Only a
+          # completed success/failure counts: a leg that is still running, was
+          # cancelled, or never ran there reads `missing`, which check_ran fails
+          # on. The code run's own gate finishes later and is the newer
+          # `CI gate` on the commit, so a red here while it runs is temporary.
+          case "$EVENT_ACTION" in
+            labeled|unlabeled|edited)
+              echo "Metadata event ($EVENT_ACTION) — reading the heavy legs from the code run of $HEAD_SHA:"
+              runs=$(gh api "repos/$GH_REPO/actions/workflows/pr-checks.yml/runs?head_sha=$HEAD_SHA&event=pull_request&per_page=100" \
+                --jq ".workflow_runs[] | select(.id != $THIS_RUN_ID) | .id")
+              jobs_json="[]"
+              for r in $runs; do
+                page=$(gh api "repos/$GH_REPO/actions/runs/$r/jobs?filter=all&per_page=100" --jq '.jobs')
+                jobs_json=$(jq -s 'add' <(printf '%s' "$jobs_json") <(printf '%s' "$page"))
+              done
+              prior() {
+                jq -r --arg n "$1" '[.[] | select(.name == $n and .status == "completed" and .conclusion != "skipped" and .conclusion != "cancelled")] | sort_by(.completed_at) | last | .conclusion // "missing"' <<<"$jobs_json"
+              }
+              R_BUILD=$(prior "Frontend build (Next.js)")
+              R_AI_SCAN=$(prior "AI artifact scan (build output)")
+              R_PYTEST=$(prior "Backend tests (pytest)")
+              R_LINT_BACKEND=$(prior "Backend lint (ruff)")
+              R_SEED_COVERAGE=$(prior "Seed coverage contract (MEH-1706)")
+              R_BACKEND_MYPY=$(prior "Backend mypy (ratchet)")
+              R_FRONTEND_KNIP=$(prior "Frontend Knip (dead-code ratchet)")
+              R_FRONTEND_TSC=$(prior "Frontend tsc strict (warn-only)")
+              R_FRONTEND_VITEST=$(prior "Frontend unit tests (vitest)")
+              R_PIP_AUDIT=$(prior "Backend dependency audit (pip-audit)")
+              ;;
+          esac
+
           echo "Always required (stack-independent):"
           check_ran "DO-NOT-MERGE marker gate" "$R_DNM"
           check_ran "qa-artifacts size cap" "$R_QA_SIZE"
```
