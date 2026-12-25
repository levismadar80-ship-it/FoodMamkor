#!/usr/bin/env bash
#
# api_fuzz.sh: send random requests to every API route and report each one that
# crashes the server.
#
#   bash scripts/ops/api_fuzz.sh [examples per route, default 15]
#   FUZZ_ONLY='business-suggestions' bash scripts/ops/api_fuzz.sh 40   # some routes
#   FUZZ_SEED=123 bash scripts/ops/api_fuzz.sh   # the same requests as that run
#
# Needs TEST_DATABASE_URL (a throw-away Postgres, as pytest does). Everything
# runs inside the process: no network, no live site.
#
# Why: tests/test_fuzz_schemathesis.py (Schemathesis, MIT) existed since
# MEH-214 and never ran by itself, though a weekly run was decided on 17/11/2026
# (docs/decisions/rulings-2026-11-17.md). Its first full run, on 25/12/2026,
# found five kinds of request that ended in a 500 (MEH-4467).
#
# Two rounds: the first in parallel; then only what failed, one at a time, so a
# clash between two workers is not reported as a crash of a route. Both rounds
# use one seed, so the second sends the same requests.
#
# FUZZ_BRIEF=1 (CI: the repo and its logs are public) says how many routes
# crashed and the seed, never which.
#
# Exit: 0 no crash, 1 at least one route crashed twice, 2 there is no verdict
# (the suite did not run, or ran on too few routes).
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT" || exit 2
if [[ -z "${TEST_DATABASE_URL:-}" ]]; then echo "NO VERDICT: TEST_DATABASE_URL is not set"; exit 2; fi

export RUN_FUZZ=1 FUZZ_CRASHES_ONLY=1 FUZZ_MAX_EXAMPLES="${1:-15}" PYTHONPATH="$ROOT/backend"
export SECRET_KEY="${SECRET_KEY:-fuzz-test-secret-not-for-production}"
# A generated request must never leave the machine: a route that calls an
# outside service gets a closed port.
export HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9
export https_proxy=$HTTPS_PROXY http_proxy=$HTTP_PROXY NO_PROXY=127.0.0.1,localhost,testserver

SEED="${FUZZ_SEED:-$(date +%s)}"
SUITE="tests/test_fuzz_schemathesis.py"
MIN_TESTS=600  # two passes over ~530 routes; far fewer = the schema did not load
[[ -n "${FUZZ_ONLY:-}" ]] && MIN_TESTS=1
work="$(mktemp -d)"

# The counts line. Not simply the last one: a log line can follow it at exit.
counts() { grep -E '[0-9]+ (passed|failed|errors?).* in [0-9.]+s' "$1" | tail -1; }
run() { python -m pytest "$SUITE" -q --tb=short --hypothesis-seed="$SEED" -o cache_dir="$work/cache" -k "${FUZZ_ONLY:-fuzz}" "$@"; }

run -n "${FUZZ_WORKERS:-auto}" > "$work/first.txt" 2>&1
code=$?
summary="$(counts "$work/first.txt")"
ran=$(grep -oE '[0-9]+ (passed|failed|error)' <<<"$summary" | awk '{n+=$1} END {print n+0}')
if (( code > 1 || ran < MIN_TESTS )); then
  echo "NO VERDICT: the suite ran $ran tests (exit $code), expected at least $MIN_TESTS"
  tail -15 "$work/first.txt"
  exit 2
fi
echo "Seed $SEED. Round 1: $summary"
(( code == 0 )) && { echo "No request crashed the server."; exit 0; }

run -p no:xdist --last-failed --last-failed-no-failures none > "$work/second.txt" 2>&1
code=$?
if (( code > 1 )); then
  echo "NO VERDICT: the second round did not run (exit $code)"; tail -15 "$work/second.txt"; exit 2
fi
echo "Round 2, only what failed, one at a time: $(counts "$work/second.txt")"
(( code == 0 )) && { echo "No request crashed the server twice."; exit 0; }
crashed="$(grep -E '^(FAILED|ERROR) ' "$work/second.txt" | cut -c1-240 | sort -u)"
if [[ -n "${FUZZ_BRIEF:-}" ]]; then
  echo "$(wc -l <<<"$crashed") crashed twice. See which: FUZZ_SEED=$SEED bash scripts/ops/api_fuzz.sh ${1:-15}"
  exit 1
fi
echo "Crashed twice:"
echo "$crashed"
echo "Reproduce one: FUZZ_ONLY='<part of the route>' bash scripts/ops/api_fuzz.sh"
exit 1
