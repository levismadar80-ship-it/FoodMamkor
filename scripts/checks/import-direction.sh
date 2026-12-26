#!/usr/bin/env bash
#
# Module:   import-direction.sh
# Purpose:  Warn when a PR adds an import that points the wrong way: a service
#           that imports a route, a ui/ part that imports a feature, a component
#           that imports a page. Such code works, but it was put in the wrong
#           place, and the next one copies it.
# Touches:  nothing. Reads backend/app and frontend/{app,components,lib}.
# Does NOT: fail a PR (warn only until the list is worked down), or see code put
#           in the wrong place with no import; the rule-5a reviewer asks that.
# Related:  scripts/checks/lib/import_direction.py (rules, scanner, self-test),
#           scripts/checks/import-direction-baseline.txt (what exists today),
#           clone-ratchet.sh (copies), one-owner-per-job.sh (a second owner).
# History:  MEH-4467 (creation, Sapir 25/12/2026).
#
# CONTROL: the self-test runs first; it must catch each wrong import in a fake
# tree and stay quiet on the right ones, or every result is void.
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1
python3 scripts/checks/lib/import_direction.py --self-test || { echo "import-direction: self-test failed, so every result below is void."; exit 1; }
[ "${1:-}" = "--self-test" ] && exit 0
exec python3 scripts/checks/lib/import_direction.py "$@"
