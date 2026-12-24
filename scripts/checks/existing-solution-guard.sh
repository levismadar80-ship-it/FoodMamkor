#!/usr/bin/env bash
#
# Module:   existing-solution-guard.sh
# Purpose:  FAIL a pull request that changes product code and whose body has
#           no `Existing solution:` line saying what was checked before the
#           code was written: the library's own docs, source and changelog, a
#           web search, a maintained package (workflow rule 45, Sapir 30/11:
#           «גם כשאתה מתקן תחקור אם זה הדרך הנכונה אולי מישהו כבר עשה משהו
#           קיים»). Precedent: a private in-view hook was being written while
#           the installed animation library had a documented one (MEH-3987).
# Touches:  nothing — reads the PR body, the PR number and the changed-file
#           list, writes stdout. In CI it may deepen the base branch.
# Does NOT: judge whether the search was good (the rule-5a reviewer reads the
#           line against the diff); cover code inside this repo, which is
#           `Reuse:` (reuse-line-guard.sh), or how a screen should look, which
#           is `Big sites:` (big-sites-guard.sh). A PR opened before the rule
#           (number <= FIRST_PR_UNDER_RULE - 1) is only warned, so the rule
#           did not turn every open PR red on the day it merged.
# Related:  .claude/rules/workflow.md rule 45 and Bug Protocol step 7,
#           skills-line-guard.sh (same body reader).
# History:  MEH-4064 (creation).
#
# Overrides for local runs and the self-test:
#   EXISTING_SOLUTION_PR_BODY, EXISTING_SOLUTION_CHANGED, EXISTING_SOLUTION_PR_NUMBER
# Accepted forms (case-insensitive, optional markdown bold/bullet):
#   Existing solution: framer-motion `useInView` (already installed); motion 14.9 `keepValuesOnRemount` read and declined, undocumented
#   **Existing solution:** n/a — copy only

set -uo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/exact-pr-diff.sh"

# The first pull request the rule blocks. Older ones are warned.
FIRST_PR_UNDER_RULE=5577

. "$(dirname "${BASH_SOURCE[0]}")/lib/merge-queue-batch.sh"
# A Mergify batch PR: every member PR passed this guard at queue time (MEH-4440).
if is_merge_queue_batch; then
  echo "existing-solution-guard: skipped — Mergify batch PR; each queued PR passed it on its own (MEH-4440)"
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
  if [ -n "${EXISTING_SOLUTION_PR_BODY+x}" ]; then printf '%s\n' "$EXISTING_SOLUTION_PR_BODY"; return 0; fi
  event_field body
}

pr_number() {
  if [ -n "${EXISTING_SOLUTION_PR_NUMBER+x}" ]; then printf '%s\n' "$EXISTING_SOLUTION_PR_NUMBER"; return 0; fi
  event_field number
}

changed_files() {
  if [ -n "${EXISTING_SOLUTION_CHANGED+x}" ]; then printf '%s\n' "$EXISTING_SOLUTION_CHANGED"; return 0; fi
  [ -n "${GITHUB_BASE_REF:-}" ] || return 1
  exact_pr_diff --name-only && return 0
  git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
  git merge-base "origin/$GITHUB_BASE_REF" HEAD >/dev/null 2>&1 || git fetch --no-tags --quiet --deepen=100 2>/dev/null || true
  git diff --name-only "origin/$GITHUB_BASE_REF...HEAD" 2>/dev/null
}

# is_product_code — code that ships: the place a workaround or a private
# re-implementation of a library feature would be written.
is_product_code() {
  case "$1" in
    frontend/*.js|frontend/*.jsx|frontend/*.ts|frontend/*.tsx|frontend/*.mjs|frontend/*.css) ;;
    backend/app/*.py) ;;
    *) return 1 ;;
  esac
  case "$1" in
    frontend/__tests__/*|frontend/e2e/*|*.test.*|*.spec.*|frontend/lib/generated/*|frontend/messages/*) return 1 ;;
  esac
  return 0
}

release_or_bot() {
  case "${GITHUB_HEAD_REF:-}" in
    dependabot/*) return 0 ;;
    staging) [ "${GITHUB_BASE_REF:-}" = "main" ] && return 0 ;;
  esac
  return 1
}

has_line() {
  grep -qiE '^[[:space:]]*([-*][[:space:]]+)?(\*\*)?existing solution:(\*\*)?[[:space:]]*(\*\*)?[[:space:]]*[^[:space:]*]'
}

# check — 0 clean, 1 fail, 2 no PR context, 3 warned (a PR older than the rule).
check() {
  local files code="" f body rc number
  if ! files="$(changed_files)"; then
    if [ -n "${GITHUB_BASE_REF:-}" ]; then
      echo "::warning::existing-solution-guard: could not diff against origin/$GITHUB_BASE_REF — changed files unknown, nothing checked."
    else
      echo "existing-solution-guard: not a pull-request context — nothing to check."
    fi
    return 2
  fi
  while IFS= read -r f; do
    [ -n "$f" ] && is_product_code "$f" && code+="$f "
  done <<< "$files"
  if [ -z "$code" ]; then
    echo "existing-solution-guard: OK — no product code changed."
    return 0
  fi
  body="$(pr_body)"; rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "existing-solution-guard: no PR body to read — nothing to check."
    return 2
  fi
  if printf '%s\n' "$body" | has_line; then
    echo "existing-solution-guard: OK — the PR body has an Existing solution: line."
    return 0
  fi
  local msg="this PR changes product code and its body has no 'Existing solution:' line. Before the code: read the docs, source and changelog of the library involved, and search the web for the behaviour or the need. Then write 'Existing solution: <what you checked and what you used or declined, with the reason>' or 'Existing solution: n/a — <reason>' (workflow rule 45)."
  number="$(pr_number 2>/dev/null)"
  if [[ "$number" =~ ^[0-9]+$ ]] && [ "$number" -lt "$FIRST_PR_UNDER_RULE" ]; then
    echo "::warning::existing-solution-guard: $msg (PR #$number is older than the rule: warned, not failed.)"
    return 3
  fi
  echo "::error::existing-solution-guard: $msg"
  return 1
}

self_test() {
  local status=0 cases=0
  run_case() {
    local name="$1" expect="$2" number="$3" changed="$4" body="$5" got rc
    cases=$(( cases + 1 ))
    EXISTING_SOLUTION_PR_NUMBER="$number" EXISTING_SOLUTION_CHANGED="$changed" EXISTING_SOLUTION_PR_BODY="$body" check >/dev/null 2>&1; rc=$?
    case "$rc" in 0) got=CLEAN ;; 1) got=FAIL ;; 3) got=WARN ;; *) got="rc=$rc" ;; esac
    if [ "$got" = "$expect" ]; then echo "  [ok] $name → $got"
    else echo "  [XX] $name → $got, expected $expect"; status=1; fi
  }
  echo "existing-solution-guard --self-test"
  run_case "component changed, line present"    CLEAN 6000 "frontend/components/FadeInSection.jsx" $'Existing solution: framer-motion useInView, already installed\n'
  run_case "bold bullet, n/a with a reason"     CLEAN 6000 "backend/app/routers/orders.py" $'- **Existing solution:** n/a — copy only\n'
  run_case "component changed, no line"         FAIL  6000 "frontend/components/FadeInSection.jsx" $'Skills: none fit\nReuse: none fit\n'
  run_case "empty answer"                       FAIL  6000 "frontend/lib/a.js" $'Existing solution:\n'
  run_case "words inside a sentence"            FAIL  6000 "frontend/lib/a.js" $'There is no existing solution: we wrote one.\n'
  run_case "stylesheet changed, no line"        FAIL  6000 "frontend/app/globals.css" ''
  run_case "PR number unknown, no line"         FAIL  ""   "frontend/lib/a.js" ''
  run_case "first PR under the rule"            FAIL  "$FIRST_PR_UNDER_RULE" "frontend/lib/a.js" ''
  run_case "last PR before the rule"            WARN  "$(( FIRST_PR_UNDER_RULE - 1 ))" "frontend/lib/a.js" ''
  run_case "only a unit test"                   CLEAN 6000 "frontend/__tests__/a.test.js" ''
  run_case "only an e2e spec"                   CLEAN 6000 "frontend/e2e/flows/01-x.spec.ts" ''
  run_case "only copy"                          CLEAN 6000 "frontend/messages/he.json" ''
  run_case "only docs and a guard"              CLEAN 6000 $'docs/DATA.md\nscripts/checks/x.sh' ''
  run_case "only a backend test"                CLEAN 6000 "tests/test_api.py" ''
  run_case "nothing changed"                    CLEAN 6000 "" ''
  # Anchored to a real repo file, the kind this exists for. A missing anchor fails loudly.
  if [ -r frontend/components/FadeInSection.jsx ]; then
    run_case "real component, answered"         CLEAN 6000 "frontend/components/FadeInSection.jsx" $'Existing solution: n/a — class rename\n'
  else
    cases=$(( cases + 1 )); echo "  [XX] anchor frontend/components/FadeInSection.jsx is gone — pick another real component"; status=1
  fi
  cases=$(( cases + 1 ))
  ( unset EXISTING_SOLUTION_CHANGED EXISTING_SOLUTION_PR_BODY EXISTING_SOLUTION_PR_NUMBER GITHUB_BASE_REF; check >/dev/null 2>&1 ); rc=$?
  if [ "$rc" -eq 2 ]; then echo "  [ok] no PR context → 2"
  else echo "  [XX] no PR context → $rc, expected 2"; status=1; fi
  echo "  ran $cases cases"
  return "$status"
}

main() {
  local log rc; log="$(mktemp)"
  self_test >"$log" 2>&1 || {
    cat "$log"; rm -f "$log"
    echo "existing-solution-guard: SELF-TEST FAILED — the guard itself is broken."
    exit 1
  }
  if [ "${1:-}" = "--self-test" ]; then cat "$log"; rm -f "$log"; exit 0; fi
  rm -f "$log"
  release_or_bot && { echo "existing-solution-guard: skipped — release or dependabot PR"; exit 0; }
  check; rc=$?
  [ "$rc" -eq 1 ] && exit 1
  exit 0
}

main "$@"
