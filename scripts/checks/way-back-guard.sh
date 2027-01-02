#!/usr/bin/env bash
#
# Module:   way-back-guard
# Purpose:  The button beside a red button says «חזרה», never «ביטול» or «לא».
#           The logic and its self-test live in lib/way_back.py.
# History:  MEH-4821 (1/1/2027).
#
# USAGE  bash scripts/checks/way-back-guard.sh [--self-test]
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# A small tree in a temp folder, holding a copy of this guard, so the real
# detection code runs on it.
self_test() {
  local out rc
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  mkdir -p "$tmp/scripts/checks/lib" "$tmp/frontend/messages" "$tmp/frontend/app" "$tmp/frontend/components"
  cp "$HERE/way-back-guard.sh" "$tmp/scripts/checks/"
  cp "$HERE/lib/way_back.py" "$HERE/lib/button_destinations.py" "$tmp/scripts/checks/lib/"
  echo '{"a": {"del": "מחיקה", "back": "חזרה", "cancel": "ביטול", "no": "לא"}}' > "$tmp/frontend/messages/he.json"

  run() { out="$(bash "$tmp/scripts/checks/way-back-guard.sh" 2>&1)"; rc=$?; }
  fail() { echo "way-back-guard: self-test FAIL, $1 (exit $rc): $out"; return 1; }
  caught() { run; [ "$rc" = 1 ] && grep -qF -- "$2" <<<"$out" || fail "not caught: $1"; }
  # pair <key>: a red button and the one beside it.
  pair() { printf '<Button variant="danger">{t("del")}</Button>\n<Button variant="outlined">{t("%s")}</Button>\n<p>x</p>\n' "$1"; }
  # Enough pairs for the guard to agree it read the screens.
  { echo 'const t = useTranslations("a");'; for i in $(seq 10); do pair back; done; } > "$tmp/frontend/app/page.jsx"
  run; [ "$rc" = 0 ] || { fail "«חזרה» beside a red button was refused"; return 1; }
  local key word
  for key in cancel:ביטול no:לא; do
    word="${key#*:}"
    { echo 'const t = useTranslations("a");'; pair "${key%:*}"; } > "$tmp/frontend/components/Dialog.jsx"
    caught "«$word» beside a red button" "components/Dialog.jsx  $word" || return 1
  done

  echo "way-back-guard: self-test PASS"
}

if [ "${1:-}" = "--self-test" ]; then
  self_test
  exit $?
fi
exec python3 "$HERE/lib/way_back.py" "$@"
