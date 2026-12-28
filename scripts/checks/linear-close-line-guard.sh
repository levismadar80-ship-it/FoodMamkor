#!/usr/bin/env bash
#
# Module:   linear-close-line-guard.sh
# Purpose:  BLOCKING from 2026-12-09 (BLOCK_FROM). A pull-request
#           body that names a card only with `Refs MEH-N` (no `Closes`) must
#           also carry a `Remaining:` line saying what is still open on that
#           card — workflow rule 36 (Sapir 09/12: «למה linear לא מעודכן עם
#           הקוד»; about two thirds of 40 merged PRs said Refs, and the card
#           was never closed after its last PR).
# Touches:  nothing — reads the PR body, writes only to stdout.
# Does NOT: check that the Remaining line is true, or that a Closes card is
#           really finished.
# Related:  .claude/rules/workflow.md rule 36, skills-line-guard.sh (same
#           PR-body reader).
#
# Override for local runs and the self-test: LINEAR_CLOSE_PR_BODY.
# Accepted:
#   Closes MEH-12                       → clean
#   Refs MEH-12  +  Remaining: the admin screen (chunk C)   → clean
#   Refs MEH-12  with no Remaining line, or an empty one      → finding
#   no MEH id at all                    → clean (other guards own that)

set -uo pipefail

. "$(dirname "${BASH_SOURCE[0]}")/lib/merge-queue-batch.sh"
# A Mergify batch PR: every member PR passed this guard at queue time (MEH-4440).
if is_merge_queue_batch; then
  echo "linear-close-line-guard: skipped — Mergify batch PR; each queued PR passed it on its own (MEH-4440)"
  exit 0
fi

pr_body() {
  if [ -n "${LINEAR_CLOSE_PR_BODY+x}" ]; then
    printf '%s\n' "$LINEAR_CLOSE_PR_BODY"
    return 0
  fi
  local ev="${GITHUB_EVENT_PATH:-}"
  [ -n "$ev" ] && [ -r "$ev" ] || return 1
  python3 -c '
import json, sys
with open(sys.argv[1], encoding="utf-8") as fh:
    ev = json.load(fh)
pr = ev.get("pull_request")
if pr is None:
    sys.exit(3)
print(pr.get("body") or "")
' "$ev" 2>/dev/null
}

BLOCK_FROM="2026-12-09"
blocking_now() {
  local today="${GUARD_TODAY:-$(TZ=Asia/Jerusalem date +%F)}"
  [[ ! "$today" < "$BLOCK_FROM" ]]
}
release_or_bot() {
  case "${GITHUB_HEAD_REF:-}" in
    dependabot/*) return 0 ;;
    staging) [ "${GITHUB_BASE_REF:-}" = "main" ] && return 0 ;;
  esac
  return 1
}

KW_CLOSE='(close[sd]?|fix(e[sd])?|resolve[sd]?)'
has_closes()    { grep -qiE "(^|[^[:alnum:]])${KW_CLOSE}[[:space:]:]+MEH-[0-9]+"; }
has_refs()      { grep -qiE '(^|[^[:alnum:]])(refs?|part of)[[:space:]:]+MEH-[0-9]+'; }
has_remaining() { grep -qiE '^[[:space:]]*([-*][[:space:]]+)?(\*\*)?remaining:(\*\*)?[[:space:]]*(\*\*)?[[:space:]]*[^[:space:]*]'; }

# check — 0 clean, 1 finding, 2 no PR context.
check() {
  local body rc
  body="$(pr_body)"; rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "linear-close-line-guard: not a pull-request context — nothing to check."
    return 2
  fi
  if printf '%s\n' "$body" | has_closes; then
    echo "linear-close-line-guard: OK — the PR closes its card."; return 0
  fi
  if ! printf '%s\n' "$body" | has_refs; then
    echo "linear-close-line-guard: OK — no Refs line."; return 0
  fi
  if printf '%s\n' "$body" | has_remaining; then
    echo "linear-close-line-guard: OK — Refs with a Remaining: line."; return 0
  fi
  echo "::warning::linear-close-line-guard: the PR says 'Refs MEH-N' with no 'Remaining:' line (workflow rule 36). If this PR finishes the card, write 'Closes MEH-N'; otherwise add 'Remaining: <what is still open on the card>'."
  return 1
}

self_test() {
  local status=0 cases=0
  run_case() {
    local name="$1" expect="$2" body="$3" got rc
    cases=$(( cases + 1 ))
    LINEAR_CLOSE_PR_BODY="$body" check >/dev/null 2>&1; rc=$?
    got=CLEAN; [ "$rc" -eq 1 ] && got=WARN
    if [ "$got" = "$expect" ]; then echo "  [ok] $name → $got"
    else echo "  [XX] $name → $got, expected $expect"; status=1; fi
  }
  echo "linear-close-line-guard --self-test"
  run_case "Closes"                      CLEAN $'Summary\n\nCloses MEH-12\n'
  run_case "Fixes lower case"            CLEAN $'fixes MEH-12\n'
  run_case "Refs + Remaining"            CLEAN $'Refs MEH-12\nRemaining: chunk C, the admin screen\n'
  run_case "Refs + bold bullet Remaining" CLEAN $'Refs MEH-12\n- **Remaining:** PageSpeed before/after\n'
  run_case "Refs + Closes another"       CLEAN $'Refs MEH-12\nCloses MEH-13\n'
  run_case "no MEH id"                   CLEAN $'docs only\n'
  run_case "Refs alone"                  WARN  $'Summary\n\nRefs MEH-4277\n'
  run_case "Part of alone"               WARN  $'Part of MEH-4277\n'
  run_case "Refs + empty Remaining"      WARN  $'Refs MEH-12\nRemaining:\n'
  run_case "Remaining inside a sentence" WARN  $'Refs MEH-12\nNothing remaining: maybe\n'
  run_case "Closes in a word, not a keyword" WARN $'Refs MEH-12\nencloses MEH-12\n'
  # Anchored to a real merged PR body shape (#6070, 08/12): Refs with no Remaining.
  run_case "real #6070 shape"            WARN  $'## Summary\nSentry loads only the parts we use.\n\nRefs MEH-4088\n'
  cases=$(( cases + 1 ))
  ( unset LINEAR_CLOSE_PR_BODY; GITHUB_EVENT_PATH=/nonexistent check >/dev/null 2>&1 ); rc=$?
  if [ "$rc" -eq 2 ]; then echo "  [ok] no PR context → 2"
  else echo "  [XX] no PR context → $rc, expected 2"; status=1; fi
  echo "  ran $cases cases"
  return "$status"
}

main() {
  local log="/tmp/linear-close-line-guard-selftest.$$"
  self_test >"$log" 2>&1 || {
    cat "$log"; rm -f "$log"
    echo "linear-close-line-guard: SELF-TEST FAILED — the guard itself is broken."
    exit 1
  }
  if [ "${1:-}" = "--self-test" ]; then cat "$log"; fi
  rm -f "$log"
  [ "${1:-}" = "--self-test" ] && exit 0
  release_or_bot && { echo "linear-close-line-guard: skipped — release or dependabot PR"; exit 0; }
  check; local rc=$?
  if [ "$rc" -eq 1 ] && blocking_now; then
    echo "linear-close-line-guard: FAIL (blocking since $BLOCK_FROM) — add Closes or a Remaining: line, then push or edit the body to re-run."
    exit 1
  fi
  exit 0
}

main "$@"
