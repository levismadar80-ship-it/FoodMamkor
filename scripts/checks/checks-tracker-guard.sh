#!/usr/bin/env bash
#
# Module:   checks-tracker-guard.sh
# Purpose:  Every page has a row in the record of what was checked
#           (docs/checks/rows/), and a row says «passed» only with a date, a
#           commit and evidence. Sapir 24/12/2026: «שלא נפספס כלום».
# Touches:  nothing; reads the tree, writes stdout.
# Does NOT: say what is overdue (a date would redden PRs that did not cause it;
#           recurring-checks.yml does, weekly), or see a new state that is only
#           in the browser: status values from the database are held by
#           tests/test_checks_tracker_values.py, the rest by the reviewer.
# Related:  scripts/ops/check_tracker.py (the checks and their self-test),
#           docs/checks/README.md, features-route-guard.sh (same page list).
# History:  24/12/2026 (creation). A missing page warns until BLOCK_FROM in
#           check_tracker.py, then blocks; a broken row blocks from the start.

set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1

python3 scripts/ops/check_tracker.py --self-test || { echo "checks-tracker-guard: SELF-TEST FAILED."; exit 1; }
[ "${1:-}" = "--self-test" ] && exit 0
python3 scripts/ops/check_tracker.py validate
