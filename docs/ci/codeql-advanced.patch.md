> **Status: APPLIED — 16/12/2026.** Committed by the Chrome keeper thread through the GitHub web editor as 2fed1bab0 on the branch of this PR; sha256 of `.github/workflows/codeql.yml` measured equal to the prepared file. Default setup was turned off at about 14:12 IL.

# Patch — CodeQL «Default setup» → advanced workflow `codeql.yml` without Swift (MEH-3083)

Sapir 16/12/2026: «לא צריך לתקן אותה במקום להעלים?» … «מאשרת אז תתקן».

## 1 · Why

CodeQL Default setup chooses its languages by itself. The repo has one Swift
file, `scripts/ios-sim/swipe_host/main.swift` (a helper of the iOS simulator
check, run on Sapir's Mac, never built in CI). Default setup detects Swift,
tries to analyse it, needs a macOS build it cannot do, and fails. The Security
tab then shows a permanent red «Code scanning configuration error».

Hiding it (removing the file, or a dismiss) was rejected. Correction found by
the rule-5a reviewer: Default setup does let you deselect a language (Settings →
Code security → CodeQL → View configuration → Edit → Languages), so deselecting
Swift there was also a fix, with no workflow file to maintain. The advanced setup
was chosen because Sapir approved it on 16/12: the languages, the runner, the
triggers and the action versions (pinned by SHA) are written in the repo and
reviewed in a PR, not held in a setting. Cost: one more workflow file to keep.

## 2 · The change — two steps, one right after the other

1. **Settings → Code security → Code scanning → CodeQL analysis → ⋯ →
   Disable CodeQL** (Default setup off). First, because GitHub refuses an
   advanced-setup upload while Default setup is on («CodeQL analyses from
   advanced configurations cannot be processed when the default setup is
   enabled»), so the workflow's first run would fail. Turning it off clears
   nothing: existing alerts stay.
2. **New file** `.github/workflows/codeql.yml` = [`codeql.yml`](./codeql.yml)
   byte for byte, committed on this PR's branch through the GitHub web editor,
   right after step 1. sha256 of the prepared file:
   `f298589ea154a8d9cd1bd125de4dfa7df00c07eb8e0c3e55f26920beab23f494`.
   That commit starts the first run (the PR trigger).

What the file does:

- Languages: `javascript-typescript`, `python`, `actions`. No Swift.
- `build-mode: none` for all three (no build step, nothing to install).
- `runs-on: ubuntu-latest` only. No macOS (Actions budget $0, a macOS minute
  counts as ten).
- Triggers: push and PR to `staging` (docs and `*.md` ignored), weekly
  Sunday 03:17 UTC, manual.
- Skips (does not fail) if the repo turns private: code scanning on a private
  repo needs GitHub Code Security, which is paid.
- Actions pinned by SHA (MEH-3308): `actions/checkout` v7.0.1 (the repo's pin),
  `github/codeql-action` v4.39.7 =
  `536ab0cf61cdc964bbc218ac93b5274e7c297b2c` (`git ls-remote`, peeled tag, 16/12).
- Least privilege: `contents: read` at the top, `security-events: write` +
  `actions: read` on the job only.

## 3 · Verified before hand-off

- `yaml.safe_load` → triggers `push, pull_request, schedule, workflow_dispatch`,
  matrix of the three languages.
- `actionlint` 1.7 → clean. Control: a misspelled `runs-onn` → red.

## 4 · Done in the same PR

- sha256 of `.github/workflows/codeql.yml` on the branch = the value above
  (measured by the keeper from the raw file, 16/12).
- `docs/ci/catalog.tsv` row, regenerated `docs/CI_CATALOG.md`, and
  `docs/JOBS.md` (the weekly cron is listed there; `test_meh3599_jobs_map.py`
  fails without it).
- Register row `applied`.
- Still to read after the merge: the first run on `staging` shows three green
  `Analyze (…)` jobs, and Security → Code scanning → Tool status no longer shows
  the configuration error. The banner stays until a first upload succeeds.
- The cron minute (`17 3 * * 0`) equals `post-deploy-checks.yml`. Harmless
  (separate runners); change it only if they ever queue behind each other.
