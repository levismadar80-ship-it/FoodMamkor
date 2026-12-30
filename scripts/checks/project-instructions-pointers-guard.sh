#!/usr/bin/env bash
#
# Module:   project-instructions-pointers-guard
# Purpose:  Fail when the project instructions block in docs/PROJECT_INSTRUCTIONS.md grows past 35 lines or repeats a value that has a home elsewhere (a price, a percentage, a colour, a screen width).
# Touches:  nothing; reads one file.
# Does NOT: read the copy in the project settings (no tool in CI can), or see a
#           rule repeated in words.
# Related:  docs/decisions/ADR-035-one-home-per-fact.md, retired-wording-guard.sh.
# History:  MEH-4467 (creation, 30/12/2026). The block repeated about 20 rules,
#           and kept a screenshot rule after the repo had changed it.
#
# USAGE
#   bash scripts/checks/project-instructions-pointers-guard.sh             # exit 1 on a finding
#   bash scripts/checks/project-instructions-pointers-guard.sh --self-test
set -uo pipefail
export LC_ALL=C.UTF-8

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MAX_LINES=35
VALUES='#[0-9a-fA-F]{6}|[0-9]%|₪|ש"ח|[0-9]{3,4}/[0-9]{3,4}|[0-9]px'

block() { sed -n '/^```markdown$/,/^```$/p' "$1" | sed '1d;$d'; }

check() {  # $1 file; prints findings, returns 1 when there are any
  local text lines hits bad=0
  text="$(block "$1")"
  if [ -z "$text" ]; then echo "no \`\`\`markdown block found"; return 1; fi
  lines="$(printf '%s\n' "$text" | wc -l)"
  if [ "$lines" -gt "$MAX_LINES" ]; then echo "$lines lines, over $MAX_LINES"; bad=1; fi
  hits="$(printf '%s\n' "$text" | grep -nE -- "$VALUES")"
  if [ -n "$hits" ]; then echo "a value that lives in another file; link the file instead:"; echo "$hits"; bad=1; fi
  return "$bad"
}

self_test() {
  local dir bad=0 got; dir="$(mktemp -d)"
  t() {
    printf '```markdown\n%s\n```\n' "$3" > "$dir/f.md"
    check "$dir/f.md" >/dev/null; got=$?
    [ "$got" = "$2" ] || { echo "BAD case «$1»: got $got, expected $2"; bad=1; }
  }
  t "pointers"     0 "- צבעים: docs/DESIGN.md, MEH-4467, 30/12"
  t "a colour"     1 "- רקע #F5F0E8"
  t "a percentage" 1 "- עמלה 5%"
  t "a price"      1 "- מנוי 49 ₪"
  t "a width"      1 "- צילומי 375/1440"
  t "35 lines"     0 "$(seq -f 'a%g' 35)"
  t "36 lines"     1 "$(seq -f 'a%g' 36)"
  t "empty"        1 ""
  return "$bad"
}

self_test || { echo "::error::project-instructions-pointers: the check itself is broken."; exit 1; }
[ "${1:-}" = "--self-test" ] && { echo "project-instructions-pointers self-test: OK"; exit 0; }
out="$(check "$ROOT/docs/PROJECT_INSTRUCTIONS.md")" || {
  printf '%s\n' "$out"
  echo "::error::docs/PROJECT_INSTRUCTIONS.md holds pointers only (ADR-035)."; exit 1; }
echo "project-instructions-pointers: OK"
