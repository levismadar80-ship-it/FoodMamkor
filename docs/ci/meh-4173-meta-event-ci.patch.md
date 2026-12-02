# Patch: label and body events reuse the code run in PR Checks (MEH-4173)

**Target:** `.github/workflows/pr-checks.yml`. `.github/**` is denied to CC edits (security.md), so the change is prepared here and committed through the web editor, on this PR's branch.

**Why:** measured 02/12/2026. 87 runs were queued, all waiting for `ubuntu-latest`: the repo is public, so the limit is the account's cap on concurrent GitHub-hosted jobs (Free 20, Pro 40, [GitHub docs](https://docs.github.com/en/actions/reference/limits)). One code push is about 37 jobs. `PR Checks` ran 2.2 times per commit, because `labeled`, `unlabeled` and `edited` each have their own concurrency bucket (MEH-1523, MEH-1653) and each ran all 24 jobs, although none of them changes the code.

**What changes:**

- A new step in the `Paths filter` job (`reuse`), on `labeled` / `unlabeled` / `edited` only, looks for an earlier completed run of `pr-checks.yml` on the same head commit **and the same base**: the base tip this run merges with (first parent of `github.sha`) was committed at least 5 minutes before that run started, so its merge ref already contained it. It collects each heavy leg's latest `success` / `failure` (Actions jobs API, so a same-named job in another workflow, e.g. `dependency-audit.yml`, is never read). It sets `reuse=true` only when every leg CI gate will enforce for this stack has a result.
- When `reuse=true`, the heavy jobs skip: build, AI artifact scan, pytest (shards and aggregator), seed coverage, ruff, mypy, Knip, tsc, vitest (shards and aggregator), pip-audit. The light jobs that read labels and the body still run: branch name, DO-NOT-MERGE marker, repo guards (pr-evidence-guard reads the body), qa size, env drift, paths filter, Linear mentions. `CI gate` reads the heavy legs from `prior`.
- Otherwise (a code event, a base that moved, no finished earlier run, a missing leg, an API error) `reuse=false` and every leg runs in this run, exactly as before. So a label or edit after staging moved still re-tests against the new base (rule 5a review, finding 1).
- New permission `actions: read`, for the lookup.
- Code events (`opened`, `synchronize`, `reopened`, `ready_for_review`) and `workflow_dispatch` are unchanged.

No gate is loosened (rule 32): a leg is taken from another run only when that run tested the same head on the same base; in every other case it runs here.

**Expected file sha256 after applying:** `9a00ef6b62842e6b10d6a74252c2e26175522a5b99f07dbc9661761602a18b89`

**Checked:** `git apply --check` on staging `c45bdec77`; `yaml.safe_load`; `bash -n` on both scripts. The reuse step was run against real PRs, and the gate script with the values it produces:

| Case | Result |
|---|---|
| PR #5682 `labeled`, backend-only, earlier run finished on the same base | `reuse=true`, pytest/ruff/seed/mypy = `success` |
| same PR, frontend also touched (no frontend legs in the earlier run) | `reuse=false` (R_BUILD missing) |
| same PR, `synchronize` | `reuse=false` (code event) |
| same PR, base tip dated after the earlier run (shimmed `gh`) | `reuse=false` |
| PR #5684 `edited`, earlier run still running | `reuse=false` |
| gate, `reuse=true` with ruff `failure` | red, exit 1 |
| gate, `reuse=true` all `success` | green |
| gate, `reuse=false` with skipped legs (control) | red, exit 1 |

```diff
--- a/.github/workflows/pr-checks.yml
+++ b/.github/workflows/pr-checks.yml
@@ -30,6 +30,8 @@
     # not re-run the gate and the stale green stands — the marker would never
     # block anything. Removing it would likewise not clear the red without a
     # push, which rule 30 does not permit CC to manufacture.
+    # MEH-4173: these three still start a run, but the heavy legs reuse the
+    # code run of the same commit and base when there is one (`reuse` below).
     # `edited` (22/11, Sapir): pr-evidence-guard reads the PR body, so a line
     # added to the body must re-run it. Without it the red stood until the next
     # push, and that push spent a Vercel deployment for nothing (#5109).
@@ -41,6 +43,9 @@
 permissions:
   contents: read
   pull-requests: read
+  # MEH-4173: the Paths filter job looks up the earlier code run of the same
+  # commit (Actions runs/jobs API) so a label or body edit can reuse it.
+  actions: read
 
 concurrency:
   # MEH-1653: ready_for_review מקבל group נפרד כדי שלא יבטל ריצת synchronize
@@ -223,6 +228,8 @@
       backend: ${{ steps.filter.outputs.backend }}
       workflows: ${{ steps.filter.outputs.workflows }}
       deps: ${{ steps.filter.outputs.deps }}
+      reuse: ${{ steps.reuse.outputs.reuse }}
+      prior: ${{ steps.reuse.outputs.prior }}
     steps:
       - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
       - uses: dorny/paths-filter@ceb8a2b8f2d89434be7ff52d3de7ec3738c5cc9d # v4.0.3
@@ -268,6 +275,72 @@
             deps:
               - 'backend/pyproject.toml'
               - 'backend/uv.lock'
+      # MEH-4173: a label, unlabel or body edit does not change the code. If an
+      # earlier run of this workflow on the same head commit already measured
+      # the heavy legs against the same base tip, reuse its results: the heavy
+      # jobs skip (`reuse != 'true'` in their `if:`) and CI gate reads `prior`.
+      # Same base = the base tip this run merges with (first parent of
+      # github.sha) was committed at least 5 minutes before that earlier run
+      # started, so its merge ref already contained it. Anything else (a code
+      # event, base moved, no earlier run, a lookup error) → reuse=false and
+      # every leg runs here, exactly as before. Reuse needs every leg that
+      # CI gate will enforce for this stack, so the gate never reads `missing`.
+      - name: Reuse the code run of this commit (label / body events)
+        id: reuse
+        env:
+          FE: ${{ steps.filter.outputs.frontend }}
+          BE: ${{ steps.filter.outputs.backend }}
+          WF: ${{ steps.filter.outputs.workflows }}
+          DEPS: ${{ steps.filter.outputs.deps }}
+          EVENT_ACTION: ${{ github.event.action }}
+          HEAD_SHA: ${{ github.event.pull_request.head.sha }}
+          MERGE_SHA: ${{ github.sha }}
+          THIS_RUN_ID: ${{ github.run_id }}
+          GH_TOKEN: ${{ github.token }}
+          GH_REPO: ${{ github.repository }}
+        run: |
+          set -uo pipefail
+          no_reuse() { echo "$1"; echo "reuse=false" >> "$GITHUB_OUTPUT"; exit 0; }
+          case "$EVENT_ACTION" in labeled|unlabeled|edited) ;; *) no_reuse "Code event — every leg runs." ;; esac
+          lookup() {
+            set -e
+            base_date=$(gh api "repos/$GH_REPO/commits/$MERGE_SHA" --jq '.parents[0].sha' \
+              | xargs -I{} gh api "repos/$GH_REPO/commits/{}" --jq '.commit.committer.date')
+            since=$(( $(date -d "$base_date" +%s) + 300 ))
+            # per_page=100: a head commit with more runs or jobs than that only
+            # loses candidates, which reads `missing` (red), never a false green.
+            runs=$(gh api "repos/$GH_REPO/actions/workflows/pr-checks.yml/runs?head_sha=$HEAD_SHA&event=pull_request&status=completed&per_page=100" \
+              --jq ".workflow_runs[] | select(.id != $THIS_RUN_ID and (.run_started_at | fromdate) >= $since) | .id")
+            jobs="[]"
+            for r in $runs; do
+              page=$(gh api "repos/$GH_REPO/actions/runs/$r/jobs?filter=all&per_page=100" --jq '.jobs')
+              jobs=$(jq -s 'add' <(printf '%s' "$jobs") <(printf '%s' "$page"))
+            done
+            jq -c '
+              def leg($n): [.[] | select(.name == $n and .status == "completed" and (.conclusion == "success" or .conclusion == "failure"))]
+                           | sort_by(.completed_at) | last | .conclusion // "missing";
+              { R_BUILD: leg("Frontend build (Next.js)"),
+                R_AI_SCAN: leg("AI artifact scan (build output)"),
+                R_PYTEST: leg("Backend tests (pytest)"),
+                R_LINT_BACKEND: leg("Backend lint (ruff)"),
+                R_SEED_COVERAGE: leg("Seed coverage contract (MEH-1706)"),
+                R_BACKEND_MYPY: leg("Backend mypy (ratchet)"),
+                R_FRONTEND_KNIP: leg("Frontend Knip (dead-code ratchet)"),
+                R_FRONTEND_TSC: leg("Frontend tsc strict (warn-only)"),
+                R_FRONTEND_VITEST: leg("Frontend unit tests (vitest)"),
+                R_PIP_AUDIT: leg("Backend dependency audit (pip-audit)") }' <<<"$jobs"
+          }
+          prior=$(lookup) || no_reuse "::warning::Reuse lookup failed — running every leg here."
+          echo "Earlier results for $HEAD_SHA on this base: $prior"
+          need=()
+          if [ "$BE" = "true" ] || [ "$WF" = "true" ]; then need+=(R_PYTEST R_LINT_BACKEND R_SEED_COVERAGE R_BACKEND_MYPY); fi
+          if [ "$FE" = "true" ] || [ "$WF" = "true" ]; then need+=(R_BUILD R_AI_SCAN R_FRONTEND_KNIP R_FRONTEND_TSC R_FRONTEND_VITEST); fi
+          if [ "$DEPS" = "true" ]; then need+=(R_PIP_AUDIT); fi
+          for k in "${need[@]}"; do
+            [ "$(jq -r --arg k "$k" '.[$k]' <<<"$prior")" = "missing" ] && no_reuse "No earlier result for $k on this commit and base — running every leg here."
+          done
+          echo "reuse=true" >> "$GITHUB_OUTPUT"
+          echo "prior=$prior" >> "$GITHUB_OUTPUT"
 
   # ─────────────────────────────────────────────
   # JOB 1: npm run build
@@ -275,7 +348,7 @@
   build:
     name: Frontend build (Next.js)
     needs: changes
-    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 15
     defaults:
@@ -332,7 +405,7 @@
   ai-artifact-scan:
     name: AI artifact scan (build output)
     needs: [changes, build]
-    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 15
     defaults:
@@ -407,7 +480,7 @@
   pytest-shard:
     name: Backend tests (pytest ${{ matrix.shard }}/${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 1 || 3 }})
     needs: changes
-    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 30
     strategy:
@@ -605,7 +678,7 @@
   pytest:
     name: Backend tests (pytest)
     needs: [changes, pytest-shard]
-    if: ${{ !cancelled() && (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ !cancelled() && (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
     steps:
@@ -696,7 +769,7 @@
   seed-coverage:
     name: Seed coverage contract (MEH-1706)
     needs: changes
-    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
 
@@ -766,7 +839,7 @@
   lint-backend:
     name: Backend lint (ruff)
     needs: changes
-    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 5
 
@@ -843,7 +916,7 @@
   backend-mypy:
     name: Backend mypy (ratchet)
     needs: changes
-    if: ${{ needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true' }}
+    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
 
@@ -876,7 +949,7 @@
   frontend-knip:
     name: Frontend Knip (dead-code ratchet)
     needs: changes
-    if: ${{ needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true' }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
     defaults:
@@ -913,7 +986,7 @@
   frontend-tsc-strict:
     name: Frontend tsc strict (warn-only)
     needs: changes
-    if: ${{ needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true' }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
     continue-on-error: true
@@ -945,7 +1018,7 @@
   frontend-vitest-shard:
     name: Frontend unit tests (vitest ${{ matrix.shard }}/${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 1 || 3 }})
     needs: changes
-    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 15
     strategy:
@@ -982,7 +1055,7 @@
   frontend-vitest:
     name: Frontend unit tests (vitest)
     needs: [changes, frontend-vitest-shard]
-    if: ${{ !cancelled() && (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false }}
+    if: ${{ !cancelled() && (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
     defaults:
@@ -1089,7 +1162,7 @@
   pip-audit:
     name: Backend dependency audit (pip-audit)
     needs: changes
-    if: ${{ needs.changes.outputs.deps == 'true' && github.event.pull_request.draft == false }}
+    if: ${{ needs.changes.outputs.deps == 'true' && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
     permissions:
@@ -1158,6 +1231,10 @@
           R_FRONTEND_VITEST: ${{ needs.frontend-vitest.result }}
           R_PIP_AUDIT: ${{ needs.pip-audit.result }}
           DEPS_TOUCHED: ${{ needs.changes.outputs.deps }}
+          # MEH-4173: set by the Paths filter job on a label / body event whose
+          # commit and base were already measured by an earlier run.
+          REUSE: ${{ needs.changes.outputs.reuse }}
+          PRIOR: ${{ needs.changes.outputs.prior }}
         run: |
           set -euo pipefail
           fail=0
@@ -1216,6 +1293,16 @@
             exit 1
           fi
 
+          # MEH-4173: the heavy legs were skipped here because an earlier run
+          # measured this commit against this base. Read their results from it.
+          # Only success / failure was carried over; `missing` fails check_ran.
+          if [ "$REUSE" = "true" ]; then
+            echo "Label / body event — heavy legs read from the earlier run of this commit: $PRIOR"
+            for v in R_BUILD R_AI_SCAN R_PYTEST R_LINT_BACKEND R_SEED_COVERAGE R_BACKEND_MYPY R_FRONTEND_KNIP R_FRONTEND_TSC R_FRONTEND_VITEST R_PIP_AUDIT; do
+              printf -v "$v" '%s' "$(jq -r --arg k "$v" '.[$k] // "missing"' <<<"$PRIOR")"
+            done
+          fi
+
           echo "Always required (stack-independent):"
           check_ran "DO-NOT-MERGE marker gate" "$R_DNM"
           check_ran "qa-artifacts size cap" "$R_QA_SIZE"
```
