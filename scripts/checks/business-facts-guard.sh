#!/usr/bin/env bash
#
# Module:   business-facts-guard.sh
# Purpose:  Fail when a file starts to work out a fact about a business from the
#           raw field (price, hours, vacation, stock, …) instead of asking the
#           one owner that knows every rule that changes it (MEH-4821).
# Touches:  nothing; --update-baseline rewrites business-facts-baseline.tsv, and
#           only ever shrinks it.
# Does NOT: check that the answer is right (the two OneAnswerEverywhere tests
#           do), or the screens where a business edits its own fields.
# Related:  scripts/checks/lib/business_fact_readers.py (the scanner and its
#           self-test), scripts/checks/business-facts.json (facts and owners).
# History:  MEH-4821 (Sapir 01/01/2027).
#
# CONTROL: the self-test runs first, on every call.
# USAGE  bash scripts/checks/business-facts-guard.sh [--update-baseline | --self-test]
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# A small tree in a temp folder, holding a copy of this guard, so the real
# detection code runs on it.
self_test() {
  local out rc
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  mkdir -p "$tmp/scripts/checks/lib" "$tmp/frontend/lib" "$tmp/backend/app"
  cp "$HERE/business-facts-guard.sh" "$HERE/business-facts.json" "$tmp/scripts/checks/"
  cp "$HERE/lib/business_fact_readers.py" "$tmp/scripts/checks/lib/"
  : > "$tmp/scripts/checks/business-facts-baseline.tsv"
  # The guard asks git for the files, and wants every owner to exist.
  unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
  git init -q "$tmp"
  local owner
  python3 -c 'import json, sys
for fact in json.load(open(sys.argv[1], encoding="utf-8"))["facts"]:
    print(*fact["owners"], sep="\n")' "$tmp/scripts/checks/business-facts.json" |
    while read -r owner; do mkdir -p "$tmp/$(dirname "$owner")"; : > "$tmp/$owner"; done

  run() { out="$(bash "$tmp/scripts/checks/business-facts-guard.sh" 2>&1)" && rc=0 || rc=$?; }
  fail() { echo "business-facts-guard: self-test FAIL, $1 (exit $rc): $out"; return 1; }
  caught() { run; [ "$rc" = 1 ] && grep -qF -- "$2" <<<"$out" || fail "not caught: $1"; }
  echo 'export const text = (p) => priceNow(p, new Date());' > "$tmp/frontend/lib/screen.js"
  run; [ "$rc" = 0 ] || { fail "a file that asks the owner was refused"; return 1; }
  echo 'export const text = (p) => p.price_min;' > "$tmp/frontend/lib/screen.js"
  caught "the site reads the raw price" "frontend/lib/screen.js: reads price_min" || return 1
  echo 'export const text = (p) => p.name;' > "$tmp/frontend/lib/screen.js"
  echo 'hours = producer.opening_hours' > "$tmp/backend/app/mail.py"
  caught "the server reads the raw hours" "backend/app/mail.py: reads opening_hours" || return 1

  echo "business-facts-guard: self-test PASS"
}

if [ "${1:-}" = "--self-test" ]; then
  self_test
  exit $?
fi
cd "$HERE/../.."
exec python3 scripts/checks/lib/business_fact_readers.py "$@"
