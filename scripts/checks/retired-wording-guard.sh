#!/usr/bin/env bash
#
# Module:   retired-wording-guard
# Purpose:  A sentence the owner replaced must not stay in, or return to, any
#           living file: the site, emails, prompts, writing skills, docs. The
#           sentences are rows in scripts/checks/retired-wording.tsv.
# Touches:  nothing; reads every tracked text file except history.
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
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RULES="$ROOT/scripts/checks/retired-wording.tsv"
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
[ "$mode" = self ] && { echo "retired-wording self-test: OK ($total)"; exit 0; }
echo "retired-wording: OK ($total)"
