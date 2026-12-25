#!/usr/bin/env bash
#
# Module:   always-loaded-rules-cap-guard.sh
# Purpose:  Cap the instructions every Claude Code session loads: CLAUDE.md plus
#           every `.claude/rules/**/*.md` with no `paths:` frontmatter. A file
#           with `paths:` loads only when a matching file is read, so it is not
#           counted. Fails when the total grows past LIMIT.
# Touches:  nothing; reads the files and prints.
# Does NOT: judge what a rule says, or cap a scoped file. CLAUDE.md's own
#           80-line cap stays with claude-md-line-cap-guard.sh.
# Related:  claude-md-line-cap-guard.sh, rules-inventory-guard.sh (moving a
#           rule out of an always-loaded file must keep its heading there),
#           docs/STANDING_RULES.md «Where a rule goes».
# History:  20/12/2026: created when workflow.md and testing.md moved their
#           PR, Linear, code and test detail into scoped files (2,000 lines
#           loaded in every session became 1,317). Anthropic's guidance:
#           a long always-loaded file lowers adherence
#           (code.claude.com/docs/en/memory).
#
# RATCHET: LIMIT is the measured total on the day it was last lowered, plus a
#   few lines. When you move more out, lower LIMIT in the same PR. Raising it
#   is a constraint removal (workflow rule 32): Sapir's call. A new rule that
#   applies to part of the work goes in a scoped file (`paths:`) instead.
#
# USAGE
#   bash scripts/checks/always-loaded-rules-cap-guard.sh              # check
#   bash scripts/checks/always-loaded-rules-cap-guard.sh --self-test  # prove it fails
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

LIMIT=1330
RULES_DIR=".claude/rules"

# 0 = the file has YAML frontmatter on line 1 with a `paths:` key (scoped).
is_scoped() {
  local f="$1"
  [ "$(head -n 1 "$f")" = "---" ] || return 1
  awk 'NR == 1 { next } /^---[[:space:]]*$/ { exit } /^paths:/ { found = 1 } END { exit !found }' "$f"
}

# Prints "<lines> <file>" for each always-loaded file under <root>, CLAUDE.md first.
always_loaded() {
  local root="$1" f
  [ -r "$root/CLAUDE.md" ] && echo "$(wc -l < "$root/CLAUDE.md" | tr -d ' ') CLAUDE.md"
  while IFS= read -r f; do
    is_scoped "$f" && continue
    echo "$(wc -l < "$f" | tr -d ' ') ${f#"$root"/}"
  done < <(find "$root/$RULES_DIR" -name '*.md' -type f 2>/dev/null | sort)
}

total_of() { awk '{ s += $1 } END { print s + 0 }'; }

self_test() {
  local failures=0 ran=0 tmp out n
  tmp="$(mktemp -d)" || return 2
  mkdir -p "$tmp/$RULES_DIR/sub"
  check() {
    ran=$(( ran + 1 ))
    if [ "$2" = "$3" ]; then echo "  ok   $1 ($3)"; else echo "  FAIL $1 (expected $2, got $3)"; failures=$(( failures + 1 )); fi
  }
  printf 'a\nb\n' > "$tmp/CLAUDE.md"
  printf -- '---\npaths:\n  - "x/**"\n---\nbody\nbody\nbody\n' > "$tmp/$RULES_DIR/scoped.md"
  printf -- '---\ndescription: no paths\n---\nbody\n' > "$tmp/$RULES_DIR/front-no-paths.md"
  printf 'plain\nplain\nplain\n' > "$tmp/$RULES_DIR/plain.md"
  printf 'x\n---\npaths:\n---\n' > "$tmp/$RULES_DIR/sub/late-paths.md"
  printf -- '---\ntitle: t\n---\npaths:\n' > "$tmp/$RULES_DIR/sub/paths-after-frontmatter.md"
  out="$(always_loaded "$tmp")"
  check "scoped file not counted" "no" "$(grep -q ' .claude/rules/scoped.md$' <<<"$out" && echo yes || echo no)"
  check "frontmatter without paths counted" "yes" "$(grep -q 'front-no-paths.md$' <<<"$out" && echo yes || echo no)"
  check "paths: not on line 2 frontmatter counted" "yes" "$(grep -q 'late-paths.md$' <<<"$out" && echo yes || echo no)"
  check "paths: below frontmatter counted" "yes" "$(grep -q 'paths-after-frontmatter.md$' <<<"$out" && echo yes || echo no)"
  check "subdirectory read" "yes" "$(grep -q 'sub/' <<<"$out" && echo yes || echo no)"
  n="$(total_of <<<"$out")"
  check "total (2+4+3+4+4)" "17" "$n"
  # anchored to the repo (MEH-1909): the real rules dir yields files, and the
  # scoped frontend.md is left out while workflow.md is in.
  out="$(always_loaded "$REPO_ROOT")"
  check "repo: workflow.md counted" "yes" "$(grep -q ' .claude/rules/workflow.md$' <<<"$out" && echo yes || echo no)"
  check "repo: frontend.md (scoped) not counted" "no" "$(grep -q ' .claude/rules/frontend.md$' <<<"$out" && echo yes || echo no)"
  rm -rf "$tmp"
  echo "$ran assertion(s) ran, $failures failed."
  [ "$failures" -eq 0 ]
}

if [ "${1:-}" = "--self-test" ]; then
  echo "always-loaded-rules-cap-guard --self-test"; self_test; exit $?
elif [ -n "${1:-}" ]; then
  echo "always-loaded-rules-cap-guard: unknown flag '$1'" >&2; exit 2
fi

if ! st="$(self_test 2>&1)"; then
  echo "always-loaded-rules-cap-guard SELF-TEST FAILED — the guard is not trustworthy."; echo "$st"; exit 1
fi

list="$(always_loaded "$REPO_ROOT")"
total="$(total_of <<<"$list")"
if [ "$total" -eq 0 ]; then
  echo "  FAIL CLAUDE.md:1"; echo "      Read 0 always-loaded lines; the guard cannot see its subject."; exit 1
fi

if [ "$total" -gt "$LIMIT" ]; then
  echo "  FAIL .claude/rules:1"
  echo "      $total lines load in every session, over the cap of $LIMIT by $(( total - LIMIT ))."
  echo "      Put a rule that applies to part of the work in a scoped file (a"
  echo "      \`paths:\` frontmatter), or move detail into one and keep the"
  echo "      heading with a one-line pointer (rules-inventory-guard.sh)."
  sort -rn <<<"$list" | sed 's/^/        /'
  exit 1
fi
echo "always-loaded-rules-cap-guard OK — $total/$LIMIT lines load in every session."
exit 0
