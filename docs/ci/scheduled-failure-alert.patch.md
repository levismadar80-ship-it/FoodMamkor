# Scheduled failure alert — a failed unattended run opens an issue for Sapir

> **Pending.** Prepared 07/12/2026. A new file,
> `.github/workflows/scheduled-failure-alert.yml`. `.github/**` is
> permission-denied to Claude Code, so the Chrome keeper thread creates it
> through the GitHub web editor on this PR's branch from the prepared copy in
> the project files (`ci-patches/scheduled-failure-alert/`) and checks the
> sha256 below. Sapir approved it on 07/12/2026.

## Why

The weekly backup restore drill (MEH-1517) fails red in the Actions tab and
nowhere else. GitLab (2017) found out its backups had been failing for
months only when it needed one: the alert emails were rejected by DMARC.
The fix is an alert on a second channel that is not only email. A GitHub
issue that is assigned to Sapir and mentions her reaches her by email and,
through GitHub Mobile, as a phone push. It needs no account, no secret and
no new env var. Uptime already uses issues the same way (`uptime.yml`,
MEH-2202).

## What the file does

- `workflow_run` on the listed workflows, `completed`. It runs from the
  default branch (staging), never from a PR head.
- Acts on `schedule` runs and pushes to `main`. A manual
  (`workflow_dispatch`) run can only close an open issue, so a green re-run
  after a fix clears it without waiting for the next schedule.
- Runs `scripts/ci/scheduled-failure-alert.sh --self-test` first (a stub
  `gh` on PATH; nine cases plus the assign-and-mention check), then the
  script for the real run: failure / timed_out / startup_failure → open or
  comment; success → close the open one; cancelled / skipped → nothing.
- One issue per workflow. A workflow with two schedules shares it: E2E Tests
  has the nightly and a weekly WebKit shadow run, Post-deploy checks has
  production pushes and a weekly crawl, so a green run of one kind closes a
  red of the other. The comment trail keeps both run links. A green that
  skipped its suite (the nightly skip of MEH-3507) also reads as success.
- `concurrency` serialises runs per workflow, so two alerts never race to
  open duplicates. GitHub keeps one pending run per group, so a third
  completion arriving while one runs and one waits replaces the waiting one;
  at these frequencies (daily at most) that does not happen in practice.
- `permissions: contents: read, issues: write`; checkout with
  `persist-credentials: false`; every `workflow_run` value goes through
  `env:`, never into the script text (template injection, MEH-4250).

## The file

```yaml
name: Scheduled failure alert

# A failed scheduled or production run opens a GitHub issue assigned to Sapir
# (push to her phone through GitHub Mobile, plus email); the next green run of
# the same workflow closes it. Logic and self-test:
# scripts/ci/scheduled-failure-alert.sh. Patch doc:
# docs/ci/scheduled-failure-alert.patch.md.
#
# This file must be on the default branch (staging) to be triggered, and it
# always runs from there, never from a PR head. The watched runs themselves
# can be on any branch, which is why the job checks event and head_branch.
"on":
  workflow_run:
    workflows:
      - "Backup restore drill"
      - "Dependency Audit"
      - "Deploy"
      - "Post-deploy checks"
      - "iOS Safari check (simulator)"
      - "Placeholder search rot"
      - "E2E Tests"
    types: [completed]

permissions:
  contents: read
  issues: write

concurrency:
  group: scheduled-failure-alert-${{ github.event.workflow_run.workflow_id }}
  cancel-in-progress: false

jobs:
  alert:
    # Runs nobody is watching: a schedule, or a push to main (a production
    # deploy). A PR's own red is already on the PR. A manual run is passed
    # on too, but the script only lets it close an issue (a green re-run
    # after a fix), never open one.
    if: >-
      github.event.workflow_run.event == 'schedule' ||
      github.event.workflow_run.event == 'workflow_dispatch' ||
      (github.event.workflow_run.event == 'push' && github.event.workflow_run.head_branch == 'main')
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
          sparse-checkout: scripts/ci
      - name: Self-test (control)
        run: bash scripts/ci/scheduled-failure-alert.sh --self-test
      - name: Open, update or close the alert issue
        env:
          GH_TOKEN: ${{ github.token }}
          GH_REPO: ${{ github.repository }}
          WF_NAME: ${{ github.event.workflow_run.name }}
          CONCLUSION: ${{ github.event.workflow_run.conclusion }}
          RUN_URL: ${{ github.event.workflow_run.html_url }}
          EVENT: ${{ github.event.workflow_run.event }}
        run: bash scripts/ci/scheduled-failure-alert.sh
```

sha256: `82247c323fb5236a24fb3a0a2e01aab1b7859a323f3a57ef086d0a3f78e81571`

## After applying

Move the row in `docs/ci/patch-register.tsv` to `applied`. Check: run
`Backup restore drill` once by hand (workflow_dispatch). Its completion
starts a `Scheduled failure alert` run that passes its self-test and, the
drill being green with nothing open, prints "success, nothing open: no
change". `gh issue list --label ci-alert` stays empty while everything is
green.
