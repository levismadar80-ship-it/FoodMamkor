# `Staging health` — rule 41 as a required status (MEH-3176 follow-up)

**Status: ✅ APPLIED.** Checked 20/11/2026: `.github/workflows/staging-health.yml`
is on `origin/staging` (it differs from the block below only by SHA-pinned
actions and the CI_MODE runner), and the `protect-staging` ruleset requires the
`Staging health` status. The logic lives in `scripts/ci/staging_health.py`.

## What it does

Rule 41: nothing merges to staging while staging is red, and «the latest
staging run passed» is the wrong test, because a run that skipped Playwright
reports green. `staging_health.py` walks back through the staging E2E runs
(push, schedule and dispatch only; release-PR runs are excluded, MEH-4175) to
the last one whose `Playwright E2E (Vercel preview)` jobs actually executed, and
uses that conclusion. Skipped, cancelled and still-running runs say nothing. No
executed run in a 50-run window = unknown, which is not a green.

It posts a commit status named `Staging health` on every open PR into staging:

- when a PR is opened, pushed, reopened or relabeled (that PR);
- when a staging E2E run finishes (every open PR, so armed auto-merges stop
  the moment staging goes red and resume when it goes green);
- when one starts and staging is not green (since 30/12/2026): the statuses turn
  `pending`, so PRs are tested while the fix is checked (docs/DEPLOYMENT.md
  «After the fix merged»). `pending` never merges.

_(22/12: the same label also gives queue priority and reaches Mergify's draft;
`staging-fix` is retired. docs/DEPLOYMENT.md «only the merge queue writes to
`staging`».)_ The PR that fixes the red carries the `fixes-staging-red` label and gets a
green status with that reason. Until 22/12 only Sapir applied that label;
since then a thread applies it without asking, only to a PR that fixes the red
(Sapir's card, rule 41). This is the industry «stop merging when main is
red» gate (Uber's Submit Queue, the stop-merging GitHub Action), built on what
the repo already has.

Checked on 18/11 against the live API: `staging d9aa42e: 2 Playwright job(s)
passed`, run 44328181747. Self-test: 15/15, and 2 cases go red when the
«skips say nothing» line is broken.

## Steps (Sapir, or the Chrome thread with her typed OK)

1. Create the label `fixes-staging-red`.
2. Commit `.github/workflows/staging-health.yml` (superseded on 02/12/2026:
   the trigger is now `pull_request`, see
   [meh-4175-staging-health-pull-request.patch.md](./meh-4175-staging-health-pull-request.patch.md)):

```yaml
name: Staging health

# Rule 41 — see docs/ci/staging-health.patch.md. Logic: scripts/ci/staging_health.py
on:
  # pull_request_target, not pull_request: Dependabot (and fork) PRs get a
  # read-only token under pull_request, so the required status would never be
  # posted and they would hang. Safe here because no PR code is checked out or
  # run — the job checks out staging and only reads the PR's sha and labels.
  pull_request_target:
    branches: [staging]
    types: [opened, synchronize, reopened, labeled, unlabeled]
  workflow_run:
    workflows: ["E2E Tests"]
    types: [completed]
    branches: [staging]

permissions:
  actions: read
  contents: read
  pull-requests: read
  statuses: write

concurrency:
  group: staging-health-${{ github.event.pull_request.number || 'all' }}
  cancel-in-progress: true

jobs:
  health:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v7
        with:
          ref: staging   # the script comes from staging, never from the PR head
      - name: Post Staging health
        env:
          GITHUB_TOKEN: ${{ github.token }}
          LABELS: ${{ join(github.event.pull_request.labels.*.name, ',') }}
          SHA: ${{ github.event.pull_request.head.sha }}
        run: |
          if [ "${{ github.event_name }}" = "pull_request_target" ]; then
            python3 scripts/ci/staging_health.py post --sha "$SHA" --labels "$LABELS"
          else
            python3 scripts/ci/staging_health.py post-all
          fi
```

3. After one PR shows the `Staging health` status, add it to the required
   checks of ruleset `protect-staging` (15240090), next to `CI gate` and
   `Deploy gate`.

## Limits

- The job checks out `ref: staging` and runs the script from there, so a
  PR cannot change the script that judges it. Since the move to
  `pull_request` the workflow file itself comes from the PR, so the gate is
  not tamper-proof against an author with write access. Since 02/12/2026 the trigger is
  `pull_request`, not `pull_request_target` as in the block above: GitHub
  blocks `pull_request_target` by default in public repos
  ([meh-4175-staging-health-pull-request.patch.md](./meh-4175-staging-health-pull-request.patch.md)). Do not add a step that checks out the PR head.
- An API failure posts `failure` («could not read staging runs»), so an older
  green never stays on a PR.
- Two runs that post on every PR can overlap (a staging run started, then
  finished). Each reads the verdict again after its last write and posts again
  if it moved, and none cancels another, so the PRs end on the newest answer
  in any order of delivery (`publish_all`; 30/12/2026).
- A staging run with a cancelled Playwright shard says nothing: half a suite
  is neither a green nor a red.
- When it is applied, add the workflow and the `Staging health` status to
  `docs/SYSTEM_MAP.md` «What talks to what» in the same commit.
- The status says whether the base is red. Whether a red in the PR's own E2E
  may be passed is still rule 39.
