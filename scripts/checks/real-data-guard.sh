#!/usr/bin/env bash
#
# Module:   real-data-guard.sh
# Purpose:  A pull request that changes what a user gets (frontend/app,
#           frontend/components, frontend/lib, backend/app/services or
#           backend/app/routers, tests excluded) carries a «## Real data»
#           section: the feature run on at least 3 real businesses or real
#           texts from the live site, what came out, and what reality is
#           (the price they charge, what their page says). Or a
#           «Real data: n/a — <reason>» line. Workflow rule 47.
# Touches:  nothing — reads the PR body and the changed-file list. In CI it may
#           deepen the base branch with `git fetch` (writes .git only).
# Does NOT: judge whether the cases were real or the comparison honest (the
#           rule-5a reviewer reads it). Warns until BLOCK_FROM, then blocks.
# Related:  .claude/rules/workflow.md rule 47, scripts/checks/run-all.sh
#           (surfaces WARNING), scripts/checks/big-sites-guard.sh (the
#           PR-body reading this mirrors).
# History:  MEH-4124 follow-up (creation, Sapir 10/12: «איך פספסת את זה ואיך
#           למנוע מזה לקרות שוב»). The pricing calculator's text fill was
#           tested only on texts its author wrote; the first real owner text
#           («שעה וחצי») was dropped. Copied from big-sites-guard.sh.
#
# Inputs (for tests): REAL_DATA_PR_BODY, REAL_DATA_CHANGED (newline list).
# Otherwise: GITHUB_EVENT_PATH for the body, origin/$GITHUB_BASE_REF for the diff.
#
#   bash scripts/checks/real-data-guard.sh --self-test

set -uo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/exact-pr-diff.sh"

. "$(dirname "${BASH_SOURCE[0]}")/lib/merge-queue-batch.sh"
# A Mergify batch PR: every member PR passed this guard at queue time (MEH-4440).
if is_merge_queue_batch; then
  echo "real-data-guard: skipped — Mergify batch PR; each queued PR passed it on its own (MEH-4440)"
  exit 0
fi

pr_body() {
  if [ -n "${REAL_DATA_PR_BODY+x}" ]; then printf '%s\n' "$REAL_DATA_PR_BODY"; return 0; fi
  local ev="${GITHUB_EVENT_PATH:-}"
  [ -n "$ev" ] && [ -r "$ev" ] || return 1
  python3 -c '
import json, sys
ev = json.load(open(sys.argv[1], encoding="utf-8"))
pr = ev.get("pull_request")
if pr is None: sys.exit(1)
print(pr.get("body") or "")
' "$ev" 2>/dev/null
}

changed_files() {
  if [ -n "${REAL_DATA_CHANGED+x}" ]; then printf '%s\n' "$REAL_DATA_CHANGED"; return 0; fi
  [ -n "${GITHUB_BASE_REF:-}" ] || return 1
  exact_pr_diff --name-only && return 0
  git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
  git merge-base "origin/$GITHUB_BASE_REF" HEAD >/dev/null 2>&1 || git fetch --no-tags --quiet --deepen=100 2>/dev/null || true
  git diff --name-only "origin/$GITHUB_BASE_REF...HEAD" 2>/dev/null
}

is_ui_file() {
  case "$1" in
    frontend/app/*|frontend/components/*|frontend/lib/*|backend/app/services/*|backend/app/routers/*) ;;
    *) return 1 ;;
  esac
  case "$1" in
    *__tests__*|*.test.*|*.spec.*|*.md) return 1 ;;  # .md: a note for authors, never rendered (#5069)
  esac
  return 0
}

has_section() {
  grep -qiE '^##[[:space:]]+Real data[[:space:]]*$|^Real data:[[:space:]]*n/a[[:space:]]*[—–-][[:space:]]*[^[:space:]]' <<<"$1"
}

# Warn for a week so open PRs can add the line, then block (big-sites-guard
# learnt that a warn-only line goes missing on most PRs, MEH-3176).
BLOCK_FROM="2026-12-17"
blocking_now() {
  local today="${GUARD_TODAY:-$(TZ=Asia/Jerusalem date +%F)}"
  [[ ! "$today" < "$BLOCK_FROM" ]]
}
release_or_bot() {  # staging → main release PRs and dependabot carry no evidence lines
  case "${GITHUB_HEAD_REF:-}" in
    dependabot/*) return 0 ;;
    staging) [ "${GITHUB_BASE_REF:-}" = "main" ] && return 0 ;;
  esac
  return 1
}
# run → prints one line; returns 1 only for a missing section from BLOCK_FROM on
run() {
  local body files ui=""
  if ! body="$(pr_body)"; then
    echo "real-data-guard: skipped — not a pull request (no PR body to read)"
    return 0
  fi
  if ! files="$(changed_files)"; then
    echo "real-data-guard: skipped — no base branch to diff against"
    return 0
  fi
  while IFS= read -r f; do
    [ -n "$f" ] && is_ui_file "$f" && { ui="$f"; break; }
  done <<<"$files"
  if [ -z "$ui" ]; then
    echo "real-data-guard: OK — no user-facing file changed"
  elif has_section "$body"; then
    echo "real-data-guard: OK — PR body has the Real data section"
  elif release_or_bot; then
    echo "real-data-guard: skipped — release or dependabot PR"
  elif blocking_now; then
    echo "real-data-guard: FAIL (blocking since $BLOCK_FROM) — $ui changes what users see, and the PR body has no «## Real data» section (the feature run on 3 real businesses or texts from the site, compared with reality) or «Real data: n/a — <reason>» line (workflow rule 47)"
    return 1
  else
    echo "real-data-guard: WARNING — $ui changes what users see, and the PR body has no «## Real data» section (the feature run on 3 real businesses or texts from the site, compared with reality) or «Real data: n/a — <reason>» line (workflow rule 47)"
  fi
  return 0
}

self_test() {
  local fails=0 out
  check() { # name expected-substring body changed
    out="$(REAL_DATA_PR_BODY="$3" REAL_DATA_CHANGED="$4" run)"
    if grep -qF -- "$2" <<<"$out"; then echo "  ok   $1"; else echo "  FAIL $1 → $out"; fails=$((fails+1)); fi
  }
  echo "real-data-guard self-test:"
  check "ui file, no section → warns"      "WARNING"  "## What"$'\n'"x"  "frontend/components/HubShell.jsx"
  check "ui file, heading → ok"            "OK — PR body"  "## Real data"$'\n'"yamit-desserts…"  "frontend/app/[locale]/events/page.js"
  check "markdown under components → ok" "OK"  ""  "frontend/components/CLAUDE.md"
  check "ui file, n/a line → ok"           "OK — PR body"  "Real data: n/a — copy only"  "frontend/components/Footer.jsx"
  check "heading inside text is not one"   "WARNING"  "we skipped ## Real data here"  "frontend/components/Footer.jsx"
  check "a Big sites section is not this one" "WARNING"  "## Big sites"  "frontend/components/Footer.jsx"
  check "an AI reader change → warns"      "WARNING"  ""  "backend/app/services/pricing_reader.py"
  check "a lib change → warns"             "WARNING"  ""  "frontend/lib/pricing-calculator.js"
  check "test-only change → ok"            "no user-facing"  ""  "frontend/__tests__/HubShellHeroHeight.test.js"
  check "alembic-only change → ok"         "no user-facing"  ""  "backend/alembic/versions/x.py"
  # anchored to a real repo file, as testing.md asks
  if [ -f frontend/components/HubShell.jsx ]; then
    check "real file frontend/components/HubShell.jsx" "WARNING" "" "frontend/components/HubShell.jsx"
  else echo "  FAIL real-file anchor missing"; fails=$((fails+1)); fi
  check "n/a with no reason is not enough" "WARNING" "Real data: n/a" "frontend/components/Footer.jsx"
  out="$(GUARD_TODAY=2026-12-17 REAL_DATA_PR_BODY="x" REAL_DATA_CHANGED="frontend/components/Footer.jsx" run; echo "exit=$?")"
  if grep -qF "FAIL" <<<"$out" && grep -qF "exit=1" <<<"$out"; then echo "  ok   from BLOCK_FROM a missing section fails"; else echo "  FAIL blocking → $out"; fails=$((fails+1)); fi
  out="$(GITHUB_HEAD_REF=dependabot/npm/x REAL_DATA_PR_BODY="x" REAL_DATA_CHANGED="frontend/components/Footer.jsx" GUARD_TODAY=2026-12-17 run; echo "exit=$?")"
  if grep -qF "exit=0" <<<"$out"; then echo "  ok   dependabot → skipped"; else echo "  FAIL dependabot → $out"; fails=$((fails+1)); fi
  out="$(unset REAL_DATA_PR_BODY; GITHUB_EVENT_PATH=/nonexistent run)"
  if grep -qF "skipped — not a pull request" <<<"$out"; then echo "  ok   no PR body → skipped, not OK"; else echo "  FAIL no-body → $out"; fails=$((fails+1)); fi
  [ "$fails" -eq 0 ] && echo "self-test passed" || { echo "self-test FAILED ($fails)"; return 1; }
}

cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
if [ "${1:-}" = "--self-test" ]; then GUARD_TODAY=2026-11-21 self_test; exit $?; fi
run
