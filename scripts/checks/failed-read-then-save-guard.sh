#!/usr/bin/env bash
#
# Module:   failed-read-then-save-guard.sh
# Purpose:  Fail when a screen that saves a whole record back swallows a
#           failed read of it: the blank form it then shows erases the record
#           on Save (MEH-3625, five screens on 23/12/2026).
# Touches:  nothing. Reads frontend/{app,components,lib}.
# Does NOT: check that Save is locked (NoSaveAfterFailedLoad.test.jsx runs the
#           screens); see the scanner's header for its blind spots.
# Related:  scripts/checks/lib/failed_read_then_save.mjs (scanner + self-test).
# History:  MEH-3625 (creation).
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1
node scripts/checks/lib/failed_read_then_save.mjs --self-test || { echo "failed-read-then-save: self-test failed, the result is void."; exit 1; }
[ "${1:-}" = "--self-test" ] && exit 0
exec node scripts/checks/lib/failed_read_then_save.mjs
