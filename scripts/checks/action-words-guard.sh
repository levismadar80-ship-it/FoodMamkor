#!/usr/bin/env bash
#
# Module:   action-words-guard
# Purpose:  A text in he.json that says a common action («save», «saving»,
#           «close», «saving failed») in other words than the rest of the site.
#           The logic and its self-test live in lib/action_words.py, the
#           wordings in action-words.tsv.
# History:  MEH-4821 (1/1/2027).
#
# USAGE  bash scripts/checks/action-words-guard.sh [--fix]
set -uo pipefail
exec python3 "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/action_words.py" "$@"
