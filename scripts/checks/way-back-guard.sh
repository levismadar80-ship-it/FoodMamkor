#!/usr/bin/env bash
#
# Module:   way-back-guard
# Purpose:  The button beside a red button says «חזרה», never «ביטול» or «לא».
#           The logic and its self-test live in lib/way_back.py.
# History:  MEH-4821 (1/1/2027).
#
# USAGE  bash scripts/checks/way-back-guard.sh
set -uo pipefail
exec python3 "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/way_back.py" "$@"
