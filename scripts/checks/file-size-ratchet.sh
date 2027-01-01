#!/usr/bin/env bash
#
# Module:   file-size-ratchet.sh
# Purpose:  Keep source files small enough for an AI agent (and a person) to
#           read whole. A source file that is NOT in the baseline may not pass
#           LIMIT lines (fail). A file already in the baseline may not grow
#           past its frozen count (warning only, pre-launch) — and when it
#           shrinks, lower its number in the baseline.
#           And a PR may not add more than GROWTH_MAX lines, net, to a source
#           file that ends up over GROWTH_OVER lines: until 23/12/2026 a file could
#           climb from 1,000 to 1,499 with nothing said, and five backend files
#           had reached the limit that way (Sapir: «כל מה שחסר אצלנו תתקן»).
#           Warns until GROWTH_BLOCK_FROM, then fails. When the lines must stay
#           (a revert, say), a comment `growth-ok: <why>` added to the file in
#           the same PR allows that PR alone: it must be a line the PR adds.
# Touches:  nothing — reads tracked files, prints file:line, exits 0/1.
# Does NOT: count alembic revisions (outside backend/app) or generated
#           files (frontend/lib/generated/). Tests and scripts are counted
#           since 20/11/2026 (list_tests_and_scripts). Does not force anyone to split a file
#           they are not touching.
# Related:  scripts/checks/file-size-baseline.txt, .claude/rules/code-execution.md
#           § File size.
# History:  13/11/2026 — created (AI-friendliness review, thread
#           "לבדוק אם הקוד נוח לעבודה עם AI").
#
# CONTROL: --self-test builds a fake 1,501-line file and requires a red.

set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

LIMIT=1500
BASELINE="scripts/checks/file-size-baseline.txt"
# 20 lines leaves room for a field or a prop. Measured 23/12/2026 on the 77 open
# PRs: 28 grow a file over 1,000 lines, 4 of them by more than 20.
GROWTH_OVER=1000
GROWTH_MAX=20
GROWTH_BLOCK_FROM="2026-12-30"
# shellcheck source=lib/merge-queue-batch.sh
. scripts/checks/lib/merge-queue-batch.sh
# Whose growth to judge: one PR's (pr_base says when that has an answer).
# shellcheck source=lib/pr-base.sh
. scripts/checks/lib/pr-base.sh

list_sources() {
  git ls-files 'backend/app/*.py' 'frontend/app/*' 'frontend/components/*' 'frontend/lib/*' 'frontend/hooks/*' \
    | grep -E '\.(py|js|jsx|ts|tsx|mjs)$' \
    | grep -vE '(^|/)(__tests__|tests?|e2e)/|\.test\.|\.spec\.|^frontend/lib/generated/' || true
}

# list_tests_and_scripts — test files and scripts, under the same LIMIT
# (20/11/2026: Sapir's "I blocked this — how did it happen?"; the guard had
# covered product source only, and 11 test/script files had passed 1,500).
list_tests_and_scripts() {
  git ls-files 'tests/*.py' 'frontend/__tests__/*' 'frontend/e2e/*' 'scripts/*' 'backend/scripts/*' \
    | grep -E '\.(py|js|jsx|ts|tsx|mjs|cjs|sh)$' || true
}

# check <file-list-on-stdin> — prints violations, returns 1 on a fail
check() {
  local fail=0 f n base
  # All lines are counted in one go: a process or three for each of 6,000 files took 40 s.
  while IFS=$'\t' read -r n base f; do
    if [ "$base" != "-" ]; then
      if [ "$n" -gt "$base" ]; then
        echo "WARNING: $f:1: grew to $n lines (baseline $base). Extract the part you are changing instead of adding to it."
      fi
    else
      if grep -q 'guard-ok:' < <(sed -n '1,3p' "$f"); then continue; fi
      echo "$f:1: $n lines > $LIMIT — split it (one module per job) before it lands."
      fail=1
    fi
  done < <({ xargs -d '\n' wc -l 2>/dev/null || true; } | awk -v limit="$LIMIT" -v baseline="$BASELINE" '
    BEGIN { while ((getline row < baseline) > 0) { split(row, col, " "); if (col[2] != "") frozen[col[2]] = col[1] } }
    { n = $1; f = $0; sub(/^ *[0-9]+ /, "", f) }
    f == "total" { next }
    f in frozen { print n "\t" frozen[f] "\t" f; next }
    n > limit { print n "\t-\t" f }')
  return $fail
}

# stale_rows — baseline lines whose file is gone or fits LIMIT again (MEH-4467)
stale_rows() {
  local base f
  while read -r base f; do
    case "$base" in "" | \#*) continue ;; esac
    if [ -f "$f" ] && [ "$(wc -l <"$f" | tr -d ' ')" -gt "$LIMIT" ]; then continue; fi
    echo "$BASELINE:1: $f is gone or under $LIMIT lines, delete its line"
  done <"$BASELINE"
}

# growth <base> — the source files over GROWTH_OVER that HEAD makes longer by
# more than GROWTH_MAX. A file with no copy in the base (new or renamed) is
# judged by LIMIT alone.
growth() {
  local base="$1" add del f n
  while IFS=$'\t' read -r add del f; do
    [ -n "$f" ] && [ "$add" != "-" ] || continue
    [ $((add - del)) -gt "$GROWTH_MAX" ] || continue
    n=$(git show "HEAD:$f" 2>/dev/null | wc -l | tr -d ' ')
    [ "$n" -gt "$GROWTH_OVER" ] || continue
    git cat-file -e "$base:$f" 2>/dev/null || continue
    if grep -qE '^\+.*growth-ok: [^[:space:]]' <<<"$(git diff "$base" HEAD -- "$f")"; then continue; fi
    echo "$f:1: this change adds $((add - del)) lines to a file that now has $n. Put the new part in a file of its own and import it."
  done
}

# judge_growth <named files> <today> — prints them, returns 1 from the blocking day
judge_growth() {
  [ -n "$1" ] || return 0
  if [[ "$2" < "$GROWTH_BLOCK_FROM" ]]; then
    echo "WARNING (blocks from $GROWTH_BLOCK_FROM): more than $GROWTH_MAX lines added to a file over $GROWTH_OVER:"; printf '%s\n' "$1"; return 0
  fi
  echo "more than $GROWTH_MAX lines added to a file over $GROWTH_OVER:"; printf '%s\n' "$1"; return 1
}

if [ "${1:-}" = "--self-test" ]; then
  tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
  seq 1 $((LIMIT + 1)) >"$tmp/big.py"; seq 1 10 >"$tmp/small.py"
  if echo "$tmp/big.py" | check >/dev/null; then echo "self-test FAIL: oversize file passed"; exit 1; fi
  if ! echo "$tmp/small.py" | check >/dev/null; then echo "self-test FAIL: small file failed"; exit 1; fi
  # growth path: a baselined file that grew must WARN (uppercase token run-all.sh reads) and pass
  BASELINE="$tmp/baseline.txt"; echo "1500 $tmp/big.py" >"$BASELINE"
  out="$(echo "$tmp/big.py" | check)" || { echo "self-test FAIL: baselined growth failed instead of warning"; exit 1; }
  grep -q '^WARNING: ' <<<"$out" || { echo "self-test FAIL: baselined growth printed no WARNING"; exit 1; }
  [ -z "$(stale_rows)" ] || { echo "self-test FAIL: a file still over the limit was called stale"; exit 1; }
  echo "1600 $tmp/small.py" >>"$BASELINE"; echo "1600 $tmp/gone.py" >>"$BASELINE"
  [ "$(stale_rows | wc -l)" -eq 2 ] || { echo "self-test FAIL: a shrunk and a deleted file were not both called stale"; exit 1; }
  # growth: a real little repo, so the git calls are the ones CI makes
  (
    cd "$tmp"; git init -q r; cd r; mkdir -p x
    commit() { git add -A; git -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -qm "$1"; }
    seq 1 1200 >x/big.py; seq 1 1200 >x/small-add.py; seq 1 990 >x/crosses.py; seq 1 300 >x/short.py; seq 1 1001 >x/excused.py; commit base
    base="$(git rev-parse HEAD)"
    { echo "# growth-ok: a revert"; seq 1 1100; } >x/excused.py; seq 1 1221 >x/big.py; seq 1 1220 >x/small-add.py; seq 1 1011 >x/crosses.py; seq 1 900 >x/short.py; seq 1 1300 >x/new.py; commit change
    git diff --numstat --no-renames "$base" HEAD | growth "$base" | cut -d: -f1 | tr '\n' ' '
  ) >"$tmp/grew"
  [ "$(cat "$tmp/grew")" = "x/big.py x/crosses.py " ] || { echo "self-test FAIL: growth named '$(cat "$tmp/grew")', expected big.py and crosses.py only"; exit 1; }
  for ref in main feature/meh-1-train-9 feature/meh-1-admin-train feature/meh-1-backmerge-v1; do
    if GITHUB_EVENT_NAME=pull_request GITHUB_BASE_REF=staging GITHUB_HEAD_REF="$ref" pr_base >/dev/null; then echo "self-test FAIL: $ref holds many PRs and was judged as one"; exit 1; fi
  done
  echo '{"pull_request":{"user":{"login":"mergify[bot]"}}}' >"$tmp/event"
  if GITHUB_EVENT_NAME=pull_request GITHUB_BASE_REF=staging GITHUB_HEAD_REF=mergify/merge-queue/a GITHUB_EVENT_PATH="$tmp/event" pr_base >/dev/null; then echo "self-test FAIL: a Mergify batch was judged as one PR"; exit 1; fi
  [ "$(cd "$tmp/r" && GITHUB_EVENT_NAME=pull_request GITHUB_BASE_REF=staging GITHUB_HEAD_REF=feature/meh-1-x pr_base)" = "unresolved" ] || { echo "self-test FAIL: a PR checkout with no base commit was not called unresolved"; exit 1; }
  { out="$(judge_growth "x/big.py" 2026-12-29)" && grep -q '^WARNING ' <<<"$out"; } || { echo "self-test FAIL: no warning the day before the date"; exit 1; }
  if judge_growth "x/big.py" 2026-12-30 >/dev/null; then echo "self-test FAIL: growth passed on the blocking day"; exit 1; fi
  if GITHUB_EVENT_NAME=pull_request GITHUB_BASE_REF=main GITHUB_HEAD_REF=staging pr_base >/dev/null; then echo "self-test FAIL: a release was judged as one PR"; exit 1; fi
  echo "self-test: every case behaved"; exit 0
fi

[ -f "$BASELINE" ] || { echo "$BASELINE:1: baseline missing"; exit 1; }
files="$(list_sources)"
count=$(printf '%s\n' "$files" | grep -c . || true)
[ "$count" -gt 100 ] || { echo "file-size-ratchet: listed only $count source files — the listing is broken, every pass is void"; exit 1; }
for root in backend/app/ frontend/app/ frontend/components/ frontend/lib/ frontend/hooks/; do
  grep -q "^$root" <<<"$files" || { echo "file-size-ratchet: no file listed under $root — the listing is broken, every pass is void"; exit 1; }
done
tfiles="$(list_tests_and_scripts)"
tcount=$(printf '%s\n' "$tfiles" | grep -c . || true)
[ "$tcount" -gt 500 ] || { echo "file-size-ratchet: listed only $tcount test/script files — the listing is broken, every pass is void"; exit 1; }
for root in tests/ frontend/__tests__/ frontend/e2e/ scripts/ backend/scripts/; do
  grep -q "^$root" <<<"$tfiles" || { echo "file-size-ratchet: no file listed under $root — the listing is broken, every pass is void"; exit 1; }
done
bad=0
printf '%s\n%s\n' "$files" "$tfiles" | check || bad=1
old="$(stale_rows)"
[ -z "$old" ] || { printf '%s\n' "$old"; bad=1; }

self="$REPO_ROOT/scripts/checks/file-size-ratchet.sh"
"$self" --self-test >/dev/null || { "$self" --self-test; echo "file-size-ratchet: its own self-test failed, so a clean result would mean nothing"; exit 1; }
if base="$(pr_base)"; then
  if [ "$base" = "unresolved" ]; then
    echo "file-size-ratchet: this PR's base commit is not in the checkout, so growth cannot be judged"; exit 1
  fi
  grown="$(git -c core.quotePath=false diff --numstat --no-renames "$base" HEAD -- | awk -F'\t' 'NR==FNR { src[$0] = 1; next } $3 in src' <(printf '%s\n' "$files") - | growth "$base")"
  judge_growth "$grown" "${FILE_GROWTH_TODAY:-$(date -u +%F)}" || bad=1
else
  echo "file-size-ratchet: growth is not judged here (not a PR of its own into staging, or origin/staging is missing)"
fi

[ "$bad" = 0 ] || exit 1
echo "file-size-ratchet: $count source + $tcount test/script files, none new over $LIMIT lines"
