#!/usr/bin/env bash
#
# Module:   unwired-route-guard.sh
# Purpose:  fail when a backend route has no caller in frontend/ and is not in
#           unwired-route-baseline.txt with a reason — a server feature with no
#           button on the site (MEH-3523). The same for a request field no
#           screen sends, listed in unwired-field-baseline.txt (MEH-4467).
# Touches:  nothing — reads files and prints.
# Does NOT: own the frontend/backend diff: that is run_static() in
#           scripts/check_api_contract.py. Implementation + self-test:
#           scripts/checks/lib/unwired_routes.py and unwired_fields.py.
# History:  MEH-3523 (creation, 2026-11-20); MEH-4467 (fields, 26/12/2026).
#
# USAGE
#   bash scripts/checks/unwired-route-guard.sh              # check
#   bash scripts/checks/unwired-route-guard.sh --self-test  # prove it discriminates
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

LIBS="scripts/checks/lib/unwired_routes.py scripts/checks/lib/unwired_fields.py"

if [ "${1:-}" = "--self-test" ]; then
  rc=0
  for lib in $LIBS; do python3 "$lib" --self-test || rc=1; done
  exit "$rc"
fi
rc=0
for lib in $LIBS; do
  # Preflight: a broken classifier must not pass silently.
  if ! out="$(python3 "$lib" --self-test)"; then
    echo "$lib:1: self-test failed — every result of this guard is void"
    echo "$out"
    exit 1
  fi
  python3 "$lib" || rc=1
done
[ "$rc" -eq 0 ] && echo "unwired-route-guard: PASS"
exit "$rc"
