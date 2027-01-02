#!/usr/bin/env bash
#
# Module:   guards-self-test.sh
# Purpose:  Run the `--self-test` of every guard in this folder, and refuse a
#           new guard that has none. A self-test plants the mistake the guard
#           exists for and checks that the guard goes red. On 01/01/2027 108 of
#           141 guards had one and about 80 of them were run by nobody, so a
#           guard could stop catching and stay green. Planting the mistakes by
#           hand that day found five that caught nothing (MEH-4467).
# Touches:  nothing; each self-test works in its own temp folder.
# Does NOT: judge whether the planted mistake is the right one. Skips a guard
#           whose normal run starts with `self_test || exit`, because run-all.sh
#           has just run that.
# Related:  guards-without-self-test.txt (the old ones that have none; each was
#           shown to go red by hand on 01/01/2027; the list only shrinks).
# Usage:    scripts/checks/guards-self-test.sh [--self-test | <folder>]
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SELF="$(basename "${BASH_SOURCE[0]}")"

# In its code, or named in its header by a guard that hands "$@" to a script.
has_self_test() {
  # Not a pipe into grep -q: with pipefail the first grep dies of SIGPIPE now and then.
  grep -qE -- '^[[:space:]]*([^#[:space:]].*)?--self-test' "$1" ||
    { grep -qE -- '--self-test' "$1" && grep -qF '"$@"' "$1"; }
}
runs_it_itself() { grep -qE '^self_test( [^|]*)?\|\| *(exit|\{)' "$1"; }

# Names in the folder that have no self-test and no line in the list, and lines
# of the list that are no longer true.
list_problems() { # <folder>
  local f name list="$1/guards-without-self-test.txt"
  for f in "$1"/*.sh; do
    name="$(basename "$f")"
    case "$name" in run-all.sh | "$SELF") continue ;; esac
    if has_self_test "$f"; then
      grep -qxF "$name" "$list" 2>/dev/null && echo "$list:1: $name has a --self-test now; take it off the list"
    elif ! grep -qxF "$name" "$list" 2>/dev/null; then
      echo "$f:1: no --self-test. Add one that plants the mistake this guard is for and checks that it is caught"
    fi
  done
  while read -r name; do
    case "$name" in '' | '#'*) continue ;; esac
    [ -f "$1/$name" ] || echo "$list:1: $name is gone; take it off the list"
  done < "$list"
}

run_all_tests() { # <folder>: one line per self-test that did not pass
  local f out
  out="$(mktemp -d)"
  for f in "$1"/*.sh; do
    [ "$(basename "$f")" = "$SELF" ] || [ "$(basename "$f")" = run-all.sh ] && continue
    has_self_test "$f" && ! runs_it_itself "$f" && printf '%s\0' "$f"
  done | xargs -0 -r -n 1 -P "${GUARD_JOBS:-$(nproc 2>/dev/null || echo 2)}" bash -c '
    for v in ${!GITHUB_@}; do unset "$v"; done
    name="$(basename "$2")"
    timeout 120 bash "$2" --self-test > "$1/$name.out" 2>&1 </dev/null
    echo "$?" > "$1/$name.rc"' _ "$out"
  for f in "$out"/*.out; do
    [ -f "$f" ] || continue
    echo x >> "$out/ran"
    [ "$(cat "${f%.out}.rc" 2>/dev/null)" = 0 ] && continue
    echo "$1/$(basename "$f" .out):1: its self-test failed, so a green result from it means nothing:"
    # The cases that failed are seldom the last lines; say them by name.
    # What a failed case printed about itself sits under it, indented by six.
    { awk '/\[XX\]/{on=1;print;next} on&&/^      /{print;next} {on=0}' "$f" | head -40; grep -E '^ *(FAIL|not ok)|FAIL(ED)?[: ]' "$f" | grep -vE '\[ok\]|^ *ok ' | head -8; echo '--- its last lines:'; tail -3 "$f"; } | sed 's/^/    /'
  done
  RAN="$out/ran"
}

check() { # <folder>
  local problems
  problems="$(list_problems "$1")"
  run_all_tests "$1" > "${TMP_REPORT:=$(mktemp)}"
  COUNT="$(wc -l < "$RAN" 2>/dev/null || echo 0)"
  [ -n "$problems" ] && printf '%s\n' "$problems"
  cat "$TMP_REPORT"
  [ -z "$problems" ] && [ ! -s "$TMP_REPORT" ]
}

self_test() {
  local tmp out
  tmp="$(mktemp -d)"
  printf '[ "$1" = "--self-test" ] && exit 0\n' > "$tmp/good.sh"
  printf 'exit 0\n' > "$tmp/old.sh"
  printf 'self_test() { :; }\nself_test || exit 1\n[ "$1" = "--self-test" ] && exit 9\n' > "$tmp/runs-its-own.sh"
  printf 'old.sh\n' > "$tmp/guards-without-self-test.txt"
  out="$(bash "${BASH_SOURCE[0]}" "$tmp")" || { echo "self-test FAIL: a healthy folder was refused: $out"; return 1; }
  grep -q ' 1 self-test' <<<"$out" || { echo "self-test FAIL: wanted one self-test run: $out"; return 1; }
  printf '# Usage: new.sh --self-test\nexit 0\n' > "$tmp/new.sh"
  printf 'echo broke; [ "$1" = "--self-test" ] && exit 1\n' > "$tmp/quiet.sh"
  printf 'old.sh\ngood.sh\ngone.sh\n' > "$tmp/guards-without-self-test.txt"
  out="$(bash "${BASH_SOURCE[0]}" "$tmp")" && { echo "self-test FAIL: a folder with four problems passed"; return 1; }
  for want in 'new.sh:1: no --self-test' 'quiet.sh:1: its self-test failed' 'good.sh has a --self-test now' 'gone.sh is gone'; do
    grep -qF -- "$want" <<<"$out" || { echo "self-test FAIL: not reported: $want"; return 1; }
  done
  rm -rf "$tmp"
}

[ "${1:-}" = "--self-test" ] && { self_test && echo "guards-self-test: self-test PASS"; exit $?; }
if [ -n "${1:-}" ]; then
  check "$1"; rc=$?
else
  self_test || exit 1
  check "$HERE"; rc=$?
fi
if [ "$rc" -ne 0 ]; then echo "guards-self-test: FAIL (MEH-4467)"; exit 1; fi
echo "guards-self-test: OK, $COUNT self-test(s) passed"
