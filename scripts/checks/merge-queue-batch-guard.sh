#!/usr/bin/env bash
#
# Module:   merge-queue-batch-guard.sh
# Purpose:  Self-test of lib/merge-queue-batch.sh, which lets 13 PR-body and
#           PR-shape guards skip the draft PR Mergify opens to test a batch
#           (MEH-4440). It must say yes ONLY for a mergify/merge-queue/* branch
#           whose PR Mergify's app opened, so naming a branch that way is not
#           a way around the evidence guards.
# Does NOT: check that each of the 13 guards calls the function (two are tried).
# Touches:  nothing; writes fixtures to a mktemp dir, stdout only.
# Cases:    four on the function itself, and two on a real guard
#           (skills-line-guard.sh): it skips the batch, and fails a lookalike.
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# The guard must run its checks even when CI runs it on a batch PR.
unset GITHUB_HEAD_REF GITHUB_EVENT_PATH
. "$here/lib/merge-queue-batch.sh"

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
printf '{"pull_request":{"body":"Merge queue batch","user":{"login":"mergify[bot]"}}}' >"$tmp/bot.json"
printf '{"pull_request":{"body":"Merge queue batch","user":{"login":"levismadar80-ship-it"}}}' >"$tmp/person.json"

fail=0
expect() { # NAME WANT(yes|no) HEAD EVENT
  local got=no
  GITHUB_HEAD_REF="$3" GITHUB_EVENT_PATH="$4" is_merge_queue_batch && got=yes
  if [ "$got" = "$2" ]; then echo "  ok   $1"; else echo "  FAIL $1 (want $2, got $got)"; fail=1; fi
}
expect "Mergify batch branch opened by mergify[bot]"     yes mergify/merge-queue/abc "$tmp/bot.json"
expect "same branch name opened by a person"             no  mergify/merge-queue/abc "$tmp/person.json"
expect "a feature branch, even from mergify[bot]"        no  feature/meh-1-x         "$tmp/bot.json"
expect "batch branch with no event payload"              no  mergify/merge-queue/abc ""

run_real() { # NAME WANT_RC EVENT
  local rc
  GITHUB_HEAD_REF=mergify/merge-queue/abc GITHUB_BASE_REF=staging GITHUB_EVENT_PATH="$3" \
    bash "$here/skills-line-guard.sh" >/dev/null 2>&1; rc=$?
  if [ "$rc" = "$2" ]; then echo "  ok   $1"; else echo "  FAIL $1 (want exit $2, got $rc)"; fail=1; fi
}
run_real "skills-line-guard skips a real batch"              0 "$tmp/bot.json"
run_real "skills-line-guard fails a lookalike with no Skills" 1 "$tmp/person.json"

if [ "$fail" -ne 0 ]; then echo "merge-queue-batch-guard: FAIL"; exit 1; fi
echo "merge-queue-batch-guard: OK — 6 cases"
