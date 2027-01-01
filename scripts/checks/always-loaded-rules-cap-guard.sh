#!/usr/bin/env bash
#
# Module:   always-loaded-rules-cap-guard.sh
# Purpose:  Keep the working rules from growing back: a size cap in bytes for every
#           rules file, and a total that no PR may raise. It checks four things.
#           Lines: CLAUDE.md plus every `.claude/rules/**/*.md` that no
#              `paths:` narrows (loaded in every session) stay under LIMIT.
#           Bytes: every file in list_rule_files has a row in CAPS and is not
#              longer than it. A file with no row fails, so a new rules file
#              cannot start outside the cap, and neither can an `@file` import.
#           Base: the two sums of caps (all files; always-loaded files) may not be
#              higher than in the base branch. Moving room between files is
#              fine. So when a cap is full, a new rule needs a cut in the same PR.
#           Told: every scoped file in .claude/rules/ is named in CLAUDE.md, whose
#              table says when to read it. Otherwise nobody knows it exists.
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
#           24/12/2026: LIMIT 1,330 -> 200 (Sapir). Everything that serves part of
#           the work is scoped, and CLAUDE.md says at which step to read it.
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

LIMIT=200
RULES_DIR=".claude/rules"
CAPS="scripts/checks/rules-size-caps.tsv"
# --lower leaves this much room, so a one-word fix needs no cut elsewhere.
ROOM=100
# shellcheck source=lib/merge-queue-batch.sh
. scripts/checks/lib/merge-queue-batch.sh
# shellcheck source=lib/pr-base.sh
. scripts/checks/lib/pr-base.sh

# 0 = scoped: closed YAML frontmatter on line 1 whose `paths:` narrows the file.
# An empty list, or a glob that matches everything, narrows nothing.
is_scoped() {
  # awk reads the file itself: with `tr |` in front, awk's early exit could kill
  # tr in the middle of a write, and pipefail then called a scoped file not scoped.
  awk '
    { gsub(/\r/, "") }
    NR == 1 { if ($0 != "---") exit; next }
    # Read to the end: leaving early breaks the pipe under `tr`, and with
    # pipefail a scoped file then counts as always loaded, now and then.
    closed { next }
    /^---[[:space:]]*$/ { closed = 1; next }
    /^[A-Za-z_-]+:/ { inpaths = /^paths:/; line = $0; sub(/^[A-Za-z_-]+:/, "", line) }
    !/^[A-Za-z_-]+:/ { line = $0 }
    inpaths {
      gsub(/[][",\047]/, " ", line)
      n = split(line, w, /[[:space:]]+/)
      for (i = 1; i <= n; i++) {
        if (w[i] == "" || w[i] == "-") continue
        if (w[i] ~ /^#/) break
        globs++
        if (w[i] ~ /^[.\/*]*$/) all = 1
      }
    }
    END { exit !(closed && globs && !all) }' "$1"
}

# Every file that holds working rules an agent loads. AGENTS.md is a symlink to
# CLAUDE.md; docs/rules-history/ holds old copies that nothing loads. A git
# checkout lists what git sees, so an ignored worktree or venv is left out.
list_rule_files() {
  local f
  (
    cd "$1" || exit 1
    if [ -e .git ]; then git ls-files --cached --others --exclude-standard
    else find . \( -type f -o -type l \) | sed 's|^\./||'; fi |
      grep -E '(^|/)CLAUDE(\.local)?\.md$|(^|/)\.claude/rules/.*\.md$|^docs/STANDING_RULES\.md$' |
      grep -v '^docs/rules-history/' | LC_ALL=C sort -u |
      while IFS= read -r f; do [ -f "$f" ] && printf '%s\n' "$f"; done
  )
}

# 0 = <root>/<file> is in every session's context from the start.
loads_always() {
  case "$2" in
    CLAUDE.md | CLAUDE.local.md | .claude/CLAUDE.md) return 0 ;;
    "$RULES_DIR"/*) [ -f "$1/$2" ] && ! is_scoped "$1/$2" ;;
    *) return 1 ;;
  esac
}

# Prints "<lines> <file>" for each always-loaded file under <root>.
always_loaded() {
  local f
  while IFS= read -r f; do
    loads_always "$1" "$f" && echo "$(wc -l < "$1/$f" | tr -d ' ') $f"
  done < <(list_rule_files "$1")
}

# An `@path` outside a code span pulls that file into the context with this one.
imports_of() {
  local root="$1" f="$2" t
  awk '/^[[:space:]]*(```|~~~)/ { code = !code; next } !code { gsub(/`[^`]*`/, ""); print }' "$root/$f" |
    grep -oE '(^|[[:space:](])@[A-Za-z0-9_.~/-]+' | sed 's/^[^@]*@//; s/[.]*$//' |
    while IFS= read -r t; do
      case "$t" in
        '~/'*) echo "$t" ;;
        /*) [ -f "$t" ] && echo "$t" ;;
        *) [ -f "$root/$(dirname "$f")/$t" ] && echo "$t" ;;
      esac
    done
}

bytes_of() { tr -d '\r' < "$1" | wc -c | tr -d ' '; }

cap_of() { awk -F'\t' -v f="$2" '!/^#/ && $2 == f { print $1; exit }' "$1"; }

# "<all> <always-loaded>": the sums of the caps in <root>'s CAPS file. Whether a
# file is always loaded is read from <root>'s own copy, so taking `paths:` off a
# file raises the second sum.
cap_sums() {
  local root="$1" cap f all=0 always=0
  while IFS=$'\t' read -r cap f || [ -n "$cap" ]; do
    case "$cap" in '' | '#'*) continue ;; esac
    all=$(( all + cap ))
    loads_always "$root" "$f" && always=$(( always + cap ))
  done < "$root/$CAPS"
  echo "$all $always"
}

# check_caps <root>: one line per problem, returns 1 if any.
check_caps() {
  local root="$1" f n cap bad=0 files
  [ -r "$root/$CAPS" ] || { echo "  FAIL $CAPS:1"; echo "      the caps file is missing"; return 1; }
  if grep -qvE $'^[1-9][0-9]{0,6}\t[^\t]+$' < <(grep -vE '^(#.*)?$' "$root/$CAPS"); then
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
    if [ -n "$(imports_of "$root" "$f")" ]; then
      echo "  FAIL $f:1"; echo "      imports a file with @, which loads with it and is outside the cap. Link to it instead."; bad=1
    fi
  done <<<"$files"
  while IFS=$'\t' read -r cap f || [ -n "$cap" ]; do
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

# export_base <root> <commit> <dir>: the CAPS file and the rules files of <commit>.
export_base() {
  local f
  while IFS= read -r f; do
    mkdir -p "$3/$(dirname "$f")"; git -C "$1" show "$2:$f" > "$3/$f" || return 1
  done < <(git -C "$1" ls-tree -r --name-only "$2" -- "$RULES_DIR" "$CAPS")
}

# compare_with_base <root> <commit>: returns 1 when <root> raises either sum.
compare_with_base() {
  local dir rc=0
  if ! git -C "$1" cat-file -e "$2:$CAPS" 2>/dev/null; then
    echo "always-loaded-rules-cap-guard: the base branch has no $CAPS yet, nothing to compare with."; return 0
  fi
  dir="$(mktemp -d)"
  if export_base "$1" "$2" "$dir"; then
    not_raised "$(cap_sums "$dir")" "$(cap_sums "$1")" || rc=1
  else
    echo "  FAIL $CAPS:1"; echo "      could not read the base branch's rules files."; rc=1
  fi
  rm -rf "$dir"
  return "$rc"
}

# lower_caps <root>: each cap becomes the size plus ROOM, never more than it was.
lower_caps() {
  local root="$1" cap f n out
  out="$(mktemp)"
  while IFS=$'\t' read -r cap f || [ -n "$cap" ]; do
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

# not_told <root>: scoped rules files that CLAUDE.md never names, one per line.
not_told() {
  local f
  while IFS= read -r f; do
    case "$f" in "$RULES_DIR"/*) ;; *) continue ;; esac
    loads_always "$1" "$f" && continue
    grep -qE "(^|[^a-z-])$(basename "$f" .md)\\.md" "$1/CLAUDE.md" || echo "$f"
  done < <(list_rule_files "$1")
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
  check "a scoped file CLAUDE.md does not name" "$RULES_DIR/scoped.md" "$(not_told "$tmp")"
  printf 'read `unscoped.md`\n' > "$tmp/CLAUDE.md"; check "another name that ends the same" "$RULES_DIR/scoped.md" "$(not_told "$tmp")"
  printf 'read `scoped.md`\n' > "$tmp/CLAUDE.md"; check "a scoped file CLAUDE.md names" "" "$(not_told "$tmp")"
  # anchored to the repo (MEH-1909): the real rules dir yields files, and the
  # scoped workflow.md is left out while security.md (the deny-list) is in.
  out="$(always_loaded "$REPO_ROOT")"
  check "repo: security.md counted" "yes" "$(grep -q ' .claude/rules/security.md$' <<<"$out" && echo yes || echo no)"
  check "repo: workflow.md (scoped) not counted" "no" "$(grep -q ' .claude/rules/workflow.md$' <<<"$out" && echo yes || echo no)"
  # bytes: a small repo of its own, one change at a time
  local r="$tmp/r" sums
  fresh() {
    rm -rf "$r"; mkdir -p "$r/$RULES_DIR/sub" "$r/docs/rules-history/old" "$r/scripts/checks" "$r/frontend/e2e"
    printf '0123456789' | tee "$r/CLAUDE.md" "$r/$RULES_DIR/plain.md" "$r/$RULES_DIR/sub/deep.md" "$r/docs/STANDING_RULES.md" \
      "$r/frontend/e2e/CLAUDE.md" "$r/docs/rules-history/old/CLAUDE.md" > /dev/null
    printf -- '---\npaths: [a/**]\n---\nx' > "$r/$RULES_DIR/scoped.md"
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
  for n in ten 010 18446744073709551626; do
    fresh; sed -i.bak "s/^10\(.CLAUDE\)/$n\1/" "$r/$CAPS"; check "a cap written as $n" "fail yes" "$(verdict) $(grep -q 'a row is not' <<<"$(check_caps "$r")" && echo yes || echo no)"
  done
  fresh; sed -i.bak 's/^\(10.CLAUDE\)/#\1/' "$r/$CAPS"; check "a commented-out row is no row" fail "$(verdict)"
  fresh; printf '%s' "$(cat "$r/$CAPS")" > "$r/$CAPS.n"; cat "$r/$CAPS.n" > "$r/$CAPS"
  check "no newline at the end: last row summed" "90 30" "$(cap_sums "$r")"
  lower_caps "$r"; check "no newline at the end: --lower keeps the last row" 10 "$(cap_of "$r/$CAPS" frontend/e2e/CLAUDE.md)"
  fresh; mkdir -p "$r/frontend/.claude/rules"; printf 'x' > "$r/frontend/.claude/rules/x.md"; check "a nested .claude/rules file" fail "$(verdict)"
  fresh; printf 'x' > "$r/docs/big.md"; ln -s ../../docs/big.md "$r/$RULES_DIR/link.md"; check "a symlinked rules file" fail "$(verdict)"
  fresh; printf 'x' > "$r/.claude/CLAUDE.md"; printf '5\t.claude/CLAUDE.md\n' >> "$r/$CAPS"
  check ".claude/CLAUDE.md is always loaded" "pass 95 35" "$(verdict) $(cap_sums "$r")"
  fresh; printf 'x' > "$r/a.md"; printf '@a.md' > "$r/CLAUDE.md"; check "an @import" fail "$(verdict)"
  printf '`@a.md`' > "$r/CLAUDE.md"; check "an @path in a code span" pass "$(verdict)"
  for n in 'paths: ["**"]\n---' 'paths:\n  - "**/*"\n---' 'paths:\n---' 'paths: [a/**]'; do
    fresh; printf -- "---\n$n\nx" > "$r/$RULES_DIR/scoped.md"; check "not narrowed by ${n//$'\n'/ }" "90 70" "$(cap_sums "$r")"
  done
  fresh; sed -i.bak 's/^10\(.*plain\)/11\1/' "$r/$CAPS"
  check "a cap raised against the base" fail "$(not_raised "$sums" "$(cap_sums "$r")" > /dev/null && echo pass || echo fail)"
  fresh; sed -i.bak -e 's/^10\(.*plain\)/15\1/' -e 's/^10\(.*deep\)/5\1/' "$r/$CAPS"
  check "room moved between two files" pass "$(not_raised "$sums" "$(cap_sums "$r")" > /dev/null && echo pass || echo fail)"
  fresh; printf 'x' > "$r/$RULES_DIR/scoped.md"
  check "paths: taken off a file" fail "$(not_raised "$sums" "$(cap_sums "$r")" > /dev/null && echo pass || echo fail)"
  fresh; printf '0' > "$r/$RULES_DIR/plain.md"; ROOM=2 lower_caps "$r"
  check "--lower goes down, never up" "3 10" "$(cap_of "$r/$CAPS" "$RULES_DIR/plain.md") $(cap_of "$r/$CAPS" CLAUDE.md)"
  # a real repo: what git ignores is not listed, and the comparison runs end to end
  fresh; printf 'venv/\n' > "$r/.gitignore"; mkdir "$r/venv"; printf 'x' > "$r/venv/CLAUDE.md"
  git -C "$r" init -q && git -C "$r" add -A && git -C "$r" -c user.name=t -c user.email=t@example.com -c commit.gpgsign=false -c core.hooksPath=/dev/null commit -qm t
  check "an ignored CLAUDE.md needs no row" pass "$(verdict)"
  check "same caps as the base commit" pass "$(compare_with_base "$r" HEAD > /dev/null && echo pass || echo fail)"
  sed -i.bak 's/^10\(.*plain\)/11\1/' "$r/$CAPS"
  check "a cap raised against the base commit" fail "$(compare_with_base "$r" HEAD > /dev/null && echo pass || echo fail)"
  # a branch name must not skip the comparison (the caller's `any-name`)
  git -C "$r" checkout -q -- . && n="$(git -C "$r" rev-parse HEAD)"
  git -C "$r" -c user.name=t -c user.email=t@example.com -c commit.gpgsign=false update-ref HEAD \
    "$(git -C "$r" -c user.name=t -c user.email=t@example.com commit-tree 'HEAD^{tree}' -p "$n" -p "$(git -C "$r" -c user.name=t -c user.email=t@example.com commit-tree 'HEAD^{tree}' -p "$n" -m side)" -m merge)"
  for f in feature/x feature/rules-train feature/x-backmerge-1; do
    check "caps are compared on $f" "$n" "$(cd "$r" && GITHUB_EVENT_NAME=pull_request GITHUB_BASE_REF=staging GITHUB_HEAD_REF="$f" pr_base any-name)"
  done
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

untold="$(not_told "$REPO_ROOT")"
if [ -n "$untold" ]; then
  echo "  FAIL CLAUDE.md:1"
  echo "      not named in CLAUDE.md «Which rules to read, and when»: $(tr '\n' ' ' <<<"$untold")"
  echo "      Say there at which step to read it, or nobody will."; exit 1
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
if base="$(pr_base any-name)"; then
  if [ "$base" = "unresolved" ]; then
    echo "  FAIL $CAPS:1"; echo "      this PR's base commit is not in the checkout, so a raised cap cannot be seen."; exit 1
  fi
  compare_with_base "$REPO_ROOT" "$base" || bad=1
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
