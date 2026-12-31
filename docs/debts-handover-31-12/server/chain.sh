#!/usr/bin/env bash
# The whole server-debt work on a clean checkout of staging, one commit per kind of debt.
#   bash chain.sh [mypy cache dir]     from the repo root; stops at the first thing that does not fit.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; cache="${1:-/tmp/server-debt-mypy}"; out="$(mktemp -d)"
export TEST_DATABASE_URL="${TEST_DATABASE_URL:-postgresql://postgres:postgres@localhost:5432/mehamakor_test}"
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-local}" PYTHONHASHSEED=0
dump() { (cd backend && PYTHONPATH=. python "$here/schema_dump.py" 2>/dev/null > "$out/schema_$1"; PYTHONPATH=. python "$here/routes_dump.py" 2>/dev/null | grep -v '\[INFO\]' > "$out/routes_$1"); }
same() { cmp "$out/$1_before" "$out/$1_after" && echo "$1: identical"; }
dump before
(cd backend && bash "$here/run_all.sh" "$cache")
git add backend/app docs/data/retention.tsv tests/test_meh2952_is_test_guards.py scripts/checks/market-hardcode-baseline.txt
dump after; same schema; same routes
git commit -q -F "$here/msg1.txt"
mkdir "$out/t1" "$out/t2"; git archive HEAD backend/app | tar x -C "$out/t1"
bash "$here/run_moves.sh"
dump after; same schema; same routes
git commit -q -F "$here/msg2.txt"
git archive HEAD backend/app | tar x -C "$out/t2"; python "$here/bodies_same.py" "$out/t1" "$out/t2" --check | tail -1
bash "$here/run_clones.sh"
git add scripts/checks/clone-baseline.txt
dump after; same routes
# only the SQLite spelling of now() may differ: the site and its tests run on Postgres
bad="$(diff "$out/schema_before" "$out/schema_after" | grep '^[<>]' | grep -vE 'DATETIME DEFAULT (\(now\(\)\)|CURRENT_TIMESTAMP) NOT NULL' || true)"
[ -z "$bad" ] || { echo "schema changed"; echo "$bad"; exit 1; }
echo "schema: identical on Postgres"
(cd backend && mypy --cache-dir "$cache" | tail -1)
git commit -q -F "$here/msg3.txt"
texts() { (cd backend && PYTHONPATH=. python "$here/same_text.py" 2>/dev/null | grep -E '^[a-z]+ [0-9]+ [0-9a-f]{16}$' > "$out/texts_$1"); }
texts before
python "$here/market_values.py"
texts after; same texts
dump after; same routes
git commit -q -F "$here/msg4.txt"
git status --short; git log --oneline -4
