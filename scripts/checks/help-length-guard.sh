#!/usr/bin/env bash
#
# Module:   help-length-guard
# Purpose:  A NEW line longer than 14 words printed on a screen instead of behind
#           a «?»: explanations on owner, admin and form screens, and every line
#           on a customer screen, toasts and errors included. Not the pages people
#           come to read. The logic and its self-test live in lib/help_length.py.
# Does NOT: see a text typed in code, or how long a line is once its values are
#           filled in.
# History:  MEH-4237 follow-up (Sapir 23/12/2026: «איך תמנע מזה לקרות שוב»).
#
# USAGE
#   bash scripts/checks/help-length-guard.sh                    # self-test, then the gate
#   bash scripts/checks/help-length-guard.sh --update-baseline  # shrink; refuses new lines without --accept-new
#   bash scripts/checks/help-length-guard.sh --self-test        # fixtures only
set -uo pipefail
PY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/help_length.py"
if [ "$#" -eq 0 ]; then
  python3 "$PY" --self-test || exit 1
fi
exec python3 "$PY" "$@"
