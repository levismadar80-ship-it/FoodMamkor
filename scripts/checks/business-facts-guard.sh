#!/usr/bin/env bash
#
# Module:   business-facts-guard.sh
# Purpose:  Fail when a file starts to work out a fact about a business from the
#           raw field (price, hours, vacation, stock, …) instead of asking the
#           one owner that knows every rule that changes it (MEH-4821).
# Touches:  nothing; --update-baseline rewrites business-facts-baseline.tsv, and
#           only ever shrinks it.
# Does NOT: check that the answer is right (the two OneAnswerEverywhere tests
#           do), or the screens where a business edits its own fields.
# Related:  scripts/checks/lib/business_fact_readers.py (the scanner and its
#           self-test), scripts/checks/business-facts.json (facts and owners).
# History:  MEH-4821 (Sapir 01/01/2027).
#
# CONTROL: the self-test runs first, on every call.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
exec python3 scripts/checks/lib/business_fact_readers.py "$@"
