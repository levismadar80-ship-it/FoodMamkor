#!/usr/bin/env bash
#
# Module:   city-compare-guard.sh
# Purpose:  Fail when code compares a town or a phone as plain text, so a row
#           saved in another spelling or notation is missed. The rule and its
#           blind spots are in scripts/checks/lib/city_compare.py.
# Touches:  nothing. Reads backend/app and frontend/{app,components,lib}.
# History:  MEH-4467 (creation).
set -uo pipefail
exec python3 "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/city_compare.py" "$@"
