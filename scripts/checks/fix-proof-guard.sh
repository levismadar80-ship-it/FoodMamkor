#!/usr/bin/env bash
#
# Module:   fix-proof-guard.sh
# Purpose:  A bug-fix PR (title starts with "fix" or "hotfix") that changes
#           product code says three things in its body: that its test fails
#           without the fix, what stops the same bug from coming back, and
#           which other places have the same fault.
#           Sapir 23/12/2026: «איך אני יודעת אם באמת תיקנת מהשורש או שמת פלסטר»,
#           then «תאמץ את מה שגוגל עושה» (Google's post-mortem practice: a
#           mitigation alone is not enough, name the preventive action).
#           The third, since 24/12: Sapir (relayed that day): «הרבה פעמים אתה מתקן את מה שצריך אבל לא
#           באמת מכסה הכל». The three numbers must add up, and a place left
#           unfixed names its card, PR or row in docs/checks/rows/.
# Touches:  nothing; reads the PR event and the changed-file list, writes stdout.
# Does NOT: run the tests (scripts/pr/fix-proof.py does, and prints the line) or
#           judge whether the named cause is the real one (rule-5a reviewer).
# Related:  .claude/rules/code-change.md rule 50, docs/INCIDENTS/TEMPLATE.md,
#           business-types-guard.sh (same reader).
# History:  23/12/2026 (creation). Warns until BLOCK_FROM, then blocks.
#           24/12/2026: «Similar places:», which blocks from SIMILAR_BLOCK_FROM.
#
# Overrides for local runs and the self-test:
#   FIX_PROOF_PR_TITLE, FIX_PROOF_PR_BODY, FIX_PROOF_CHANGED, FIX_PROOF_TODAY
# Accepted (case-insensitive, optional markdown bold or bullet):
#   Fix proof: PROVEN at 1a2b3c4d5 - 2 test(s) fail without the fix: ...
#   Fix proof: UNMEASURED ... ; by hand: e2e 46 red with the fix reverted
#   Prevents: the size list is now closed, an unknown size does not compile
#   Prevents: mitigation only, the real fix is MEH-1234
#   Similar places: searched "backdrop-blur" in frontend/; found 5, fixed 3, left 2 (MEH-1234)
#   Similar places: searched every caller of post_change(); found 0

set -uo pipefail

BLOCK_FROM="2026-12-30"
SIMILAR_BLOCK_FROM="2027-01-07"
here="$(dirname "${BASH_SOURCE[0]}")"
source "$here/lib/exact-pr-diff.sh"
. "$here/lib/merge-queue-batch.sh"
# A Mergify batch PR: every member PR passed this guard at queue time (MEH-4440).
if is_merge_queue_batch; then
  echo "fix-proof-guard: skipped, Mergify batch PR; each queued PR passed it on its own (MEH-4440)"
  exit 0
fi

event_field() {
  local ev="${GITHUB_EVENT_PATH:-}"
  [ -n "$ev" ] && [ -r "$ev" ] || return 1
  python3 -c '
import json, sys
with open(sys.argv[1], encoding="utf-8") as fh:
    pr = json.load(fh).get("pull_request")
if pr is None:
    sys.exit(3)
print(pr.get(sys.argv[2]) or "")
' "$ev" "$1" 2>/dev/null
}
pr_title() { if [ -n "${FIX_PROOF_PR_TITLE+x}" ]; then printf '%s\n' "$FIX_PROOF_PR_TITLE"; else event_field title; fi; }
pr_body() { if [ -n "${FIX_PROOF_PR_BODY+x}" ]; then printf '%s\n' "$FIX_PROOF_PR_BODY"; else event_field body; fi; }

changed_files() {
  if [ -n "${FIX_PROOF_CHANGED+x}" ]; then printf '%s\n' "$FIX_PROOF_CHANGED"; return 0; fi
  [ -n "${GITHUB_BASE_REF:-}" ] || return 1
  exact_pr_diff --name-only && return 0
  git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
  git merge-base "origin/$GITHUB_BASE_REF" HEAD >/dev/null 2>&1 || git fetch --no-tags --quiet --deepen=100 2>/dev/null || true
  git diff --name-only "origin/$GITHUB_BASE_REF...HEAD" 2>/dev/null
}

is_product() {
  case "$1" in *.test.*|*.spec.*|frontend/lib/generated/*) return 1 ;; esac
  case "$1" in
    frontend/app/*|frontend/components/*|frontend/lib/*|frontend/hooks/*|frontend/messages/*|frontend/middleware.js|backend/app/*) return 0 ;;
  esac
  return 1
}

# line_value <name>: the text after "<name>:" on its own line, first match,
# without the bold or code marks around it.
line_value() {
  grep -iE "^[[:space:]]*([-*][[:space:]]+)?[*\`]*$1[*\`]*:" | head -n 1 \
    | sed -E 's/^[^:]*:[[:space:]*`]*//; s/[[:space:]*`]+$//'
}
no_comments() { python3 -c 'import re, sys; sys.stdout.write(re.sub(r"<!--.*?-->", "", sys.stdin.read(), flags=re.S))'; }

# similar_value: the "Similar places:" line with the lines it wraps onto, up to
# an empty line, a list item or the next "Name:" line; bold marks dropped.
similar_value() {
  awk 'tolower($0) ~ /^[[:space:]]*([-*][[:space:]]+)?[*`]*similar places[*`]*:/ && !on { on = 1; sub(/^[^:]*:/, ""); out = $0; next }
       on && (/^[[:space:]]*$/ || /^[[:space:]]*[-*#>][[:space:]]/ || /^[*`]*[A-Z][A-Za-z ]*[*`]*:/) { exit }
       on { out = out " " $0 }
       END { print out }' | tr -d '*`' | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//'
}

# similar_problem <value of the line>: what is wrong with it, or nothing. The
# counts are read from the last "found N" on, so a number or a card inside the
# text that was searched for is not taken for one of them.
similar_problem() {
  local v="$1" search tail found fixed left
  num() { printf '%s' "$tail" | grep -oiE "\b$1:? *[0-9]+" | head -n 1 | grep -oE '[0-9]+$'; }
  if [ -z "$v" ]; then
    echo " No 'Similar places:' line: search for the same fault elsewhere and write 'searched <what, where>; found N, fixed N, left N (<MEH-N, PR or docs/checks row>)'."; return
  fi
  tail="$(printf '%s' "$v" | sed -nE 's/.*\b([Ff]ound:? *[0-9]+.*)$/\1/p')"
  if [ -z "$tail" ]; then echo " 'Similar places:' has no 'found N' (0 is an answer)."; return; fi
  search="$(printf '%s' "${v%"$tail"}" | sed -nE 's/^.*[Ss]earched[[:space:]:]*(.*[^[:space:];,.])[[:space:];,.]*$/\1/p')"
  if [ "${#search}" -lt 6 ] || [[ "$search" == *"<what"* ]]; then
    echo " 'Similar places:' does not say what was searched ('searched <what, where>; …')."; return
  fi
  found="$(num found)"; fixed="$(num fixed)"; left="$(num left)"
  if [ "$(( 10#$found ))" -eq 0 ] && [ -z "$fixed$left" ]; then return; fi
  if [ -z "$fixed" ] || [ $(( 10#$fixed + 10#${left:-0} )) -ne $(( 10#$found )) ]; then
    echo " 'Similar places:' found $found, so 'fixed N, left N' must add up to it."; return
  fi
  if [ "$(( 10#${left:-0} ))" -gt 0 ] && ! printf '%s' "$tail" | grep -qE 'MEH-[0-9]+|#[0-9]+|docs/checks/[A-Za-z]'; then
    echo " 'Similar places:' leaves $left with no card, PR or docs/checks row."
  fi
}

# blocks <check rc> <YYYY-MM-DD>: true when that finding fails the PR on that day.
blocks_from() { if [ "$1" -eq 3 ]; then echo "$SIMILAR_BLOCK_FROM"; else echo "$BLOCK_FROM"; fi; }
blocks() { ! [[ "$2" < "$(blocks_from "$1")" ]]; }

# check: 0 clean, 1 finding, 2 no PR context, 3 only the similar-places line.
check() {
  local title body files f product="" proof prevents similar problems=""
  title="$(pr_title)" || { echo "fix-proof-guard: not a pull-request context, nothing to check."; return 2; }
  if ! printf '%s' "$title" | grep -qiE '^(\[[^]]*\] *)*(hot)?fix([(:! ]|$)'; then
    echo "fix-proof-guard: OK, the title does not say this is a bug fix."; return 0
  fi
  files="$(changed_files)" || { echo "::warning::fix-proof-guard: could not read the changed files, nothing checked."; return 2; }
  while IFS= read -r f; do [ -n "$f" ] && is_product "$f" && product=1; done <<< "$files"
  [ -n "$product" ] || { echo "fix-proof-guard: OK, no product code changed."; return 0; }
  body="$(pr_body | no_comments)"
  proof="$(printf '%s\n' "$body" | line_value 'fix proof')"
  prevents="$(printf '%s\n' "$body" | line_value 'prevents')"
  if [ -z "$proof" ]; then
    problems+=" No 'Fix proof:' line: run python scripts/pr/fix-proof.py and paste what it prints."
  elif printf '%s' "$proof" | grep -qiE '^NOT PROVEN' && ! printf '%s' "$proof" | grep -qiE 'by hand: .{10,}'; then
    problems+=" 'Fix proof: NOT PROVEN': the test passes without the fix, so it does not hold it. Add one that fails, or 'by hand: <the e2e spec that went red>'."
  elif ! printf '%s' "$proof" | grep -qiE '^PROVEN|by hand: .{10,}|^n/a.{10,}'; then
    problems+=" 'Fix proof:' is not PROVEN and does not say how it was checked: add 'by hand: <what went red with the fix reverted>' or 'n/a, <reason>'."
  fi
  if printf '%s\n' "$prevents" | grep -qiE '^(none|n/?a|nothing|-+|אין)?[.]?$'; then
    problems+=" No 'Prevents:' line: name the test, guard or default that stops this kind of bug, or 'mitigation only, <MEH-N or PR>'."
  elif printf '%s' "$prevents" | grep -qiE '^(mitigation|פלסטר)' && ! printf '%s' "$prevents" | grep -qE 'MEH-[0-9]+|#[0-9]+'; then
    problems+=" 'Prevents: mitigation only' names no card or PR for the real fix."
  fi
  similar="$(similar_problem "$(printf '%s\n' "$body" | similar_value)")"
  [ -z "$problems$similar" ] && { echo "fix-proof-guard: OK, the fix is proven, says what prevents a repeat and where else it looked."; return 0; }
  echo "$problems$similar (.claude/rules/code-change.md rule 50)"
  [ -z "$problems" ] && return 3
  return 1
}

self_test() {
  local status=0 cases=0 two=$'Fix proof: PROVEN at 1a2b3c4d5 - 1 test(s) fail without the fix: x\nPrevents: tests/test_x.py\n'
  local same=$'Similar places: searched every caller of post_change(); found 0\n' good
  good="$two$same"
  run_case() { # name, expected rc, title, changed, body
    local rc
    cases=$(( cases + 1 ))
    FIX_PROOF_PR_TITLE="$3" FIX_PROOF_CHANGED="$4" FIX_PROOF_PR_BODY="$5" check >/dev/null 2>&1; rc=$?
    if [ "$rc" -eq "$2" ]; then echo "  [ok] $1 -> $rc"; else echo "  [XX] $1 -> $rc, expected $2"; status=1; fi
  }
  local code="backend/app/services/listing_cache.py"
  echo "fix-proof-guard --self-test"
  run_case "both lines"                      0 "fix(api): x" "$code" "$good"
  run_case "bold bullets"                    0 "fix: x" "$code" $'- **Fix proof:** PROVEN at 1\n- **Prevents:** a closed list\n'"$same"
  run_case "no lines"                        1 "fix: x" "$code" $'Skills: none\n'
  run_case "no Prevents"                     1 "fix: x" "$code" $'Fix proof: PROVEN at 1\n'
  run_case "no Fix proof"                    1 "fix: x" "$code" $'Prevents: a test\n'
  run_case "NOT PROVEN"                      1 "fix: x" "$code" $'Fix proof: NOT PROVEN at 1 - passes\nPrevents: a test\n'
  run_case "UNMEASURED alone"                1 "fix: x" "$code" $'Fix proof: UNMEASURED at 1 - no unit test\nPrevents: a test\n'
  run_case "UNMEASURED, checked by hand"     0 "fix: x" "$code" $'Fix proof: UNMEASURED; by hand: e2e 46 red with the fix reverted\nPrevents: a test\n'"$same"
  run_case "mitigation without a card"       1 "fix: x" "$code" $'Fix proof: PROVEN at 1\nPrevents: mitigation only\n'
  run_case "mitigation with a card"          0 "fix: x" "$code" $'Fix proof: PROVEN at 1\nPrevents: mitigation only, MEH-1234\n'"$same"
  run_case "empty values"                    1 "fix: x" "$code" $'Fix proof:\nPrevents:\n'
  run_case "words inside a sentence"         1 "fix: x" "$code" $'This fix proof: PROVEN and prevents: all\n'
  run_case "bold name, bold value"           0 "fix: x" "$code" $'**Fix proof**: **PROVEN** at 1\n**Prevents**: `a closed list`\n'"$same"
  run_case "NOT PROVEN, e2e by hand"         0 "fix: x" "$code" $'Fix proof: NOT PROVEN at 1; by hand: e2e 46 red with the fix reverted\nPrevents: spec 46\n'"$same"
  run_case "a test named after mitigation"   0 "fix: x" "$code" $'Fix proof: PROVEN at 1\nPrevents: tests/test_mitigation.py covers it\n'"$same"
  run_case "Prevents: none"                  1 "fix: x" "$code" $'Fix proof: PROVEN at 1\nPrevents: none\n'
  run_case "lines inside a comment"          1 "fix: x" "$code" $'<!--\nFix proof: PROVEN at 1\nPrevents: a test\n-->\n'
  run_case "no Similar places"               3 "fix: x" "$code" "$two"
  run_case "similar: a word, no search"      3 "fix: x" "$code" "$two"$'Similar places: none\n'
  run_case "similar: no count"               3 "fix: x" "$code" "$two"$'Similar places: searched all of frontend/\n'
  run_case "similar: does not add up"        3 "fix: x" "$code" "$two"$'Similar places: searched all of frontend/; found 5, fixed 3, left 1 (MEH-1)\n'
  run_case "similar: found with no rest"     3 "fix: x" "$code" "$two"$'Similar places: searched all of frontend/; found 5\n'
  run_case "similar: left with no card"      3 "fix: x" "$code" "$two"$'Similar places: searched all of frontend/; found 5, fixed 3, left 2\n'
  run_case "similar: left with a card"       0 "fix: x" "$code" "$two"$'Similar places: searched all of frontend/; found 5, fixed 3, left 2 (MEH-1)\n'
  run_case "similar: nothing left"            0 "fix: x" "$code" "$two"$'**Similar places:** searched all of frontend/; found 08, fixed 8, left 0\n'
  sim() { run_case "similar: $1" "$2" "fix: x" "$code" "$two""Similar places: $3"$'\n'; }
  sim "a count inside the search text"       3 'searched for the "found 0" toast; found 5, fixed 1, left 0'
  sim "404 inside the search text"           0 "searched for 'not found 404'; found 2, fixed 2, left 0"
  sim "found 0 with places left"             3 'searched all of frontend/; found 0, fixed 2, left 3'
  sim "a PR in the search is not a card"     3 'searched PR #6000 files; found 2, fixed 1, left 1'
  sim "a bare docs/checks/"                  3 'searched all of frontend/; found 2, fixed 1, left 1 (docs/checks/)'
  sim "a docs/checks row"                    0 'searched all of frontend/; found 2, fixed 1, left 1 (docs/checks/rows/site.tsv)'
  sim "nothing named"                        3 'searched found 0'
  sim "the placeholder"                      3 'searched <what, where>; found 0'
  sim "colon and bold numbers"               0 'searched all of frontend/; found: **3**, fixed 3'
  sim "wrapped onto the next line"           0 $'searched all of frontend/ and backend/app;\n  found 0'
  sim "the next field is not its text"       3 $'searched all of frontend/;\nReuse: found 0'
  day() { # name, rc, date, block|warn
    local got=warn
    cases=$(( cases + 1 )); blocks "$2" "$3" && got=block
    if [ "$got" = "$4" ]; then echo "  [ok] $1 -> $got"; else echo "  [XX] $1 -> $got, expected $4"; status=1; fi
  }
  day "older lines, the day before"          1 2026-12-29 warn
  day "older lines, the day"                 1 2026-12-30 block
  day "similar only, the day before"         3 2027-01-06 warn
  day "similar only, the day"                3 2027-01-07 block
  run_case "no lines beats similar only"     1 "fix: x" "$code" "$same"
  run_case "a [preview] prefix"              1 "[preview] fix: x" "$code" ''
  run_case "messages only"                   1 "fix: x" "frontend/messages/he.json" ''
  run_case "hotfix"                          1 "hotfix: x" "frontend/lib/a.js" ''
  run_case "a feature"                       0 "feat: x" "$code" ''
  run_case "a title that only starts alike"  0 "fixtures: x" "$code" ''
  run_case "a fix in tests and docs only"    0 "fix: x" $'tests/test_api.py\nfrontend/__tests__/a.test.js\ndocs/DATA.md' ''
  # Anchored to a real product file; a missing anchor fails loudly.
  cases=$(( cases + 1 ))
  if [ -r "$here/../../$code" ]; then echo "  [ok] anchor $code exists"; else echo "  [XX] anchor $code is gone, pick another"; status=1; fi
  cases=$(( cases + 1 ))
  ( unset FIX_PROOF_PR_TITLE GITHUB_EVENT_PATH; check >/dev/null 2>&1 )
  if [ $? -eq 2 ]; then echo "  [ok] no PR context -> 2"; else echo "  [XX] no PR context"; status=1; fi
  echo "  ran $cases cases"
  return "$status"
}

main() {
  local log out rc
  log="$(self_test)" || { echo "$log"; echo "fix-proof-guard: SELF-TEST FAILED, the guard itself is broken."; exit 1; }
  if [ "${1:-}" = "--self-test" ]; then echo "$log"; exit 0; fi
  out="$(check)"; rc=$?
  if [ "$rc" -ne 1 ] && [ "$rc" -ne 3 ]; then echo "$out"; exit 0; fi
  if ! blocks "$rc" "${FIX_PROOF_TODAY:-$(date -u +%F)}"; then
    echo "::warning::fix-proof-guard: WARNING (blocks from $(blocks_from "$rc")):$out"; exit 0
  fi
  echo "::error::fix-proof-guard:$out"; exit 1
}
main "$@"
