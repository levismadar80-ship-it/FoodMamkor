#!/usr/bin/env bash
#
# Module:   copy-repeat-guard
# Purpose:  A NEW repeat inside frontend/messages/he.json: a string that says
#           the same word pair twice, or a description that only restates its
#           title. The logic and its self-test live in lib/copy_repeat.py;
#           the rendered half (the same copy shown 3+ times on one page) is
#           frontend/e2e/flows/68-repeated-copy.spec.ts.
# Does NOT: read emails, WhatsApp or a whole screen: one key of he.json at a
#           time.
# History:  MEH-4451 (Sapir 08/12/2026: «בכללי האתר יכול להיות כפילויות שלא
#           באמת צריך»).
#
# USAGE
#   bash scripts/checks/copy-repeat-guard.sh                    # self-test, then the gate
#   bash scripts/checks/copy-repeat-guard.sh --update-baseline  # regenerate (only shrinks in review)
#   bash scripts/checks/copy-repeat-guard.sh --self-test        # fixtures only
set -uo pipefail
PY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/copy_repeat.py"
if [ "$#" -eq 0 ]; then
  python3 "$PY" --self-test || exit 1
fi
exec python3 "$PY" "$@"
