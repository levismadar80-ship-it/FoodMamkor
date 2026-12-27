#!/usr/bin/env bash
#
# Module:   undo-and-way-guard.sh
# Purpose:  Fail when a message after an action names a place on the site with
#           no button that goes there, or when a screen removes something at
#           once with no «ביטול» and no question first (MEH-3135: the heart did
#           both, 26/12/2026, with 12 more places like it).
# Touches:  nothing. Reads frontend/{app,components,lib} and messages/he.json.
# Does NOT: press the buttons (frontend/__tests__/RemovalUndo.test.jsx does);
#           see the scanner's header for its blind spots.
# Related:  scripts/checks/lib/undo_and_way.mjs (scanner + self-test) ·
#           frontend/lib/offer-undo.js (the undo to use) · docs/DESIGN.md.
# History:  MEH-3135 (creation).
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1
node scripts/checks/lib/undo_and_way.mjs --self-test || { echo "undo-and-way: self-test failed, the result is void."; exit 1; }
[ "${1:-}" = "--self-test" ] && exit 0
exec node scripts/checks/lib/undo_and_way.mjs
