# Staging health: `pull_request` instead of `pull_request_target` (MEH-4175 follow-up, 02/12/2026)

## Why

From about 23:00 UTC on 02/12/2026 every `pull_request_target` run of
`.github/workflows/staging-health.yml` ended in `startup_failure` with no
jobs (PR #5711: runs 46991797062 and 46995257911; the run at 22:41 was
green). GitHub blocks `pull_request_target` by default in affected public
repositories from 2 December 2026 unless an Actions event policy allows it
([GitHub changelog](https://blog.github.com/changelog/2026-12-02-github-actions-will-block-pull-request-target-by-default-in-affected-public-repo/)).
Until then the status reached a PR only through `post-all`, after the next
staging E2E run.

## Choice

Two ways out: allow the event in an Actions event policy (a repository
setting), or move the trigger to `pull_request`. This patch takes the second.
It is GitHub's own recommendation, it changes no security setting, and it
restores the invariant in `docs/SECURITY.md` («No `pull_request_target`
triggers»). The cost: a Dependabot or fork PR gets a read-only token under
`pull_request`, so the job skips there and that PR gets its status from
`post-all` after the next staging E2E run, which already posts on every open
PR into staging.

A `pull_request` run takes the workflow from the PR's merge ref. A PR whose
merge ref still carries the old file starts no run at all (that file has only
the blocked trigger), so it gets its status from the next push or `post-all`.
A Dependabot PR waits for `post-all`, which in private CI mode can be the
nightly run; labeling or reopening it as the owner runs the job at once.

Trade-off: the workflow file now comes from the PR, so a same-repo author
could edit it to post a green. Such an author already has write access and
could post the commit status directly, so nothing new is exposed. A fork
PR is skipped and has a read-only token.

## What changes

- Trigger `pull_request_target` → `pull_request` (same branches, same types).
- Job `if:` skips a `pull_request` run from a fork or from Dependabot.
- The run step tests `event_name == pull_request`.
- The job still checks out `ref: staging`, so the PR's own copy of the
  script never judges it.

Expected sha256 of the committed file: `2a98934e61712ffa85e6a24ba464422df52a4fa5c6bdcc8eca3b033b82dea81f`

## Diff

```diff
@@ -2,11 +2,12 @@
 
 # Rule 41 — see docs/ci/staging-health.patch.md. Logic: scripts/ci/staging_health.py
 on:
-  # pull_request_target, not pull_request: Dependabot (and fork) PRs get a
-  # read-only token under pull_request, so the required status would never be
-  # posted and they would hang. Safe here because no PR code is checked out or
-  # run — the job checks out staging and only reads the PR's sha and labels.
-  pull_request_target:
+  # pull_request, not pull_request_target (MEH-4175): GitHub blocks
+  # pull_request_target by default in public repos since 02/12/2026, and the
+  # run ended in startup_failure with no jobs. Under pull_request a Dependabot
+  # or fork PR gets a read-only token, so this job skips there; such a PR gets
+  # its status from the post-all below, after the next staging E2E run.
+  pull_request:
     branches: [staging]
     types: [opened, synchronize, reopened, labeled, unlabeled]
   workflow_run:
@@ -26,6 +27,8 @@
 
 jobs:
   health:
+    # A read-only token cannot post the status (see the trigger note above).
+    if: ${{ github.event_name != 'pull_request' || (github.event.pull_request.head.repo.full_name == github.repository && github.actor != 'dependabot[bot]') }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 5
     steps:
@@ -38,7 +41,7 @@
           LABELS: ${{ join(github.event.pull_request.labels.*.name, ',') }}
           SHA: ${{ github.event.pull_request.head.sha }}
         run: |
-          if [ "${{ github.event_name }}" = "pull_request_target" ]; then
+          if [ "${{ github.event_name }}" = "pull_request" ]; then
             python3 scripts/ci/staging_health.py post --sha "$SHA" --labels "$LABELS"
           else
             python3 scripts/ci/staging_health.py post-all
```
