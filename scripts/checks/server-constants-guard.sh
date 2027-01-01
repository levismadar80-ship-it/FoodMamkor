#!/usr/bin/env bash
#
# Purpose:  Fail when frontend/lib/server-constants.json or server-form-constants.json was edited by hand
#           instead of generated from the backend (MEH-2109).
# Does NOT: find a server value that the site typed by hand and never took from
#           these files.
#
# 03/12/2026 (refs MEH-2109) — frontend/lib/server-constants.json is generated
# from the backend (scripts/shared_constants.py). tests/test_shared_constants.py
# catches a stale copy, but pytest does not run on a frontend-only PR, which is
# where a hand edit would come from. This guard runs on every PR with python3
# alone: each file carries a digest of its own values, and a hand edit breaks it.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
python3 scripts/shared_constants.py --verify-hash
