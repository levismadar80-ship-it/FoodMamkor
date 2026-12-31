#!/usr/bin/env bash
#
# Module:   one-wording-guard
# Purpose:  One wording for one action: a second text for the same failure,
#           button or waiting line on the site, and an email whose subject
#           starts with the brand or whose greeting or sign-off differs.
#           Sapir 31/12/2026: «מאשרת תתקן הכל בצורה יעילה וחכמה».
# Touches:  nothing. Reads through the --check of the two scripts below.
# Does NOT: judge a new text for a new action, or read WhatsApp templates.
# Related:  scripts/codemods/uniform_words.py, scripts/codemods/email_tone.py,
#           docs/COPY_STYLE.md §8.
# History:  MEH-4467 (creation).
#
# USAGE
#   bash scripts/checks/one-wording-guard.sh
#
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
rc=0
python3 scripts/codemods/uniform_words.py --check || rc=1
python3 scripts/codemods/email_tone.py --check || rc=1
[ "$rc" = 0 ] || echo "::error::a second wording for the same thing. Fix: run the named script without --check (uniform_words.py takes --write)."
exit "$rc"
