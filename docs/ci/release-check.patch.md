# Release check: an hourly workflow (MEH-4448)

> **Applied 23/12/2026** (web-editor commit 7248effb5, sha256 checked). Sapir chose on a card, 23/12/2026: run the
> check after a release by itself in GitHub, with a read-only Sentry token.
> The file was committed on this PR's branch through the GitHub web editor.

| Target | Final file | sha256 |
|---|---|---|
| `.github/workflows/release-check.yml` (new) | `/mnt/project-files/ci/release-check.yml` | `98a74313037e23f7965e0946982c6498cf2ab959f3e24d61210c7a6dac198ae5` |

## Order

1. The secret `SENTRY_RELEASE_READ_TOKEN` exists in GitHub Actions
   (`docs/ACCESS.md` §4).
2. The file is on the branch, and `docs/JOBS.md`, `docs/ENVIRONMENT.md` and
   `docs/CI_CATALOG.md` are regenerated.
3. The PR merges. Before the secret exists every hourly run would be red.

## Why hourly and not on the push to main

The verdict needs 30 to 60 minutes of traffic, and WATCH needs a second look. A
job that sleeps that long holds a runner. An hourly run that finds no release
from the last day ends within seconds, on a public repo at no cost. If the repo
turns private (2,000 minutes a month), 720 one-minute runs are a third of it:
change the cron to every three hours then.
