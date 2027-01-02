#!/usr/bin/env bash
#
# Module:   time-words-guard
# Purpose:  A NEW text, on the site or sent by the server, with «השנה», «בקרוב», «לאחרונה» and the like
#           and no date: it turns false by itself. The logic and its self-test
#           live in lib/time_words.py, the allowed ones in time-words.tsv.
# History:  MEH-4467 (30/12/2026).
#
# USAGE  bash scripts/checks/time-words-guard.sh
set -uo pipefail
exec python3 "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/time_words.py"
