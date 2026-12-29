#!/usr/bin/env bash
# Module:   scheduled-failure-alert
# Purpose:  Turn a failed scheduled or production run (the weekly backup
#           restore drill, the dependency audit, a production deploy, ...) into
#           a GitHub issue that is assigned to Sapir and mentions her, so
#           GitHub sends a push to her phone (GitHub Mobile) as well as an
#           email. One open issue per workflow: a repeat failure adds a
#           comment, the next green run closes it.
# Why:      A failure that only shows as a red X in the Actions tab is seen by
#           nobody (GitLab 2017: the backup failure emails were rejected by
#           DMARC and no one knew for months). Uptime already works this way
#           (uptime.yml, MEH-2202); this covers everything else that runs on a
#           schedule.
# Touches:  GitHub issues (label `ci-alert`). Nothing else.
# Does NOT: decide which workflows are watched or when: the
#           `workflow_run` list in .github/workflows/scheduled-failure-alert.yml
#           does. Does NOT read any secret.
#           A manual (workflow_dispatch) run only closes: a green re-run
#           after a fix clears the issue without waiting a week.
# Usage:    WF_NAME=... CONCLUSION=failure RUN_URL=... EVENT=schedule \
#             bash scripts/ci/scheduled-failure-alert.sh
#           bash scripts/ci/scheduled-failure-alert.sh --self-test
# Quiet:    ALERT_QUIET=1 (a red E2E or Deploy run on a push to staging, MEH-4467): the
#           issue carries the label only, no assignee and no mention, and a
#           repeat failure adds nothing. It is for the thread that merges, not
#           for Sapir's phone. On 29/12/2026 staging stood red for hours after
#           a merge and nothing said so.
# Env:      ALERT_ASSIGNEE (GitHub login to assign and mention; default the
#           repo owner, levismadar80-ship-it). GH_TOKEN for `gh`.
set -euo pipefail

LABEL="ci-alert"
ASSIGNEE="${ALERT_ASSIGNEE:-levismadar80-ship-it}"

is_failure() {
  case "$1" in
    failure | timed_out | startup_failure) return 0 ;;
    *) return 1 ;;
  esac
}

# deploy_verdict <run conclusion> <probe job conclusion> <run id> <newest run id> [<newest green run id>]
# What a staging Deploy run says about staging. The probe is skipped when a push
# changes no server file, and such a run still ends green: it proves nothing, so
# it never closes an issue. Neither does a run that a newer one replaced.
# A red run handled late says nothing once a newer run's probe was green (the
# fifth argument, empty when there is none); while the newer run is still going,
# the red one counts.
deploy_verdict() {
  if is_failure "$1" && [ -n "${5:-}" ] && [ "$5" -gt "$3" ]; then
    echo unknown
  elif is_failure "$1"; then
    echo failure
  elif [ "$1" = "success" ] && [ "$2" = "success" ] && [ "$3" = "$4" ]; then
    echo success
  else
    echo unknown
  fi
}

alert() {
  local wf="$1" conclusion="$2" run_url="$3" event="$4"
  local title="CI alert: ${wf} failed"
  local now
  now=$(date -u +%Y-%m-%dT%H:%M:%SZ)

  # cancelled / skipped / neutral: say nothing, change nothing.
  if ! is_failure "$conclusion" && [ "$conclusion" != "success" ]; then
    echo "conclusion=$conclusion: no alert, no change"
    return 0
  fi

  gh label create "$LABEL" --color b60205 \
    --description "A scheduled or production run failed (scheduled-failure-alert.sh)" \
    >/dev/null 2>&1 || true

  # A failed lookup aborts (set -e): never read an API error as "no issue"
  # and open a duplicate. The title is quoted inside the search string.
  local open
  open=$(gh issue list --state open --label "$LABEL" \
    --search "\"$title\" in:title" --json number --jq '.[0].number // empty')

  if is_failure "$conclusion"; then
    # A manual run has someone watching it: it may close an issue (the fix
    # worked) but never opens or adds to one.
    if [ "$event" = "workflow_dispatch" ]; then
      echo "manual run failed: someone is watching it, no change"
    elif [ -n "$open" ] && [ -n "${ALERT_QUIET:-}" ]; then
      echo "still red, #$open already says so: no change"
    elif [ -n "$open" ]; then
      gh issue comment "$open" --body "Failed again at $now ($event, $conclusion): $run_url"
      echo "commented on #$open"
    elif [ -n "${ALERT_QUIET:-}" ]; then
      gh issue create --title "$title" --label "$LABEL" --body "**${wf}** ended **${conclusion}** at ${now}. Nothing merges to staging until it is green (rule 41).

${ALERT_DETAIL:-Run: ${run_url}}

What to do: read the failing check AND the staging server's log before changing anything; the fixing PR carries \`fixes-staging-red\`. This issue closes by itself when staging is green again. Runbook: docs/MONITORING.md «CI alerts»."
    else
      local body
      body="@${ASSIGNEE} the run **${wf}** ended **${conclusion}** at ${now} (${event}).

Run: ${run_url}

What to do: open the run, read the first red step. This issue closes by itself on the next green run of the same workflow. Runbook: docs/MONITORING.md «CI alerts»."
      gh issue create --title "$title" --label "$LABEL" --assignee "$ASSIGNEE" --body "$body"
    fi
  elif [ -n "$open" ]; then
    gh issue close "$open" --comment "Green again at $now: $run_url"
    echo "closed #$open"
  else
    echo "success, nothing open: no change"
  fi
}

self_test() {
  # Control: a stub `gh` on PATH records every call. Each case states the
  # calls it must make; a case that makes none would print an empty log, so
  # the counts are asserted, not just the exit code.
  local dir log fails=0
  dir=$(mktemp -d)
  log="$dir/calls"
  cat >"$dir/gh" <<'STUB'
#!/usr/bin/env bash
echo "$*" >>"$GH_LOG"
if [ "$1 $2" = "issue list" ]; then printf '%s' "${STUB_OPEN:-}"; fi
if [ "$1 $2" = "issue create" ]; then echo "https://github.com/x/y/issues/9"; fi
STUB
  chmod +x "$dir/gh"

  run_case() {
    local name="$1" open="$2" conclusion="$3" want="$4" event="${5:-schedule}"
    : >"$log"
    PATH="$dir:$PATH" GH_LOG="$log" STUB_OPEN="$open" \
      alert "Backup restore drill" "$conclusion" "https://run/1" "$event" >/dev/null
    local got
    got=$(grep -cE "^issue (create|comment|close)" "$log" || true)
    local verb
    verb=$(grep -oE "^issue (create|comment|close)" "$log" | head -1 || true)
    if [ "$got:$verb" = "$want" ]; then
      echo "ok   $name ($want)"
    else
      echo "FAIL $name: want '$want', got '$got:$verb'"
      fails=$((fails + 1))
    fi
  }

  run_case "first failure opens an issue" "" failure "1:issue create"
  run_case "repeat failure comments" "12" failure "1:issue comment"
  run_case "timeout counts as failure" "" timed_out "1:issue create"
  run_case "green closes the open issue" "12" success "1:issue close"
  run_case "green with nothing open is silent" "" success "0:"
  run_case "cancelled is silent" "12" cancelled "0:"
  run_case "a green manual re-run closes" "12" success "1:issue close" workflow_dispatch
  run_case "a red manual run is silent" "" failure "0:" workflow_dispatch
  run_case "a red manual run adds nothing" "12" failure "0:" workflow_dispatch

  # The new issue must name and assign the person; a body without the
  # mention would reach nobody's phone.
  : >"$log"
  PATH="$dir:$PATH" GH_LOG="$log" STUB_OPEN="" \
    alert "Deploy" failure "https://run/2" push >/dev/null
  if grep -q -- "--assignee levismadar80-ship-it" "$log" && grep -q "@levismadar80-ship-it" "$log"; then
    echo "ok   new issue assigns and mentions the owner"
  else
    echo "FAIL new issue does not assign or mention the owner"
    fails=$((fails + 1))
  fi

  # Quiet mode (staging): one issue, nobody assigned or mentioned, no repeats.
  export ALERT_QUIET=1
  run_case "quiet: first failure opens an issue" "" failure "1:issue create" push
  if grep -q -- "--assignee\|@levismadar80" "$log"; then
    echo "FAIL quiet: the issue assigns or mentions someone"
    fails=$((fails + 1))
  else
    echo "ok   quiet: nobody is assigned or mentioned"
  fi
  run_case "quiet: a repeat adds nothing" "12" failure "0:" push
  run_case "quiet: green closes" "12" success "1:issue close" push
  run_case "quiet: unknown changes nothing" "12" unknown "0:" push
  unset ALERT_QUIET

  check_deploy() {
    local name="$1" want="$2" got
    shift 2
    got=$(deploy_verdict "$@")
    if [ "$got" = "$want" ]; then
      echo "ok   deploy: $name ($want)"
    else
      echo "FAIL deploy: $name: want '$want', got '$got'"
      fails=$((fails + 1))
    fi
  }
  check_deploy "a failed run is a failure" failure failure failure 5 5
  check_deploy "a failed run counts while a newer one runs" failure failure failure 5 6
  check_deploy "a late red after a newer green says nothing" unknown failure failure 5 6 6
  check_deploy "a red one counts when the last green is older" failure failure failure 5 6 4
  check_deploy "a green probe on the newest run is green" success success success 5 5
  check_deploy "a run that skipped the probe says nothing" unknown success skipped 5 5
  check_deploy "a run with no probe job says nothing" unknown success "" 5 5
  check_deploy "a cancelled run says nothing" unknown cancelled success 5 5
  check_deploy "a green run that was replaced says nothing" unknown success success 5 6

  rm -r "$dir"
  if [ "$fails" -ne 0 ]; then
    echo "self-test: $fails case(s) failed"
    return 1
  fi
  echo "self-test: all cases passed"
}

if [ "${1:-}" = "--deploy-verdict" ]; then
  deploy_verdict "$2" "$3" "$4" "$5" "${6:-}"
  exit 0
fi

if [ "${1:-}" = "--self-test" ]; then
  self_test
  exit $?
fi

: "${WF_NAME:?WF_NAME is required}"
: "${CONCLUSION:?CONCLUSION is required}"
: "${RUN_URL:?RUN_URL is required}"
alert "$WF_NAME" "$CONCLUSION" "$RUN_URL" "${EVENT:-unknown}"
