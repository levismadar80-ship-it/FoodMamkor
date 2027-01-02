#!/usr/bin/env bash
#
# Module:   print-failed-pages.sh
# Purpose:  After a Playwright run, print to the job log what the page showed in
#           every attempt that failed, one that passed on retry included, and
#           the site server's own errors. The report files hold this too, but a
#           cloud thread cannot download them, and some jobs keep them only when
#           the whole run is red. Three Safari tests that passed only on retry
#           (1/1/2027) could not be explained because of it.
# Touches:  nothing; reads frontend/test-results and the server log.
# Does NOT: decide whether the run passed: it always exits 0. Print
#           an email, a phone number or a long token (the log is public).
# Related:  .github/workflows/e2e.yml · tests/test_print_failed_pages.py
# History:  MEH-4821 (creation).
#
# USAGE  bash scripts/ci/print-failed-pages.sh <test-results dir> [server log]
set -uo pipefail

results="${1:?usage: print-failed-pages.sh <test-results dir> [server log]}"
server_log="${2:-}"
MAX_PAGES=8
MAX_LINES=250

# The log is public and some runs read staging: an email, a phone number and a
# long token become a word, and a workflow command in the page's text stays text.
clean() {
  sed -E \
    -e 's/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/[email]/g' \
    -e 's/(\+?972|0)[-. ]?[0-9]{1,2}[-. ]?[0-9]{3}[-. ]?[0-9]{4}/[phone]/g' \
    -e 's/[A-Za-z0-9_-]{32,}/[token]/g' \
    -e 's/^::/ ::/; s/^##\[/ ##[/'
}

mapfile -t pages < <(find "$results" -name error-context.md 2>/dev/null | sort)
echo "failed attempts with a page to show: ${#pages[@]}"
for page in "${pages[@]:0:MAX_PAGES}"; do
  echo "::group::$(basename "$(dirname "$page")")"
  head -n "$MAX_LINES" "$page" | clean
  echo "::endgroup::"
done
[ "${#pages[@]}" -le "$MAX_PAGES" ] || echo "$((${#pages[@]} - MAX_PAGES)) more are not printed"

[ -n "$server_log" ] || exit 0
if [ ! -s "$server_log" ]; then
  echo "server log: $server_log is empty or missing"
  exit 0
fi
echo "::group::errors the site server logged"
grep -nE -A4 '⨯|Error:|digest' "$server_log" | tail -n 80 | clean
echo "::endgroup::"
exit 0
