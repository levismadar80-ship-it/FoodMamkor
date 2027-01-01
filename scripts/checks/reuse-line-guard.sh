#!/usr/bin/env bash
#
# Module:   reuse-line-guard.sh
# Purpose:  Fail when a pull request ADDS a component, hook or helper module
#           and its body has no `Reuse:` line saying what existing code was
#           checked first (MEH-3612, Sapir 21/11: «תמיד עדיף לבדוק לפני אם
#           משהו קיים לפני שעושים חדש»). The same for a new TEST file and a
#           `New tests:` line: tests grew by 1,244 files in the 30 days to
#           24/12/2026 and 46 were deleted (MEH-4467). And a DELETED test file
#           and a `Removed tests:` line: what still catches each failure.
# Touches:  nothing — reads the PR body and the added-file list, writes stdout.
# Does NOT: judge whether the search was good, or find re-implementations in
#           different words (no tool can). Near-verbatim copies are
#           clone-ratchet.sh's job. The question it forces is answered by the
#           author and checked by the rule-5a reviewer.
# Related:  skills-line-guard.sh (same body reader), big-sites-guard.sh (same
#           diff reader), docs/CODE_INDEX.md, frontend/components/CLAUDE.md.
# History:  MEH-3612 (creation); MEH-4467 (test files); MEH-4821 (blocks
#           instead of warning, Sapir 01/01/2027: «אז תחסום איפה שצריך»).
#
# Overrides for local runs and the self-test: REUSE_LINE_PR_BODY, REUSE_LINE_ADDED,
# REUSE_LINE_DELETED.
# Accepted forms (case-insensitive, optional markdown bold/bullet):
#   Reuse: components/ui/OfferCard.jsx extended with a `variant` prop
#   **Reuse:** none fit — searched CODE_INDEX for "allergen", "pickup"
#   New tests: tests/test_refunds.py — no file covers refunds; a double refund can happen
#   Removed tests: tests/test_refunds_old.py — broke refund() on purpose, test_refunds.py failed before and after

set -uo pipefail

. "$(dirname "${BASH_SOURCE[0]}")/lib/merge-queue-batch.sh"
# A Mergify batch PR: every member PR passed this guard at queue time (MEH-4440).
if is_merge_queue_batch; then
  echo "reuse-line-guard: skipped — Mergify batch PR; each queued PR passed it on its own (MEH-4440)"
  exit 0
fi

pr_body() {
  if [ -n "${REUSE_LINE_PR_BODY+x}" ]; then
    printf '%s\n' "$REUSE_LINE_PR_BODY"
    return 0
  fi
  local ev="${GITHUB_EVENT_PATH:-}"
  [ -n "$ev" ] && [ -r "$ev" ] || return 1
  python3 -c '
import json, sys
with open(sys.argv[1], encoding="utf-8") as fh:
    ev = json.load(fh)
pr = ev.get("pull_request")
if pr is None:
    sys.exit(3)
print(pr.get("body") or "")
' "$ev" 2>/dev/null
}

# changed_files A|D — the files the PR adds, or deletes (a rename is neither).
changed_files() {
  if [ "$1" = A ] && [ -n "${REUSE_LINE_ADDED+x}" ]; then printf '%s\n' "$REUSE_LINE_ADDED"; return 0; fi
  if [ "$1" = D ] && [ -n "${REUSE_LINE_DELETED+x}" ]; then printf '%s\n' "$REUSE_LINE_DELETED"; return 0; fi
  [ -n "${GITHUB_BASE_REF:-}" ] || return 1
  git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
  git merge-base "origin/$GITHUB_BASE_REF" HEAD >/dev/null 2>&1 || git fetch --no-tags --quiet --deepen=100 2>/dev/null || true
  git diff --name-only -M --diff-filter="$1" "origin/$GITHUB_BASE_REF...HEAD" 2>/dev/null
}

# is_reusable_module — a file other features could import instead of writing their own.
is_reusable_module() {
  case "$1" in
    frontend/components/*.js|frontend/components/*.jsx|frontend/components/*.ts|frontend/components/*.tsx) ;;
    frontend/lib/*.js|frontend/lib/*.jsx|frontend/lib/*.ts|frontend/lib/*.tsx|frontend/lib/*.mjs) ;;
    frontend/hooks/*.js|frontend/hooks/*.jsx|frontend/hooks/*.ts|frontend/hooks/*.tsx) ;;
    backend/app/services/*.py) ;;
    *) return 1 ;;
  esac
  case "$1" in
    frontend/lib/generated/*|*/__init__.py|*.test.*|*.spec.*) return 1 ;;
  esac
  return 0
}

# is_test_file — a file a test runner collects.
is_test_file() {
  case "$1" in
    tests/test_*.py|tests/*/test_*.py|tests/_*__p[0-9]*.py) return 0 ;;
    frontend/*.test.js|frontend/*.test.jsx|frontend/*.test.ts|frontend/*.test.tsx|frontend/*.spec.ts) return 0 ;;
  esac
  return 1
}

release_or_bot() {
  case "${GITHUB_HEAD_REF:-}" in
    dependabot/*) return 0 ;;
    staging) [ "${GITHUB_BASE_REF:-}" = "main" ] && return 0 ;;
  esac
  return 1
}

# has_line LABEL — the body on stdin answers `LABEL:` with something.
has_line() {
  grep -qiE "^[[:space:]]*([-*][[:space:]]+)?(\\*\\*)?$1:(\\*\\*)?[[:space:]]*(\\*\\*)?[[:space:]]*[^[:space:]*]"
}

# check — 0 clean, 1 a line is missing, 2 no PR context.
check() {
  local files gone modules="" tests="" removed="" f body rc status=0
  if ! files="$(changed_files A)" || ! gone="$(changed_files D)"; then
    if [ -n "${GITHUB_BASE_REF:-}" ]; then
      echo "::warning::reuse-line-guard: could not diff against origin/$GITHUB_BASE_REF — changed files unknown, nothing checked."
    else
      echo "reuse-line-guard: not a pull-request context — nothing to check."
    fi
    return 2
  fi
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    is_reusable_module "$f" && modules+="$f "
    is_test_file "$f" && tests+="$f "
  done <<< "$files"
  while IFS= read -r f; do
    [ -n "$f" ] && is_test_file "$f" && removed+="$f "
  done <<< "$gone"
  if [ -z "$modules$tests$removed" ]; then
    echo "reuse-line-guard: OK — no new component, hook, helper module or test file, and no test file deleted."
    return 0
  fi
  body="$(pr_body)"; rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "reuse-line-guard: no PR body to read — nothing to check."
    return 2
  fi
  if [ -n "$modules" ] && ! has_line reuse <<<"$body"; then
    echo "::error::reuse-line-guard: this PR adds ${modules}but its body has no 'Reuse:' line. Search with python3 scripts/code_index.py <words> and the catalog in frontend/components/CLAUDE.md first, then write 'Reuse: <what you reused or extended>' or 'Reuse: none fit — <what you searched>' (MEH-3612)."
    status=1
  fi
  if [ -n "$tests" ] && ! has_line "new tests" <<<"$body"; then
    echo "::error::reuse-line-guard: this PR adds ${tests}but its body has no 'New tests:' line. First look for a test file that already covers this code and add the case there; then write 'New tests: <why no existing file fits> — <the real failure it catches>' (testing-specs.md «Three questions before a new test file», MEH-4467)."
    status=1
  fi
  if [ -n "$removed" ] && ! has_line "removed tests" <<<"$body"; then
    echo "::error::reuse-line-guard: this PR deletes ${removed}but its body has no 'Removed tests:' line. Write what still catches each failure the file caught, or that its code is gone: 'Removed tests: <what you broke on purpose, and the test that failed>' (testing-specs.md «Monthly clean-up of tests», MEH-4467)."
    status=1
  fi
  [ "$status" -eq 0 ] && echo "reuse-line-guard: OK — the PR body answers for ${modules}${tests}${removed}"
  return "$status"
}

self_test() {
  local status=0 cases=0
  run_case() {
    local name="$1" expect="$2" added="$3" body="$4" deleted="${5:-}" got rc
    cases=$(( cases + 1 ))
    REUSE_LINE_ADDED="$added" REUSE_LINE_DELETED="$deleted" REUSE_LINE_PR_BODY="$body" check >/dev/null 2>&1; rc=$?
    got=CLEAN; [ "$rc" -eq 1 ] && got=FAIL
    if [ "$got" = "$expect" ]; then echo "  [ok] $name → $got"
    else echo "  [XX] $name → $got, expected $expect"; status=1; fi
  }
  echo "reuse-line-guard --self-test"
  run_case "new component, line present"   CLEAN "frontend/components/ui/OfferCard.jsx" $'Reuse: extended RescueCard\n'
  run_case "new helper, bold none-fit"     CLEAN "frontend/lib/pickup.js" $'- **Reuse:** none fit — searched CODE_INDEX\n'
  run_case "new service, no line"          FAIL  "backend/app/services/digest.py" $'Skills: none fit\n'
  run_case "new hook, empty answer"        FAIL  "frontend/hooks/useThing.js" $'Reuse:\n'
  run_case "word inside a sentence"        FAIL  "frontend/lib/a.js" $'We did not reuse: anything.\n'
  run_case "new vitest file, no line"      FAIL  "frontend/__tests__/a.test.js" ''
  run_case "new pytest file, no line"      FAIL  "tests/test_refunds.py" $'Skills: none fit\n'
  run_case "new pytest file, answered"     CLEAN "tests/test_refunds.py" $'New tests: no file covers refunds — a double refund\n'
  run_case "new split part, no line"       FAIL  "tests/_test_api__p99.py" ''
  run_case "new e2e spec, Reuse: only"     FAIL  "frontend/e2e/flows/x.spec.ts" $'Reuse: none fit\n'
  run_case "helper and test, one line"     FAIL  $'frontend/lib/a.js\nfrontend/__tests__/a.test.js' $'Reuse: none fit\n'
  run_case "test helper, not collected"    CLEAN "tests/_db_loop_guard.py" ''
  run_case "only a page added"             CLEAN "frontend/app/[locale]/x/page.jsx" ''
  run_case "generated lib file"            CLEAN "frontend/lib/generated/routes.js" ''
  run_case "package __init__"              CLEAN "backend/app/services/__init__.py" ''
  run_case "nothing added"                 CLEAN "" ''
  run_case "test deleted, no line"         FAIL  "" $'New tests: none\n' "tests/test_refunds.py"
  run_case "test deleted, answered"        CLEAN "" $'Removed tests: its code is gone\n' "tests/test_refunds.py"
  run_case "page deleted"                  CLEAN "" '' "frontend/app/[locale]/x/page.jsx"
  # Anchored to a real repo file: highlight-match.js is the kind of module this
  # exists for (MEH-3608 deleted its unused twin). A missing anchor fails loudly.
  if [ -r frontend/lib/highlight-match.js ]; then
    run_case "real helper, empty Reuse:" FAIL  "frontend/lib/highlight-match.js" $'Skills: none fit\n**Reuse:**\n'
    run_case "real helper, answered"     CLEAN "frontend/lib/highlight-match.js" $'Reuse: none fit — searched CODE_INDEX\n'
  else
    cases=$(( cases + 1 )); echo "  [XX] anchor frontend/lib/highlight-match.js is gone — pick another real helper"; status=1
  fi
  # The real diff reader, on a throw-away repo: an ADDED module counts, a
  # MODIFIED one does not (a wrong --diff-filter would flip one of these).
  local tmp; tmp="$(mktemp -d)"
  (
    cd "$tmp" && git init -q && git config user.email t@example.com && git config user.name t &&
    mkdir -p frontend/lib && echo a > frontend/lib/old.js && echo gone > frontend/lib/gone.js && git add . && git commit -qm base &&
    git update-ref refs/remotes/origin/base HEAD &&
    echo b >> frontend/lib/old.js && echo c > frontend/lib/new.js && git rm -q frontend/lib/gone.js && git add . && git commit -qm head
  ) >/dev/null 2>&1
  cases=$(( cases + 1 ))
  local got_added
  got_added="$(cd "$tmp" && unset REUSE_LINE_ADDED REUSE_LINE_DELETED; GITHUB_BASE_REF=base changed_files A 2>/dev/null; echo -; GITHUB_BASE_REF=base changed_files D 2>/dev/null)"
  if [ "$got_added" = $'frontend/lib/new.js\n-\nfrontend/lib/gone.js' ]; then echo "  [ok] git diff reader → only the added file, only the deleted one"
  else echo "  [XX] git diff reader → '$got_added', expected new.js, then gone.js"; status=1; fi
  rm -rf "$tmp"
  cases=$(( cases + 1 ))
  ( unset REUSE_LINE_ADDED REUSE_LINE_DELETED REUSE_LINE_PR_BODY GITHUB_BASE_REF; check >/dev/null 2>&1 ); rc=$?
  if [ "$rc" -eq 2 ]; then echo "  [ok] no PR context → 2"
  else echo "  [XX] no PR context → $rc, expected 2"; status=1; fi
  echo "  ran $cases cases"
  return "$status"
}

main() {
  local log; log="$(mktemp)"
  self_test >"$log" 2>&1 || {
    cat "$log"; rm -f "$log"
    echo "reuse-line-guard: SELF-TEST FAILED — the guard itself is broken."
    exit 1
  }
  if [ "${1:-}" = "--self-test" ]; then cat "$log"; rm -f "$log"; exit 0; fi
  rm -f "$log"
  release_or_bot && { echo "reuse-line-guard: skipped — release or dependabot PR"; exit 0; }
  check
  [ "$?" -ne 1 ]
}

main "$@"
