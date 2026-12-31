#!/usr/bin/env bash
#
# Module:   email-copy-inline-guard
# Purpose:  A NEW email wording written inside the code that sends it, instead of
#           in a *_copy.py file. The logic and its self-test live in
#           lib/email_copy_inline.py.
# Does NOT: read log lines or API errors, or judge the words themselves.
# History:  MEH-4467 (Sapir 31/12/2026: «לגבי מה שכתבת שפחות טוב תתקן»).
#
# USAGE
#   bash scripts/checks/email-copy-inline-guard.sh                    # self-test, then the gate
#   bash scripts/checks/email-copy-inline-guard.sh --update-baseline  # shrink
#   bash scripts/checks/email-copy-inline-guard.sh --self-test        # fixtures only
set -uo pipefail
PY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/email_copy_inline.py"
if [ "$#" -eq 0 ]; then
  python3 "$PY" --self-test || exit 1
fi
exec python3 "$PY" "$@"
