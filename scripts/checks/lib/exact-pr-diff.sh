#!/usr/bin/env bash
# Fast path only for the GitHub pull_request merge snapshot at the checked-out HEAD.
# Callers own fallback fetch/diff behavior when this cannot prove the range.
exact_pr_diff() {
  local mode="$1" event="${GITHUB_EVENT_PATH:-}" spec base parents result
  case "$mode" in --name-only|--name-status) ;; *) return 1 ;; esac
  [ "${GITHUB_EVENT_NAME:-}" = "pull_request" ] && [ -r "$event" ] || return 1
  spec="$(python3 -c '
import json, re, sys
try:
    with open(sys.argv[1], encoding="utf-8") as f:
        pr = json.load(f)["pull_request"]
    base, head, number = pr["base"], pr["head"], pr["number"]
    if type(number) is not int or number < 1 or sys.argv[2] != f"refs/pull/{number}/merge":
        sys.exit(1)
    if not sys.argv[3] or base["ref"] != sys.argv[3]:
        sys.exit(1)
    shas = (sys.argv[4], base["sha"], head["sha"])
    if not all(isinstance(s, str) and re.fullmatch(r"[0-9a-f]{40}", s) for s in shas):
        sys.exit(1)
    print(*shas)
except (OSError, ValueError, TypeError, KeyError):
    sys.exit(1)
' "$event" "${GITHUB_REF:-}" "${GITHUB_BASE_REF:-}" "${GITHUB_SHA:-}" 2>/dev/null)" || return 1
  parents="$(GIT_NO_LAZY_FETCH=1 git rev-list --parents -n 1 HEAD 2>/dev/null)" || return 1
  [ "$parents" = "$spec" ] || return 1
  # HEAD contains exactly these two parents. Comparing the first parent to
  # this merge tree is the PR delta, including conflict resolutions if any.
  read -r _ base _ <<< "$spec"
  result="$(GIT_NO_LAZY_FETCH=1 git diff "$mode" "$base" HEAD -- 2>/dev/null)" || return 1
  printf '%s' "$result"
  [ -z "$result" ] || printf '\n'
}
