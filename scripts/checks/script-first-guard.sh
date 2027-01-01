#!/usr/bin/env bash
#
# Module:   script-first-guard.sh
# Purpose:  Fail when a pull request makes the same edit in six files or more
#           and its body does not say which script made it. A change like that
#           is one codemod, not six hand edits (scripts.md, MEH-4467).
# Touches:  reads the PR diff and the PR body, writes stdout, one mktemp file.
# Does NOT: see edits that differ from file to file, a
#           line only added or only removed (one import in many files), or
#           know that a script was used when the body does not say so.
# Related:  lib/same_edit.py (the rule and its cases), reuse-line-guard.sh
#           (same body reader), scripts/codemods/.
# History:  MEH-4467 (creation); MEH-4821 (blocks instead of warning,
#           Sapir 01/01/2027: «אז תחסום איפה שצריך»).

set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
. scripts/checks/lib/merge-queue-batch.sh

python3 scripts/checks/lib/same_edit.py --self-test || {
  echo "script-first-guard: SELF-TEST FAILED, the guard itself is broken."
  exit 1
}
[ "${1:-}" = "--self-test" ] && exit 0
if is_merge_queue_batch; then
  echo "script-first-guard: skipped, each PR of a Mergify batch was read on its own"
  exit 0
fi
case "${GITHUB_HEAD_REF:-}" in
  dependabot/*|staging) echo "script-first-guard: skipped, release or dependabot PR"; exit 0 ;;
esac
if [ -z "${GITHUB_BASE_REF:-}" ] || [ ! -r "${GITHUB_EVENT_PATH:-}" ]; then
  echo "script-first-guard: not a pull request, nothing to check."
  exit 0
fi

base="origin/$GITHUB_BASE_REF"
git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
git merge-base "$base" HEAD >/dev/null 2>&1 || git fetch --no-tags --quiet --deepen=100 2>/dev/null || true
body="$(mktemp)"
trap 'command rm -f "$body"' EXIT
python3 -c 'import json, sys; print((json.load(open(sys.argv[1], encoding="utf-8")).get("pull_request") or {}).get("body") or "")' "$GITHUB_EVENT_PATH" > "$body"
if ! found="$(git diff --unified=0 --no-ext-diff --diff-filter=AM "$base...HEAD" | python3 scripts/checks/lib/same_edit.py "$body")"; then
  echo "::warning::WARNING script-first-guard: could not read the diff against $base, nothing was checked."
  exit 0
fi
if [ -n "$found" ]; then
  echo "::error::script-first-guard: $found. Name what made it in the PR body, «Script: scripts/codemods/…», or write «By hand: <why>» (MEH-4467)."
  exit 1
else
  echo "script-first-guard: OK, no edit repeated by hand in many files."
fi
exit 0
