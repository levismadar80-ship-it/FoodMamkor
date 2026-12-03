#!/usr/bin/env bash
#
# Module:   length-cap-sync-guard.sh
# Purpose:  Fail when a frontend length-cap constant drifts from the backend
#           schema cap it depends on (MEH-1393) — the "keep in sync" comment
#           class of architectural smell #2, replaced by enforcement.
# Touches:  nothing — greps two source files and prints to stdout/stderr.
# Does NOT: police any other client/server contract (routes and methods are
#           scripts/check_api_contract.py's job), and does NOT decide what the
#           caps SHOULD be — it only pins the relationship the code relies on.
# Related:  scripts/checks/run-all.sh (discovers + runs this),
#           scripts/checks/README.md (authoring contract),
#           .claude/rules/workflow.md ("Architectural smell #2").
# History:  MEH-1393 (creation; surfaced by PR #1990's review on MEH-1335);
#           MEH-4229 (caps read from lib/business-text-limits.js; gallery cap).
#
# THE INVARIANTS (verified against the code, not the ticket's assumption)
#   1. OWNER_BIO_MAX (cards/OwnerStoryCard.jsx) == the owner_bio sanitize cap (schemas.py).
#      A true mirror: the UI counter and the server truncation must agree.
#   2. DESC_MAX     <= every description sanitize cap in schemas.py.
#   3. TAGLINE_MAX  <= every short_description cap in schemas.py.
#   4. GALLERY_MAX  == MAX_GALLERY_IMAGES (backend/app/limits.py) — MEH-4229:
#      the owner's dashboard and the admin form show the server's one cap.
#   2-4 are read from frontend/lib/business-text-limits.js, the one home the
#   dashboard, the admin form and registration import (MEH-4229).
#      2-3 are DELIBERATELY tighter UX caps (750 vs 2000; 160 vs 160/200) —
#      the failure mode is the client allowing MORE than the server accepts,
#      which silently truncates server-side. Equality is not required there.
#
#   If any value cannot be extracted the guard FAILS — it must never report
#   OK for a check it did not perform (MEH-420 decorative-guard precedent).
#
# USAGE
#   bash scripts/checks/length-cap-sync-guard.sh              # run the checks
#   bash scripts/checks/length-cap-sync-guard.sh --self-test  # prove it can fail
#
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# `|| exit 1` is load-bearing (SC2164) — see scripts/checks/README.md.
cd "$REPO_ROOT" || exit 1

# MEH-3152: the cards moved out of edit/cards.jsx into one file each, so each
# constant is read from the file that owns it.
CARDS_DIR="frontend/app/[locale]/producer/dashboard/edit/cards"
OWNER_STORY="$CARDS_DIR/OwnerStoryCard.jsx"
LIMITS_JS="frontend/lib/business-text-limits.js"
LIMITS_PY="backend/app/limits.py"
# Every schema module: the models were split out of schemas.py by area
# (MEH-3270), so a cap can sit in any of them. SCHEMAS is the label printed in
# messages; SCHEMA_FILES is what is read.
SCHEMAS="backend/app/schemas/*.py"
SCHEMA_FILES=(backend/app/schemas/*.py)

status=0

fail() {
  echo "  FAIL $1"
  status=1
}

# --- extraction helpers (grep-level on purpose — see README contract) -------

# First numeric literal assigned to a `const NAME = N;` in cards.jsx.
client_const() {
  sed -n "s/^\(export \)\{0,1\}const $1 = \([0-9][0-9]*\);.*/\2/p" "$2" | head -n 1
}

# `NAME = N` at the start of a line in a Python module (limits.py).
py_const() {
  sed -n "s/^$1 = \([0-9][0-9]*\).*/\1/p" "$2" | head -n 1
}

# Every max_length=N on the line(s) following a field_validator("<field>")
# decorator's function body, plus Field(... max_length=N) on the field's own
# declaration line. Prints one number per line.
server_caps() {
  local field="$1"
  # sanitize_text(v, max_length=N) inside the validator registered for $field
  grep -h -A 3 "field_validator(\"$field\")" "${SCHEMA_FILES[@]}" \
    | sed -n 's/.*max_length=\([0-9][0-9]*\).*/\1/p'
  # Field(..., max_length=N) on the declaration itself
  grep -h "^\s*$field:.*max_length=\([0-9]\)" "${SCHEMA_FILES[@]}" \
    | sed -n 's/.*max_length=\([0-9][0-9]*\).*/\1/p'
}

# --- the rule, isolated so --self-test can drive it directly ----------------
# check_equal NAME client server_caps…   → every server cap must equal client
# check_lte   NAME client server_caps…   → client must be <= every server cap
check_equal() {
  local name="$1" client="$2"; shift 2
  [ -n "$client" ] || { fail "$name: client constant not found under $CARDS_DIR"; return; }
  [ "$#" -gt 0 ] || { fail "$name: no server cap found in $SCHEMAS"; return; }
  local cap
  for cap in "$@"; do
    if [ "$client" -ne "$cap" ]; then
      fail "$name: client=$client != server=$cap ($CARDS_DIR vs $SCHEMAS:1)"
      return
    fi
  done
  echo "  OK   $name: client=$client == server ($*)"
}

check_lte() {
  local name="$1" client="$2"; shift 2
  [ -n "$client" ] || { fail "$name: client constant not found under $CARDS_DIR"; return; }
  [ "$#" -gt 0 ] || { fail "$name: no server cap found in $SCHEMAS"; return; }
  local cap
  for cap in "$@"; do
    if [ "$client" -gt "$cap" ]; then
      fail "$name: client=$client > server=$cap — the UI would accept input the server truncates"
      return
    fi
  done
  echo "  OK   $name: client=$client <= server ($*)"
}

run_checks() {
  echo "length-cap-sync-guard (MEH-1393)"
  echo

  # shellcheck disable=SC2046 — word-splitting the cap lists is intended.
  check_equal "OWNER_BIO_MAX / owner_bio" "$(client_const OWNER_BIO_MAX "$OWNER_STORY")" $(server_caps owner_bio)
  check_lte   "DESC_MAX / description"    "$(client_const DESC_MAX "$LIMITS_JS")"      $(server_caps description)
  check_lte   "TAGLINE_MAX / short_description" "$(client_const TAGLINE_MAX "$LIMITS_JS")" $(server_caps short_description)
  check_equal "GALLERY_MAX / MAX_GALLERY_IMAGES" "$(client_const GALLERY_MAX "$LIMITS_JS")" $(py_const MAX_GALLERY_IMAGES "$LIMITS_PY")

  echo
  if [ "$status" -eq 0 ]; then
    echo "length-cap-sync-guard OK."
  else
    echo "length-cap-sync-guard FAILED — a mirrored length cap drifted."
    echo "  Fix the side that changed unintentionally; both files are named above."
  fi
  return "$status"
}

self_test() {
  echo "length-cap-sync-guard --self-test"
  echo
  local st=0

  # A drifted mirror must fail…
  status=0
  check_equal "fixture-equal" 300 200 >/dev/null
  [ "$status" -eq 1 ] || { echo "[XX] equal-check missed a drift"; st=1; }

  # …a matching mirror must pass…
  status=0
  check_equal "fixture-equal" 300 300 >/dev/null
  [ "$status" -eq 0 ] || { echo "[XX] equal-check false-positived"; st=1; }

  # …a client cap above the server cap must fail…
  status=0
  check_lte "fixture-lte" 250 200 >/dev/null
  [ "$status" -eq 1 ] || { echo "[XX] lte-check missed an overshoot"; st=1; }

  # …a tighter client cap must pass…
  status=0
  check_lte "fixture-lte" 150 2000 200 >/dev/null
  [ "$status" -eq 0 ] || { echo "[XX] lte-check false-positived"; st=1; }

  # …and a missing extraction must fail, never silently pass.
  status=0
  check_equal "fixture-missing" "" 300 >/dev/null
  [ "$status" -eq 1 ] || { echo "[XX] missing client value slipped through"; st=1; }
  status=0
  check_equal "fixture-missing" 300 >/dev/null
  [ "$status" -eq 1 ] || { echo "[XX] missing server cap slipped through"; st=1; }

  if [ "$st" -eq 0 ]; then
    echo "self-test OK — all 6 cases behaved as specified."
  else
    echo "self-test FAILED."
  fi
  return "$st"
}

case "${1:-}" in
  --self-test) self_test ;;
  "")          run_checks ;;
  *)           echo "usage: $(basename "$0") [--self-test]" >&2; exit 2 ;;
esac
