#!/usr/bin/env bash
#
# Module:   three-screens-guard.sh
# Purpose:  FAIL a pull request that changes how a screen looks and whose body
#           has no `Screens:` line saying what happens on a phone, on a tablet
#           and on a computer. Sapir 28/12: the business page got a new phone
#           look, and she had to ask for the computer and the tablet herself.
# Touches:  nothing: reads the PR body, the PR number and the diff, writes stdout.
# Does NOT: judge the answer or open the pictures (rule 23, the rule-5a
#           reviewer); see an element added with no class at all.
# Related:  workflow.md rule 4 of «Regression prevention», docs/STANDING_RULES.md,
#           business-types-guard.sh (same shape).
# History:  MEH-4467 (creation).
#
# Accepted forms (case-insensitive, optional bold or bullet):
#   Screens: phone: card over the photo; tablet and computer: name on the photo
#   Screens: phone only, Sapir 28/12 cmsg_018Xrf…
#   Screens: n/a — same look, the class moved to a constant
# For local runs and the self-test: THREE_SCREENS_PR_BODY,
# THREE_SCREENS_PR_NUMBER, THREE_SCREENS_DIFF.

set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
. scripts/checks/lib/merge-queue-batch.sh

# The first pull request the rule blocks. Older ones are warned.
FIRST_PR_UNDER_RULE=8260

event_field() {
  [ -r "${GITHUB_EVENT_PATH:-}" ] || return 1
  python3 -c '
import json, sys
pr = json.load(open(sys.argv[1], encoding="utf-8")).get("pull_request")
if pr is None: sys.exit(3)
print(pr.get(sys.argv[2]) or "")' "$GITHUB_EVENT_PATH" "$1" 2>/dev/null
}

pr_body() {
  if [ -n "${THREE_SCREENS_PR_BODY+x}" ]; then printf '%s\n' "$THREE_SCREENS_PR_BODY"; else event_field body; fi
}

pr_number() {
  if [ -n "${THREE_SCREENS_PR_NUMBER+x}" ]; then printf '%s\n' "$THREE_SCREENS_PR_NUMBER"; else event_field number; fi
}

# look_diff — the changed lines of the files that draw a screen.
look_diff() {
  local base from
  if [ -n "${THREE_SCREENS_DIFF+x}" ]; then printf '%s\n' "$THREE_SCREENS_DIFF"; return 0; fi
  base="origin/$GITHUB_BASE_REF"
  git merge-base "$base" HEAD >/dev/null 2>&1 || git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
  from="$(git merge-base "$base" HEAD 2>/dev/null)" || from="$(git rev-parse --verify --quiet 'HEAD^2' >/dev/null && git rev-parse 'HEAD^1')" || return 1
  git diff --no-ext-diff --unified=0 "$from" HEAD -- \
    'frontend/app/*.js' 'frontend/app/*.jsx' 'frontend/app/*.tsx' 'frontend/app/*.css' \
    'frontend/components/*.js' 'frontend/components/*.jsx' 'frontend/components/*.tsx' \
    'frontend/components/*.css' 'frontend/tailwind.*' 2>/dev/null
}

# changes_look — reads a diff; true when a changed line carries a class, an
# inline style, a breakpoint or, in a stylesheet or the theme, anything.
changes_look() {
  awk '
    /^\+\+\+ |^--- / { if ($2 != "/dev/null") sheet = ($2 ~ /\.css$|tailwind\./); next }
    /^[-+]/ {
      line = substr($0, 2)
      if (line ~ /^[[:space:]]*(\/\/|\/?\*|\{\/\*)/ || line ~ /^[[:space:]]*$/) next
      if (sheet || line ~ /[cC]lassName|style=\{|(^|["`[:space:]])(sm|md|lg|xl|2xl):[a-z-]/) found = 1
    }
    END { exit !found }'
}

screens_line() {
  grep -iE '^[[:space:]]*([-*][[:space:]]+)?(\*\*)?screens:(\*\*)?[[:space:]]*[^[:space:]*]' | head -1
}

# answered — the line names all three, or carries Sapir's message, or a reason.
answered() {
  local l="${1,,}"
  [[ "$l" =~ screens:(\*\*)?[[:space:]]*n/a[[:space:]]*[^[:space:][:alnum:]]+[[:space:]]*[[:alpha:]] ]] && return 0
  [[ "$l" =~ cmsg_[a-z0-9]{10,} ]] && return 0
  [[ "$l" == *phone* && "$l" == *tablet* && ( "$l" == *computer* || "$l" == *desktop* ) ]]
}

# check — 0 clean, 1 fail, 2 nothing to read, 3 warned.
check() {
  local diff body line number msg
  if [ -z "${THREE_SCREENS_DIFF+x}" ] && [ -z "${GITHUB_BASE_REF:-}" ]; then
    echo "three-screens-guard: not a pull request, nothing to check."; return 2
  fi
  if ! diff="$(look_diff)"; then
    echo "::warning::WARNING three-screens-guard: no commit to compare with, nothing was checked."; return 2
  fi
  if ! changes_look <<<"$diff"; then
    echo "three-screens-guard: OK, no screen changes its look."; return 0
  fi
  if ! body="$(pr_body)"; then
    echo "::warning::WARNING three-screens-guard: no PR body to read, nothing was checked."; return 2
  fi
  line="$(screens_line <<<"$body")"
  if [ -n "$line" ] && answered "$line"; then
    echo "three-screens-guard: OK, the PR body says what happens on the three screens."; return 0
  fi
  msg="this PR changes how a screen looks, and its body does not say what happens on a phone, a tablet and a computer. Design and look at all three (390, 768, 1440), then write 'Screens: phone: <…>; tablet: <…>; computer: <…>'. Only one of them on Sapir's word: add her message id (cmsg_…). No visible change: 'Screens: n/a — <why>' (Sapir 28/12, workflow.md)."
  number="$(pr_number)"
  if [[ "$number" =~ ^[0-9]+$ ]] && [ "$number" -lt "$FIRST_PR_UNDER_RULE" ]; then
    echo "::warning::WARNING three-screens-guard: $msg (PR #$number is older than the rule.)"; return 3
  fi
  echo "::error::three-screens-guard: $msg"
  return 1
}

self_test() {
  local status=0 cases=0 rc
  local jsx=$'--- a/frontend/components/A.jsx\n+++ b/frontend/components/A.jsx\n'
  local css=$'--- a/frontend/app/globals.css\n+++ b/frontend/app/globals.css\n'
  local look="$jsx"$'-  <div className="mt-4">\n+  <div className="mt-6 md:mt-8">'
  run_case() {
    local name="$1" want="$2" number="$3" diff="$4" body="$5" rc
    cases=$((cases + 1))
    THREE_SCREENS_PR_NUMBER="$number" THREE_SCREENS_DIFF="$diff" THREE_SCREENS_PR_BODY="$body" check >/dev/null 2>&1; rc=$?
    if [ "$rc" = "$want" ]; then echo "  [ok] $name"; else echo "  [XX] $name: got $rc, expected $want"; status=1; fi
  }
  echo "three-screens-guard --self-test"
  run_case "a class changed, no line"           1 9000 "$look" $'Skills: polish\n'
  run_case "all three named"                    0 9000 "$look" $'Screens: phone: card; tablet: photo; computer: photo\n'
  run_case "bold bullet, desktop for computer"  0 9000 "$look" $'- **Screens:** same on phone, tablet and desktop\n'
  run_case "phone and computer, no tablet"      1 9000 "$look" $'Screens: phone: card; computer: photo\n'
  run_case "phone only, on her word"            0 9000 "$look" $'Screens: phone only, Sapir 28/12 cmsg_018XrfcopAzuu34p1Q\n'
  run_case "phone only, no message"             1 9000 "$look" $'Screens: phone only\n'
  run_case "n/a with a reason"                  0 9000 "$look" $'Screens: n/a — the class moved to a constant\n'
  run_case "n/a alone"                          1 9000 "$look" $'Screens: n/a\n'
  run_case "empty line, answer elsewhere"       1 9000 "$look" $'Screens:\nphone tablet computer\n'
  run_case "Screenshots: is another line"       1 9000 "$look" $'Screenshots: phone tablet computer\n'
  run_case "a class list in a constant"         1 9000 "$jsx"$'+const BAR = "flex md:hidden";' ''
  run_case "a stylesheet"                       1 9000 "$css"$'+  padding: 4px;' ''
  run_case "a stylesheet that is deleted"       1 9000 $'--- a/frontend/app/x.css\n+++ /dev/null\n-  padding: 4px;' ''
  run_case "logic only"                         0 9000 "$jsx"$'+  const n = items.length;' ''
  run_case "a comment about a class"            0 9000 "$jsx"$'+  // className moved' ''
  run_case "nothing changed"                    0 9000 '' ''
  run_case "PR number unknown"                  1 ''   "$look" ''
  run_case "first PR under the rule"            1 "$FIRST_PR_UNDER_RULE" "$look" ''
  run_case "last PR before it"                  3 "$((FIRST_PR_UNDER_RULE - 1))" "$look" ''
  cases=$((cases + 1))
  (unset THREE_SCREENS_DIFF THREE_SCREENS_PR_BODY GITHUB_BASE_REF; check >/dev/null 2>&1); rc=$?
  if [ "$rc" = 2 ]; then echo "  [ok] not a pull request"; else echo "  [XX] not a pull request: got $rc"; status=1; fi
  echo "  ran $cases cases"
  return "$status"
}

main() {
  local log
  if ! log="$(self_test 2>&1)"; then
    echo "$log"; echo "three-screens-guard: SELF-TEST FAILED, the guard itself is broken."; exit 1
  fi
  if [ "${1:-}" = "--self-test" ]; then echo "$log"; exit 0; fi
  if is_merge_queue_batch; then echo "three-screens-guard: skipped, each PR of a Mergify batch was read on its own"; exit 0; fi
  case "${GITHUB_HEAD_REF:-}" in
    dependabot/* | staging | main) echo "three-screens-guard: skipped, release, back-merge or dependabot PR"; exit 0 ;;
  esac
  check
  [ $? -ne 1 ]
}

main "$@"
