#!/usr/bin/env bash
#
# Purpose:  Fail when a living doc names a repo file that does not exist
#           (MEH-4260).
#
# MEH-4260 — a living doc must not name a file that does not exist.
#
# Runs scripts/checks/doc_paths_check.py over the docs people and agents work
# from today (its LIVING list). History docs are out on purpose. It checks
# that each backticked repo path resolves; it does NOT claim the prose is
# true. The checker runs a fixture self-test first and voids the run if the
# fixture does not go red.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
exec python3 -I "$ROOT/scripts/checks/doc_paths_check.py" "$ROOT"
