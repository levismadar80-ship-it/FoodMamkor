#!/usr/bin/env bash
#
# Module:   fix-proof-guard.sh
# Purpose:  A bug-fix PR (title starts with "fix" or "hotfix") that changes
#           product code says three things in its body: that its test fails
#           without the fix, what stops the same bug from coming back, and
#           where else the same bug was looked for (`Siblings:`, 24/12/2026).
#           Since 30/12/2026 also which type of bug it was (`Pattern:`), so
#           that docs/bug-history.tsv stays sorted without reading each PR.
#           Sapir 23/12/2026: «איך אני יודעת אם באמת תיקנת מהשורש או שמת פלסטר»,
#           then «תאמץ את מה שגוגל עושה» (Google's post-mortem practice: a
#           mitigation alone is not enough, name the preventive action).
# Touches:  nothing; reads the PR event and the changed-file list, writes stdout.
# Does NOT: run the tests (scripts/pr/fix-proof.py does, and prints the line) or
#           judge whether the named cause is the real one, or whether the
#           sibling search was wide enough (rule-5a reviewer), or ask for the
#           skill mehamakor-past-bugs: in its trial (docs/audits/
#           past-bugs-2026-12-27.md) it found no more than a good reviewer.
# Related:  scripts/pr/variant-hunt.py, .claude/rules/code-change.md rule 50, docs/INCIDENTS/TEMPLATE.md,
#           business-types-guard.sh (same reader).
# History:  23/12/2026 (creation). Warns until BLOCK_FROM, then blocks.
#           24/12/2026 `Siblings:`, warns until SIBLINGS_FROM, then blocks;
#           the same day a second form of it, for a fault no regex finds
#           (Sapir's card: design and wording too, from 30/12).
#           30/12/2026 a fault in 3 places or more asks "Prevents:" for a shared
#           part or a site-wide check, warns only: a leaf fixed in one test per
#           screen left 24 hand-made message boxes unseen (#8616, #8631).
#           30/12/2026 `Pattern:`, warns until PATTERN_FROM.
#           01/01/2027 `Missed by:` (Sapir: «מאשרת אז תתקן»), warns until
#           MISSED_FROM: a type of bug that has a check and came back says why
#           the check did not see it. In December 39 fixes were of one rule kept
#           in several places, whose check reads only the jobs listed in it.
#
# Overrides for local runs and the self-test:
#   FIX_PROOF_PR_TITLE, FIX_PROOF_PR_BODY, FIX_PROOF_CHANGED, FIX_PROOF_TODAY
# Accepted (case-insensitive, optional markdown bold or bullet):
#   Fix proof: PROVEN at 1a2b3c4d5 - 2 test(s) fail without the fix: ...
#   Fix proof: UNMEASURED ... ; by hand: e2e 46 red with the fix reverted
#   Prevents: the size list is now closed, an unknown size does not compile
#   Prevents: mitigation only, the real fix is MEH-1234
#   Siblings: `behavior: "smooth"` hit the old bug in a.js; found 18, fixed 16, left 2: #7540 fixes them
#   Siblings: looked at 40 of 52 screens (states after an action included), found 6, fixed 4, left 2: #7540, not seen: 12 admin screens
#   Siblings: looked at 9100 of 9100 strings, found 27, fixed 27, left 0, not seen: none
#   Siblings: one of a kind, the only place that reads this webhook
#   Pattern: state-gap        (a key from the third column of docs/bug-history.tsv)
#   Pattern: new, two carts in one tab
#   Missed by: one-owner-per-job.sh, the job was not in its list; added here
#   Missed by: the axe run opens the page signed out; #7540 adds the signed-in one
#   Missed by: a phone with larger text, no machine check can hold it: it is taste

set -uo pipefail

BLOCK_FROM="2026-12-30"
SIBLINGS_FROM="2026-12-30"
PATTERN_FROM="2026-12-31"
MISSED_FROM="2027-01-03"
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
    frontend/app/*|frontend/components/*|frontend/lib/*|frontend/hooks/*|frontend/messages/*|frontend/i18n/*|frontend/middleware.js|frontend/tailwind.*|frontend/theme-*|backend/app/*) return 0 ;;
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

# siblings_problem <value>: what is wrong with the `Siblings:` line, or nothing.
siblings_problem() {
  local counts found fixed left value="$1" seen total unseen
  if grep -qiE '^one of a kind.{10,}' < <(printf '%s' "$1"); then return 0; fi
  if grep -qiE '^NOT A CONTROL' < <(printf '%s' "$1"); then
    echo " 'Siblings: NOT A CONTROL': the search does not see the bug you fixed, so it cannot see the same bug elsewhere. Widen it."; return 0
  fi
  if ! grep -qiE 'found [0-9]+, fixed [0-9]+, left [0-9]+' < <(printf '%s' "$1"); then
    echo " No 'Siblings:' line: run python scripts/pr/variant-hunt.py '<the wrong code as a regex>' and paste what it prints. No regex finds it (design, wording)? 'looked at N of M screens (states after an action included), found X, fixed Y, left Z: <why or #PR>, not seen: <which, or none>'. Cannot repeat? 'one of a kind, <why>'."; return 0
  fi
  # The second form: a person or a script looked at screens or strings.
  if grep -qiE '^looked at ' < <(printf '%s' "$1"); then
    read -r seen total <<< "$(printf '%s' "$1" | grep -oiE '^looked at [0-9]+ of [0-9]+ (screens?|strings?)' | grep -oE '[0-9]+' | tr '\n' ' ')"
    if [ -z "$total" ] || [ $(( 10#$seen )) -eq 0 ] || [ $(( 10#$seen )) -gt $(( 10#$total )) ]; then
      echo " 'Siblings: looked at' needs 'N of M screens' (or strings), N at least 1 and no larger than M."; return 0
    fi
    unseen="$(printf '%s' "$1" | grep -oiE ', not seen:.*$' | sed -E 's/^, not seen:[[:space:]]*//I')"
    if [ -z "$unseen" ] || [[ "$unseen" == "<"* ]] || ! grep -q '[^[:punct:][:space:]]' < <(printf '%s' "$unseen"); then
      echo " 'Siblings:' does not say what was not seen: 'not seen: <which, or none>'."; return 0
    fi
    if [ $(( 10#$seen )) -lt $(( 10#$total )) ] && grep -qiE '^(none( left)?|nothing|n/a|0)[[:punct:][:space:]]*$' < <(printf '%s' "$unseen"); then
      echo " 'Siblings:' looked at $seen of $total and says 'not seen: $unseen'. Name the rest."; return 0
    fi
    # The reason for the places left must stand before «not seen».
    value="$(printf '%s' "$1" | sed -E 's/, not seen:.*$//I')"
  fi
  counts="$(printf '%s' "$value" | grep -oiE 'found [0-9]+, fixed [0-9]+, left [0-9]+' | tail -n 1 | grep -oE '[0-9]+' | tr '\n' ' ')"
  read -r found fixed left <<< "$counts"
  if [ $(( 10#$found )) -eq 0 ]; then
    echo " 'Siblings:' found 0, so it did not find even the fault this PR fixes."; return 0
  fi
  if [ $(( 10#$fixed + 10#$left )) -ne $(( 10#$found )) ]; then
    echo " 'Siblings:' found $found, but fixed $fixed and left $left do not add up to it."; return 0
  fi
  if [ "$left" -gt 0 ] && ! grep -qiE ', left [0-9]+: *([^<[:space:]].{9,}|.*(#[0-9]+|MEH-[0-9]+))' < <(printf '%s' "$value"); then
    echo " 'Siblings:' leaves $left place(s) and does not say why each is right as it is, or which card or PR fixes it."
  fi
}

# spread_problem <siblings> <prevents>: a fault found in SPREAD_FROM places or
# more, and "Prevents:" names nothing that covers the whole site. One screen's
# test holds that screen; the next copy of the fault is born beside it.
# Warns only. Reads words, so it can't tell whether the named check sees the fault.
SPREAD_FROM=3
spread_problem() {
  local found
  found="$(printf '%s' "$1" | grep -oiE 'found [0-9]+, fixed [0-9]+' | tail -n 1 | grep -oE '[0-9]+' | head -n 1)"
  [ -n "$found" ] && [ $(( 10#$found )) -ge "$SPREAD_FROM" ] || return 0
  grep -qiE 'lint|guard|ratchet|scripts/checks/|_screen-checks|retired-wording|shared|one source|closed list|components/ui/|`ui/|default|constraint|generated|mitigation|type check|typed|every ' < <(printf '%s' "$2") && return 0
  echo " the fault was in $found places, and 'Prevents:' names no shared part or site-wide check (a lint rule, a guard, a screen check, a row in retired-wording.tsv). A test of one screen does not stop the next copy."
}

# pattern_problem <Pattern: value>: what is missing, or nothing.
pattern_problem() {
  local key
  key="$(printf '%s' "$1" | grep -oiE '^[a-z0-9][a-z0-9-]*' | tr '[:upper:]' '[:lower:]')"
  if [ "$key" = new ]; then
    grep -qiE '^new, *[^<[:space:]].{4,}' < <(printf '%s' "$1") || echo " 'Pattern: new' needs a few words: 'Pattern: new, <what kind of bug>'."
  elif [ -z "$key" ] || ! awk -F'\t' -v key="$key" 'NR > 1 && $3 == key { found = 1 } END { exit !found }' "$here/../../docs/bug-history.tsv"; then
    echo " No 'Pattern:' line with a known type: use a key from the third column of docs/bug-history.tsv, or 'Pattern: new, <a few words>'."
  fi
}

# missed_problem <Pattern: value> <Missed by: value> <changed files>: what is missing,
# or nothing. Asked only when the type already has a check («Held by» in the skill).
# The answer holds when the PR changes a check or a test, names where it will be
# widened, or says no machine can. Reads words: it can't tell whether the reason is true.
missed_problem() {
  local key held
  key="$(printf '%s' "$1" | grep -oiE '^[a-z0-9][a-z0-9-]*' | tr '[:upper:]' '[:lower:]')"
  held="$(python3 "$here/../pr/bug-history.py" --held "$key")" || { echo " scripts/pr/bug-history.py --held failed, so the check of this type is unknown."; return; }
  [ -n "$held" ] || return 0
  if ! grep -qE '[^<[:space:]].{19,}' < <(printf '%s' "$2"); then
    echo " This type of bug already has a check ($held) and came back: add 'Missed by: <why it did not see this one, and what was widened>'."
  elif ! grep -qE '^(scripts/checks/|frontend/eslint-rules/|frontend/eslint\.config|frontend/__tests__/|frontend/e2e/|tests/)' <<< "$3" \
    && ! grep -qiE 'MEH-[0-9]+|#[0-9]+|no machine check' < <(printf '%s' "$2"); then
    echo " 'Missed by:' changes no check: widen it in this PR, name the card or PR that does, or say 'no machine check can hold it: <why>'."
  fi
}

# blocks_from <check rc>: the first day that finding fails a PR; empty = never.
blocks_from() { case "$1" in 1) echo "$BLOCK_FROM" ;; 3) echo "$SIBLINGS_FROM" ;; 4) echo "$PATTERN_FROM" ;; 5) echo "$MISSED_FROM" ;; esac; }
# blocks <check rc> <YYYY-MM-DD>: true when that finding fails the PR that day.
blocks() { ! [[ "$2" < "$(blocks_from "$1")" ]]; }

# check: 0 clean, 1 finding, 2 no PR context, 3 only `Siblings:` is missing,
# 4 only `Pattern:` is missing, 5 only `Missed by:`.
check() {
  local title body files f product="" proof prevents problems="" siblings spread pattern missed
  title="$(pr_title)" || { echo "fix-proof-guard: not a pull-request context, nothing to check."; return 2; }
  if ! grep -qiE '^(\[[^]]*\] *)*(hot)?fix([(:! ]|$)' < <(printf '%s' "$title"); then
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
  elif grep -qiE '^NOT PROVEN' < <(printf '%s' "$proof") && ! grep -qiE 'by hand: .{10,}' < <(printf '%s' "$proof"); then
    problems+=" 'Fix proof: NOT PROVEN': the test passes without the fix, so it does not hold it. Add one that fails, or 'by hand: <the e2e spec that went red>'."
  elif ! grep -qiE '^PROVEN|by hand: .{10,}|^n/a.{10,}' < <(printf '%s' "$proof"); then
    problems+=" 'Fix proof:' is not PROVEN and does not say how it was checked: add 'by hand: <what went red with the fix reverted>' or 'n/a, <reason>'."
  fi
  if grep -qiE '^(none|n/?a|nothing|-+|אין)?[.]?$' <<<"$prevents"; then
    problems+=" No 'Prevents:' line: name the test, guard or default that stops this kind of bug, or 'mitigation only, <MEH-N or PR>'."
  elif grep -qiE '^(mitigation|פלסטר)' < <(printf '%s' "$prevents") && ! grep -qE 'MEH-[0-9]+|#[0-9]+' < <(printf '%s' "$prevents"); then
    problems+=" 'Prevents: mitigation only' names no card or PR for the real fix."
  fi
  siblings="$(siblings_problem "$(printf '%s\n' "$body" | line_value 'siblings')")"
  spread="$(spread_problem "$(printf '%s\n' "$body" | line_value 'siblings')" "$prevents")"
  [ -n "$spread" ] && echo "::warning::fix-proof-guard: WARNING:$spread (.claude/rules/code-change.md rule 50)"
  pattern="$(pattern_problem "$(printf '%s\n' "$body" | line_value 'pattern')")"
  [ -n "$pattern" ] || missed="$(missed_problem "$(printf '%s\n' "$body" | line_value 'pattern')" "$(printf '%s\n' "$body" | line_value 'missed by')" "$files")"
  [ -z "$problems$siblings$pattern${missed:-}" ] && { echo "fix-proof-guard: OK, the fix is proven, says what prevents a repeat, where else it looked and which type of bug it was."; return 0; }
  echo "$problems$siblings$pattern${missed:-} (.claude/rules/code-change.md rule 50)"
  [ -n "$problems" ] && return 1
  [ -n "$siblings" ] && return 3
  [ -n "$pattern" ] && return 4
  return 5
}

self_test() {
  local status=0 cases=0 good=$'Fix proof: PROVEN at 1a2b3c4d5 - 1 test(s) fail without the fix: x\nPrevents: tests/test_x.py\nSiblings: one of a kind, the only reader of it\n'
  run_case() { # name, expected rc, title, changed, body
    local rc
    cases=$(( cases + 1 ))
    FIX_PROOF_PR_TITLE="$3" FIX_PROOF_CHANGED="$4" FIX_PROOF_PR_BODY="$5$type_line" check >/dev/null 2>&1; rc=$?
    if [ "$rc" -eq "$2" ]; then echo "  [ok] $1 -> $rc"; else echo "  [XX] $1 -> $rc, expected $2"; status=1; fi
  }
  local code="backend/app/services/listing_cache.py"
  # Every case below carries the type, but for the cases that test it.
  local type_line=$'\nPattern: state-gap\n'
  echo "fix-proof-guard --self-test"
  run_case "both lines"                      0 "fix(api): x" "$code" "$good"
  run_case "bold bullets"                    0 "fix: x" "$code" $'- **Fix proof:** PROVEN at 1\n- **Prevents:** a closed list\nSiblings: one of a kind, the only reader of it\n'
  run_case "no lines"                        1 "fix: x" "$code" $'Skills: none\n'
  run_case "no Prevents"                     1 "fix: x" "$code" $'Fix proof: PROVEN at 1\n'
  run_case "no Fix proof"                    1 "fix: x" "$code" $'Prevents: a test\n'
  run_case "NOT PROVEN"                      1 "fix: x" "$code" $'Fix proof: NOT PROVEN at 1 - passes\nPrevents: a test\n'
  run_case "UNMEASURED alone"                1 "fix: x" "$code" $'Fix proof: UNMEASURED at 1 - no unit test\nPrevents: a test\n'
  run_case "UNMEASURED, checked by hand"     0 "fix: x" "$code" $'Fix proof: UNMEASURED; by hand: e2e 46 red with the fix reverted\nPrevents: a test\nSiblings: one of a kind, the only reader of it\n'
  run_case "mitigation without a card"       1 "fix: x" "$code" $'Fix proof: PROVEN at 1\nPrevents: mitigation only\n'
  run_case "mitigation with a card"          0 "fix: x" "$code" $'Fix proof: PROVEN at 1\nPrevents: mitigation only, MEH-1234\nSiblings: one of a kind, the only reader of it\n'
  run_case "empty values"                    1 "fix: x" "$code" $'Fix proof:\nPrevents:\n'
  run_case "words inside a sentence"         1 "fix: x" "$code" $'This fix proof: PROVEN and prevents: all\n'
  run_case "bold name, bold value"           0 "fix: x" "$code" $'**Fix proof**: **PROVEN** at 1\n**Prevents**: `a closed list`\nSiblings: one of a kind, the only reader of it\n'
  run_case "NOT PROVEN, e2e by hand"         0 "fix: x" "$code" $'Fix proof: NOT PROVEN at 1; by hand: e2e 46 red with the fix reverted\nPrevents: spec 46\nSiblings: one of a kind, the only reader of it\n'
  run_case "a test named after mitigation"   0 "fix: x" "$code" $'Fix proof: PROVEN at 1\nPrevents: tests/test_mitigation.py covers it\nSiblings: one of a kind, the only reader of it\n'
  run_case "Prevents: none"                  1 "fix: x" "$code" $'Fix proof: PROVEN at 1\nPrevents: none\n'
  run_case "lines inside a comment"          1 "fix: x" "$code" $'<!--\nFix proof: PROVEN at 1\nPrevents: a test\n-->\n'
  run_case "a [preview] prefix"              1 "[preview] fix: x" "$code" ''
  run_case "messages only"                   1 "fix: x" "frontend/messages/he.json" ''
  run_case "hotfix"                          1 "hotfix: x" "frontend/lib/a.js" ''
  local two=$'Fix proof: PROVEN at 1\nPrevents: a test\n'
  run_case "no Siblings"                     3 "fix: x" "$code" "$two"
  run_case "Siblings empty"                  3 "fix: x" "$code" "$two"$'Siblings:\n'
  run_case "Siblings: none"                  3 "fix: x" "$code" "$two"$'Siblings: none\n'
  run_case "Siblings NOT A CONTROL"          3 "fix: x" "$code" "$two"$'Siblings: NOT A CONTROL - the search hits nothing\n'
  run_case "left 2, no reason"               3 "fix: x" "$code" "$two"$'Siblings: `a` hit the old bug in a.js; found 3, fixed 1, left 2\n'
  run_case "left 2, the script's own words"  3 "fix: x" "$code" "$two"$'Siblings: `a` hit the old bug in a.js; found 3, fixed 1, left 2: <why each one left is right, or its card>\n'
  run_case "left 2, with a reason"           0 "fix: x" "$code" "$two"$'Siblings: `a` hit the old bug in a.js; found 3, fixed 1, left 2: #7540 changes both\n'
  run_case "left 0"                          0 "fix: x" "$code" "$two"$'Siblings: `a: b` hit the old bug in a.js; found 3, fixed 3, left 0\n'
  run_case "one of a kind, with a reason"    0 "fix: x" "$code" "$two"$'Siblings: one of a kind, the only webhook reader\n'
  run_case "one of a kind, no reason"        3 "fix: x" "$code" "$two"$'Siblings: one of a kind\n'
  run_case "numbers that do not add up"      3 "fix: x" "$code" "$two"$'Siblings: `a` hit the old bug in a.js; found 9, fixed 1, left 0\n'
  run_case "a count inside the search text"  0 "fix: x" "$code" "$two"$'Siblings: `found 7, fixed 1, left 1` hit the old bug in a.js; found 1, fixed 1, left 0\n'
  spread_case() { # name, expected (warn|quiet), siblings, prevents
    local got=quiet
    cases=$(( cases + 1 ))
    [ -n "$(spread_problem "$3" "$4")" ] && got=warn
    if [ "$got" = "$2" ]; then echo "  [ok] $1 -> $got"; else echo "  [XX] $1 -> $got, expected $2"; status=1; fi
  }
  spread_case "3 places, one screen's test"   warn  "looked at 15 of 15 screens, found 3, fixed 3, left 0, not seen: none" "one test in Register.test.jsx"
  spread_case "2 places, one screen's test"   quiet "looked at 15 of 15 screens, found 2, fixed 2, left 0, not seen: none" "one test in Register.test.jsx"
  spread_case "3 places, a lint rule"         quiet "found 3, fixed 3, left 0" "lint rule no-html-notice-box"
  spread_case "3 places, a shared part"       quiet "found 3, fixed 3, left 0" 'the three now use `ui/Notice`'
  spread_case "3 places, a test of them all"  quiet "found 3, fixed 3, left 0" "a test checks every kind of message"
  spread_case "one of a kind"                 quiet "one of a kind, the only reader of it" "a test"
  cases=$(( cases + 1 ))
  if FIX_PROOF_PR_TITLE="fix: x" FIX_PROOF_CHANGED="$code" FIX_PROOF_PR_BODY="$two"$'Siblings: `a` hit the old bug in a.js; found 3, fixed 3, left 0\n'"$type_line" check 2>/dev/null | grep '::warning::.*in 3 places' >/dev/null; then echo "  [ok] check prints the warning"; else echo "  [XX] check does not print the warning"; status=1; fi
  day_case() { # name, expected (warn|block), check rc, day
    local got=warn
    cases=$(( cases + 1 ))
    blocks "$3" "$4" && got=block
    if [ "$got" = "$2" ]; then echo "  [ok] $1 -> $got"; else echo "  [XX] $1 -> $got, expected $2"; status=1; fi
  }
  day_case "no proof, the day before"        warn  1 2026-12-29
  day_case "no proof, the day itself"        block 1 "$BLOCK_FROM"
  # A fault no regex finds (design, wording): the screens or strings looked at.
  local eye="looked at 40 of 52 screens (states after an action included), found 6"
  run_case "screens, left 2 with a reason"   0 "fix: x" "$code" "$two"$'Siblings: '"$eye"$', fixed 4, left 2: #7540 changes both, not seen: 12 admin screens\n'
  run_case "screens, left 0"                 0 "fix: x" "$code" "$two"$'Siblings: '"$eye"$', fixed 6, left 0, not seen: 12 admin screens\n'
  run_case "all strings, not seen: none"     0 "fix: x" "frontend/messages/he.json" "$two"$'Siblings: looked at 9100 of 9100 strings, found 27, fixed 27, left 0, not seen: none\n'
  run_case "screens, no not seen"            3 "fix: x" "$code" "$two"$'Siblings: '"$eye"$', fixed 6, left 0\n'
  run_case "screens, empty not seen"         3 "fix: x" "$code" "$two"$'Siblings: '"$eye"$', fixed 6, left 0, not seen:\n'
  run_case "screens, the template's words"   3 "fix: x" "$code" "$two"$'Siblings: '"$eye"$', fixed 6, left 0, not seen: <which, or none>\n'
  run_case "12 not looked at, says none"     3 "fix: x" "$code" "$two"$'Siblings: '"$eye"$', fixed 6, left 0, not seen: none\n'
  run_case "12 not looked at, none left"     3 "fix: x" "$code" "$two"$'Siblings: '"$eye"$', fixed 6, left 0, not seen: none left\n'
  run_case "12 not looked at, says nothing"  3 "fix: x" "$code" "$two"$'Siblings: '"$eye"$', fixed 6, left 0, not seen: nothing\n'
  run_case "looked at 0 screens"             3 "fix: x" "$code" "$two"$'Siblings: looked at 0 of 52 screens, found 1, fixed 1, left 0, not seen: all of them\n'
  run_case "names the rest with «none of»"   0 "fix: x" "$code" "$two"$'Siblings: '"$eye"$', fixed 6, left 0, not seen: none of the 12 admin screens\n'
  run_case "one screen, singular"            0 "fix: x" "$code" "$two"$'Siblings: looked at 1 of 1 screen, found 1, fixed 1, left 0, not seen: none\n'
  run_case "not seen: a dash"                3 "fix: x" "$code" "$two"$'Siblings: '"$eye"$', fixed 6, left 0, not seen: --\n'
  run_case "more looked at than there are"   3 "fix: x" "$code" "$two"$'Siblings: looked at 60 of 52 screens, found 6, fixed 6, left 0, not seen: none\n'
  run_case "screens, do not add up"          3 "fix: x" "$code" "$two"$'Siblings: '"$eye"$', fixed 1, left 0, not seen: 12 admin screens\n'
  run_case "left 2, only not seen after it"  3 "fix: x" "$code" "$two"$'Siblings: '"$eye"$', fixed 4, left 2, not seen: 12 admin screens\n'
  run_case "left 2, empty reason"            3 "fix: x" "$code" "$two"$'Siblings: '"$eye"$', fixed 4, left 2: , not seen: 12 admin screens, #7540\n'
  run_case "found 0: not even this one"      3 "fix: x" "$code" "$two"$'Siblings: looked at 52 of 52 screens, found 0, fixed 0, left 0, not seen: none\n'
  run_case "a design fix in Tailwind only"   3 "fix(design): x" "frontend/tailwind.config.js" "$two"
  day_case "no Siblings, the day before"     warn  3 2026-12-29
  day_case "no Siblings, the day itself"     block 3 "$SIBLINGS_FROM"
  type_line=""
  run_case "no Pattern"                      4 "fix: x" "$code" "$good"
  run_case "a type nobody listed"            4 "fix: x" "$code" "$good"$'Pattern: oops\n'
  run_case "Pattern: ?"                      4 "fix: x" "$code" "$good"$'Pattern: ?\n'
  run_case "Pattern: new, no words"          4 "fix: x" "$code" "$good"$'Pattern: new\n'
  run_case "Pattern: new, with words"        0 "fix: x" "$code" "$good"$'Pattern: new, two carts in one tab\n'
  run_case "a key in backticks, then words"  0 "fix: x" "$code" "$good"$'- **Pattern:** `state-gap` (a paused shop)\n'
  day_case "no type, the day before"         warn  4 2026-12-30
  day_case "no type, the day itself"         block 4 "$PATTERN_FROM"
  local held=$'Pattern: same-rule-twice\n'
  run_case "a type with a check, no answer"   5 "fix: x" "$code" "$good$held"
  run_case "a type with a check, two words"   5 "fix: x" "$code" "$good$held"$'Missed by: not listed\n'
  run_case "an answer, no check changed"      5 "fix: x" "$code" "$good$held"$'Missed by: one-owner-per-job.sh, the job was not in its list\n'
  run_case "an answer, and its card"          0 "fix: x" "$code" "$good$held"$'Missed by: one-owner-per-job.sh reads frontend only, MEH-4821\n'
  run_case "an answer, the check widened"     0 "fix: x" "$code"$'\nscripts/checks/one-owner-per-job.json' "$good$held"$'Missed by: one-owner-per-job.sh, the job was not in its list\n'
  run_case "no machine can"                   0 "fix: x" "$code" "$good$held"$'Missed by: no machine check can hold it: two laws that differ\n'
  run_case "a type with no check"             0 "fix: x" "$code" "$good"$'Pattern: money\n'
  day_case "no Missed by, the day before"     warn  5 2027-01-02
  day_case "no Missed by, the day itself"     block 5 "$MISSED_FROM"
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
  local log out rc from
  log="$(self_test)" || { echo "$log"; echo "fix-proof-guard: SELF-TEST FAILED, the guard itself is broken."; exit 1; }
  if [ "${1:-}" = "--self-test" ]; then echo "$log"; exit 0; fi
  out="$(check)"; rc=$?
  from="$(blocks_from "$rc")"
  [ -n "$from" ] || { echo "$out"; exit 0; }
  if ! blocks "$rc" "${FIX_PROOF_TODAY:-$(date -u +%F)}"; then
    echo "::warning::fix-proof-guard: WARNING (blocks from $from):$out"; exit 0
  fi
  echo "::error::fix-proof-guard:$out"; exit 1
}
main "$@"
