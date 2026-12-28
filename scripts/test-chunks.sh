#!/usr/bin/env bash
#
# Module:   test-chunks.sh
# Purpose:  Run a long backend test list in chunks, each chunk's result saved
#           to a file, so a stopped run (time limit, container reset, a
#           database that went down) loses one chunk, and running the same
#           command again continues where it stopped.
# Does NOT: pick tests by itself beyond `--related` (scripts/test_related.py
#           does that), or run frontend tests (vitest related is fast enough).
# Related:  scripts/test_related.py; .claude/rules/testing.md «Running the
#           tests a change affects».
# History:  MEH-4443 (16/12: a 610-file related run hit a time limit at 36%
#           and was lost; a second one ran against a stopped Postgres and
#           reported nothing).
#
# USAGE  bash scripts/test-chunks.sh --related            [--size 80] [--out DIR]
#        bash scripts/test-chunks.sh --list tests.txt     [--size 80] [--out DIR]
#        Needs TEST_DATABASE_URL for the Postgres tests, as pytest does.
#        Exit 0 only when every chunk ran and none failed.
set -uo pipefail

ROOT="$(git rev-parse --show-toplevel)" || exit 2
cd "$ROOT" || exit 2
size=80; out=""; list=""; related=0
while [ $# -gt 0 ]; do
  case "$1" in
    --related) related=1; shift ;;
    --list) list=$2; shift 2 ;;
    --size) size=$2; shift 2 ;;
    --out) out=$2; shift 2 ;;
    *) echo "test-chunks: unknown argument $1" >&2; exit 2 ;;
  esac
done
branch="$(git branch --show-current | tr '/' '_')"
out="${out:-/tmp/test-chunks/$branch}"
mkdir -p "$out"
PY="${PYTHON:-backend/.venv/bin/python}"

if [ ! -f "$out/list.txt" ]; then
  if [ "$related" -eq 1 ]; then
    "$PY" scripts/test_related.py --list 2>/dev/null | awk '$1=="pytest"{print $2}' > "$out/list.txt"
  elif [ -f "$list" ]; then
    cp "$list" "$out/list.txt"
  else
    echo "test-chunks: give --related or --list FILE" >&2; exit 2
  fi
  split -l "$size" -d -a 3 "$out/list.txt" "$out/chunk_"
fi
echo "test-chunks: $(wc -l < "$out/list.txt") test files in $(ls "$out"/chunk_[0-9][0-9][0-9] | wc -l) chunks, results in $out"

# A run against a stopped database errors in setup and reports no result;
# check before each chunk instead of finding out at the end.
db_up() {
  [ -z "${TEST_DATABASE_URL:-}" ] && return 0
  command -v pg_isready >/dev/null || return 0
  pg_isready -q -d "$TEST_DATABASE_URL"
}

for c in "$out"/chunk_[0-9][0-9][0-9]; do
  [ -f "$c.done" ] && { echo "$(basename "$c"): already done, $(cat "$c.done")"; continue; }
  db_up || { echo "test-chunks: the test database is not answering; stopped before $(basename "$c")." >&2; exit 3; }
  "$PY" -m pytest -q -p no:cacheprovider --no-header -n "${WORKERS:-4}" $(cat "$c") > "$c.log" 2>&1
  # pytest's own summary line; a chunk without one did not run.
  res="$(grep -E '^=*\s*[0-9]+ (passed|failed)|^=*\s*[0-9]+ errors?' "$c.log" | tail -1)"
  if [ -z "$res" ]; then
    echo "test-chunks: $(basename "$c") gave no pytest summary (see $c.log); stopped." >&2; exit 3
  fi
  echo "$res" > "$c.done"
  echo "$(basename "$c"): $res"
done

echo "== failed"
grep -h -E '^(FAILED|ERROR) ' "$out"/chunk_*.log | sort -u | tee "$out/failed.txt"
[ -s "$out/failed.txt" ] && exit 1
echo "test-chunks: all chunks passed"
