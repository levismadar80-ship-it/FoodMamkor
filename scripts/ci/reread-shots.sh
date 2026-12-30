#!/usr/bin/env bash
#
# Module:   reread-shots.sh
# Purpose:  Capture and read one PR's screenshots again after a
#           `Visual review answer:` line went into its body.
# Touches:  GitHub REST API (starts pr-screenshots.yml on staging).
# Does NOT: change labels (toggling `merge-queue` also starts a whole
#           PR Checks round), wait for the run, or edit the PR.
# Related:  .claude/rules/ci-and-merge.md rule 38;
#           .github/workflows/pr-screenshots.yml, which posts `PR screenshots`
#           and `Visual review` on the PR's head commit.
#
# USAGE  bash scripts/ci/reread-shots.sh <pr-number>
set -euo pipefail

REPO="${REREAD_SHOTS_REPO:-levismadar80-ship-it/FoodMamkor}"
pr="${1:-}"
case "$pr" in ''|*[!0-9]*) echo "usage: scripts/ci/reread-shots.sh <pr-number>" >&2; exit 2 ;; esac

gh api -X POST "repos/${REPO}/actions/workflows/pr-screenshots.yml/dispatches" \
  -f ref=staging -f "inputs[pr]=${pr}"
echo "started for PR #${pr}: the result is the «Visual review» status on its head, in about 10 minutes"
