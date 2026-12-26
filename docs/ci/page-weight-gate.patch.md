# Page weight vs staging: a blocking step in `e2e.yml` (MEH-4088)

> **Applied 21/12/2026** (web-editor commit b30cad137, sha256 checked). Prepared 21/12/2026; Sapir approved the gate in the project thread on 21/12 («מאשרת»). The Chrome keeper applies `docs/ci/page-weight-gate.diff` on this PR's branch. Final file: `/mnt/project-files/ci/e2e-page-weight-gate.yml`, sha256 `14965acb0a5e00d387f4bbac961f694aa39cc3274c2c0640b72dd908a3a34aa5`.

## Why

Releases 1.5.47 (16/12) and 1.5.48 (21/12) failed the production Lighthouse
budget (`post-deploy-checks.yml`, home JS 812 KB against 760 KiB, home total
1.74 MB against 1.43 MB, /producers 1.78 MB against 1.45 MB). Nothing stopped
them before production:

- the production budget runs only after the deploy, and is not a required check;
- the PR step added on 20/12 (`Lighthouse budget (warn-only, this PR's build)`)
  uses the same production lines on a local build with the seed's few
  businesses and no Sentry. That build stays under them: it passed on
  branches that already carried the whole regression.

Industry practice is to stop growth at the PR by comparing with the base
branch (size-limit, the Next.js bundle-analysis action, Lighthouse CI
assertions on every PR: web.dev «Performance monitoring with Lighthouse CI»).
A comparison in the same CI setup does not depend on the data.

## The change

`scripts/checks/page-weight-gate.mjs` reads the report the PR step already
writes (`lhci-report/`) and prints script and total bytes per page. With
`--gate` it compares them with `scripts/checks/page-weight-baseline.json`
and fails when a page grows past the allowance (20 KiB of script, 60 KiB in
all). Its self-test runs in Repo guards (`page-weight-gate-selftest.sh`).

The workflow diff adds one line to the PR step (print the bytes) and one step
after it, `Page weight vs staging`:

- blocking on `mergify/merge-queue/*` batches and on release PRs (base `main`),
  so nothing merges to staging or ships to production past it;
- on any other PR the same step goes red without failing the job, so the author
  sees it before queuing;
- a missing report fails it.

## Measured before writing it (local `next start`, production API, lhci 0.17.0, one run)

| Build | `/` script | `/` total | `/producers` script | `/producers` total |
|---|---|---|---|---|
| origin/main (1.5.48) | 753 KiB | 1009 KiB | 693 KiB | 1007 KiB |
| PR #7054 (the fix) | 558 KiB | 778 KiB | 501 KiB | 740 KiB |

With the fix as the baseline, the gate fails 1.5.48 on all four lines (+195 KiB
script on home) and passes the fix. Images from our hosts are blocked in the
sandbox, so the totals are lower than production's; CI's are its own, which is
why the baseline is written from CI.

## After it is applied

1. The baseline starts empty, and the step prints a `NOT GATED` warning until
   it is filled; after its `fill_by` date (28/12) an empty baseline fails the
   step, so it cannot stay empty. The first staging-based run after #7054 merges prints the bytes;
   a follow-up PR writes them with `--write` (`page-weight-baseline.json`).
   Filled 24/12 from run 51552968625: staging's frontend, the numbers of its log.
2. The baseline only goes down. A PR that has to add weight raises it in the
   same PR with the reason in its body; that is Sapir's call (rule 32).

## Known costs (from the review, 21/12)

- A Lighthouse collect that fails (Chrome or lhci, not weight) leaves no
  report, and the step fails a merge-queue batch. Deliberate: a gate that did
  not run is not a pass. Mergify retries the batch; a second red on the same
  error is a CI problem to fix, not to skip.
- Script bytes of a local build barely move between runs; total bytes include
  images from the seed and can move a little more, so the total allowance is
  three times the script one. Revisit both after the first week of CI numbers.
