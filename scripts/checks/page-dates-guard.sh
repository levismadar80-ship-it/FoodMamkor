#!/usr/bin/env bash
#
# Module:   page-dates-guard
# Purpose:  FAIL when a page's text changed and its «עודכן» date did not
#           (MEH-4459, Sapir 08/12/2026: «כל תאריך עדכון» comes from the code,
#           never a hand-written month). The dates live in
#           frontend/lib/page-dates.json; scripts/page-dates.mjs owns them.
# Does NOT: see a text of the page that comes from the server or from another
#           file than the script lists.
# Touches:  nothing: runs `node scripts/page-dates.mjs --check` (or, with
#           --self-test, the same script on a copy in a temp dir).
# Fix:      node scripts/page-dates.mjs --write
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

self_test() {
  local tmp pass=0
  tmp="$(mktemp -d)"
  mkdir -p "$tmp/scripts" "$tmp/frontend/messages" "$tmp/frontend/lib"
  cp "$ROOT/scripts/page-dates.mjs" "$tmp/scripts/"
  cp "$ROOT/frontend/messages/he.json" "$ROOT/frontend/messages/en.json" "$tmp/frontend/messages/"
  cp "$ROOT/frontend/lib/page-dates.json" "$tmp/frontend/lib/"
  node "$tmp/scripts/page-dates.mjs" --check >/dev/null 2>&1 \
    && { pass=$((pass+1)); echo "  ok 1  the repo's dates match their text"; } \
    || echo "  FAIL 1  --check is red on the unchanged repo"
  # A changed privacy sentence must turn it red, and --write must turn it green.
  python3 - "$tmp/frontend/messages/he.json" <<'PY'
import json, sys
p = sys.argv[1]; d = json.load(open(p, encoding="utf-8"))
d["privacy"]["self_test_line"] = "שורה חדשה במדיניות"
json.dump(d, open(p, "w", encoding="utf-8"), ensure_ascii=False)
PY
  if node "$tmp/scripts/page-dates.mjs" --check >/dev/null 2>&1; then
    echo "  FAIL 2  a changed privacy text passed --check"
  else
    pass=$((pass+1)); echo "  ok 2  a changed privacy text fails --check"
  fi
  node "$tmp/scripts/page-dates.mjs" --write >/dev/null 2>&1
  node "$tmp/scripts/page-dates.mjs" --check >/dev/null 2>&1 \
    && { pass=$((pass+1)); echo "  ok 3  --write stamps the changed page and --check is green again"; } \
    || echo "  FAIL 3  --write did not fix it"
  # A new meta description is search-result text, not page text: still green.
  python3 - "$tmp/frontend/messages/he.json" <<'PY'
import json, sys
p = sys.argv[1]; d = json.load(open(p, encoding="utf-8"))
d["terms"]["meta_description"] = "תיאור חדש לתוצאות החיפוש"
json.dump(d, open(p, "w", encoding="utf-8"), ensure_ascii=False)
PY
  node "$tmp/scripts/page-dates.mjs" --check >/dev/null 2>&1 \
    && { pass=$((pass+1)); echo "  ok 4  a new meta description does not move the date"; } \
    || echo "  FAIL 4  a meta description change failed --check"
  rm -rf "$tmp"
  echo "self-test: $pass/4"
  [ "$pass" -eq 4 ]
}

case "${1:-}" in
  --self-test) self_test; exit $? ;;
  "") cd "$ROOT" && node scripts/page-dates.mjs --check ;;
  *) echo "usage: $0 [--self-test]" >&2; exit 2 ;;
esac
