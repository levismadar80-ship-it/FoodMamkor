#!/usr/bin/env bash
#
# Module:   text-map-guard.sh
# Purpose:  FAIL a pull request that changes code a user-facing text describes
#           (the privacy policy, the terms, the cookie notice, the owner guides,
#           the outreach facts sheet) and whose body does not say, for each such
#           text, whether it was updated. The map of code → text is
#           docs/text-map.tsv; a new text is a new row there, not a new guard.
#           Sapir 08/12: «איך זה יהיה מעודכן עם הקוד בלי שאני אצטרך לזכור» and
#           «יש עוד דברים שכדאי לסנכרן?» (MEH-4435, MEH-4436).
# Touches:  nothing: reads docs/text-map.tsv, the PR body, the PR number and
#           the changed-file list, writes stdout. In CI it may deepen the base.
# Does NOT: judge whether the answer is right (the rule-5a reviewer reads each
#           line against the diff); check who receives personal data or what a
#           column holds (tests/test_privacy_recipients.py,
#           tests/test_privacy_column_ledger.py). A PR older than the rule for
#           its surface is only warned.
# Related:  docs/text-map.tsv, docs/privacy/README.md, workflow.md rule 43,
#           business-types-guard.sh (same reader).
# History:  MEH-4435 (as privacy-guard.sh); MEH-4436 (map of every text).
#
# Overrides for local runs and the self-test:
#   TEXT_MAP_PR_BODY, TEXT_MAP_CHANGED, TEXT_MAP_PR_NUMBER, TEXT_MAP_FILE
# Accepted forms (case-insensitive, optional markdown bold/bullet):
#   Privacy: /privacy updated — data item «orders» names the new field
#   **Terms:** n/a — a refactor, no change to what a buyer agrees to

set -uo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/exact-pr-diff.sh"

# The first pull request each line blocks. Older ones are warned.
FIRST_PR_PRIVACY=6064
FIRST_PR_OTHER=6065
MAP="${TEXT_MAP_FILE:-docs/text-map.tsv}"

. "$(dirname "${BASH_SOURCE[0]}")/lib/merge-queue-batch.sh"
# A Mergify batch PR: every member PR passed this guard at queue time (MEH-4440).
if is_merge_queue_batch; then
  echo "text-map-guard: skipped — Mergify batch PR; each queued PR passed it on its own (MEH-4440)"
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
  if [ -n "${TEXT_MAP_PR_BODY+x}" ]; then printf '%s\n' "$TEXT_MAP_PR_BODY"; return 0; fi
  event_field body
}

pr_number() {
  if [ -n "${TEXT_MAP_PR_NUMBER+x}" ]; then printf '%s\n' "$TEXT_MAP_PR_NUMBER"; return 0; fi
  event_field number
}

changed_files() {
  if [ -n "${TEXT_MAP_CHANGED+x}" ]; then printf '%s\n' "$TEXT_MAP_CHANGED"; return 0; fi
  [ -n "${GITHUB_BASE_REF:-}" ] || return 1
  exact_pr_diff --name-only && return 0
  git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
  git merge-base "origin/$GITHUB_BASE_REF" HEAD >/dev/null 2>&1 || git fetch --no-tags --quiet --deepen=100 2>/dev/null || true
  git diff --name-only "origin/$GITHUB_BASE_REF...HEAD" 2>/dev/null
}

# surfaces_for <file> — print "<surface>\t<line>" for every map row whose glob
# matches the file. Tests never count.
surfaces_for() {
  local f="$1" glob surface line rest
  case "$f" in
    *.test.*|*.spec.*|*/__tests__/*|frontend/e2e/*|tests/*) return 0 ;;
  esac
  while IFS=$'\t' read -r glob surface line rest; do
    case "$glob" in ''|'#'*) continue ;; esac
    # shellcheck disable=SC2053 # the glob is meant to match
    [[ "$f" == $glob ]] && printf '%s\t%s\n' "$surface" "$line"
  done < "$MAP"
}

release_or_bot() {
  case "${GITHUB_HEAD_REF:-}" in
    dependabot/*) return 0 ;;
    staging) [ "${GITHUB_BASE_REF:-}" = "main" ] && return 0 ;;
  esac
  return 1
}

has_line() {
  grep -qiE "^[[:space:]]*([-*][[:space:]]+)?(\*\*)?$1:(\*\*)?[[:space:]]*(\*\*)?[[:space:]]*[^[:space:]*]"
}

# check — 0 clean, 1 fail, 2 no PR context, 3 warned (a PR older than the rule).
check() {
  local files f body rc number hits="" surface line first missing=0 warned=0
  [ -r "$MAP" ] || { echo "::error::text-map-guard: $MAP is missing"; return 1; }
  if ! files="$(changed_files)"; then
    if [ -n "${GITHUB_BASE_REF:-}" ]; then
      echo "::warning::text-map-guard: could not diff against origin/$GITHUB_BASE_REF — changed files unknown, nothing checked."
    else
      echo "text-map-guard: not a pull-request context — nothing to check."
    fi
    return 2
  fi
  while IFS= read -r f; do
    [ -n "$f" ] && hits+="$(surfaces_for "$f")"$'\n'
  done <<< "$files"
  hits="$(printf '%s' "$hits" | grep -v '^$' | sort -u)"
  if [ -z "$hits" ]; then
    echo "text-map-guard: OK — no code that a user-facing text describes changed."
    return 0
  fi
  body="$(pr_body)"; rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "text-map-guard: no PR body to read — nothing to check."
    return 2
  fi
  number="$(pr_number 2>/dev/null)"
  while IFS=$'\t' read -r surface line; do
    if has_line "$line" <<<"$body"; then
      echo "text-map-guard: OK — '$line:' answered ($surface)."
      continue
    fi
    first=$FIRST_PR_OTHER; [ "$surface" = privacy ] && first=$FIRST_PR_PRIVACY
    local msg="this PR changes code that the $surface text describes (docs/text-map.tsv) and its body has no '$line:' line. Write '$line: updated — <where>' or '$line: n/a — <reason>'. New Hebrew copy needs Sapir's word-for-word OK (workflow rule 22)."
    if [[ "$number" =~ ^[0-9]+$ ]] && [ "$number" -lt "$first" ]; then
      echo "::warning::text-map-guard: $msg (PR #$number is older than the rule: warned, not failed.)"
      warned=1
    else
      echo "::error::text-map-guard: $msg"
      missing=1
    fi
  done <<< "$hits"
  [ "$missing" -eq 1 ] && return 1
  [ "$warned" -eq 1 ] && return 3
  return 0
}

self_test() {
  local status=0 cases=0
  run_case() {
    local name="$1" expect="$2" number="$3" changed="$4" body="$5" got rc
    cases=$(( cases + 1 ))
    TEXT_MAP_PR_NUMBER="$number" TEXT_MAP_CHANGED="$changed" TEXT_MAP_PR_BODY="$body" check >/dev/null 2>&1; rc=$?
    case "$rc" in 0) got=CLEAN ;; 1) got=FAIL ;; 3) got=WARN ;; *) got="rc=$rc" ;; esac
    if [ "$got" = "$expect" ]; then echo "  [ok] $name → $got"
    else echo "  [XX] $name → $got, expected $expect"; status=1; fi
  }
  echo "text-map-guard --self-test"
  local P=$'Privacy: n/a — test\n' T=$'Terms: n/a — test\n' C=$'Cookies: n/a — test\n' O=$'Outreach: n/a — test\n' G=$'Guides: n/a — test\n'
  run_case "privacy: model, line present"        CLEAN 7000 "backend/app/models/orders.py" "$P"
  run_case "privacy: bold bullet n/a"            CLEAN 7000 "backend/alembic/versions/abc.py" $'- **Privacy:** n/a — an index\n'
  run_case "privacy: model, no line"             FAIL  7000 "backend/app/models/orders.py" $'Business types: n/a\n'
  run_case "privacy: empty answer"               FAIL  7000 "backend/app/config.py" $'Privacy:\n'
  run_case "privacy: word inside a sentence"     FAIL  7000 "backend/app/config.py" $'No change to privacy: fine.\n'
  run_case "privacy: npm dependency"             FAIL  7000 "frontend/package.json" ''
  run_case "privacy: AI connector"               FAIL  7000 "backend/app/services/mcp_owner_tools.py" ''
  run_case "privacy: notification sender"        FAIL  7000 "backend/app/services/rescue_notify.py" ''
  run_case "privacy: the page itself"            FAIL  7000 "frontend/app/[locale]/privacy/page.js" ''
  run_case "privacy: before its rule"            WARN  "$(( FIRST_PR_PRIVACY - 1 ))" "backend/app/config.py" ''
  run_case "privacy: its first PR"               FAIL  "$FIRST_PR_PRIVACY" "backend/app/config.py" ''
  run_case "terms: group buys, no line"          FAIL  7000 "backend/app/routers/group_buys.py" ''
  run_case "terms: group buys, line"             CLEAN 7000 "backend/app/routers/group_buys.py" "$T"
  run_case "terms: before its rule"              WARN  "$(( FIRST_PR_OTHER - 1 ))" "backend/app/routers/group_buys.py" ''
  run_case "cookies: consent, only Privacy line" FAIL  7000 "frontend/lib/cookie-consent.js" "$P"
  run_case "cookies: consent, only Cookies line" FAIL  7000 "frontend/lib/cookie-consent.js" "$C"
  run_case "cookies: consent, both lines"        CLEAN 7000 "frontend/lib/cookie-consent.js" "$P$C"
  run_case "terms: badge text, no line"          FAIL  7000 "backend/app/services/cert_badges.py" "$P"
  run_case "cookies: analytics needs both"       FAIL  7000 "frontend/lib/analytics.js" "$C"
  run_case "cookies: analytics, both lines"      CLEAN 7000 "frontend/lib/analytics.js" "$P$C"
  run_case "outreach: pricing needs terms too"   FAIL  7000 "backend/app/pricing.py" "$O"
  run_case "outreach: pricing, both lines"       CLEAN 7000 "backend/app/pricing.py" "$O$T"
  run_case "outreach: tool registry, no line"    FAIL  7000 "frontend/lib/business-features.js" ''
  run_case "outreach: who publishes a bag"         FAIL  7000 "backend/app/services/rescue_writes.py" ''
  run_case "outreach: who publishes a bag, line"   CLEAN 7000 "backend/app/services/rescue_writes.py" "$O"
  run_case "guides: dashboard page, no line"     FAIL  7000 "frontend/app/[locale]/producer/dashboard/orders/page.js" ''
  run_case "guides: dashboard page, line"        CLEAN 7000 "frontend/app/[locale]/producer/dashboard/orders/page.js" "$G"
  run_case "PR number unknown, no line"          FAIL  ""   "backend/app/config.py" ''
  run_case "only a component"                    CLEAN 7000 "frontend/components/ProducerCard.jsx" ''
  run_case "only a router not on the map"        CLEAN 7000 "backend/app/routers/producers.py" ''
  run_case "only tests"                          CLEAN 7000 $'tests/test_api.py\nfrontend/__tests__/a.test.js\nfrontend/e2e/flows/01-x.spec.ts' ''
  run_case "only docs and a guard"               CLEAN 7000 $'docs/DATA.md\nscripts/checks/x.sh' ''
  run_case "nothing changed"                     CLEAN 7000 "" ''
  # Anchors: every glob in the map must still match a tracked file, or a
  # renamed directory would silently drop a surface.
  local g t n=0 dead="" tracked found
  tracked="$(git ls-files 2>/dev/null)"
  [ -r "$MAP" ] || { echo "  [XX] map file $MAP is missing"; return 1; }
  while IFS=$'\t' read -r g _; do
    case "$g" in ''|'#'*) continue ;; esac
    n=$(( n + 1 )); found=0
    while IFS= read -r t; do
      # shellcheck disable=SC2053 # the glob is meant to match
      if [[ "$t" == $g ]]; then found=1; break; fi
    done <<< "$tracked"
    [ "$found" -eq 1 ] || dead+="$g "
  done < "$MAP"
  cases=$(( cases + 1 ))
  if [ "$n" -gt 0 ] && [ -z "$dead" ]; then echo "  [ok] all $n map globs match a tracked file"
  else echo "  [XX] map globs that match no tracked file: ${dead:-<map empty>}"; status=1; fi
  cases=$(( cases + 1 ))
  ( unset TEXT_MAP_CHANGED TEXT_MAP_PR_BODY TEXT_MAP_PR_NUMBER GITHUB_BASE_REF; check >/dev/null 2>&1 ); rc=$?
  if [ "$rc" -eq 2 ]; then echo "  [ok] no PR context → 2"
  else echo "  [XX] no PR context → $rc, expected 2"; status=1; fi
  echo "  ran $cases cases"
  return "$status"
}

main() {
  local log rc; log="$(mktemp)"
  self_test >"$log" 2>&1 || {
    cat "$log"; rm -f "$log"
    echo "text-map-guard: SELF-TEST FAILED — the guard itself is broken."
    exit 1
  }
  if [ "${1:-}" = "--self-test" ]; then cat "$log"; rm -f "$log"; exit 0; fi
  rm -f "$log"
  release_or_bot && { echo "text-map-guard: skipped — release or dependabot PR"; exit 0; }
  check; rc=$?
  [ "$rc" -eq 1 ] && exit 1
  exit 0
}

main "$@"
