#!/usr/bin/env bash
#
# Module:   action-words-guard
# Purpose:  A text in he.json that says a common action («save», «saving»,
#           «close», «saving failed») in other words than the rest of the site.
#           The logic and its self-test live in lib/action_words.py, the
#           wordings in action-words.tsv.
# History:  MEH-4821 (1/1/2027).
#
# USAGE  bash scripts/checks/action-words-guard.sh [--fix | --self-test]
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# A small tree in a temp folder, holding a copy of this guard, so the real
# detection code runs on it.
self_test() {
  local out rc
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  mkdir -p "$tmp/scripts/checks/lib" "$tmp/frontend/messages"
  cp "$HERE/action-words-guard.sh" "$HERE/action-words.tsv" "$tmp/scripts/checks/"
  cp "$HERE/lib/action_words.py" "$tmp/scripts/checks/lib/"

  run() { out="$(bash "$tmp/scripts/checks/action-words-guard.sh" 2>&1)"; rc=$?; }
  fail() { echo "action-words-guard: self-test FAIL, $1 (exit $rc): $out"; return 1; }
  caught() { run; [ "$rc" = 1 ] && grep -qF -- "$2" <<<"$out" || fail "not caught: $1"; }
  # Enough texts for the guard to agree it read the file, and one extra line.
  he() {
    { echo '{'; for i in $(seq 1000); do echo "  \"k$i\": \"טקסט\","; done
      echo "  \"x\": \"$1\""; echo '}'; } > "$tmp/frontend/messages/he.json"
  }
  he "שמירה"; run; [ "$rc" = 0 ] || { fail "a healthy he.json was refused"; return 1; }
  local word
  for word in "שמרו" "שומרים…" "סגרו" "השמירה נכשלה. נסו שוב."; do
    he "$word"; caught "«$word»" "$word  ->" || return 1
  done

  echo "action-words-guard: self-test PASS"
}

if [ "${1:-}" = "--self-test" ]; then
  self_test
  exit $?
fi
exec python3 "$HERE/lib/action_words.py" "$@"
