# Mergify batch CI waits outside the runner (MEH-4226 follow-up)

State: applied on this feature branch through GitHub's authorized browser editor, not on staging. Verified the exact workflow committed at `b52286f1f32ee7cfd511633d7d847498d631f435` against the prepared candidate (SHA-256 `9e8fa51da402d47921b2e6ff093b424cb069afb0e28afd114edda9bd8c8c4b25`).

## Observed on 2026-12-20

In [batch #6946's code run](https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/50621572366/job/156211064208), coverage aggregation was eligible at 12:27:29 UTC, started at 12:51:42 UTC, and ran for 40 seconds. A [second run for the same batch](https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/50621578451/job/156200214922) held a GitHub-hosted runner for about 35 minutes before scheduling duplicate heavy checks. This is confirmed wasted work, not proof of an organization limit or GitHub capacity incident.

## Scope and safety

One PR Checks workflow lane per real Mergify batch ref **and tested merge SHA**. An event for an older revision cannot displace a pending event for the current one. [GitHub workflow concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency) waits without a hosted runner. For the same merge SHA, a newer pending event may replace an older pending event; no active run is canceled by this grouping. Reuse keeps its existing eligibility and verdict rules; when it cannot use complete earlier results, all applicable jobs run without polling on a runner. No new skip, no required check renamed, no E2E or release change, and no changes for ordinary PRs or manual dispatch.

## Verification

Git apply check, YAML parse, Bash syntax, 144 grouping cases across actors, refs, event types and different merge SHAs, plus five mocked reuse outcomes (green, red, skipped/missing, lookup error, synchronize). Existing required gate and 19 other parsed jobs unchanged. Independent exact workflow review: the cross-revision replacement issue found in the initial version is resolved; no material finding remains in scope. Actual hosted scheduling is not proven by the local simulation.

After Mergify merges this PR into staging, compare naturally occurring repeat events on the next batches: no concurrent PR Checks workflows for the same batch SHA, no sleeping reuse step, and no missing required verdict. Do not toggle labels or rerun jobs just to generate data. If the required verdict disappears or waiting worsens, revert this workflow change via a staging PR. No production action.
