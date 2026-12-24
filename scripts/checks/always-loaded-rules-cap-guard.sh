#!/usr/bin/env bash
#
# Module:   always-loaded-rules-cap-guard.sh
# Purpose:  Keep the working rules from growing back: a size cap in bytes for every
#           rules file, and a total that no PR may raise.
#           1. Lines: CLAUDE.md plus every `.claude/rules/**/*.md` with no
#              `paths:` frontmatter (loaded in every session) stay under LIMIT.
#           2. Bytes: every file in list_rule_files has a row in CAPS and is not
#              longer than it. A file with no row fails, so a new rules file
#              cannot start outside the cap.
#           3. The two sums of caps (all files; always-loaded files) may not be
#              higher than in the base branch. Moving room between files is
#              fine. So when a cap is full, a new rule needs a cut in the same PR.
# Touches:  nothing; reads the files and prints. `--lower` rewrites CAPS, down only.
# Does NOT: judge what a rule says. CLAUDE.md's own 80-line cap stays with
#           claude-md-line-cap-guard.sh.
# Related:  claude-md-line-cap-guard.sh, rules-inventory-guard.sh (moving a
#           rule out of an always-loaded file must keep its heading there),
#           docs/STANDING_RULES.md «Where a rule goes».
# History:  20/12/2026: created when workflow.md and testing.md moved their
#           PR, Linear, code and test detail into scoped files (2,000 lines
#           loaded in every session became 1,317). Anthropic's guidance:
#           a long always-loaded file lowers adherence
#           (code.claude.com/docs/en/memory).
#           24/12/2026: bytes, scoped files, nested CLAUDE.md files, STANDING_RULES
#           and the base comparison (Sapir: fix it once, at the root). In four
#           days under the line cap the same lines had grown 7% in bytes.
#
# RATCHET: LIMIT is the measured total on the day it was last lowered, plus a
#   few lines. When you move more out, lower LIMIT in the same PR. Raising it
#   is a constraint removal (workflow rule 32): Sapir's call. A new rule that
#   applies to part of the work goes in a scoped file (`paths:`) instead.
#
# USAGE
#   bash scripts/checks/always-loaded-rules-cap-guard.sh              # check
#   bash scripts/checks/always-loaded-rules-cap-guard.sh --lower      # after a trim: caps go down to the real size
#   bash scripts/checks/always-loaded-rules-cap-guard.sh --self-test  # prove it fails
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

LIMIT=1330
RULES_DIR=".claude/rules"
CAPS="scripts/checks/rules-size-caps.tsv"
# --lower leaves this much room, so a one-word fix needs no cut elsewhere.
ROOM=100
# shellcheck source=lib/merge-queue-batch.sh
. scripts/checks/lib/merge-queue-batch.sh
# shellcheck source=lib/pr-base.sh
. scripts/checks/lib/pr-base.sh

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

# Every file that holds working rules an agent loads. AGENTS.md is a symlink to
# CLAUDE.md; docs/rules-history/ holds old copies that nothing loads.
list_rule_files() {
  (
    cd "$1" || exit 1
    find . \( -name node_modules -o -name .git -o -name .next -o -path ./docs/rules-history \) -prune -o \
      -type f \( -name CLAUDE.md -o -path "./$RULES_DIR/*.md" -o -path ./docs/STANDING_RULES.md \) -print
  ) | sed 's|^\./||' | LC_ALL=C sort
}

bytes_of() { wc -c < "$1" | tr -d ' '; }

cap_of() { awk -F'\t' -v f="$2" '$2 == f { print $1; exit }' "$1"; }

# "<all> <always-loaded>": the sums of the caps in <root>'s CAPS file. Whether a
# file is always loaded is read from <root>'s own copy, so taking `paths:` off a
# file raises the second sum.
cap_sums() {
  local root="$1" cap f all=0 always=0
  while IFS=$'\t' read -r cap f; do
    case "$cap" in '' | '#'*) continue ;; esac
    all=$(( all + cap ))
    case "$f" in
      CLAUDE.md) always=$(( always + cap )) ;;
      "$RULES_DIR"/*) [ -f "$root/$f" ] && ! is_scoped "$root/$f" && always=$(( always + cap )) ;;
    esac
  done < "$root/$CAPS"
  echo "$all $always"
}

# check_caps <root>: one line per problem, returns 1 if any.
check_caps() {
  local root="$1" f n cap bad=0 files
  [ -r "$root/$CAPS" ] || { echo "  FAIL $CAPS:1"; echo "      the caps file is missing"; return 1; }
  if grep -vE '^(#.*)?$' "$root/$CAPS" | grep -qvE $'^[0-9]+\t[^\t]+$'; then
    echo "  FAIL $CAPS:1"; echo "      a row is not <bytes><tab><path>"; return 1
  fi
  if [ -n "$(grep -v '^#' "$root/$CAPS" | cut -f2 | grep . | sort | uniq -d)" ]; then
    echo "  FAIL $CAPS:1"; echo "      a file has two rows"; return 1
  fi
  files="$(list_rule_files "$root")"
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    n="$(bytes_of "$root/$f")"; cap="$(cap_of "$root/$CAPS" "$f")"
    if [ -z "$cap" ]; then
      echo "  FAIL $f:1"; echo "      no row in $CAPS. Add one and take the room from another file."; bad=1
    elif [ "$n" -gt "$cap" ]; then
      echo "  FAIL $f:1"; echo "      $n bytes, over its cap of $cap by $(( n - cap ))."; bad=1
    fi
  done <<<"$files"
  while IFS=$'\t' read -r cap f; do
    case "$cap" in '' | '#'*) continue ;; esac
    grep -qxF -- "$f" <<<"$files" || { echo "  FAIL $CAPS:1"; echo "      a row for $f, which is not a rules file here"; bad=1; }
  done < "$root/$CAPS"
  return "$bad"
}

# not_raised <base sums> <head sums>: returns 1 when either sum went up.
not_raised() {
  local ba bw ha hw bad=0
  read -r ba bw <<<"$1"; read -r ha hw <<<"$2"
  [ "$ha" -le "$ba" ] || { echo "  FAIL $CAPS:1"; echo "      the caps add up to $ha bytes, $(( ha - ba )) more than in the base branch."; bad=1; }
  [ "$hw" -le "$bw" ] || { echo "  FAIL $CAPS:1"; echo "      the caps of the files every session loads add up to $hw bytes, $(( hw - bw )) more than in the base branch."; bad=1; }
  return "$bad"
}

# export_base <commit> <dir>: the CAPS file and the rules files of <commit>.
export_base() {
  local f
  while IFS= read -r f; do
    mkdir -p "$2/$(dirname "$f")"; git show "$1:$f" > "$2/$f" || return 1
  done < <(git ls-tree -r --name-only "$1" -- "$RULES_DIR" "$CAPS")
}

# lower_caps <root>: each cap becomes the size plus ROOM, never more than it was.
lower_caps() {
  local root="$1" cap f n out
  out="$(mktemp)"
  while IFS=$'\t' read -r cap f; do
    case "$cap" in
      '' | '#'*) printf '%s\n' "$cap${f:+$'\t'$f}" ;;
      *) if [ -f "$root/$f" ]; then
           n=$(( $(bytes_of "$root/$f") + ROOM ))
           [ "$n" -lt "$cap" ] && cap="$n"
         fi
         printf '%s\t%s\n' "$cap" "$f" ;;
    esac
  done < "$root/$CAPS" > "$out"
  cat "$out" > "$root/$CAPS"; rm -f "$out"
}

total_of() { awk '{ s += $1 } END { print s + 0 }'; }

self_test() {
  local failures=0 ran=0 tmp out n f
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
  # bytes: a small repo of its own, one change at a time
  local r="$tmp/r" sums
  fresh() {
    rm -rf "$r"; mkdir -p "$r/$RULES_DIR/sub" "$r/docs/rules-history/old" "$r/scripts/checks" "$r/frontend/e2e"
    printf '0123456789' | tee "$r/CLAUDE.md" "$r/$RULES_DIR/plain.md" "$r/$RULES_DIR/sub/deep.md" "$r/docs/STANDING_RULES.md" \
      "$r/frontend/e2e/CLAUDE.md" "$r/docs/rules-history/old/CLAUDE.md" > /dev/null
    printf -- '---\npaths:\n---\nx' > "$r/$RULES_DIR/scoped.md"
    printf '# note\n10\tCLAUDE.md\n10\t%s/plain.md\n10\t%s/sub/deep.md\n40\t%s/scoped.md\n10\tdocs/STANDING_RULES.md\n10\tfrontend/e2e/CLAUDE.md\n' \
      "$RULES_DIR" "$RULES_DIR" "$RULES_DIR" > "$r/$CAPS"
  }
  verdict() { check_caps "$r" > /dev/null && echo pass || echo fail; }
  fresh; sums="$(cap_sums "$r")"
  check "every file at its cap" pass "$(verdict)"
  check "sums (all, always-loaded)" "90 30" "$sums"
  printf 'x' >> "$r/$RULES_DIR/plain.md"; check "one byte over, same number of lines" fail "$(verdict)"
  fresh; printf 'x' >> "$r/frontend/e2e/CLAUDE.md"; check "nested CLAUDE.md over" fail "$(verdict)"
  fresh; printf 'x' >> "$r/docs/STANDING_RULES.md"; check "STANDING_RULES over" fail "$(verdict)"
  fresh; printf 'more than ten bytes' > "$r/docs/rules-history/old/CLAUDE.md"; check "history is not capped" pass "$(verdict)"
  fresh; printf 'x' > "$r/$RULES_DIR/new.md"; check "a new file with no row" fail "$(verdict)"
  fresh; printf '5\tgone.md\n' >> "$r/$CAPS"; check "a row with no file" fail "$(verdict)"
  fresh; printf '99\tCLAUDE.md\n' >> "$r/$CAPS"; check "two rows for one file" fail "$(verdict)"
  fresh; printf 'ten\tCLAUDE.md\n' > "$r/$CAPS"; check "a row that is not a number" fail "$(verdict)"
  fresh; sed -i.bak 's/^10\(.*plain\)/11\1/' "$r/$CAPS"
  check "a cap raised against the base" fail "$(not_raised "$sums" "$(cap_sums "$r")" > /dev/null && echo pass || echo fail)"
  fresh; sed -i.bak -e 's/^10\(.*plain\)/15\1/' -e 's/^10\(.*deep\)/5\1/' "$r/$CAPS"
  check "room moved between two files" pass "$(not_raised "$sums" "$(cap_sums "$r")" > /dev/null && echo pass || echo fail)"
  fresh; printf 'x' > "$r/$RULES_DIR/scoped.md"
  check "paths: taken off a file" fail "$(not_raised "$sums" "$(cap_sums "$r")" > /dev/null && echo pass || echo fail)"
  fresh; printf '0' > "$r/$RULES_DIR/plain.md"; ROOM=2 lower_caps "$r"
  check "--lower goes down, never up" "3 10" "$(cap_of "$r/$CAPS" "$RULES_DIR/plain.md") $(cap_of "$r/$CAPS" CLAUDE.md)"
  n="$(list_rule_files "$REPO_ROOT")"
  for f in CLAUDE.md "$RULES_DIR/workflow.md" docs/STANDING_RULES.md frontend/e2e/CLAUDE.md; do
    check "repo: $f is listed" yes "$(grep -qxF "$f" <<<"$n" && echo yes || echo no)"
  done
  rm -rf "$tmp"
  echo "$ran assertion(s) ran, $failures failed."
  [ "$failures" -eq 0 ]
}

if [ "${1:-}" = "--self-test" ]; then
  echo "always-loaded-rules-cap-guard --self-test"; self_test; exit $?
elif [ "${1:-}" = "--lower" ]; then
  lower_caps "$REPO_ROOT"; echo "caps now add up to (all, always-loaded): $(cap_sums "$REPO_ROOT")"; exit 0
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

bad=0
check_caps "$REPO_ROOT" || bad=1
if base="$(pr_base)"; then
  if [ "$base" = "unresolved" ]; then
    echo "  FAIL $CAPS:1"; echo "      this PR's base commit is not in the checkout, so a raised cap cannot be seen."; exit 1
  fi
  if git cat-file -e "$base:$CAPS" 2>/dev/null; then
    basedir="$(mktemp -d)"; trap 'rm -rf "$basedir"' EXIT
    export_base "$base" "$basedir" || { echo "  FAIL $CAPS:1"; echo "      could not read the base branch's rules files."; exit 1; }
    not_raised "$(cap_sums "$basedir")" "$(cap_sums "$REPO_ROOT")" || bad=1
  else
    echo "always-loaded-rules-cap-guard: the base branch has no $CAPS yet, nothing to compare with."
  fi
else
  echo "always-loaded-rules-cap-guard: caps are not compared with a base here (not one PR into staging)."
fi
if [ "$bad" -ne 0 ]; then
  cat <<'HELP'
      A rule is its trigger, what to do, and the check that holds it. Put why it
      exists, dates, quotes and measurements in docs/rules-notes/<file>.md, which
      nothing loads. No room left? Shorten another rule in the same PR and move
      its room here (docs/STANDING_RULES.md, "Where a rule goes").
      The total goes up only on Sapir's word.
HELP
  exit 1
fi
echo "always-loaded-rules-cap-guard OK — $total/$LIMIT lines in every session; caps in bytes (all, always-loaded): $(cap_sums "$REPO_ROOT")."
exit 0
