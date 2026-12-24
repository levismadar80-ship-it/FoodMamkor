#!/usr/bin/env bash
#
# Module:   business-types-guard.sh
# Purpose:  FAIL a pull request that changes business-facing code (what an
#           owner fills or a customer sees on a business page, an email or a
#           card) and whose body has no `Business types:` line saying the
#           change was walked through the ten business types in
#           docs/business-types.md (skill business-type-check). Sapir 08/12:
#           «אולי כדאי להפוך את זה לבדיקה קבועה» after «התפנה היום» turned
#           out to fit only some kinds of business (MEH-4423).
# Touches:  nothing — reads the PR body, the PR number and the changed-file
#           list, writes stdout. In CI it may deepen the base branch.
# Does NOT: judge whether the walkthrough was done well (the rule-5a reviewer
#           reads the line against the diff); check admin screens, tests or
#           docs. A PR opened before the rule (number <= FIRST_PR_UNDER_RULE
#           - 1) is only warned, so open PRs do not turn red the day it merges.
# Related:  .agents/skills/business-type-check/SKILL.md, docs/business-types.md,
#           workflow.md rule 43, existing-solution-guard.sh (same reader).
# History:  MEH-4423 (creation).
#
# Overrides for local runs and the self-test:
#   BUSINESS_TYPES_PR_BODY, BUSINESS_TYPES_CHANGED, BUSINESS_TYPES_PR_NUMBER
# Accepted forms (case-insensitive, optional markdown bold/bullet):
#   Business types: T1–T10 walked; T4/T5 price on request hidden from the menu
#   **Business types:** n/a — refactor, no behaviour change

set -uo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/exact-pr-diff.sh"

# The first pull request the rule blocks. Older ones are warned.
FIRST_PR_UNDER_RULE=6021

. "$(dirname "${BASH_SOURCE[0]}")/lib/merge-queue-batch.sh"
# A Mergify batch PR: every member PR passed this guard at queue time (MEH-4440).
if is_merge_queue_batch; then
  echo "business-types-guard: skipped — Mergify batch PR; each queued PR passed it on its own (MEH-4440)"
  exit 0
fi

event_field() {
  local ev="${GITHUB_EVENT_PATH:-}"
  [ -n "$ev" ] && [ -r "$ev" ] || return 1
  python3 -c '
import json, sys
with open(sys.argv[1], encoding="utf-8") as fh:
    ev = json.load(fh)
pr = ev.get("pull_request")
if pr is None:
    sys.exit(3)
v = pr.get(sys.argv[2])
print("" if v is None else v)
' "$ev" "$1" 2>/dev/null
}

pr_body() {
  if [ -n "${BUSINESS_TYPES_PR_BODY+x}" ]; then printf '%s\n' "$BUSINESS_TYPES_PR_BODY"; return 0; fi
  event_field body
}

pr_number() {
  if [ -n "${BUSINESS_TYPES_PR_NUMBER+x}" ]; then printf '%s\n' "$BUSINESS_TYPES_PR_NUMBER"; return 0; fi
  event_field number
}

changed_files() {
  if [ -n "${BUSINESS_TYPES_CHANGED+x}" ]; then printf '%s\n' "$BUSINESS_TYPES_CHANGED"; return 0; fi
  [ -n "${GITHUB_BASE_REF:-}" ] || return 1
  exact_pr_diff --name-only && return 0
  git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
  git merge-base "origin/$GITHUB_BASE_REF" HEAD >/dev/null 2>&1 || git fetch --no-tags --quiet --deepen=100 2>/dev/null || true
  git diff --name-only "origin/$GITHUB_BASE_REF...HEAD" 2>/dev/null
}

# is_business_facing — code that decides what an owner can fill or what a
# customer sees: product code outside the admin screens, plus the copy.
is_business_facing() {
  case "$1" in
    frontend/app/*|frontend/components/*|frontend/lib/*|frontend/hooks/*) ;;
    frontend/messages/he.json|frontend/messages/en.json) ;;
    backend/app/routers/*|backend/app/services/*|backend/app/schemas/*|backend/app/models/*) ;;
    *) return 1 ;;
  esac
  case "$1" in
    *.js|*.jsx|*.ts|*.tsx|*.mjs|*.json|*.py) ;;
    *) return 1 ;;
  esac
  case "$1" in
    *.test.*|*.spec.*|frontend/lib/generated/*) return 1 ;;
    frontend/app/*/admin/*|frontend/components/admin/*|backend/app/routers/admin*) return 1 ;;
  esac
  return 0
}

release_or_bot() {
  case "${GITHUB_HEAD_REF:-}" in
    dependabot/*) return 0 ;;
    staging) [ "${GITHUB_BASE_REF:-}" = "main" ] && return 0 ;;
  esac
  return 1
}

has_line() {
  grep -qiE '^[[:space:]]*([-*][[:space:]]+)?(\*\*)?business types:(\*\*)?[[:space:]]*(\*\*)?[[:space:]]*[^[:space:]*]'
}

# check — 0 clean, 1 fail, 2 no PR context, 3 warned (a PR older than the rule).
check() {
  local files code="" f body rc number
  if ! files="$(changed_files)"; then
    if [ -n "${GITHUB_BASE_REF:-}" ]; then
      echo "::warning::business-types-guard: could not diff against origin/$GITHUB_BASE_REF — changed files unknown, nothing checked."
    else
      echo "business-types-guard: not a pull-request context — nothing to check."
    fi
    return 2
  fi
  while IFS= read -r f; do
    [ -n "$f" ] && is_business_facing "$f" && code+="$f "
  done <<< "$files"
  if [ -z "$code" ]; then
    echo "business-types-guard: OK — no business-facing code changed."
    return 0
  fi
  body="$(pr_body)"; rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "business-types-guard: no PR body to read — nothing to check."
    return 2
  fi
  if printf '%s\n' "$body" | has_line; then
    echo "business-types-guard: OK — the PR body has a Business types: line."
    return 0
  fi
  local msg="this PR changes business-facing code and its body has no 'Business types:' line. Walk the change through the ten types in docs/business-types.md (skill business-type-check), then write 'Business types: <what was walked, gaps found and what was done>' or 'Business types: n/a — <reason>' (workflow rule 43)."
  number="$(pr_number 2>/dev/null)"
  if [[ "$number" =~ ^[0-9]+$ ]] && [ "$number" -lt "$FIRST_PR_UNDER_RULE" ]; then
    echo "::warning::business-types-guard: $msg (PR #$number is older than the rule: warned, not failed.)"
    return 3
  fi
  echo "::error::business-types-guard: $msg"
  return 1
}

self_test() {
  local status=0 cases=0
  run_case() {
    local name="$1" expect="$2" number="$3" changed="$4" body="$5" got rc
    cases=$(( cases + 1 ))
    BUSINESS_TYPES_PR_NUMBER="$number" BUSINESS_TYPES_CHANGED="$changed" BUSINESS_TYPES_PR_BODY="$body" check >/dev/null 2>&1; rc=$?
    case "$rc" in 0) got=CLEAN ;; 1) got=FAIL ;; 3) got=WARN ;; *) got="rc=$rc" ;; esac
    if [ "$got" = "$expect" ]; then echo "  [ok] $name → $got"
    else echo "  [XX] $name → $got, expected $expect"; status=1; fi
  }
  echo "business-types-guard --self-test"
  run_case "component changed, line present"    CLEAN 7000 "frontend/app/[locale]/producer/dashboard/edit/cards/OffersCard.jsx" $'Business types: T1-T10 walked; free delivery offer hidden when the business does not deliver\n'
  run_case "bold bullet, n/a with a reason"     CLEAN 7000 "backend/app/routers/orders.py" $'- **Business types:** n/a — refactor, no behaviour change\n'
  run_case "component changed, no line"         FAIL  7000 "frontend/app/[locale]/producer/dashboard/edit/cards/OffersCard.jsx" $'Skills: none fit\nExisting solution: n/a\n'
  run_case "empty answer"                       FAIL  7000 "frontend/lib/a.js" $'Business types:\n'
  run_case "words inside a sentence"            FAIL  7000 "frontend/lib/a.js" $'We checked all business types: fine.\n'
  run_case "copy changed, no line"              FAIL  7000 "frontend/messages/he.json" ''
  run_case "backend service, no line"           FAIL  7000 "backend/app/services/page_freshness.py" ''
  run_case "PR number unknown, no line"         FAIL  ""   "frontend/lib/a.js" ''
  run_case "first PR under the rule"            FAIL  "$FIRST_PR_UNDER_RULE" "frontend/lib/a.js" ''
  run_case "last PR before the rule"            WARN  "$(( FIRST_PR_UNDER_RULE - 1 ))" "frontend/lib/a.js" ''
  run_case "only an admin screen"               CLEAN 7000 $'frontend/app/[locale]/admin/producers/page.js\nfrontend/components/admin/DraftProductsPanel.jsx\nbackend/app/routers/admin_producers.py' ''
  run_case "only a unit test"                   CLEAN 7000 "frontend/__tests__/a.test.js" ''
  run_case "only an e2e spec"                   CLEAN 7000 "frontend/e2e/flows/01-x.spec.ts" ''
  run_case "only docs and a guard"              CLEAN 7000 $'docs/DATA.md\nscripts/checks/x.sh' ''
  run_case "only config and tooling"            CLEAN 7000 $'frontend/next.config.mjs\nfrontend/playwright.config.ts\nfrontend/scripts/x.mjs\nfrontend/middleware.js\nbackend/app/main.py' ''
  run_case "a model changed, no line"           FAIL  7000 "backend/app/models/catalog.py" ''
  run_case "a hook changed, no line"            FAIL  7000 "frontend/hooks/useUnsavedGuard.js" ''
  run_case "only a backend test"                CLEAN 7000 "tests/test_api.py" ''
  run_case "nothing changed"                    CLEAN 7000 "" ''
  # Anchored to a real repo file the first audit found a gap in. A missing anchor fails loudly.
  if [ -r frontend/app/[locale]/producer/dashboard/edit/cards/OffersCard.jsx ]; then
    run_case "real component, no line"          FAIL  7000 "frontend/app/[locale]/producer/dashboard/edit/cards/OffersCard.jsx" ''
  else
    cases=$(( cases + 1 )); echo "  [XX] anchor frontend/app/[locale]/producer/dashboard/edit/cards/OffersCard.jsx is gone — pick another real component"; status=1
  fi
  cases=$(( cases + 1 ))
  ( unset BUSINESS_TYPES_CHANGED BUSINESS_TYPES_PR_BODY BUSINESS_TYPES_PR_NUMBER GITHUB_BASE_REF; check >/dev/null 2>&1 ); rc=$?
  if [ "$rc" -eq 2 ]; then echo "  [ok] no PR context → 2"
  else echo "  [XX] no PR context → $rc, expected 2"; status=1; fi
  echo "  ran $cases cases"
  return "$status"
}

main() {
  local log rc; log="$(mktemp)"
  self_test >"$log" 2>&1 || {
    cat "$log"; rm -f "$log"
    echo "business-types-guard: SELF-TEST FAILED — the guard itself is broken."
    exit 1
  }
  if [ "${1:-}" = "--self-test" ]; then cat "$log"; rm -f "$log"; exit 0; fi
  rm -f "$log"
  release_or_bot && { echo "business-types-guard: skipped — release or dependabot PR"; exit 0; }
  check; rc=$?
  [ "$rc" -eq 1 ] && exit 1
  exit 0
}

main "$@"
