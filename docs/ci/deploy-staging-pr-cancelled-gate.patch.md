# Stop the Deploy gate for an obsolete staging PR run

**Status: applied to the change branch in the GitHub web editor; not on staging.**
Workflow commit: `fd9251dd4243889148181f3326a040c7b7d00559`.
SHA-256: `0239d0acd19192d087644406ae01b0c446013105657f11cca5568bc51fa25f25`.

## Why

On [PR 6980](https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/50657223089)
and [PR 6986](https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/50658392009),
the older deploy path filter was cancelled within seconds. Its
`always()` summary did not get a runner until about 49 minutes later.
The same-head replacement started waiting for its path-filter job just as
the old summary finished. This was observed before either PR entered Mergify.

## Boundary

- The only change is the aggregate job's scheduling when a whole staging
  pull-request workflow is cancelled. All live runs retain the original
  strict dependency aggregation. A failed or unexpectedly missing applicable
  check still fails the live aggregate.
- No change to push or manual deploys, PRs targeting main, runner count,
  permissions, CI triggers, branch rules or Mergify config.
- Existing staging entry and merge conditions both require
  `check-success=Deploy gate (required)`.
  [Mergify distinguishes success from skipped and cancelled](https://docs.mergify.com/configuration/conditions/checks/).
  Native GitHub required-check semantics are not a substitute for this staging
  queue requirement. Do not expand the condition beyond staging PRs.
- [GitHub cancellation behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-cancellation)
  explains why an `always()` job can survive workflow cancellation.

Local validation: parsed full YAML structure, checked unchanged Bash syntax,
and ran the actual aggregate in 12 fixtures, including red lint, a cancelled
required filter, and applicable skipped lint/contract. Modeled 36 combinations
of event, target, cancellation and author context. Hosted positive/negative
checks and a real queue batch remain to be verified. Do not admit a skipped
or cancelled result and do not force a rerun of unrelated PRs.

```diff
--- a/.github/workflows/deploy.yml
+++ b/.github/workflows/deploy.yml
@@ -394,7 +394,10 @@
   # ──────────────────────────────────────────────────────────────────
   deploy-gate:
     name: Deploy gate (required)
-    if: always()
+    # Superseded staging PR runs must not consume a runner to report a failure.
+    # A live run still aggregates all dependency results, including failures.
+    # Mergify requires real success on the PR and the tested batch; it rejects skips.
+    if: ${{ !(cancelled() && github.event_name == 'pull_request' && github.base_ref == 'staging') }}
     needs: [changes, lint, api-contract-static]
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 3
```
