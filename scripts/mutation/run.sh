#!/usr/bin/env bash
#
# Module:   run.sh (mutation)
# Purpose:  Run mutmut over the money-and-permissions set and print a per-file
#           score plus every NEW surviving mutant (one not explained in
#           backend/mutation-survivors.txt). Exit 1 when there is a new one.
# Touches:  backend/mutants/ (mutmut's scratch copy, gitignored) and the local
#           test database (TEST_DATABASE_URL). Nothing else.
# Does NOT: choose the files or the tests — [tool.mutmut] in
#           backend/pyproject.toml does. Does not run on a PR's CI: the PR's
#           thread runs --changed, and recurring-checks.yml (job mutation) runs
#           the whole set monthly.
# Related:  scripts/mutation/changed.py (what --changed picks: compared with
#           MUTATION_BASE, default origin/staging), report.py (the scoring),
#           docs/research/mutation-testing.md,
#           .claude/rules/testing.md «Mutation testing».
# History:  MEH-3295 (creation; MEH-558 was the auth.py-only pilot).
#
# USAGE
#   bash scripts/mutation/run.sh --changed  # a PR: only the functions it changed
#   bash scripts/mutation/run.sh            # whole set (the monthly job)
#   bash scripts/mutation/run.sh --resume   # go on after a stopped run (keeps mutants/)
#   bash scripts/mutation/run.sh --report   # re-read the last run, no re-run
#   MUTATION_BUDGET=540 bash scripts/mutation/run.sh --resume   # one chunk
#
# TWO STEPS (MEH-4448, 08/12): mutmut generates the mutants and the
# test-to-function stats, then scripts/mutation/drive.py runs every mutant in
# its own fresh pytest subprocess, MUTATION_WORKERS at a time (default 4), each
# on its own database (<TEST_DATABASE_URL>_w0…), with a per-mutant timeout.
# mutmut's own runner forks a warm pytest process and has no timeout; it hung
# for tens of minutes on mutants a plain pytest kills in 1 s. One shared
# database across children is also why mutmut had to run serially before.
# Results land in mutmut's .meta files after each mutant, so --resume picks up
# a run that a sandbox restart or a budget stopped.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT/backend" || exit 2

case "${1:-}" in
  "" | --changed | --resume | --report) ;;
  *) echo "run.sh: unknown option $1 (--changed, --resume, --report, or none for the whole set)"; exit 2 ;;
esac

if [[ "${1:-}" == "" || "${1:-}" == "--changed" ]]; then
  rm -rf mutants
  # MEH-4448: the tests must sit inside pytest's rootdir (mutants/), or their
  # node ids lose the file part ("::test_x"), every mutant run exits 4, and
  # mutmut records all of them as "suspicious" (0 killed, until 08/12).
  # Never add a backend/tests/ dir: mutmut's default also_copy ("tests/") would
  # then copy through this link into the real repo-root tests/.
  mkdir -p mutants && ln -s ../../tests mutants/tests
  # Its own database: the suite drops and recreates the schema at session
  # start, so a pytest run in another terminal on mehamakor_test would wipe
  # tables under a running mutant (seen 15/11 — "relation producers does not
  # exist" mid-run). Create it once: createdb mehamakor_mutation.
  export TEST_DATABASE_URL="${MUTATION_DATABASE_URL:-postgresql://postgres:postgres@localhost:5432/mehamakor_mutation}"
  # Repo root on the path: several test files import `tests.conftest`.
  # Step 1: mutmut generates the mutants and the stats, then stops on a filter
  # that matches nothing ("nothing matches" is the expected end of this step).
  PYTHONPATH="$ROOT${PYTHONPATH:+:$PYTHONPATH}" uv run mutmut run --max-children 1 \
    __mutation_prepare_only__ > "$ROOT/backend/mutants-run.log" 2>&1
  if ! grep -q "Filtered for specific mutants, but nothing matches" "$ROOT/backend/mutants-run.log" \
     || [[ ! -s mutants/mutmut-stats.json ]]; then
    echo "MUTATION PREPARE FAILED — the scores below do not exist."
    tail -30 "$ROOT/backend/mutants-run.log"
    exit 2
  fi
  if [[ "${1:-}" == "--changed" ]]; then
    uv run python -I "$ROOT/scripts/mutation/changed.py" --root "$ROOT" \
      --base "${MUTATION_BASE:-origin/staging}" --out "$ROOT/backend/mutants/scope.txt" \
      > mutants/scope.log
    status=$?
    if [[ $status -ne 0 ]]; then cat mutants/scope.log; exit 2; fi
  fi
fi

# The scope sits inside mutants/, so --resume and --report keep to it and the
# next whole run, which deletes mutants/, starts without one.
ONLY=()
if [[ -f mutants/scope.txt ]]; then
  ONLY=(--only "$ROOT/backend/mutants/scope.txt")
  cat mutants/scope.log
fi

if [[ "${1:-}" != "--report" ]]; then
  export TEST_DATABASE_URL="${MUTATION_DATABASE_URL:-postgresql://postgres:postgres@localhost:5432/mehamakor_mutation}"
  # Step 2: run the mutants (resumable; see TWO STEPS above).
  uv run python "$ROOT/scripts/mutation/drive.py" --backend "$ROOT/backend" \
    --db "$TEST_DATABASE_URL" --workers "${MUTATION_WORKERS:-4}" --budget "${MUTATION_BUDGET:-0}" ${ONLY[@]+"${ONLY[@]}"}
  status=$?
  if [[ $status -eq 3 ]]; then
    echo "MUTATION RUN STOPPED (budget) — run again with --resume; the scores below are partial."
  elif [[ $status -ne 0 ]]; then
    echo "MUTATION RUN FAILED (drive.py exit $status) — the scores below do not exist."
    exit 2
  fi
fi

uv run python -I "$ROOT/scripts/mutation/report.py" \
  --mutants "$ROOT/backend/mutants" \
  --survivors "$ROOT/backend/mutation-survivors.txt" ${ONLY[@]+"${ONLY[@]}"}
