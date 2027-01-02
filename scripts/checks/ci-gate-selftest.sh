#!/usr/bin/env bash
#
# Purpose:  Prove that the CI gate still sorts failed, skipped and passed jobs
#           as the MEH-1582 fix says, against the text of the real workflow
#           file.
#
# ci-gate-selftest.sh — MEH-1582
#
# Proves that the `CI gate (required)` aggregation predicate in the PR-checks
# workflow sorts three scenarios correctly, and reports whether the MEH-1582 fix
# (docs/ci/ci-gate-skip-green.patch.md) is applied yet.
#
# WHY IT LIVES IN scripts/checks/ (MEH-3520, 20/11/2026)
#   It sat in scripts/ while its patch was unapplied, because run-all.sh runs
#   every executable *.sh in this directory under the required "Repo guards"
#   job. The patch has landed, so it now runs there and FAILS if the fix
#   disappears from the workflow file.
#
# NOTE ON FIDELITY (.claude/rules/testing.md — "exercise the real
# implementation, never a copy"): the gate's logic lives inside a YAML `run:`
# block and cannot be sourced. Pass 1 below reads the REAL workflow file to
# detect which predicate is live; Pass 2 exercises a local reproduction of both
# predicates to show they discriminate. Pass 1 is what catches drift between
# this script and the workflow.
#
# Usage:  bash scripts/checks/ci-gate-selftest.sh
# Exit:   0 = the fix is in the workflow AND the predicates discriminate
#         1 = the fix is gone from the workflow (regression), or the
#             reproduction failed to discriminate (this script is wrong)

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# rtl-ok — "pr-checks.yml" trips the physical-class scan on the substring "pr-c".
WF="$REPO_ROOT/.github/workflows/pr-checks.yml"
# rtl-ok

# ---------------------------------------------------------------- Pass 1
echo "== Pass 1 — live state of $(basename "$WF") =="
if [ ! -f "$WF" ]; then
  echo "  ERROR: workflow file not found at $WF" >&2
  exit 1
fi

# MEH-4782: on a full run `heavy` calls check_ran itself; on a light run the
# heavy legs are reported NOT RUN and `Full checks` stays absent.
if grep -q 'check_ran "Frontend build' "$WF" || { grep -q 'heavy "Frontend build' "$WF" && grep -q 'then check_ran "$1" "$2"; return; fi' "$WF"; }; then
  APPLIED=1
  echo "  APPLIED   — gate uses check_ran/strict_ok; skipped required jobs FAIL."
else
  APPLIED=0
  echo "  MISSING   — the MEH-1582 fix is not in the workflow file. It was applied; this is a regression."
fi

# MEH-4782: the light tier is safe only while `Full checks` gates both doors
# of the queue and runs only where the heavy legs had to run.
MQ="$REPO_ROOT/.mergify.yml"
if [ "$(grep -c '^      - check-success=Full checks$' "$MQ")" != "2" ]; then
  echo "  MISSING   — .mergify.yml must require 'Full checks' in queue_conditions AND merge_conditions (MEH-4782)."
  APPLIED=0
fi
if ! grep -q "needs.changes.outputs.full != 'false'" "$WF" || ! grep -q "needs.ci-gate.outputs.stale != 'true'" "$WF" || ! grep -q '^    name: Full checks' "$WF"; then
  echo "  MISSING   — the Full checks job or its light-run / stale-run skip is gone from the workflow (MEH-4782)."
  APPLIED=0
fi

# MEH-4782: the batch and a release PR run every stack, whatever paths
# changed (the path lists are kept by hand and tests read files outside them).
# The step itself is run, not grepped: a batch and a PR to main must come out
# true/true from a filter that said false/false, and a feature PR keeps the filter.
stacks_out() {  # <workflow> <base_ref> <head_ref>
  local body
  body=$(awk '/id: stacks$/{f=1} f&&/run: \|$/{r=1;next} r&&/^      - |^  [a-z]/{exit} r' "$1" | sed 's/^          //')
  [ -n "$body" ] || { echo "none"; return; }
  FE=false BE=false BASE_REF="$2" HEAD_REF="$3" GITHUB_OUTPUT=/dev/stdout bash -c "$body" 2>/dev/null | grep -E '^(frontend|backend)=' | tr '\n' ' '
}
for f in "$WF" "$REPO_ROOT/.github/workflows/deploy.yml"; do
  n=$(basename "$f")
  if ! grep -q 'frontend: ${{ steps.stacks.outputs.frontend }}' "$f" || ! grep -q 'backend: ${{ steps.stacks.outputs.backend }}' "$f" \
    || [ "$(stacks_out "$f" staging mergify/merge-queue/x)" != "frontend=true backend=true " ] \
    || [ "$(stacks_out "$f" main staging)" != "frontend=true backend=true " ] \
    || [ "$(stacks_out "$f" staging feature/meh-1-x)" != "frontend=false backend=false " ]; then
    echo "  MISSING   — $n: the batch / release PR no longer runs every stack (step 'stacks', MEH-4782)."
    APPLIED=0
  fi
done
if [ "$(grep -c 'FE: ${{ steps.stacks.outputs.frontend }}' "$WF")" != "1" ]; then
  echo "  MISSING   — pr-checks.yml: the reuse step no longer reads the forced stacks (MEH-4782)."
  APPLIED=0
fi

DRAFT_GATED=$(grep -c "github.event.pull_request.draft == false" "$WF")
echo "  draft-gated jobs currently in the file: $DRAFT_GATED (expected 6)"

# ---------------------------------------------------------------- Pass 2
echo
echo "== Pass 2 — do the two predicates actually discriminate? =="

run_gate() {
  bash -s "$1" <<'GATE'
set -uo pipefail
variant="$1"
fail=0
ok()        { case "$1" in success|skipped) return 0 ;; *) return 1 ;; esac; }
strict_ok() { case "$1" in success)         return 0 ;; *) return 1 ;; esac; }
check()     { if ok "$2";        then echo "  OK  $1: $2"; else echo "  FAIL $1: $2"; fail=1; fi; }
check_ran() { if strict_ok "$2"; then echo "  OK  $1: $2"; else echo "  FAIL $1: $2 (did not run)"; fail=1; fi; }
# "old" = the pre-MEH-1582 gate: check_ran did not exist, everything used check.
if [ "$variant" = old ]; then check_ran() { check "$@"; }; fi

ok "$R_CHANGES" || { echo "changes failed"; exit 1; }
check_ran "Env drift" "$R_ENV_DRIFT"
if [ "$BACKEND_TOUCHED" = "true" ]; then
  check_ran "pytest" "$R_PYTEST"
  check_ran "ruff"   "$R_LINT_BACKEND"
  check     "mypy"   "$R_BACKEND_MYPY"
fi
if [ "$FRONTEND_TOUCHED" = "true" ]; then
  check_ran "build"   "$R_BUILD"
  check_ran "ai-scan" "$R_AI_SCAN"
  check_ran "vitest"  "$R_FRONTEND_VITEST"
  check     "knip"    "$R_FRONTEND_KNIP"
  check     "tsc"     "$R_FRONTEND_TSC"
fi
exit "$fail"
GATE
}

# A — draft frontend PR: every draft-gated job suppressed. THE BUG.
export R_CHANGES=success FRONTEND_TOUCHED=true BACKEND_TOUCHED=false \
  R_ENV_DRIFT=skipped R_BUILD=skipped R_AI_SCAN=skipped R_FRONTEND_VITEST=skipped \
  R_FRONTEND_KNIP=success R_FRONTEND_TSC=success \
  R_PYTEST=skipped R_LINT_BACKEND=skipped R_BACKEND_MYPY=skipped
run_gate old >/dev/null 2>&1; A_OLD=$?
run_gate new >/dev/null 2>&1; A_NEW=$?

# B — docs-only PR: neither stack touched. LEGITIMATE skip, must stay green.
export R_CHANGES=success FRONTEND_TOUCHED=false BACKEND_TOUCHED=false \
  R_ENV_DRIFT=success R_BUILD=skipped R_AI_SCAN=skipped R_FRONTEND_VITEST=skipped \
  R_FRONTEND_KNIP=skipped R_FRONTEND_TSC=skipped \
  R_PYTEST=skipped R_LINT_BACKEND=skipped R_BACKEND_MYPY=skipped
run_gate old >/dev/null 2>&1; B_OLD=$?
run_gate new >/dev/null 2>&1; B_NEW=$?

# C — ordinary non-draft frontend PR, everything ran green. Mirrors PR #2412.
export R_CHANGES=success FRONTEND_TOUCHED=true BACKEND_TOUCHED=false \
  R_ENV_DRIFT=success R_BUILD=success R_AI_SCAN=success R_FRONTEND_VITEST=success \
  R_FRONTEND_KNIP=success R_FRONTEND_TSC=success \
  R_PYTEST=skipped R_LINT_BACKEND=skipped R_BACKEND_MYPY=skipped
run_gate old >/dev/null 2>&1; C_OLD=$?
run_gate new >/dev/null 2>&1; C_NEW=$?

v() { [ "$1" -eq 0 ] && echo GREEN || echo RED; }
printf '  %-40s %-10s %-10s\n' "SCENARIO" "OLD" "NEW"
printf '  %-40s %-10s %-10s\n' "A draft FE PR, all checks skipped" "$(v $A_OLD)" "$(v $A_NEW)"
printf '  %-40s %-10s %-10s\n' "B docs-only, stack untouched"      "$(v $B_OLD)" "$(v $B_NEW)"
printf '  %-40s %-10s %-10s\n' "C non-draft FE PR, everything ran" "$(v $C_OLD)" "$(v $C_NEW)"

echo
PASS=1
if ! { [ $A_OLD -eq 0 ] && [ $A_NEW -ne 0 ]; }; then
  echo "  DISCRIMINATION FAIL: A must be GREEN under old and RED under new." >&2; PASS=0
fi
if ! { [ $B_OLD -eq 0 ] && [ $B_NEW -eq 0 ]; }; then
  echo "  REGRESSION: docs-only must stay GREEN under both predicates." >&2; PASS=0
fi
if ! { [ $C_OLD -eq 0 ] && [ $C_NEW -eq 0 ]; }; then
  echo "  REGRESSION: a healthy PR must stay GREEN under both predicates." >&2; PASS=0
fi

# The scenarios above run a copy of the functions. These run the workflow's own.
. "$REPO_ROOT/scripts/checks/lib/gate-functions.sh"
if ! gate_matrix_bites "$WF" || ! gate_matrix "$WF"; then
  echo "  REGRESSION: the gate's own functions in the workflow let through, or refuse, the wrong job result." >&2; PASS=0
fi

if [ $PASS -eq 1 ]; then
  echo "  SELF-TEST PASS — the change discriminates exactly scenario A."
  if [ $APPLIED -eq 0 ]; then
    echo "  REGRESSION: the MEH-1582 fix is no longer in the workflow file — the hole is open again." >&2
    exit 1
  fi
  exit 0
fi
echo "  SELF-TEST FAIL — this harness no longer models the gate; fix it before trusting it." >&2
exit 1
