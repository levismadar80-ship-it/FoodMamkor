#!/usr/bin/env bash
# The whole models step on a clean tree. From backend/:  bash run_all.sh [mypy cache dir]
# Before it: python schema_dump.py > before.txt ; after it the same dump must be byte-identical.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cache="${1:-.mypy_cache}"
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-local}" PYTHONHASHSEED=0
tidy() { ruff check -q --fix --select F401 app; ruff format -q app; }
python "$here/models_to_mapped.py" 2>/dev/null | tail -1
tidy
python "$here/move_classes.py"
tidy
python "$here/strip_unused_ignores.py" "$cache" | sed -n 1p
python "$here/type_only_edits.py"
tidy
(cd .. && python "$here/reader_edits.py" && ruff format -q tests/test_meh2952_is_test_guards.py)
ruff check . --extend-exclude alembic/versions
mypy --cache-dir "$cache" | tail -5
