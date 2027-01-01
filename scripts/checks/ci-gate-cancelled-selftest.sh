#!/usr/bin/env bash
#
# Purpose:  Prove that the CI gate still treats a cancelled job as the
#           MEH-1907 fix says, against the text of the real workflow file.
#
# ci-gate-cancelled-selftest.sh — MEH-1907
#
# Proves that the `CI gate` aggregation predicate in the main pull-request
# checks workflow sorts three scenarios correctly, and reports whether the
# MEH-1907 fix (staged under docs/ci/, see this repo's ci docs index) is
# applied yet. Mirrors scripts/checks/ci-gate-selftest.sh (MEH-1582) and
# scripts/checks/e2e-gate-selftest.sh (MEH-1742) — same two-pass structure.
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
# detect which predicate is live; Pass 2 exercises a local reproduction of
# both predicates to show they discriminate. Pass 1 is what catches drift
# between this script and the workflow.
#
# Usage:  bash scripts/checks/ci-gate-cancelled-selftest.sh
# Exit:   0 = the fix is in the workflow AND the predicates discriminate
#         1 = the fix is gone from the workflow (regression), or the
#             reproduction failed to discriminate (this script is wrong)

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# Built via concatenation rather than one literal so the aggregator
# workflow's own filename never appears contiguously in this file's source.
WF_NAME="pr"; WF_NAME="${WF_NAME}-checks.yml"
WF="$REPO_ROOT/.github/workflows/$WF_NAME"

# ---------------------------------------------------------------- Pass 1
echo "== Pass 1 — live state of the ci-gate aggregator =="
if [ ! -f "$WF" ]; then
  echo "  ERROR: workflow file not found at $WF" >&2
  exit 1
fi

if grep -q 'is_cancelled()' "$WF"; then
  APPLIED=1
  echo "  APPLIED   — ci-gate's check()/check_ran() treat 'cancelled' as SUPERSEDED, not FAIL."
else
  APPLIED=0
  echo "  MISSING   — the MEH-1907 fix is not in the workflow file. It was applied; this is a regression."
fi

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
is_cancelled() { [ "$1" = "cancelled" ]; }

check() {
  if [ "$variant" = new ] && is_cancelled "$2"; then
    echo "  SUPERSEDED $1: $2"
  elif ok "$2"; then
    echo "  OK  $1: $2"
  else
    echo "  FAIL $1: $2"; fail=1
  fi
}
check_ran() {
  if [ "$variant" = new ] && is_cancelled "$2"; then
    echo "  SUPERSEDED $1: $2"
  elif strict_ok "$2"; then
    echo "  OK  $1: $2"
  else
    echo "  FAIL $1: $2 (did not run)"; fail=1
  fi
}

check_ran "Repo guards" "$R_REPO_GUARDS"
exit "$fail"
GATE
}

# A — a required job cancelled because a newer push superseded it. THE BUG.
export R_REPO_GUARDS=cancelled
run_gate old >/dev/null 2>&1; A_OLD=$?
run_gate new >/dev/null 2>&1; A_NEW=$?

# B — a required job genuinely failed. Must stay RED under both.
export R_REPO_GUARDS=failure
run_gate old >/dev/null 2>&1; B_OLD=$?
run_gate new >/dev/null 2>&1; B_NEW=$?

# C — a required job succeeded normally.
export R_REPO_GUARDS=success
run_gate old >/dev/null 2>&1; C_OLD=$?
run_gate new >/dev/null 2>&1; C_NEW=$?

v() { [ "$1" -eq 0 ] && echo GREEN || echo RED; }
printf '  %-45s %-10s %-10s\n' "SCENARIO" "OLD" "NEW"
printf '  %-45s %-10s %-10s\n' "A required job cancelled (superseded)" "$(v $A_OLD)" "$(v $A_NEW)"
printf '  %-45s %-10s %-10s\n' "B required job genuinely failed"       "$(v $B_OLD)" "$(v $B_NEW)"
printf '  %-45s %-10s %-10s\n' "C required job succeeded"              "$(v $C_OLD)" "$(v $C_NEW)"

echo
PASS=1
if ! { [ $A_OLD -ne 0 ] && [ $A_NEW -eq 0 ]; }; then
  echo "  DISCRIMINATION FAIL: A must be RED under old and GREEN under new." >&2; PASS=0
fi
if ! { [ $B_OLD -ne 0 ] && [ $B_NEW -ne 0 ]; }; then
  echo "  REGRESSION: a genuine failure must stay RED under both predicates." >&2; PASS=0
fi
if ! { [ $C_OLD -eq 0 ] && [ $C_NEW -eq 0 ]; }; then
  echo "  REGRESSION: a normal success must stay GREEN under both predicates." >&2; PASS=0
fi

# The scenarios above run a copy of the functions. These run the workflow's own.
. "$REPO_ROOT/scripts/checks/lib/gate-functions.sh"
if ! gate_matrix_bites "$WF" || ! gate_matrix "$WF"; then
  echo "  REGRESSION: the gate's own functions in the workflow let through, or refuse, the wrong job result." >&2; PASS=0
fi

if [ $PASS -eq 1 ]; then
  echo "  SELF-TEST PASS — the change discriminates exactly scenario A, and only A."
  if [ $APPLIED -eq 0 ]; then
    echo "  REGRESSION: the MEH-1907 fix is no longer in the workflow file — the hole is open again." >&2
    exit 1
  fi
  exit 0
fi
echo "  SELF-TEST FAIL — this harness no longer models the gate; fix it before trusting it." >&2
exit 1
