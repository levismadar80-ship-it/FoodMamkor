> **Status: pending — as-of 09/12/2026.** Applied when `.github/workflows/deploy.yml` on this branch has the `deploy-pr-` concurrency group.

# `deploy.yml` — superseded PR runs cancel themselves (MEH-3200)

## Why

`deploy.yml` had no `concurrency` block. Every push to a PR queued a new Deploy
run, and the run of the previous commit stayed in the queue, competing with
real work for the account's 20 concurrent GitHub-hosted jobs (GitHub Free
limit, docs.github.com/en/actions/reference/limits). Measured 09/12 12:30 UTC:
242 queued runs, 60 of them Deploy; 33 runs of commits already superseded had
to be cancelled by hand (Sapir approved).

`pr-checks.yml`, `e2e.yml`, `staging-health.yml` and others already cancel
superseded PR runs. Deploy was the gap.

## The change

One block after `on:`:

```yaml
concurrency:
  group: ${{ github.event_name == 'pull_request' && format('deploy-pr-{0}', github.event.pull_request.number) || format('deploy-{0}', github.run_id) }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
```

- `pull_request` runs share one group per PR; the newer run cancels the older.
  The newer run is on the PR head (or the same head after `ready_for_review`),
  so the `Deploy gate` that counts is always posted by a run that finishes.
- `push` (the Railway redeploys on main/staging) and `workflow_dispatch` get a
  group of their own run id: never cancelled, never queued behind each other
  differently from today.
- Deploy does not trigger on `labeled`/`edited`, so a label cannot cancel the
  code run (the MEH-1653 trap of pr-checks.yml does not apply here).

Full diff: `git apply` the block below on staging.

```diff
--- a/.github/workflows/deploy.yml
+++ b/.github/workflows/deploy.yml
@@ -65,6 +65,14 @@
     branches: [main, staging]
   workflow_dispatch:
 
+# Superseded PR runs cancel themselves (MEH-3200, 09/12): one group per PR, so a
+# new commit's run cancels the old commit's run instead of queueing behind it in
+# the shared 20-job queue (60 of 242 queued runs were Deploy on 09/12). Push runs
+# (main/staging deploys) and manual runs get a unique group and are never cancelled.
+concurrency:
+  group: ${{ github.event_name == 'pull_request' && format('deploy-pr-{0}', github.event.pull_request.number) || format('deploy-{0}', github.run_id) }}
+  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
+
 # MEH-572 — Shai-Hulud supply-chain hardening (May 2026). Default the
 # GITHUB_TOKEN scope to read-only for the whole workflow. Railway deploys
 # authenticate with a separate Railway-scoped token (RAILWAY_TOKEN) — no
```

sha256 of the resulting file (as of staging c330627130):
`631b381c4dd6a6a760cb57a3f941365c18f5c70b2c2ef8c49314ede5e829d3e5`.

## Check after applying

Push twice to a PR within a minute: the first Deploy run shows `cancelled`,
the second runs. A push to staging still runs the Railway redeploy.
