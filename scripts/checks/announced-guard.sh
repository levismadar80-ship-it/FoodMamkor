#!/usr/bin/env bash
#
# Module:   announced-guard.sh
# Purpose:  FAIL a pull request that adds something a user can meet (a new
#           page, a new component, a new API router, or a change to the /join
#           tool registry) and whose body has no `Announced:` line saying
#           where users hear about it: /join tool list, «מה חדש», the FAQ,
#           /about «מה אפשר לעשות כאן», the footer, an email, or why not.
#           Sapir 09/12 («למה זה קרה ששכחנו את כל הדברים האלו»): standing
#           orders, deposits, staff accounts, restock alerts and the weekly
#           summary shipped and no page ever said so (MEH-4506 audit).
# Touches:  nothing — reads the PR body, the PR number and the diff's
#           name-status list, writes stdout. In CI it may deepen the base.
# Does NOT: judge whether the place named is the right one (the rule-5a
#           reviewer reads the line against the diff); look at modified
#           files other than the registry (a fix to an existing feature is not
#           a launch); check admin screens, dev pages, tests or generated code.
#           A PR opened before the rule is only warned.
# Related:  business-types-guard.sh (same reader, same shape),
#           whats-new-pending-guard.sh (the owner-side «מה חדש» line),
#           docs/audits/announce-check.md (the monthly features-vs-copy check),
#           workflow.md rule 48.
# History:  MEH-4506 (creation).
#
# Overrides for local runs and the self-test:
#   ANNOUNCED_PR_BODY, ANNOUNCED_NAME_STATUS (git diff --name-status lines),
#   ANNOUNCED_PR_NUMBER
# Accepted forms (case-insensitive, optional markdown bold/bullet):
#   Announced: /join tool list (standing_orders) + whats-new-pending line
#   **Announced:** n/a — internal refactor, nothing new for users

set -uo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/exact-pr-diff.sh"

# The first pull request the rule blocks. Older ones are warned.
FIRST_PR_UNDER_RULE=6557

. "$(dirname "${BASH_SOURCE[0]}")/lib/merge-queue-batch.sh"
# A Mergify batch PR: every member PR passed this guard at queue time (MEH-4440).
if is_merge_queue_batch; then
  echo "announced-guard: skipped — Mergify batch PR; each queued PR passed it on its own (MEH-4440)"
  exit 0
fi

event_field() {
  local ev="${GITHUB_EVENT_PATH:-}"
  [ -n "$ev" ] && [ -r "$ev" ] || return 1
  python3 -c '
import json, sys
with open(sys.argv[1], encoding="utf-8") as fh:
    ev = json.load(fh)
pr = ev.get("pull_request")
if pr is None:
    sys.exit(3)
v = pr.get(sys.argv[2])
print("" if v is None else v)
' "$ev" "$1" 2>/dev/null
}

pr_body() {
  if [ -n "${ANNOUNCED_PR_BODY+x}" ]; then printf '%s\n' "$ANNOUNCED_PR_BODY"; return 0; fi
  event_field body
}

pr_number() {
  if [ -n "${ANNOUNCED_PR_NUMBER+x}" ]; then printf '%s\n' "$ANNOUNCED_PR_NUMBER"; return 0; fi
  event_field number
}

name_status() {
  if [ -n "${ANNOUNCED_NAME_STATUS+x}" ]; then printf '%s\n' "$ANNOUNCED_NAME_STATUS"; return 0; fi
  [ -n "${GITHUB_BASE_REF:-}" ] || return 1
  exact_pr_diff --name-status && return 0
  git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
  git merge-base "origin/$GITHUB_BASE_REF" HEAD >/dev/null 2>&1 || git fetch --no-tags --quiet --deepen=100 2>/dev/null || true
  git diff --name-status "origin/$GITHUB_BASE_REF...HEAD" 2>/dev/null
}

# is_user_facing_new — a NEW file a user (customer or owner) can meet.
is_user_facing_new() {
  case "$1" in
    *.test.*|*.spec.*|frontend/lib/generated/*) return 1 ;;
    frontend/app/*/admin/*|frontend/app/*/dev/*|frontend/components/admin/*|backend/app/routers/admin*) return 1 ;;
  esac
  case "$1" in
    frontend/app/*/page.js|frontend/app/*/page.jsx|frontend/app/*/page.tsx) return 0 ;;
    frontend/components/*.jsx|frontend/components/*.js|frontend/components/*.tsx) return 0 ;;
    backend/app/routers/*.py) return 0 ;;
  esac
  return 1
}

# triggers — the files that make this PR a launch, one per line.
triggers() {
  local status path rest
  while IFS=$'\t' read -r status path rest; do
    [ -n "$path" ] || continue
    # A rename's new path is the third field.
    case "$status" in R*|C*) path="$rest" ;; esac
    if [ "$path" = "frontend/lib/business-features.js" ]; then echo "$path"; continue; fi
    case "$status" in A*|R*|C*) is_user_facing_new "$path" && echo "$path" ;; esac
  done
}

release_or_bot() {
  case "${GITHUB_HEAD_REF:-}" in
    dependabot/*) return 0 ;;
    staging) [ "${GITHUB_BASE_REF:-}" = "main" ] && return 0 ;;
  esac
  return 1
}

has_line() {
  grep -qiE '^[[:space:]]*([-*][[:space:]]+)?(\*\*)?announced:(\*\*)?[[:space:]]*(\*\*)?[[:space:]]*[^[:space:]*]'
}

# check — 0 clean, 1 fail, 2 no PR context, 3 warned (a PR older than the rule).
check() {
  local ns hits body rc number
  if ! ns="$(name_status)"; then
    if [ -n "${GITHUB_BASE_REF:-}" ]; then
      echo "::warning::announced-guard: could not diff against origin/$GITHUB_BASE_REF — nothing checked."
    else
      echo "announced-guard: not a pull-request context — nothing to check."
    fi
    return 2
  fi
  hits="$(printf '%s\n' "$ns" | triggers)"
  if [ -z "$hits" ]; then
    echo "announced-guard: OK — nothing new a user can meet."
    return 0
  fi
  body="$(pr_body)"; rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "announced-guard: no PR body to read — nothing to check."
    return 2
  fi
  if printf '%s\n' "$body" | has_line; then
    echo "announced-guard: OK — the PR body has an Announced: line."
    return 0
  fi
  local msg="this PR adds something users can meet ($(printf '%s' "$hits" | tr '\n' ' ')) and its body has no 'Announced:' line. Say where users hear about it (/join tool list, whats-new-pending, FAQ, /about «מה אפשר לעשות כאן», footer, an email) or 'Announced: n/a — <reason>' (workflow rule 48)."
  number="$(pr_number 2>/dev/null)"
  if [[ "$number" =~ ^[0-9]+$ ]] && [ "$number" -lt "$FIRST_PR_UNDER_RULE" ]; then
    echo "::warning::announced-guard: $msg (PR #$number is older than the rule: warned, not failed.)"
    return 3
  fi
  echo "::error::announced-guard: $msg"
  return 1
}

self_test() {
  local status=0 cases=0
  run_case() {
    local name="$1" expect="$2" number="$3" ns="$4" body="$5" got rc
    cases=$(( cases + 1 ))
    ANNOUNCED_PR_NUMBER="$number" ANNOUNCED_NAME_STATUS="$ns" ANNOUNCED_PR_BODY="$body" check >/dev/null 2>&1; rc=$?
    case "$rc" in 0) got=CLEAN ;; 1) got=FAIL ;; 3) got=WARN ;; *) got="rc=$rc" ;; esac
    if [ "$got" = "$expect" ]; then echo "  [ok] $name → $got"
    else echo "  [XX] $name → $got, expected $expect"; status=1; fi
  }
  echo "announced-guard --self-test"
  run_case "new page, line present"          CLEAN 7000 $'A\tfrontend/app/[locale]/standing/page.js' $'Announced: /about «מה אפשר לעשות כאן» + footer\n'
  run_case "bold bullet, n/a with a reason"  CLEAN 7000 $'A\tfrontend/components/NewBadge.jsx' $'- **Announced:** n/a — internal helper, not shown alone\n'
  run_case "new page, no line"               FAIL  7000 $'A\tfrontend/app/[locale]/standing/page.js' $'Business types: n/a\n'
  run_case "new component, no line"          FAIL  7000 $'A\tfrontend/components/public/RepeatBox.jsx' ''
  run_case "new router, no line"             FAIL  7000 $'A\tbackend/app/routers/standing_orders.py' ''
  run_case "registry edited, no line"        FAIL  7000 $'M\tfrontend/lib/business-features.js' ''
  run_case "renamed into a new component"    FAIL  7000 $'R100\tfrontend/lib/x.js\tfrontend/components/X.jsx' ''
  run_case "empty answer"                    FAIL  7000 $'A\tfrontend/components/X.jsx' $'Announced:\n'
  run_case "word inside a sentence"          FAIL  7000 $'A\tfrontend/components/X.jsx' $'Nothing was announced: fine.\n'
  run_case "first PR under the rule"         FAIL  "$FIRST_PR_UNDER_RULE" $'A\tfrontend/components/X.jsx' ''
  run_case "last PR before the rule"         WARN  "$(( FIRST_PR_UNDER_RULE - 1 ))" $'A\tfrontend/components/X.jsx' ''
  run_case "only a modified component"       CLEAN 7000 $'M\tfrontend/components/Footer.jsx' ''
  run_case "only copy changed"               CLEAN 7000 $'M\tfrontend/messages/he.json' ''
  run_case "new admin screen"                CLEAN 7000 $'A\tfrontend/app/[locale]/admin/x/page.js\nA\tfrontend/components/admin/X.jsx\nA\tbackend/app/routers/admin_x.py' ''
  run_case "new dev page"                    CLEAN 7000 $'A\tfrontend/app/[locale]/dev/x/page.js' ''
  run_case "new test and spec"               CLEAN 7000 $'A\tfrontend/__tests__/X.test.jsx\nA\tfrontend/e2e/flows/99-x.spec.ts\nA\ttests/test_x.py' ''
  run_case "new lib helper"                  CLEAN 7000 $'A\tfrontend/lib/x.js' ''
  run_case "nothing changed"                 CLEAN 7000 "" ''
  # Anchored to a real file this guard would have caught (MEH-4506 audit).
  if [ -r frontend/components/public/OrderSheetRepeat.jsx ]; then
    run_case "real component, no line"       FAIL  7000 $'A\tfrontend/components/public/OrderSheetRepeat.jsx' ''
  else
    cases=$(( cases + 1 )); echo "  [XX] anchor frontend/components/public/OrderSheetRepeat.jsx is gone — pick another real component"; status=1
  fi
  cases=$(( cases + 1 ))
  ( unset ANNOUNCED_NAME_STATUS ANNOUNCED_PR_BODY ANNOUNCED_PR_NUMBER GITHUB_BASE_REF; check >/dev/null 2>&1 ); rc=$?
  if [ "$rc" -eq 2 ]; then echo "  [ok] no PR context → 2"
  else echo "  [XX] no PR context → $rc, expected 2"; status=1; fi
  echo "  ran $cases cases"
  return "$status"
}

main() {
  local log rc; log="$(mktemp)"
  self_test >"$log" 2>&1 || {
    cat "$log"; rm -f "$log"
    echo "announced-guard: SELF-TEST FAILED — the guard itself is broken."
    exit 1
  }
  if [ "${1:-}" = "--self-test" ]; then cat "$log"; rm -f "$log"; exit 0; fi
  rm -f "$log"
  release_or_bot && { echo "announced-guard: skipped — release or dependabot PR"; exit 0; }
  check; rc=$?
  [ "$rc" -eq 1 ] && exit 1
  exit 0
}

main "$@"
