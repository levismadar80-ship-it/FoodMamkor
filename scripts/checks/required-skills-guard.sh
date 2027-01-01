#!/usr/bin/env bash
#
# Module:   required-skills-guard.sh
# Purpose:  A pull request whose changed
#           files match a row of .claude/required-skills.json must name that
#           row's skill on its `Skills:` line, and not as «<skill> not run»
#           (workflow rule 43). A row with "blocks": true fails; the other
#           rows warn, by design (below).
# Touches:  nothing — reads the PR body, the diff's file list and the JSON,
#           writes only to stdout.
# Does NOT: prove the skill ran. .claude/hooks/pr_skills_gate.py does that at
#           PR creation, but only where hooks load: project threads in the
#           cloud load none (security.md «Runtime guardrails in threads»), so
#           there the gate never ran and the table row stayed advice. This is
#           the CI half that every PR meets.
# Related:  .claude/required-skills.json (the one list, shared with the hook),
#           scripts/checks/hebrew-copy-skills-guard.sh (same body and diff
#           readers), the evidence guard (screenshot-review «not run» on a UI
#           PR).
# History:  MEH-3816 follow-up, 21/12/2026: 158 of 210 merged PRs that changed
#           frontend/app or frontend/components since 07/12 named none of
#           critique, polish or screenshot-review; Sapir: «יכול להיות שלא
#           הרצת בעוד מקומות».
#
# Overrides for local runs and the self-test:
#   REQ_SKILLS_PR_BODY  — the PR body
#   REQ_SKILLS_FILES    — changed files, one per line
#   REQ_SKILLS_TODAY    — Israel date YYYY-MM-DD

set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
TABLE="${REQ_SKILLS_TABLE:-$REPO/.claude/required-skills.json}"
# The rows without "blocks" only warn, on purpose (21/12, research for Sapir): a line the author writes
# is the weakest assurance there is (OpenSSF best-practices discussion 217;
# Chromatic and GOV.UK run the check itself in CI). The design skills' visual
# checks run for real in the CI Visual review (scripts/ci/visual-review.py,
# checklist items 9-12); this warning only reminds the author to run them
# before the PR. Personal data and money block since 01/01/2027 (Sapir): no
# check in CI does their skill's work, so the line is all there is.
# The self-test passes its own date to exercise the block path of every row.
BLOCK_FROM="9999-12-31"

. "$HERE/lib/merge-queue-batch.sh"
if [ "${1:-}" != "--self-test" ] && is_merge_queue_batch; then
  echo "required-skills-guard: skipped — Mergify batch PR; each queued PR passed it on its own (MEH-4440)"
  exit 0
fi

today_il() {
  if [ -n "${REQ_SKILLS_TODAY:-}" ]; then echo "$REQ_SKILLS_TODAY"; return; fi
  TZ=Asia/Jerusalem date +%F
}

pr_body() {
  if [ -n "${REQ_SKILLS_PR_BODY+x}" ]; then printf '%s\n' "$REQ_SKILLS_PR_BODY"; return 0; fi
  local ev="${GITHUB_EVENT_PATH:-}"
  [ -n "$ev" ] && [ -r "$ev" ] || return 1
  python3 -c '
import json, sys
ev = json.load(open(sys.argv[1], encoding="utf-8"))
pr = ev.get("pull_request")
if pr is None: sys.exit(1)
print(pr.get("body") or "")
' "$ev" 2>/dev/null
}

# changed_files — 0 (list printed, may be empty), 1 (no base: not a PR),
# 2 (git could not diff). 2 never reads as "nothing changed".
changed_files() {
  if [ -n "${REQ_SKILLS_FILES+x}" ]; then printf '%s\n' "$REQ_SKILLS_FILES"; return 0; fi
  [ -n "${GITHUB_BASE_REF:-}" ] || return 1
  git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
  git merge-base "origin/$GITHUB_BASE_REF" HEAD >/dev/null 2>&1 || git fetch --no-tags --quiet --deepen=100 2>/dev/null || true
  git diff --name-only --diff-filter=ACMR "origin/$GITHUB_BASE_REF...HEAD" 2>/dev/null || return 2
}

# needed — stdin: changed files. Prints «skill<TAB>1 if it blocks<TAB>why» for each row a file matches.
needed() {
  python3 -c '
import json, sys
table = json.load(open(sys.argv[1], encoding="utf-8"))
files = [f.strip() for f in sys.stdin if f.strip()]
seen = set()
for row in table.get("required", []):
    sk = row["skill"]
    for f in files:
        if any(f.startswith(p) for p in row.get("prefixes", [])) and (
            not row.get("suffixes") or any(f.endswith(s) for s in row["suffixes"])):
            if sk not in seen:
                seen.add(sk)
                print(sk + "\t" + ("1" if row.get("blocks") else "0") + "\t" + row.get("why", ""))
            break
' "$TABLE"
}

# skills_block — the Skills: line and list lines under it, lower-cased.
skills_block() {
  awk '
    /^[[:space:]]*([-*][[:space:]]+)?(\*\*)?[Ss][Kk][Ii][Ll][Ll][Ss]:/ {on=1; print; next}
    on && (/^[[:space:]]*$/ || /^#/) {on=0}
    on {print}' | tr '[:upper:]' '[:lower:]'
}

# named BLOCK SKILL — 0 named and not declared «not run», 1 missing, 2 «not run».
named() {
  local block="$1" s
  s="$(printf '%s' "$2" | tr '[:upper:]' '[:lower:]' | sed 's/[.[\*^$()+?{|]/\\&/g')"
  grep -qE "(^|[^a-z0-9:-])$s([^a-z0-9:-]|\$)" <<<"$block" || return 1
  grep -qE "(^|[^a-z0-9:-])$s([^a-z0-9:-][^,;]*)?(not run|not used|skipped|לא הורץ|לא רץ)" <<<"$block" && return 2
  return 0
}

check() {
  local body files rc need block missing="" must="" s b why r line
  if ! body="$(pr_body)"; then
    echo "required-skills-guard: skipped — not a pull request (no PR body to read)"; return 0
  fi
  case "${REQ_SKILLS_HEAD:-${GITHUB_HEAD_REF:-}}" in
    dependabot/*) echo "required-skills-guard: skipped — dependabot PR"; return 0 ;;
    staging) [ "${REQ_SKILLS_BASE:-${GITHUB_BASE_REF:-}}" = "main" ] \
               && { echo "required-skills-guard: skipped — release PR (staging → main)"; return 0; } ;;
  esac
  files="$(changed_files)"; rc=$?
  [ "$rc" -eq 1 ] && { echo "required-skills-guard: skipped — no base branch to diff against"; return 0; }
  if [ "$rc" -eq 2 ]; then
    echo "required-skills-guard: could not list the changed files against the base branch."; return 1
  fi
  need="$(printf '%s\n' "$files" | needed)" || { echo "required-skills-guard: cannot read $TABLE"; return 1; }
  if [ -z "$need" ]; then echo "required-skills-guard: OK — no changed file needs a listed skill"; return 0; fi
  block="$(printf '%s\n' "$body" | skills_block)"
  while IFS=$'\t' read -r s b why; do
    [ -n "$s" ] || continue
    named "$block" "$s"; r=$?
    case "$r" in
      0) continue ;;
      1) line="  - $s (missing) — $why" ;;
      2) line="  - $s (written as not run) — $why" ;;
    esac
    missing="$missing"$'\n'"$line"
    [ "$b" = 1 ] && must="$must"$'\n'"$line"
  done <<<"$need"
  if [ -z "$missing" ]; then
    echo "required-skills-guard: OK — every skill the changed files need is on the Skills: line"; return 0
  fi
  if [[ "$(today_il)" < "$BLOCK_FROM" ]] && [ -z "$must" ]; then
    echo "::warning::required-skills-guard WARNING (warn only; CI Visual review runs these checks): the changed files need these skills on the Skills: line:$missing"
    return 0
  fi
  echo "The changed files need these skills (.claude/required-skills.json, workflow rule 43):$missing"
  echo "  Run each skill on the change, fix what it finds, then name it on the Skills: line."
  echo "  «not run» does not count here."
  return 1
}

self_test() {
  local status=0 tbl
  tbl="$(mktemp)"
  cat >"$tbl" <<'EOF'
{"required": [
 {"skill": "critique", "prefixes": ["frontend/app/", "frontend/components/"], "suffixes": [".jsx"], "why": "ui"},
 {"skill": "design-review:design-principles", "prefixes": ["frontend/components/"], "suffixes": [".jsx"], "why": "ui"},
 {"skill": "israeli-privacy-shield", "prefixes": ["backend/app/models/"], "suffixes": [".py"], "why": "data", "blocks": true}]}
EOF
  run_case() {
    local name="$1" expect="$2" body="$3" files="$4" rc got
    TABLE="$tbl" REQ_SKILLS_HEAD="${CASE_HEAD:-}" REQ_SKILLS_BASE= GITHUB_HEAD_REF= GITHUB_BASE_REF= \
      REQ_SKILLS_TODAY="${CASE_TODAY:-$BLOCK_FROM}" REQ_SKILLS_PR_BODY="$body" REQ_SKILLS_FILES="$files" \
      check >/dev/null 2>&1; rc=$?
    got=PASS; [ "$rc" -ne 0 ] && got=FAIL
    if [ "$got" = "$expect" ]; then echo "  [ok] $name → $got"; else echo "  [XX] $name → $got, expected $expect"; status=1; fi
  }
  local ui='frontend/components/map/PickedCard.jsx'
  echo "required-skills-guard --self-test"
  run_case "UI file, both skills named"            PASS $'Skills: critique, design-review:design-principles\n' "$ui"
  run_case "UI file, one missing"                  FAIL $'Skills: critique\n' "$ui"
  run_case "UI file, none fit"                     FAIL $'Skills: none fit — small fix\n' "$ui"
  run_case "UI file, skill written as not run"     FAIL $'Skills: critique not run — tiny, design-review:design-principles\n' "$ui"
  run_case "skill inside another name"             FAIL $'Skills: critique-lite, design-review:design-principles-x\n' "$ui"
  run_case "skills as a list under the line"       PASS $'Skills:\n- critique\n- design-review:design-principles\n' "$ui"
  run_case "names only in prose"                   FAIL $'We ran critique and design-review:design-principles.\n' "$ui"
  run_case "app page needs only critique"          PASS $'Skills: critique\n' 'frontend/app/[locale]/map/page.jsx'
  run_case "backend model needs privacy"           FAIL $'Skills: critique\n' 'backend/app/models/order.py'
  run_case "docs only"                             PASS $'Skills: none fit — docs\n' 'docs/x.md'
  run_case "no files"                              PASS $'no line\n' ""
  CASE_TODAY="2026-12-22" run_case "before BLOCK_FROM warns only" PASS $'Skills: none\n' "$ui"
  CASE_TODAY="2026-12-22" run_case "a blocking row fails on any date" FAIL $'Skills: none\n' 'backend/app/models/order.py'
  CASE_TODAY="2026-12-22" run_case "a blocking row, skill named" PASS $'Skills: israeli-privacy-shield\n' 'backend/app/models/order.py'
  CASE_HEAD="dependabot/npm/x" run_case "dependabot skipped" PASS $'x\n' "$ui"
  # Anchored to the real table: a real component path must need critique.
  if printf 'frontend/components/ProducerCard.jsx\n' | TABLE="$REPO/.claude/required-skills.json" needed | grep '^critique' >/dev/null; then
    echo "  [ok] real table: ProducerCard.jsx needs critique"
  else echo "  [XX] real table: ProducerCard.jsx does not need critique"; status=1; fi
  if [ "$(printf 'backend/app/models/order.py\nbackend/app/pricing.py\n' | TABLE="$REPO/.claude/required-skills.json" needed | cut -f2 | tr -d '\n')" = 11 ]; then
    echo "  [ok] real table: personal data and money block"
  else echo "  [XX] real table: personal data or money does not block"; status=1; fi
  rm -f "$tbl"
  return $status
}

if [ "${1:-}" = "--self-test" ]; then self_test; exit $?; fi
check; exit $?
