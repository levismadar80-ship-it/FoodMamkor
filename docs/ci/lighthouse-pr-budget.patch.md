# lighthouse-pr-budget — a warn-only Lighthouse budget on the PR's own build (Sapir 20/12)

State: **pending**. `.github/**` is denied to agent sessions; the Chrome keeper (or Sapir) applies it on this PR's branch and the PR moves the register row to `applied`.

## Why
The Lighthouse budget (MEH-2749, `scripts/checks/lighthouserc.cjs`) runs only after a deploy, on production, so a heavier page is found after release. Sapir asked for a warn-only check before merge and chose (20/12, decision card) to measure the PR's own build, reusing the existing config, not the Vercel preview: a preview needs the protection-bypass secret, and Lighthouse would send it to every third-party host the page loads (the config's header explains this).

## What changes (`.github/workflows/e2e.yml` only)
Two steps in the `e2e` job, after «E2E coverage floor»:
1. «Lighthouse budget (warn-only, this PR's build)»: on a pull request, shard 2 only (the shortest shard, ~11 min of a 30 min limit), `continue-on-error`, `timeout-minutes: 8`. Runs `@lhci/cli@0.17.0` collect, upload and assert with `LHCI_BASE_URL=http://localhost:3000` (the shard's own `next start` and backend, seeded), one run per page. An assert failure prints a `::warning::` and never fails the job.
2. «Keep the PR Lighthouse report»: uploads `lhci-report/` as `lighthouse-pr-<run id>` for 7 days.

Thresholds: the same lines as production, which were measured there (byte budgets per page, JS 760 KiB, CLS 0.1, LCP 7 s warn, TBT 1.2 s warn; numbers and dates in the config header). No new numbers are invented. The first PR runs show how a local `next start` build compares; if a line is consistently off for local reasons only, it gets its own measured local value in a later PR.

It runs where E2E runs on a PR (the merge-queue batch and the `run-e2e` label, workflow rule 40), so it costs no extra runner.

## Apply
`git apply docs/ci/lighthouse-pr-budget.diff` on this branch, or paste `/mnt/project-files/ci/e2e-lighthouse-pr.yml` over the file. Check: sha256 of `.github/workflows/e2e.yml` after applying is `97b8ec07491fd4eff09afd340c3ead3d926e8645e351a16054a78bc8d2aff2bd` (against staging 20461a01a50's copy; if staging's copy moved, use `git apply --check` then `git apply`). Then set this State line and the register row to `applied`. The `.diff` stays as the record.
