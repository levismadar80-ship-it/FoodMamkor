#!/usr/bin/env bash
#
# Module:   privacy-guard.sh
# Purpose:  FAIL a pull request that changes how personal data is collected,
#           stored, sent out or shown, and whose body has no `Privacy:` line
#           saying whether /privacy was updated (and where) or why it did not
#           need to be. Sapir 08/12: «איך זה יהיה מעודכן עם הקוד בלי שאני
#           אצטרך לזכור», after 11 gaps were found in the policy (#6053,
#           #6062): six of them were features shipped after the page.
# Touches:  nothing: reads the PR body, the PR number and the changed-file
#           list, writes stdout. In CI it may deepen the base branch.
# Does NOT: judge whether the answer is right (the rule-5a reviewer reads the
#           line against the diff); check recipients or columns, which
#           tests/test_privacy_recipients.py and
#           tests/test_privacy_column_ledger.py hold. A PR opened before the
#           rule (number < FIRST_PR_UNDER_RULE) is only warned.
# Related:  docs/privacy/README.md, workflow.md rule 43,
#           business-types-guard.sh (same reader).
# History:  MEH-4435 (creation).
#
# Overrides for local runs and the self-test:
#   PRIVACY_PR_BODY, PRIVACY_CHANGED, PRIVACY_PR_NUMBER
# Accepted forms (case-insensitive, optional markdown bold/bullet):
#   Privacy: /privacy updated, data item «orders» names the new field
#   **Privacy:** n/a — refactor, nothing new collected, sent or shown

set -uo pipefail

# The first pull request the rule blocks. Older ones are warned.
FIRST_PR_UNDER_RULE=6070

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
  if [ -n "${PRIVACY_PR_BODY+x}" ]; then printf '%s\n' "$PRIVACY_PR_BODY"; return 0; fi
  event_field body
}

pr_number() {
  if [ -n "${PRIVACY_PR_NUMBER+x}" ]; then printf '%s\n' "$PRIVACY_PR_NUMBER"; return 0; fi
  event_field number
}

changed_files() {
  if [ -n "${PRIVACY_CHANGED+x}" ]; then printf '%s\n' "$PRIVACY_CHANGED"; return 0; fi
  [ -n "${GITHUB_BASE_REF:-}" ] || return 1
  git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
  git fetch --no-tags --quiet --deepen=100 2>/dev/null || true
  git diff --name-only "origin/$GITHUB_BASE_REF...HEAD" 2>/dev/null
}

# is_privacy_relevant — where a change can collect, keep, send out or show
# personal data: the schema, service keys and SDKs, the AI connector and
# sign-in, email / WhatsApp / push senders, the callers of Anthropic, Gemini,
# Google and HIBP, uploads and the leads sync, the CSP hosts (next.config.js),
# what the API returns (schemas), the page itself. A router that returns data
# without a schema is not seen here: the rule-5a reviewer asks the question.
is_privacy_relevant() {
  case "$1" in
    *.test.*|*.spec.*|*/__tests__/*|frontend/e2e/*|tests/*) return 1 ;;
    backend/app/models/*|backend/alembic/versions/*) return 0 ;;
    backend/pyproject.toml|frontend/package.json|backend/app/config.py|frontend/lib/env.client.js|frontend/lib/env.server.js) return 0 ;;
    backend/app/schemas/*) return 0 ;;
    backend/app/routers/mcp*|backend/app/services/mcp*|backend/app/routers/oauth*|backend/app/services/oauth*) return 0 ;;
    backend/app/services/*email*|backend/app/services/*notif*|backend/app/services/whatsapp*|backend/app/services/push.py) return 0 ;;
    backend/app/services/*moderation*|backend/app/services/chat*|backend/app/services/semantic_search.py|backend/app/services/kashrut_cert_*) return 0 ;;
    backend/app/services/google_*|backend/app/services/password_policy.py) return 0 ;;
    backend/app/routers/auth*|backend/app/routers/chat*|backend/app/routers/upload.py|backend/app/routers/leads_sync.py) return 0 ;;
    frontend/lib/analytics*|frontend/lib/cookie-consent.js|frontend/lib/places.js|frontend/lib/locate-city.js|frontend/next.config.js) return 0 ;;
    frontend/components/*Script.jsx|frontend/components/Cookie*) return 0 ;;
    frontend/app/*/privacy/*|docs/privacy/*) return 0 ;;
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

has_line() {
  grep -qiE '^[[:space:]]*([-*][[:space:]]+)?(\*\*)?privacy:(\*\*)?[[:space:]]*(\*\*)?[[:space:]]*[^[:space:]*]'
}

# check — 0 clean, 1 fail, 2 no PR context, 3 warned (a PR older than the rule).
check() {
  local files code="" f body rc number
  if ! files="$(changed_files)"; then
    if [ -n "${GITHUB_BASE_REF:-}" ]; then
      echo "::warning::privacy-guard: could not diff against origin/$GITHUB_BASE_REF — changed files unknown, nothing checked."
    else
      echo "privacy-guard: not a pull-request context — nothing to check."
    fi
    return 2
  fi
  while IFS= read -r f; do
    [ -n "$f" ] && is_privacy_relevant "$f" && code+="$f "
  done <<< "$files"
  if [ -z "$code" ]; then
    echo "privacy-guard: OK — nothing that touches personal data changed."
    return 0
  fi
  body="$(pr_body)"; rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "privacy-guard: no PR body to read — nothing to check."
    return 2
  fi
  if printf '%s\n' "$body" | has_line; then
    echo "privacy-guard: OK — the PR body has a Privacy: line."
    return 0
  fi
  local msg="this PR touches where personal data is collected, kept, sent out or shown, and its body has no 'Privacy:' line. Ask: what new data is collected, who outside receives it, what is shown publicly. Then write 'Privacy: /privacy updated — <where>' or 'Privacy: n/a — <reason>' (docs/privacy/README.md, workflow rule 43). New copy on /privacy needs Sapir's word-for-word OK."
  number="$(pr_number 2>/dev/null)"
  if [[ "$number" =~ ^[0-9]+$ ]] && [ "$number" -lt "$FIRST_PR_UNDER_RULE" ]; then
    echo "::warning::privacy-guard: $msg (PR #$number is older than the rule: warned, not failed.)"
    return 3
  fi
  echo "::error::privacy-guard: $msg"
  return 1
}

self_test() {
  local status=0 cases=0
  run_case() {
    local name="$1" expect="$2" number="$3" changed="$4" body="$5" got rc
    cases=$(( cases + 1 ))
    PRIVACY_PR_NUMBER="$number" PRIVACY_CHANGED="$changed" PRIVACY_PR_BODY="$body" check >/dev/null 2>&1; rc=$?
    case "$rc" in 0) got=CLEAN ;; 1) got=FAIL ;; 3) got=WARN ;; *) got="rc=$rc" ;; esac
    if [ "$got" = "$expect" ]; then echo "  [ok] $name → $got"
    else echo "  [XX] $name → $got, expected $expect"; status=1; fi
  }
  echo "privacy-guard --self-test"
  run_case "model changed, line present"        CLEAN 7000 "backend/app/models/orders.py" $'Privacy: /privacy updated — data item orders names the pickup note\n'
  run_case "bold bullet, n/a with a reason"     CLEAN 7000 "backend/alembic/versions/abc_add_index.py" $'- **Privacy:** n/a — an index, no new data\n'
  run_case "model changed, no line"             FAIL  7000 "backend/app/models/orders.py" $'Skills: none fit\nBusiness types: n/a\n'
  run_case "empty answer"                       FAIL  7000 "backend/app/config.py" $'Privacy:\n'
  run_case "word inside a sentence"             FAIL  7000 "backend/app/config.py" $'No change to privacy: fine.\n'
  run_case "migration, no line"                 FAIL  7000 "backend/alembic/versions/2d84223616e6_x.py" ''
  run_case "new npm dependency, no line"        FAIL  7000 "frontend/package.json" ''
  run_case "new python dependency, no line"     FAIL  7000 "backend/pyproject.toml" ''
  run_case "AI connector tool, no line"         FAIL  7000 "backend/app/services/mcp_owner_tools.py" ''
  run_case "email sender, no line"              FAIL  7000 "backend/app/services/rescue_emails.py" ''
  run_case "API output schema, no line"         FAIL  7000 "backend/app/schemas/review.py" ''
  run_case "notification sender, no line"       FAIL  7000 "backend/app/services/rescue_notify.py" ''
  run_case "AI moderation, no line"             FAIL  7000 "backend/app/services/moderation_prompt.py" ''
  run_case "CSP hosts, no line"                 FAIL  7000 "frontend/next.config.js" ''
  run_case "sign-in router, no line"            FAIL  7000 "backend/app/routers/auth_google_code.py" ''
  run_case "analytics, no line"                 FAIL  7000 "frontend/lib/analytics.js" ''
  run_case "the policy page itself, no line"    FAIL  7000 "frontend/app/[locale]/privacy/page.js" ''
  run_case "PR number unknown, no line"         FAIL  ""   "backend/app/config.py" ''
  run_case "first PR under the rule"            FAIL  "$FIRST_PR_UNDER_RULE" "backend/app/config.py" ''
  run_case "last PR before the rule"            WARN  "$(( FIRST_PR_UNDER_RULE - 1 ))" "backend/app/config.py" ''
  run_case "only a component"                   CLEAN 7000 "frontend/components/ProducerCard.jsx" ''
  run_case "only a router"                      CLEAN 7000 "backend/app/routers/producers.py" ''
  run_case "only tests"                         CLEAN 7000 $'tests/test_api.py\nfrontend/__tests__/a.test.js\nfrontend/e2e/flows/01-x.spec.ts' ''
  run_case "only docs and a guard"              CLEAN 7000 $'docs/DATA.md\nscripts/checks/x.sh' ''
  run_case "nothing changed"                    CLEAN 7000 "" ''
  # Anchored to the real file behind the AI-connector gap (#5768).
  if [ -r backend/app/services/mcp_owner_tools.py ]; then
    run_case "real AI connector file, no line"  FAIL  7000 "backend/app/services/mcp_owner_tools.py" ''
  else
    cases=$(( cases + 1 )); echo "  [XX] anchor backend/app/services/mcp_owner_tools.py is gone — pick another real file"; status=1
  fi
  cases=$(( cases + 1 ))
  ( unset PRIVACY_CHANGED PRIVACY_PR_BODY PRIVACY_PR_NUMBER GITHUB_BASE_REF; check >/dev/null 2>&1 ); rc=$?
  if [ "$rc" -eq 2 ]; then echo "  [ok] no PR context → 2"
  else echo "  [XX] no PR context → $rc, expected 2"; status=1; fi
  echo "  ran $cases cases"
  return "$status"
}

main() {
  local log rc; log="$(mktemp)"
  self_test >"$log" 2>&1 || {
    cat "$log"; rm -f "$log"
    echo "privacy-guard: SELF-TEST FAILED — the guard itself is broken."
    exit 1
  }
  if [ "${1:-}" = "--self-test" ]; then cat "$log"; rm -f "$log"; exit 0; fi
  rm -f "$log"
  release_or_bot && { echo "privacy-guard: skipped — release or dependabot PR"; exit 0; }
  check; rc=$?
  [ "$rc" -eq 1 ] && exit 1
  exit 0
}

main "$@"
