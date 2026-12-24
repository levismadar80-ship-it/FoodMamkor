#!/usr/bin/env bash
#
# Module:   owner-word-guard
# Purpose:  An owner reads one word for what she has here, «אתר», never «עמוד»
#           or «דף» (ADR-049). Reads the owner texts of he.json and the emails
#           listed in owner-word.json.
# Touches:  nothing.
# Does NOT: see customer texts, the terms, admin screens, English, or WhatsApp
#           templates. A sentence that should keep «עמוד» gets a line with its
#           reason under "exceptions" in owner-word.json.
# Related:  scripts/checks/owner_word.py (also swaps the word), ADR-049.
#
# USAGE  bash scripts/checks/owner-word-guard.sh [--self-test]
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
PY="$(command -v python3 || command -v python)"
if [ "${1:-}" = "--self-test" ]; then exec "$PY" scripts/checks/owner_word.py --self-test; fi
exec "$PY" scripts/checks/owner_word.py check
