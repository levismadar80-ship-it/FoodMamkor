#!/usr/bin/env bash
#
# Module:   ci-catalog-guard.sh
# Purpose:  Fail when docs/CI_CATALOG.md no longer matches .github/workflows/
#           plus docs/ci/catalog.tsv: a workflow with no row, a row for a file
#           that is gone, or a stale generated table; and when a script in
#           scripts/checks/ has no `Purpose:` line or is not executable
#           (MEH-4226).
# Does NOT: check the `state` column against GitHub (that needs the network:
#           python scripts/ci/ci_catalog.py --live), or that the hand-written
#           Hebrew is true. tests/test_ci_catalog.py holds the parser itself;
#           this guard exists because Repo guards run on every PR, while the
#           pytest leg skips a PR that touches only docs/ or scripts/.
# Related:  scripts/ci/ci_catalog.py, tests/test_ci_catalog.py
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
if ! python3 scripts/ci/ci_catalog.py --check; then
  echo "::error::docs/CI_CATALOG.md or docs/ci/catalog.tsv is out of date (see above). Run: python scripts/ci/ci_catalog.py"
  exit 1
fi
echo "ci-catalog-guard: OK"
