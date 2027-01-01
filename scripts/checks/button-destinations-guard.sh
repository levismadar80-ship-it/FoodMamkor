#!/usr/bin/env bash
#
# Module:   button-destinations-guard
# Purpose:  Two buttons to the same page with two different labels. The logic
#           and its self-test live in lib/button_destinations.py, the allowed
#           second labels and their reasons in button-destinations.tsv.
# History:  MEH-4821 (1/1/2027).
#
# USAGE  bash scripts/checks/button-destinations-guard.sh [--list]
set -uo pipefail
exec python3 "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/button_destinations.py" "$@"
