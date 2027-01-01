#!/usr/bin/env bash
#
# Module:   text-numbers-guard
# Purpose:  A number in a text a person reads («עד 4MB», «24 שעות לפני») that no
#           row of text-numbers.tsv ties to the code enforcing it, or that the
#           code no longer says. Site, server, emails and WhatsApp. The logic
#           and its self-test live in lib/text_numbers.py.
# History:  MEH-4821 (01/01/2027).
#
# USAGE  bash scripts/checks/text-numbers-guard.sh
set -uo pipefail
exec python3 "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/text_numbers.py"
