#!/usr/bin/env bash
#
# Module:   button-destinations-guard
# Purpose:  Two buttons to the same page with two different labels. The logic
#           and its self-test live in lib/button_destinations.py, the allowed
#           second labels and their reasons in button-destinations.tsv.
# History:  MEH-4821 (1/1/2027).
#
# USAGE  bash scripts/checks/button-destinations-guard.sh [--list | --self-test]
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# A small tree in a temp folder, holding a copy of this guard, so the real
# detection code runs on it.
self_test() {
  local out rc
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  mkdir -p "$tmp/scripts/checks/lib" "$tmp/frontend/messages" "$tmp/frontend/app" "$tmp/frontend/components"
  cp "$HERE/button-destinations-guard.sh" "$tmp/scripts/checks/"
  cp "$HERE/lib/button_destinations.py" "$tmp/scripts/checks/lib/"
  : > "$tmp/scripts/checks/button-destinations.tsv"
  echo '{"a": {"go": "לחנויות", "see": "גלו חנויות"}}' > "$tmp/frontend/messages/he.json"

  run() { out="$(bash "$tmp/scripts/checks/button-destinations-guard.sh" 2>&1)"; rc=$?; }
  fail() { echo "button-destinations-guard: self-test FAIL, $1 (exit $rc): $out"; return 1; }
  caught() { run; [ "$rc" = 1 ] && grep -qF -- "$2" <<<"$out" || fail "not caught: $1"; }
  # Enough buttons for the guard to agree it read the screens.
  { echo 'const t = useTranslations("a");'
    for i in $(seq 30); do echo "<Link href=\"/p$i\" className={buttonLook()}>{t(\"go\")}</Link>"; done
  } > "$tmp/frontend/app/page.jsx"
  printf 'const t = useTranslations("a");\n<Button href="/p1">{t("go")}</Button>\n' > "$tmp/frontend/components/Card.jsx"
  run; [ "$rc" = 0 ] || { fail "one label for each page was refused"; return 1; }
  printf 'const t = useTranslations("a");\n<Button href="/p1">{t("see")}</Button>\n' > "$tmp/frontend/components/Card.jsx"
  caught "two labels to one page" "/p1 is called by 2 names" || return 1

  echo "button-destinations-guard: self-test PASS"
}

if [ "${1:-}" = "--self-test" ]; then
  self_test
  exit $?
fi
exec python3 "$HERE/lib/button_destinations.py" "$@"
