#!/usr/bin/env bash
#
# Module:   checks-tracker-guard.sh
# Purpose:  Every page, shared part (components/ui) and window has a row in the record of what was checked
#           (docs/checks/rows/), and a row says «passed» only with a date, a
#           commit and evidence. Sapir 24/12/2026: «שלא נפספס כלום».
#           A PR that changed a checked page and whose body says its screens
#           were reviewed must also renew the page's row, or carry
#           `Tracked: n/a, <why>` (Sapir 25/12/2026, MEH-4467).
# Touches:  nothing; reads the tree, the PR body and the changed files, writes
#           stdout. In CI it may deepen the base branch, and for a
#           whole-site claim fetch the full history.
# Does NOT: say what is overdue (a date would redden PRs that did not cause it;
#           recurring-checks.yml does, weekly), or see a new state that is only
#           in the browser: status values from the database are held by
#           tests/test_checks_tracker_values.py, the rest by the reviewer.
#           A review of a part that many pages share is not matched to a page.
# Related:  scripts/ops/check_tracker.py + check_tracker_changes.py (the checks
#           and their self-test),
#           docs/checks/README.md, features-route-guard.sh (same page list).
# History:  24/12/2026 (creation). A missing page warns until BLOCK_FROM in
#           check_tracker.py, then blocks; a broken row blocks from the start.
#           25/12/2026: the PR part, warns until PR_BLOCK_FROM.

set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1

python3 scripts/ops/check_tracker.py --self-test || { echo "checks-tracker-guard: SELF-TEST FAILED."; exit 1; }
[ "${1:-}" = "--self-test" ] && exit 0
python3 scripts/ops/check_tracker.py validate || exit 1

# The PR part: only where there is a PR body to read (CI, scripts/pr/check-body.sh).
. scripts/checks/lib/exact-pr-diff.sh
. scripts/checks/lib/merge-queue-batch.sh
[ -r "${GITHUB_EVENT_PATH:-}" ] && [ -n "${GITHUB_BASE_REF:-}" ] || exit 0
is_merge_queue_batch && exit 0
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
jq -er '.pull_request | .body // ""' "$GITHUB_EVENT_PATH" > "$tmp/body" 2>/dev/null || exit 0
if ! exact_pr_diff --name-only > "$tmp/changed"; then
  git merge-base "origin/$GITHUB_BASE_REF" HEAD >/dev/null 2>&1 ||
    git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
  if ! git diff --name-only "origin/$GITHUB_BASE_REF...HEAD" > "$tmp/changed" 2>/dev/null; then
    echo "checks-tracker-guard: the changed files could not be read; the PR part did not run."
    exit 0
  fi
fi
pr_part() { python3 scripts/ops/check_tracker.py pr --body "$tmp/body" --changed "$tmp/changed"; }
said="$(pr_part)"
code=$?
# A whole-site claim is compared with old commits, which the shallow checkout of
# CI does not have. Only then is the history fetched (no file contents), and the
# question asked again; if the fetch fails, the claim stays refused.
if [[ "$said" == *"the PR body says"* ]] && [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
  git fetch --no-tags --quiet --unshallow --filter=blob:none origin "$GITHUB_BASE_REF" ||
    echo "checks-tracker-guard: the full history could not be fetched."
  said="$(pr_part)"
  code=$?
fi
[ -z "$said" ] || printf '%s\n' "$said"
exit "$code"
