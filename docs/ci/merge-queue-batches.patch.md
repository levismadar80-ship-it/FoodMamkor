# merge-queue-batches — the workflow side of batched merge-queue tests (MEH-4440)

State: **applied** 17/12 by the Chrome keeper on branch `feature/meh-4440-merge-queue-batches-v2` (commits 919bb0ad, 8aea57ad, 1ab008f2), sha256 of all three files read back from git and equal to the sums below. `.github/**` is denied to agent sessions, as with golden-path and meh-4545.

History: the same expressions were applied on 13/12 to `feature/meh-4440-batch-merge-queue` (#6464), which never merged. On 16/12 #6691 put the queue on `batch_size: 1` and #6690 (a batch draft PR) went red on the Branch name gate, which is exactly the case this patch covers. This is the 13/12 diff, re-based on today's staging: it applies cleanly, and every `pull_request.draft` and `run-e2e` expression in the three files is covered (checked with grep after applying).

## Why
On 13/12, 39 workflow runs were queued behind 4 running. `.mergify.yml` had `batch_size: 1`, so every PR ran the full E2E alone, one at a time, against a 20-job account cap, and rule 40 put the heavy suite on every PR besides. The same PR now moves the queue to batches of up to 5 and makes `E2E gate` a merge condition on the batch.

Mergify runs a batch on a **draft** PR from a `mergify/merge-queue/*` branch. Without this patch that PR would be red by design: pr-checks.yml, e2e.yml and deploy.yml skip every leg on a draft, the Branch name gate rejects the branch, and e2e.yml starts only on the `run-e2e` label, which the batch PR doesn't carry.

## What changes (expressions only, no new jobs)
- every `github.event.pull_request.draft == false` → `(… == false || startsWith(github.head_ref, 'mergify/merge-queue/'))`
- every `github.event.pull_request.draft == true` → `(… == true && !startsWith(github.head_ref, 'mergify/merge-queue/'))`
- every `!github.event.pull_request.draft` → `(!… || startsWith(github.head_ref, 'mergify/merge-queue/'))`
- every `contains(github.event.pull_request.labels.*.name, 'run-e2e')` → `(contains(…) || startsWith(github.head_ref, 'mergify/merge-queue/'))`
- Branch name gate regex: `|^mergify/merge-queue/.*` added.
Comment lines are untouched. A normal draft PR behaves exactly as before.

`frontend/vercel.json` (in the PR, not here) builds a preview for `mergify/*`, since the batch's merge commits carry no `[preview]`. (Removed 25/12, MEH-4825: no check read it.)

## Check after applying
`sha256sum` of each file must match:
- `.github/workflows/pr-checks.yml`: `fecb33540ae81dc983540472a637cc5d53d2275044a00e3be6b3998cc8cf739d`
- `.github/workflows/e2e.yml`: `934d3badbbe9ddda8ecec82c889d971a92116da912f933154f47c4b7dc995214`
- `.github/workflows/deploy.yml`: `36c09bb78f2178a88590c1716c372d875309f5d1e0083030da979df5cfa2ab22`

Base: staging d647147f7f. If staging moves before the keeper applies it, merge staging into the branch first and re-run `git apply --check` on this diff; the sums above hold only on this base.

## Diff

```diff
diff --git a/.github/workflows/deploy.yml b/.github/workflows/deploy.yml
index 2c237c697a..a692c65ef7 100644
--- a/.github/workflows/deploy.yml
+++ b/.github/workflows/deploy.yml
@@ -123,7 +123,7 @@ jobs:
   lint:
     name: Frontend lint (RTL + Next.js rules)
     needs: changes
-    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && (github.event_name != 'pull_request' || github.event.pull_request.draft == false) }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && (github.event_name != 'pull_request' || (github.event.pull_request.draft == false || startsWith(github.head_ref, 'mergify/merge-queue/'))) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
     # MEH-485: per-job concurrency. CI checks dedupe per source branch
@@ -160,7 +160,7 @@ jobs:
   api-contract-static:
     name: API contract audit (static)
     needs: changes
-    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && (github.event_name != 'pull_request' || github.event.pull_request.draft == false) }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && (github.event_name != 'pull_request' || (github.event.pull_request.draft == false || startsWith(github.head_ref, 'mergify/merge-queue/'))) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 5
     # MEH-485: per-job concurrency, same shape as lint.
@@ -399,7 +399,7 @@ jobs:
           FRONTEND_TOUCHED: ${{ needs.changes.outputs.frontend }}
           BACKEND_TOUCHED: ${{ needs.changes.outputs.backend }}
           WORKFLOWS_TOUCHED: ${{ needs.changes.outputs.workflows }}
-          IS_DRAFT: ${{ github.event_name == 'pull_request' && github.event.pull_request.draft == true }}
+          IS_DRAFT: ${{ github.event_name == 'pull_request' && (github.event.pull_request.draft == true && !startsWith(github.head_ref, 'mergify/merge-queue/')) }}
         run: |
           set -euo pipefail
           fail=0
diff --git a/.github/workflows/e2e.yml b/.github/workflows/e2e.yml
index 32badd041b..6fa750a45f 100644
--- a/.github/workflows/e2e.yml
+++ b/.github/workflows/e2e.yml
@@ -95,7 +95,7 @@ jobs:
       # an unlabeled PR and a push to staging start no job at all.
       if: >-
         !(vars.CI_MODE == 'private' || github.event.repository.private) || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' ||
-        (github.event_name == 'pull_request' && contains(github.event.pull_request.labels.*.name, 'run-e2e'))
+        (github.event_name == 'pull_request' && (contains(github.event.pull_request.labels.*.name, 'run-e2e') || startsWith(github.head_ref, 'mergify/merge-queue/')))
       runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
       # MEH-3507: actions: read lets the nightly-skip step below list this
       # workflow's earlier runs. Job-level, so it replaces the workflow-level
@@ -286,12 +286,12 @@ jobs:
     if: |
       ((!(vars.CI_MODE == 'private' || github.event.repository.private) && github.event.schedule != '30 2 * * 0' && (needs.filter.outputs.frontend == 'true' ||
         (github.event_name == 'pull_request' && needs.filter.outputs.backend == 'true'))) ||
-       contains(github.event.pull_request.labels.*.name, 'run-e2e') ||
+       (contains(github.event.pull_request.labels.*.name, 'run-e2e') || startsWith(github.head_ref, 'mergify/merge-queue/')) ||
        github.event_name == 'workflow_dispatch' ||
        github.event.schedule == '30 1 * * *') &&
       github.actor != 'dependabot[bot]' &&
       (github.event.action != 'labeled' || github.event.label.name == 'run-e2e') &&
-      !github.event.pull_request.draft &&
+      (!github.event.pull_request.draft || startsWith(github.head_ref, 'mergify/merge-queue/')) &&
       needs.filter.outputs.nightly_unchanged != 'true'
 
     # MEH-2973: PR runs test against a throwaway backend on localhost:8080,
@@ -1219,7 +1219,7 @@ jobs:
        github.event_name == 'workflow_dispatch') &&
       github.actor != 'dependabot[bot]' &&
       (github.event_name != 'pull_request' ||
-       (contains(github.event.pull_request.labels.*.name, 'run-e2e') &&
+       ((contains(github.event.pull_request.labels.*.name, 'run-e2e') || startsWith(github.head_ref, 'mergify/merge-queue/')) &&
         (github.event.action != 'labeled' || github.event.label.name == 'run-e2e'))) &&
       needs.filter.outputs.nightly_unchanged != 'true'
 
@@ -1424,11 +1424,11 @@ jobs:
       queue: max
     if: |
       ((github.event_name == 'push' && !(vars.CI_MODE == 'private' || github.event.repository.private)) ||
-       (github.event_name == 'pull_request' && contains(github.event.pull_request.labels.*.name, 'run-e2e') &&
+       (github.event_name == 'pull_request' && (contains(github.event.pull_request.labels.*.name, 'run-e2e') || startsWith(github.head_ref, 'mergify/merge-queue/')) &&
         (github.event.action != 'labeled' || github.event.label.name == 'run-e2e')) ||
        github.event_name == 'workflow_dispatch') &&
       github.actor != 'dependabot[bot]' &&
-      !github.event.pull_request.draft
+      (!github.event.pull_request.draft || startsWith(github.head_ref, 'mergify/merge-queue/'))
 
     steps:
       - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
@@ -1557,9 +1557,9 @@ jobs:
     if: >-
       always() && github.event.schedule != '30 2 * * 0' &&
       (!(vars.CI_MODE == 'private' || github.event.repository.private) || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' ||
-       (github.event_name == 'pull_request' && contains(github.event.pull_request.labels.*.name, 'run-e2e'))) &&
+       (github.event_name == 'pull_request' && (contains(github.event.pull_request.labels.*.name, 'run-e2e') || startsWith(github.head_ref, 'mergify/merge-queue/')))) &&
       needs.filter.outputs.nightly_unchanged != 'true' &&
-      !github.event.pull_request.draft &&
+      (!github.event.pull_request.draft || startsWith(github.head_ref, 'mergify/merge-queue/')) &&
       !(github.event_name == 'push' && needs.e2e.result == 'skipped' && needs.filter.result == 'success')
     # MEH-1799: on a push to staging that skipped the suite (no frontend
     # change), publish no gate status at all instead of a fresh `success` on
@@ -1577,7 +1577,7 @@ jobs:
           # MEH-3153: the blocking WebKit core job, and whether this event had to
           # run it (the same three triggers as its own `if:`).
           R_WEBKIT_CORE: ${{ needs.e2e-webkit-core.result }}
-          WEBKIT_CORE_MUST_RUN: ${{ (github.event_name == 'push' && !(vars.CI_MODE == 'private' || github.event.repository.private)) || (github.event_name == 'pull_request' && contains(github.event.pull_request.labels.*.name, 'run-e2e') && (github.event.action != 'labeled' || github.event.label.name == 'run-e2e')) || github.event_name == 'workflow_dispatch' }}
+          WEBKIT_CORE_MUST_RUN: ${{ (github.event_name == 'push' && !(vars.CI_MODE == 'private' || github.event.repository.private)) || (github.event_name == 'pull_request' && (contains(github.event.pull_request.labels.*.name, 'run-e2e') || startsWith(github.head_ref, 'mergify/merge-queue/')) && (github.event.action != 'labeled' || github.event.label.name == 'run-e2e')) || github.event_name == 'workflow_dispatch' }}
           FRONTEND_TOUCHED: ${{ needs.filter.outputs.frontend }}
           # MEH-2956: the backend output only starts the suite on a PR (push
           # runs test Railway staging and ignore it, MEH-2973), so it only
@@ -1586,7 +1586,7 @@ jobs:
           # MEH-3453: in private mode the paths do not start the suite, so they
           # cannot demand it either; the label, the nightly run and a manual run do.
           PRIVATE_MODE: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) }}
-          MUST_RUN_PRIVATE: ${{ contains(github.event.pull_request.labels.*.name, 'run-e2e') || github.event_name == 'workflow_dispatch' || github.event.schedule == '30 1 * * *' }}
+          MUST_RUN_PRIVATE: ${{ (contains(github.event.pull_request.labels.*.name, 'run-e2e') || startsWith(github.head_ref, 'mergify/merge-queue/')) || github.event_name == 'workflow_dispatch' || github.event.schedule == '30 1 * * *' }}
           # A labeled event for another label skips the suite by design (the
           # job's `labeled` guard); that run must not turn the gate red.
           OTHER_LABEL: ${{ github.event.action == 'labeled' && github.event.label.name != 'run-e2e' }}
diff --git a/.github/workflows/pr-checks.yml b/.github/workflows/pr-checks.yml
index af0b24247a..54614fc9f5 100644
--- a/.github/workflows/pr-checks.yml
+++ b/.github/workflows/pr-checks.yml
@@ -80,7 +80,7 @@ jobs:
       - name: Assert branch name matches the locked convention (MEH-1141)
         run: |
           BRANCH="${{ github.head_ref }}"
-          if ! printf '%s' "$BRANCH" | grep -Eq '^(feature|levismadar80)/meh-[0-9]+(-[a-z0-9]+)*$|^dependabot/.*'; then
+          if ! printf '%s' "$BRANCH" | grep -Eq '^(feature|levismadar80)/meh-[0-9]+(-[a-z0-9]+)*$|^dependabot/.*|^mergify/merge-queue/.*'; then
             echo "::error::Branch '$BRANCH' violates the locked naming convention (workflow rule 3, MEH-1141)."
             echo "Allowed: feature/meh-{N}-{slug} | levismadar80/meh-{N}-{slug} | dependabot/*"
             exit 1
@@ -420,7 +420,7 @@ jobs:
   build:
     name: Frontend build (Next.js)
     needs: changes
-    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && (github.event.pull_request.draft == false || startsWith(github.head_ref, 'mergify/merge-queue/')) && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 15
     defaults:
@@ -477,7 +477,7 @@ jobs:
   ai-artifact-scan:
     name: AI artifact scan (build output)
     needs: [changes, build]
-    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && (github.event.pull_request.draft == false || startsWith(github.head_ref, 'mergify/merge-queue/')) && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 15
     defaults:
@@ -552,7 +552,7 @@ jobs:
   pytest-shard:
     name: Backend tests (pytest ${{ matrix.shard }}/${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 1 || 3 }})
     needs: changes
-    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
+    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && (github.event.pull_request.draft == false || startsWith(github.head_ref, 'mergify/merge-queue/')) && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 30
     strategy:
@@ -746,7 +746,7 @@ jobs:
   pytest:
     name: Backend tests (pytest)
     needs: [changes, pytest-shard]
-    if: ${{ !cancelled() && (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
+    if: ${{ !cancelled() && (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && (github.event.pull_request.draft == false || startsWith(github.head_ref, 'mergify/merge-queue/')) && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
     steps:
@@ -837,7 +837,7 @@ jobs:
   seed-coverage:
     name: Seed coverage contract (MEH-1706)
     needs: changes
-    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
+    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && (github.event.pull_request.draft == false || startsWith(github.head_ref, 'mergify/merge-queue/')) && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
 
@@ -907,7 +907,7 @@ jobs:
   lint-backend:
     name: Backend lint (ruff)
     needs: changes
-    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
+    if: ${{ (needs.changes.outputs.backend == 'true' || needs.changes.outputs.workflows == 'true') && (github.event.pull_request.draft == false || startsWith(github.head_ref, 'mergify/merge-queue/')) && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 5
 
@@ -953,7 +953,7 @@ jobs:
   # ─────────────────────────────────────────────
   env-drift:
     name: Env drift (.env.example)
-    if: ${{ github.event.pull_request.draft == false }}
+    if: ${{ (github.event.pull_request.draft == false || startsWith(github.head_ref, 'mergify/merge-queue/')) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
 
@@ -1086,7 +1086,7 @@ jobs:
   frontend-vitest-shard:
     name: Frontend unit tests (vitest ${{ matrix.shard }}/${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 1 || 3 }})
     needs: changes
-    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
+    if: ${{ (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && (github.event.pull_request.draft == false || startsWith(github.head_ref, 'mergify/merge-queue/')) && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 15
     strategy:
@@ -1123,7 +1123,7 @@ jobs:
   frontend-vitest:
     name: Frontend unit tests (vitest)
     needs: [changes, frontend-vitest-shard]
-    if: ${{ !cancelled() && (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
+    if: ${{ !cancelled() && (needs.changes.outputs.frontend == 'true' || needs.changes.outputs.workflows == 'true') && (github.event.pull_request.draft == false || startsWith(github.head_ref, 'mergify/merge-queue/')) && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
     defaults:
@@ -1230,7 +1230,7 @@ jobs:
   pip-audit:
     name: Backend dependency audit (pip-audit)
     needs: changes
-    if: ${{ needs.changes.outputs.deps == 'true' && github.event.pull_request.draft == false && needs.changes.outputs.reuse != 'true' }}
+    if: ${{ needs.changes.outputs.deps == 'true' && (github.event.pull_request.draft == false || startsWith(github.head_ref, 'mergify/merge-queue/')) && needs.changes.outputs.reuse != 'true' }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
     permissions:
@@ -1283,7 +1283,7 @@ jobs:
       # red. Any API error keeps the old behaviour (fail closed).
       - name: Stale draft run
         id: stale
-        if: ${{ github.event_name == 'pull_request' && github.event.pull_request.draft == true }}
+        if: ${{ github.event_name == 'pull_request' && (github.event.pull_request.draft == true && !startsWith(github.head_ref, 'mergify/merge-queue/')) }}
         env:
           GH_TOKEN: ${{ github.token }}
           GH_REPO: ${{ github.repository }}
```
