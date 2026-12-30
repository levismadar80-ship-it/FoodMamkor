#!/usr/bin/env bash
# prepush.sh — the checks CI would fail on, run locally in one command before a
# push, printing only what failed.
#
# Usage: bash scripts/prepush.sh [--body <pr-body-file>] [--title "<pr title>"] [--labels a,b]
#
# Why: a push that CI turns red costs a CI round (minutes of runner time) and
# then a log read. These checks are cheap to run here first:
#   guards    scripts/checks/run-all.sh   (every repo guard, ~4 min)
#   tests     scripts/test_related.py     (only the tests the change can affect)
#   contract  scripts/check_api_contract.py (frontend calls real routes)
#   types     frontend/scripts/ts-check-files.mjs (// @ts-check files, ~1 min;
#             only when the branch or working tree changes frontend/)
#   lint      npm run lint:ratchet, CI's «Frontend Knip» job (Knip and ESLint
#             counts that may only go down; ~5 min the first time, then seconds:
#             ESLint keeps its results by file content in frontend/node_modules/.cache/)
#             only when frontend/ changed
#   body      scripts/pr/check-body.sh    (only with --body: the guards that read the PR body)
# They run in parallel; each writes its full log to a temp folder, and only a
# failing step's last lines are printed. It changes nothing: no merge, no
# commit, no push. Sync with staging first (scripts/merge-staging.sh) so the
# guards see the same diff CI will.
#
# Exit 0 all pass, 1 any step failed, 3 usage error.
set -uo pipefail

body=""; extra=()
while [[ $# -gt 0 ]]; do
  if [[ "$1" == "--body" || "$1" == "--title" || "$1" == "--labels" ]] && [[ $# -lt 2 || "$2" == --* ]]; then
    echo "$1 requires an argument" >&2; exit 3
  fi
  case "$1" in
    --body) body="${2:-}"; shift 2 ;;
    --title|--labels) extra+=("$1" "${2:-}"); shift 2 ;;
    *) echo "unknown arg $1" >&2; exit 3 ;;
  esac
done
if [[ -z "$body" && ${#extra[@]} -gt 0 ]]; then
  echo "--title / --labels only go with --body <file>" >&2; exit 3
fi
if [[ -n "$body" ]]; then
  [[ -f "$body" ]] || { echo "body file does not exist: $body" >&2; exit 3; }
  [[ "$body" = /* ]] || body="$PWD/$body"
fi
root="$(git rev-parse --show-toplevel)" && cd "$root" || exit 3
git config core.hooksPath scripts/git-hooks # the pre-push hook, from here on
body_args=(); [[ -n "$body" ]] && body_args=("$body" "${extra[@]}")

logs="$(mktemp -d)"
declare -A pid
( bash scripts/checks/run-all.sh >"$logs/guards.log" 2>&1 ) & pid[guards]=$!
( python3 scripts/test_related.py >"$logs/tests.log" 2>&1 ) & pid[tests]=$!
( python3 scripts/check_api_contract.py >"$logs/contract.log" 2>&1 ) & pid[contract]=$!
if [[ -n "$(git diff --name-only origin/staging...HEAD -- frontend; git status --porcelain -- frontend)" ]]; then
  ( cd frontend && node scripts/ts-check-files.mjs >"$logs/types.log" 2>&1 ) & pid[types]=$!
  ( cd frontend && CI=1 ESLINT_CACHE_LOCATION="$PWD/node_modules/.cache/eslint-ratchet" npm run --silent lint:ratchet >"$logs/lint.log" 2>&1 ) & pid[lint]=$!
fi
if [[ ${#body_args[@]} -gt 0 ]]; then
  ( bash scripts/pr/check-body.sh "${body_args[@]}" >"$logs/body.log" 2>&1 ) & pid[body]=$!
fi

fail=0
for step in guards tests contract types lint body; do
  [[ -n "${pid[$step]:-}" ]] || continue
  if wait "${pid[$step]}"; then
    echo "PASS $step"
  else
    fail=1; echo "FAIL $step  (full log: $logs/$step.log)"
    case "$step" in
      guards) grep -E '^\s+FAIL\s|FAIL \(' "$logs/$step.log" | head -20 | sed 's/^/    /' ;;
      lint)   grep -A6 -E '^\s+NEW|FAILED' "$logs/$step.log" | head -40 | sed 's/^/    /' ;;
      body)   grep -A12 '^FAIL' "$logs/$step.log" | grep -vE '^(PASS|WARN|SKIP) ' | head -40 | sed 's/^/    /' ;;
      *)      grep -vE '^\s*$' "$logs/$step.log" | tail -n 25 | sed 's/^/    /' ;;
    esac
  fi
done
exit $fail
