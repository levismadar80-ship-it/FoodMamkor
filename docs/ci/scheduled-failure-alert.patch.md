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
- Acts only on `schedule` runs and pushes to `main`.
- Runs `scripts/ci/scheduled-failure-alert.sh --self-test` first (a stub
  `gh` on PATH; six cases plus the assign-and-mention check), then the
  script for the real run: failure / timed_out / startup_failure → open or
  comment; success → close the open one; cancelled / skipped → nothing.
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
# workflow_run fires only for workflows on the default branch (staging), and
# runs this file from the default branch, never from a PR head.
on:
  workflow_run:
    workflows:
      - "Backup restore drill"
      - "Dependency Audit"
      - "Deploy"
      - "Post-deploy checks"
      - "iOS Safari check (simulator)"
      - "Placeholder search rot"
      - "Skills Supply Chain Audit"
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
    # Only runs nobody is watching: a schedule, or a push to
    # main (a production deploy). A PR's own red is already on the PR, and a
    # manual run has someone watching it.
    if: >-
      github.event.workflow_run.event == 'schedule' ||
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

sha256: `5864d5d3081fbf81c8ef934ccf53ad1354fd796ff3b4fd9957af22c229e80781`

## After applying

Move the row in `docs/ci/patch-register.tsv` to `applied`. Check: run
`Backup restore drill` once by hand (workflow_dispatch) is NOT enough, a
manual run is ignored on purpose. Wait for the next scheduled run of any
listed workflow: its completion starts a `Scheduled failure alert` run, and
`gh issue list --label ci-alert` stays empty while everything is green.
