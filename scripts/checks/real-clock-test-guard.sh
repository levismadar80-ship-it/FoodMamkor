#!/usr/bin/env bash
#
# Module:   real-clock-test-guard.sh
# Purpose:  A NEW unit-test file that reads the real clock (site: Date.now,
#           new Date(); server: the day or the hour of now, see below)
#           must also freeze it (freezegun / time_machine / monkeypatch of the
#           clock; vi.useFakeTimers / setSystemTime / a Date spy), or carry
#           `guard-ok: <reason>`. Files that already do it are listed in
#           real-clock-test-baseline.txt and may stay; the list may only shrink.
# Touches:  nothing — reads tests/ and frontend/__tests__.
#           Server tests: until MEH-4467 this looked in backend/tests, a folder
#           that does not exist, so no Python test was ever checked. 333 of them
#           call utc_now() only to add or take away days, which holds at any
#           hour; what breaks at night is the day or the hour OF now, in UTC or
#           on the server's clock. So for Python the finding is date.today(),
#           and now().date() / .weekday() / .hour / .replace(hour=…) and the
#           like. israel_today() and israel_now() are the way to ask. No Python
#           file is in the baseline.
# Does NOT: parse code, or look at E2E specs (their seed runs on the server's
#           clock; see 57-order-journey's evening fix, #6890). A frozen test
#           can still be wrong; this only stops the time-of-day class of red.
# Related:  scripts/checks/README.md (contract), real-clock-test-baseline.txt.
# History:  MEH-4440, 19/12/2026 (Topaz, «תתקן את הכל»): tests that passed in
#           the morning failed after 19:00 Israel (6728's unit test, the
#           57-order-journey seed) and pushed PRs out of the merge queue.
#           Freezing time in tests is the standard fix (freezegun, Vitest
#           fake timers); this guard keeps new tests from adding to the debt.
# Usage:    scripts/checks/real-clock-test-guard.sh [--update-baseline | --self-test]
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1
BASELINE=scripts/checks/real-clock-test-baseline.txt
PY_NOW='date\.today\(|(now\([^()]*\)|utcnow\(\))\.((date|weekday|isoweekday|strftime|time|astimezone)\(|(hour|minute|day|month)\b|replace\([^)]*\b(hour|minute|day)=)'
PY_FROZEN='freezegun|freeze_time|time_machine|monkeypatch\.setattr\([^)]*(now|today|clock|time)'
JS_NOW='Date\.now\(|new Date\(\)'
JS_FROZEN='useFakeTimers|setSystemTime|spyOn\(Date|spyOn\(globalThis, "Date"'

offenders() {
  local f
  for f in tests/**/*.py; do
    [ -f "$f" ] || continue
    # A line that quotes date.today() in a comment or in `backticks` is prose.
    grep -qE "$PY_NOW" < <(grep -vE '^[[:space:]]*#|`' "$f") || continue
    grep -qE "$PY_FROZEN|guard-ok:" "$f" && continue
    echo "$f"
  done
  for f in frontend/__tests__/*.js frontend/__tests__/*.jsx frontend/__tests__/*.ts frontend/__tests__/*.tsx; do
    [ -f "$f" ] || continue
    grep -qE "$JS_NOW" "$f" || continue
    grep -qE "$JS_FROZEN|guard-ok:" "$f" && continue
    echo "$f"
  done
}
shopt -s globstar nullglob

self_test() {
  local tmp got want
  tmp="$(mktemp -d)"; mkdir -p "$tmp/tests/sub" "$tmp/frontend/__tests__"
  printf 'assert date.today() == x\n' > "$tmp/tests/test_today.py"
  printf 'assert utc_now().weekday() == 2\n' > "$tmp/tests/sub/test_weekday.py"
  printf 'late = datetime.now(UTC).replace(hour=22)\n' > "$tmp/tests/test_replace.py"
  printf 'soon = utc_now() + timedelta(days=3)\nx = utc_now().replace(microsecond=0)\n' > "$tmp/tests/test_ok_add.py"
  printf '# never date.today() here\n' > "$tmp/tests/test_ok_comment.py"
  printf 'from freezegun import freeze_time\nassert date.today() == x\n' > "$tmp/tests/test_ok_frozen.py"
  printf 'x = date.today()  # guard-ok: only printed\n' > "$tmp/tests/test_ok_marked.py"
  printf 'expect(new Date().getHours()).toBe(3);\n' > "$tmp/frontend/__tests__/a.test.js"
  printf 'vi.useFakeTimers();\nnew Date();\n' > "$tmp/frontend/__tests__/ok.test.js"
  got="$(cd "$tmp" && offenders | sort | tr '\n' ' ')"
  rm -rf "$tmp"
  want="frontend/__tests__/a.test.js tests/sub/test_weekday.py tests/test_replace.py tests/test_today.py "
  # The folders it reads must hold tests, or it is silent for the wrong reason.
  for d in tests frontend/__tests__; do
    compgen -G "$d/*test*" >/dev/null || { echo "$d:1: real-clock-test-guard: no test file there; the guard looks in the wrong place"; return 1; }
  done
  [ "$got" = "$want" ] || { echo "real-clock-test-guard: self-test FAIL — wanted [$want], got [$got]"; return 1; }
}
self_test || exit 1
[ "${1:-}" = "--self-test" ] && { echo "real-clock-test-guard: self-test PASS"; exit 0; }
now=$(offenders | sort -u)
if [ "${1:-}" = "--update-baseline" ]; then
  printf '%s\n' "$now" > "$BASELINE"; echo "real-clock-test-guard: baseline written ($(wc -l < "$BASELINE") files)"; exit 0
fi
[ -f "$BASELINE" ] || { echo "real-clock-test-guard: FAIL — $BASELINE is missing"; exit 1; }
new=$(comm -23 <(printf '%s\n' "$now") <(sort -u "$BASELINE") | sed '/^$/d')
if [ -n "$new" ]; then
  while read -r f; do
    line=$(grep -nE "$PY_NOW|$JS_NOW" "$f" | head -1 | cut -d: -f1)
    echo "$f:${line:-1}: reads the real clock without freezing it. Freeze time (freezegun / time_machine / monkeypatch the clock; vi.useFakeTimers + vi.setSystemTime), or add 'guard-ok: <reason>'."
  done <<<"$new"
  echo "real-clock-test-guard: FAIL — $(wc -l <<<"$new") new test file(s) depend on the time of day (MEH-4440)"
  exit 1
fi
stale=$(comm -13 <(printf '%s\n' "$now") <(sort -u "$BASELINE") | sed '/^$/d')
if [ -n "$stale" ]; then
  sed "s#^#$BASELINE:1: no longer reads the real clock, or is gone: #" <<<"$stale"
  echo "real-clock-test-guard: FAIL — $(wc -l <<<"$stale") stale line(s); run --update-baseline (MEH-4467)"
  exit 1
fi
echo "real-clock-test-guard: OK — $(printf '%s\n' "$now" | sed '/^$/d' | wc -l) baselined file(s), no new ones"
