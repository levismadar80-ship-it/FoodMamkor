#!/usr/bin/env bash
#
# Module:   text-numbers-guard
# Purpose:  A number in a text a person reads («עד 4MB», «24 שעות לפני») that no
#           row of text-numbers.tsv ties to the code enforcing it, or that the
#           code no longer says. Site, server, emails and WhatsApp. The logic
#           and its self-test live in lib/text_numbers.py.
# History:  MEH-4821 (01/01/2027).
#
# USAGE  bash scripts/checks/text-numbers-guard.sh [--self-test]
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# A small tree in a temp folder, holding a copy of this guard, so the real
# detection code runs on it.
self_test() {
  local out rc
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  mkdir -p "$tmp/scripts/checks/lib" "$tmp/frontend/messages" "$tmp/frontend/__tests__" "$tmp/backend/app"
  cp "$HERE/text-numbers-guard.sh" "$tmp/scripts/checks/"
  cp "$HERE/lib/text_numbers.py" "$HERE/lib/shown_texts.py" "$tmp/scripts/checks/lib/"
  : > "$tmp/frontend/__tests__/TextFactsMatchCode.test.js"
  printf 'n.*\t4MB\tbackend/app/constants.py::MAX_BYTES\n' > "$tmp/scripts/checks/text-numbers.tsv"

  run() { out="$(bash "$tmp/scripts/checks/text-numbers-guard.sh" 2>&1)"; rc=$?; }
  fail() { echo "text-numbers-guard: self-test FAIL, $1 (exit $rc): $out"; return 1; }
  caught() { run; [ "$rc" = 1 ] && grep -qF -- "$2" <<<"$out" || fail "not caught: $1"; }
  # he <text>: enough numbers and promises for the guard to agree it read the
  # texts, and one extra text.
  he() {
    { echo '{"n": {'; for i in $(seq 101); do echo "  \"k$i\": \"עד 4MB\","; done; echo '  "z": ""}, "d": {'
      for i in $(seq 30); do echo "  \"k$i\": \"תוך 3 ימי עסקים\","; done
      echo "  \"z\": \"\"}, \"x\": \"$1\"}"; } > "$tmp/frontend/messages/he.json"
  }
  # code <megabytes>: what the server enforces.
  code() { printf 'REPLY_BUSINESS_DAYS = 3\nMAX_BYTES = %s * 1024 * 1024\n' "$1" > "$tmp/backend/app/constants.py"; }
  code 4; he "שלום"; run; [ "$rc" = 0 ] || { fail "numbers that match the code were refused"; return 1; }
  he "אפשר לבטל עד 24 שעות לפני"
  caught "a number on the site with no row" $'x\t«24 שעות» has no row' || return 1
  he "שלום"; echo 'BODY = "הקישור תקף 7 ימים"' > "$tmp/backend/app/mail.py"
  caught "a number in an email with no row" $'backend/app/mail.py\t«7 ימים» has no row' || return 1
  : > "$tmp/backend/app/mail.py"; code 5
  caught "a number the code no longer says" "the text says «4MB»" || return 1

  echo "text-numbers-guard: self-test PASS"
}

if [ "${1:-}" = "--self-test" ]; then
  self_test
  exit $?
fi
exec python3 "$HERE/lib/text_numbers.py"
