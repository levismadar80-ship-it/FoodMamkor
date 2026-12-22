# e2e-queue-only — the full E2E runs once, in the merge queue; label and body runs wait instead of holding a runner (Sapir 21/12)

State: **pending** (prepared 21/12 on `feature/meh-4440-e2e-queue-only`; the Chrome keeper commits the two workflow files to that branch).

## Why
The repo is public, so `e2e.yml` ran in public mode: every push to a PR that touched `frontend/` or `backend/` ran 4 Playwright shards, and the Mergify batch then ran the suite again (rule 40). A label, unlabel or body edit started a `pr-checks.yml` run in its own concurrency lane whose Paths filter job held a runner up to 35 minutes waiting for the code run of the same commit (MEH-4226). About 88 runs were queued on the morning of 21/12. Sapir approved (21/12): run the heavy E2E only in the merge queue, and a new push cancels the previous run of the same PR.

## What changes
`.github/workflows/e2e.yml`
1. `e2e` job `if:`: the paths clause (MEH-2956) starts the suite only on a non-PR event (push to staging). On a PR the suite runs on a `mergify/merge-queue/*` batch or with `run-e2e`, as private mode already did. Nightly and manual runs unchanged. The 4-shard PR layout and the Lighthouse step stay (they run on the batch).
2. `e2e-gate` `if:`: on a PR the gate runs only where the suite does (batch or `run-e2e`), in both modes, so an ordinary PR never shows a green «E2E gate» for a suite that did not run. The gate body is unchanged. «E2E gate» is not in the `protect-staging` ruleset (CI gate, Deploy gate, Staging health) and `.mergify.yml` reads it only in `merge_conditions` (the batch), so PRs still enter the queue.
3. Unchanged: concurrency (a PR's code push already cancels its older run), `e2e-burn-in` (changed specs only, exits early when none), WebKit jobs (already batch / label / push only).

`.github/workflows/pr-checks.yml`
4. Concurrency: one lane per PR (`…-code`; the Mergify batch lane is unchanged). `ready_for_review`, `labeled`, `unlabeled` and `edited` do not cancel; they wait as a pending run (no runner) behind the run in front, then reuse its finished results (MEH-4173) and run the light jobs only. A newer pending run replaces an older one that never started (posts nothing). A push (`opened`, `synchronize`, `reopened`) still cancels the running and pending runs of its PR.

`.mergify.yml`, the rulesets and the required checks: unchanged.

## Apply
`git apply docs/ci/e2e-queue-only.diff` on this branch, or paste the two files over the workflows:
- `/mnt/project-files/ci/e2e-queue-only.e2e.yml` → `.github/workflows/e2e.yml`, sha256 `6b00acbfface6399e3e17ac301db5a8f799ab2e9910da41ccb29da08cc54d838`
- `/mnt/project-files/ci/e2e-queue-only.pr-checks.yml` → `.github/workflows/pr-checks.yml`, sha256 `e77f4256a3d4d4fc393bae3eb1118312896fa7ece3fad990a572d0c7f50e2c66`

Both against staging `ce517f9`. If staging's copy moved, `git apply --check` then `git apply`. Then set this State line and the register row to `applied`. The `.diff` stays as the record.

## Checked before applying
`git apply --check` clean; both files parse as YAML; `scripts/checks/run-all.sh` passes on a copy with both files applied (including `e2e-gate-selftest.sh`, `ci-gate-selftest.sh`, `dnm-matcher-guard.sh`, `e2e-self-skip-guard.sh`).
