#!/usr/bin/env bash
#
# Module:   time-words-guard
# Purpose:  A NEW text in he.json with «השנה», «בקרוב», «לאחרונה» and the like
#           and no date: it turns false by itself. The logic and its self-test
#           live in lib/time_words.py, the allowed ones in time-words.tsv.
# Does NOT: read a date that is written and has passed, or words that are not in
#           its list.
# History:  MEH-4467 (30/12/2026).
#
# USAGE  bash scripts/checks/time-words-guard.sh
set -uo pipefail
exec python3 "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/time_words.py"
