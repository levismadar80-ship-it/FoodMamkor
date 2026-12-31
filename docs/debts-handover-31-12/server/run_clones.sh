#!/usr/bin/env bash
# The whole duplicates step on a clean tree. From the repo root.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd backend
python "$here/common_columns.py"
python "$here/clone_edits.py"
ruff check -q --fix --select F401 app; ruff format -q app; ruff check -q app
cd ..
git add backend/app
python "$here/lower_clones.py"
