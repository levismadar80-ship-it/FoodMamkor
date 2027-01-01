#!/usr/bin/env bash
#
# Module:   retired-wording-guard
# Purpose:  A sentence the owner replaced must not stay in, or return to, any
#           living file: the site, emails, prompts, writing skills, docs. The
#           sentences are rows in scripts/checks/retired-wording.tsv.
#           And a PR that changes a rule, one of our skills or a decision says
#           in its body what it replaced: `Replaces: <row ids>`, or
#           `Replaces: nothing — <why>`. With a row id it also says
#           `Outside:`, what was searched in Drive and project memory. On 30/12/2026 13 decisions stood in the
#           rules beside the older rule they had replaced (MEH-4467).
#           The same line is asked of a PR that edits a sentence of the site
#           while other sentences still carry the words it lost
#           (replaced_wording.py lists them; Sapir 31/12/2026, MEH-3080).
# Touches:  nothing; reads every tracked text file except history, and in a pull
#           request its body, its number and its changed files.
# Does NOT: judge new copy (brand-lexicon-guard.sh), own the no-fee promise
#           (fee-promise-guard.sh, which the send gate shares), see a
#           paraphrase (the reviewer's cold read does), or see anything outside
#           the repo (docs/MAP.md §2 lists those places).
# Related:  docs/decisions/README.md «When a decision changes», docs/MAP.md §2.
# History:  MEH-4780 (creation). On 22/12 the definition changed, and the old
#           one was still in eight email footers, three writing skills and the
#           brand docs after the site itself was fixed.
#
# History files are skipped: they say what was true then (EXCLUDE below). In
#   docs/decisions only README.md is living, so only it is read.
# Every run first proves each row on its own example, so a row that can no
#   longer catch anything turns CI red instead of green.
# ESCAPE HATCH: `retired-ok: <reason>` on the same line, for a line that quotes
#   the old wording as history. In JSON use the row's exception column.
#
# USAGE
#   bash scripts/checks/retired-wording-guard.sh             # exit 1 on a finding
#   bash scripts/checks/retired-wording-guard.sh --self-test # each row's example
#
# Overrides for the self-test: REPLACES_LEFT, REPLACES_CHANGED, REPLACES_BODY, REPLACES_PR.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RULES="$ROOT/scripts/checks/retired-wording.tsv"
# The first pull request the `Replaces:` line blocks. Older ones are warned.
FIRST_PR_REPLACES=8750
source "$ROOT/scripts/checks/lib/exact-pr-diff.sh"
. "$ROOT/scripts/checks/lib/merge-queue-batch.sh"
EXCLUDE=(
  ':!scripts/checks/retired-wording.tsv' ':!docs/rules-history' ':!docs/CHANGELOG*'
  ':!docs/audits' ':!docs/archive' ':!docs/research' ':!docs/reports'
  ':(exclude,glob)docs/decisions/[!R]*' ':!docs/COPY_BANK.md' ':!docs/CONSOLIDATION-PLAN-*'
  ':!HANDOFF.md' ':!**/__tests__/**' ':!frontend/e2e' ':!tests'
  ':!qa-artifacts' ':!**/qa-artifacts/**'
)

# Reads `git grep`-shaped lines on stdin; drops the marked and the excepted.
filter() {  # $1 exception ERE or -
  grep -vE 'retired-ok:[[:space:]]*[^[:space:]>-]' | if [ "$1" = "-" ]; then cat; else grep -vE -- "$1"; fi
}

valid_ere() { printf '' | grep -E -- "$1" >/dev/null 2>&1; [ $? -lt 2 ]; }

scan() {  # $1 mode: repo | self
  local rows=0 found=0 id pat say when example except hits code
  while IFS=$'\t' read -r id pat say when example except || [ -n "${id:-}" ]; do
    case "$id" in ''|'#'*) continue ;; esac
    rows=$((rows + 1))
    except="${except%$'\r'}"
    if [ -z "${except:-}" ]; then echo "BAD row «$id»: needs 6 tab-separated columns"; found=$((found + 1)); continue; fi
    if ! valid_ere "$pat" || ! valid_ere "$except"; then
      echo "BAD row «$id»: the pattern or the exception is not a valid ERE"; found=$((found + 1)); continue; fi
    if [ "$1" = self ]; then
      # The example must be caught, and must stop being caught when marked.
      if [ -z "$(printf 'f:1:%s\n' "$example" | grep -iE -- "$pat" | filter "$except")" ]; then
        echo "BAD row «$id»: its own example is not caught"; found=$((found + 1)); fi
      if [ -n "$(printf 'f:1:%s <!-- retired-ok: quote -->\n' "$example" | grep -iE -- "$pat" | filter "$except")" ]; then
        echo "BAD row «$id»: the marker does not release it"; found=$((found + 1)); fi
      continue
    fi
    hits="$(git -C "$ROOT" grep -nIiE -e "$pat" -- . "${EXCLUDE[@]}")"; code=$?
    if [ "$code" -gt 1 ]; then echo "BAD row «$id»: git grep failed ($code)"; found=$((found + 1)); continue; fi
    [ -z "$hits" ] && continue
    hits="$(printf '%s\n' "$hits" | filter "$except")"
    [ -z "$hits" ] && continue
    printf '%s\n' "$hits" | cut -c1-220
    echo "  ^ retired [$id], $when. Say instead: $say"
    found=$((found + $(printf '%s\n' "$hits" | wc -l)))
  done < "$RULES"
  echo "rows=$rows findings=$found"
}

event_field() {
  [ -r "${GITHUB_EVENT_PATH:-/nonexistent}" ] || return 1
  python3 -c '
import json, sys
pr = json.load(open(sys.argv[1], encoding="utf-8")).get("pull_request")
if pr is None:
    sys.exit(3)
print(pr.get(sys.argv[2]) or "")' "$GITHUB_EVENT_PATH" "$1" 2>/dev/null
}

pr_changed() {
  if [ -n "${REPLACES_CHANGED+x}" ]; then printf '%s\n' "$REPLACES_CHANGED"; return 0; fi
  [ -n "${GITHUB_BASE_REF:-}" ] || return 1
  exact_pr_diff --name-only && return 0
  git -C "$ROOT" diff --name-only "origin/$GITHUB_BASE_REF...HEAD" 2>/dev/null
}

# The places that still say what an edited sentence of the site said.
wording_left() {
  if [ -n "${REPLACES_LEFT+x}" ]; then printf '%s' "$REPLACES_LEFT"; return 0; fi
  [ -n "${REPLACES_BODY+x}" ] && return 0
  printf '%s\n' "$1" | grep -qE '^frontend/messages/(he|en)\.json$' || return 0
  local base
  # CI checks out the merge commit: its first parent is the base branch.
  if git -C "$ROOT" rev-parse -q --verify 'HEAD^2' >/dev/null; then base='HEAD^1'
  else base="$(git -C "$ROOT" merge-base "origin/${GITHUB_BASE_REF:-staging}" HEAD 2>/dev/null)" || base='HEAD^1'; fi
  (cd "$ROOT" && python3 scripts/checks/replaced_wording.py "$base" HEAD) || echo "replaced_wording.py could not read the change"
}

# replaces — does the PR body say what a changed rule replaced?
#            0 answered or not needed, 1 missing, 2 not a pull request.
replaces() {
  local changed rules left body answer ids id
  case "${GITHUB_HEAD_REF:-}" in dependabot/*|staging) return 2 ;; esac
  changed="$(pr_changed)" || return 2
  rules="$(printf '%s\n' "$changed" | grep -E '^(CLAUDE\.md|\.claude/(rules|commands)/.*\.md|\.agents/skills/(mehamakor-|hebrew-human-|hebrew-spoken-|israeli-billing-|merge-train|steward|backlog-groom).*\.md|docs/(CONTEXT|DESIGN|BRAND|COPY_STYLE|STANDING_RULES|PROJECT_INSTRUCTIONS)\.md|docs/decisions/ADR-.*\.md)$')"
  left="$(wording_left "$changed")"
  [ -z "$rules$left" ] && return 0
  if [ -n "${REPLACES_BODY+x}" ]; then body="$REPLACES_BODY"; else body="$(event_field body)" || return 2; fi
  answer="$(printf '%s\n' "$body" | sed -nE 's/^[[:space:]]*([-*][[:space:]]+)?(\*\*)?Replaces:(\*\*)?[[:space:]]*//p' | tr -d '\r' | head -1)"
  if [ -z "$answer" ] && [ -n "$left" ]; then
    printf '%s\n' "$left" | head -40 | cut -c1-240 >&2
    echo "This PR edits a sentence of the site, and the places listed above still carry its old words. Fix them too, or say why they stay."; return 1; fi
  if [ -z "$answer" ]; then
    echo "This PR changes $(printf '%s\n' "$rules" | wc -l) rule file(s) and its body has no «Replaces:» line."; return 1; fi
  if printf '%s' "$answer" | grep -qiE '^nothing'; then
    printf '%s' "$answer" | grep -qE '^[A-Za-z]+[[:space:]]*(—|–|-|:)[[:space:]]*[^[:space:]]' && return 0
    echo "«Replaces: nothing» needs its reason: Replaces: nothing — <why>"; return 1; fi
  ids="$(printf '%s' "$answer" | tr ',;' '  ' | tr -d '\140')"
  for id in $ids; do
    cut -f1 "$RULES" | grep -qxF -- "$id" || { echo "«Replaces:» names «$id», which is not a row id in retired-wording.tsv."; return 1; }
  done
  # A replaced sentence also lives where no scan reaches: Drive, project memory.
  printf '%s\n' "$body" | grep -qE '^[[:space:]]*([-*][[:space:]]+)?(\*\*)?Outside:(\*\*)?[[:space:]]*[^[:space:]]' && return 0
  echo "«Replaces:» names a row and the body has no «Outside:» line: which of Drive and project memory were searched for the old wording, and what changed."; return 1
}

replaces_self_test() {
  local bad=0 want got name
  t() {
    name="$1" want="$2"
    ( unset GITHUB_HEAD_REF; REPLACES_CHANGED="$3" REPLACES_BODY="$4" replaces >/dev/null 2>&1 ); got=$?
    [ "$got" = "$want" ] || { echo "BAD Replaces: case «$name»: got $got, expected $want"; bad=1; }
  }
  t "no rule file"         0 "frontend/app/page.jsx" ""
  REPLACES_LEFT="he.json: «ב-Claude» still in nav" t "old words left, no line" 1 "frontend/messages/he.json" ""
  REPLACES_LEFT="he.json: «ב-Claude» still in nav" t "old words left, a reason" 0 "frontend/messages/he.json" "Replaces: nothing — the menu names the tool it tests"
  REPLACES_LEFT="" t "no old words left" 0 "frontend/messages/he.json" ""
  t "a vendored skill"     0 ".agents/skills/polish/SKILL.md" ""
  t "rule, no line"        1 ".claude/rules/workflow.md" "Skills: none"
  t "rule, empty line"     1 "docs/DESIGN.md" "Replaces:"
  t "nothing, no reason"   1 "docs/DESIGN.md" "Replaces: nothing"
  t "nothing, a reason"    0 "docs/DESIGN.md" "Replaces: nothing — a typo"
  t "a real row, bold"     0 "CLAUDE.md" $'- **Replaces:** two-founders, buy-directly\n- **Outside:** Drive: 1 fixed'
  t "a row, no Outside"    1 "CLAUDE.md" "Replaces: two-founders"
  t "a row, empty Outside" 1 "CLAUDE.md" $'Replaces: two-founders\nOutside:'
  t "a row that is absent" 1 "CLAUDE.md" "Replaces: no-such-row"
  return "$bad"
}

mode=repo; [ "${1:-}" = "--self-test" ] && mode=self
out="$(scan self)"
if [ "$mode" = repo ] && [ "${out##*findings=}" = 0 ]; then out="$(scan repo)"; fi
printf '%s\n' "$out" | sed '$d'
total="${out##*$'\n'}"
if [ "${total%% *}" = "rows=0" ]; then
  echo "::error::retired-wording: no rows read from $RULES; a scan for nothing is not a pass."; exit 1
fi
if [ "${total##*findings=}" != 0 ]; then
  echo "::error::retired-wording: $total. Replace the old wording, or mark a line that quotes it as history with «retired-ok: <why>»."; exit 1
fi
replaces_self_test || { echo "::error::retired-wording: the «Replaces:» check is broken."; exit 1; }
[ "$mode" = self ] && { echo "retired-wording self-test: OK ($total)"; exit 0; }
echo "retired-wording: OK ($total)"
is_merge_queue_batch && exit 0
why="$(replaces)"; [ $? -eq 1 ] || exit 0
why="$why Write «Replaces: <row ids>» or «Replaces: nothing — <why>» (docs/decisions/README.md «When a decision changes»)."
num="${REPLACES_PR:-$(event_field number)}"
if [ -n "$num" ] && [ "$num" -lt "$FIRST_PR_REPLACES" ]; then echo "::warning::retired-wording: $why"; exit 0; fi
echo "::error::retired-wording: $why"; exit 1
