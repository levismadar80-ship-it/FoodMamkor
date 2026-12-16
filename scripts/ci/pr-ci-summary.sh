#!/usr/bin/env bash
# pr-ci-summary.sh — one CI read for a PR: verdict per check, and for each
# failed GitHub Actions job only its error lines.
#
# Usage: bash scripts/ci/pr-ci-summary.sh <pr-number> [lines-per-failure]
#
# Why: a thread that checks CI by hand spends 3-6 tool calls (PR head, check
# runs, run list, job list, log) and reads whole logs, often thousands of
# lines. This prints one short block. The token guard (scripts/hooks/
# token_guard.py) still counts it as one CI read; call it once per round, at
# the time CI is expected to finish (STANDING_RULES «How to work with Sapir»).
#
# Output:
#   head <sha> · <n> checks: <n> success, <n> failure, <n> pending, <n> skipped
#   FAIL <check name>  <details url>
#     <up to N error lines from that job's log>
#   PENDING <check name>
# Cancelled runs are counted, never reported as failures. Exit: 0 all done
# and none failed · 1 a check failed (failure, timed_out, action_required,
# startup_failure, stale) · 2 still running, or a newest run was cancelled ·
#       3 usage or API error.
set -euo pipefail

pr="${1:-}"; n="${2:-25}"
[[ "$pr" =~ ^[0-9]+$ ]] || { echo "usage: $0 <pr-number> [lines]" >&2; exit 3; }
repo="${GITHUB_REPOSITORY:-$(git remote get-url origin | sed -E 's#.*github.com[:/]##; s#\.git$##')}"

sha=$(gh api "repos/$repo/pulls/$pr" --jq .head.sha) || exit 3
# Each check name counts once, at its newest run: a draft run or a run a
# later push replaced does not read as a failure (MEH-4178). A queued run has
# no started_at and sorts as newest. When an older run of the same name
# failed and the newest did not, a NOTE line says so: two workflows can share
# a job name, and the script cannot tell a rerun from a second workflow.
# All pages are read, and the count is checked against total_count: a missing
# check is never read as absent (CLAUDE.md «Any paginated listing…»).
BAD='["failure","timed_out","action_required","startup_failure","stale"]'
raw=$(gh api --paginate --slurp "repos/$repo/commits/$sha/check-runs?per_page=100") || exit 3
got=$(jq '[.[].check_runs[]] | length' <<<"$raw")
total=$(jq '.[0].total_count' <<<"$raw")
if [[ "$got" != "$total" ]]; then
  echo "read $got of $total check runs; verdict not trusted" >&2; exit 3
fi
all=$(jq --argjson bad "$BAD" '[.[].check_runs[] | {name, status, conclusion,
        url: .details_url, app: .app.slug, at: (.started_at // "9"),
        bad: (.conclusion as $c | $bad | index($c) != null)}]' <<<"$raw")
runs=$(jq 'group_by(.name) | map(max_by(.at))' <<<"$all")

echo "$runs" | jq -r --arg sha "${sha:0:9}" '
  def c(f): map(select(f)) | length;
  "head \($sha) · \(length) checks: \(c(.conclusion=="success")) success, " +
  "\(c(.bad)) failure, \(c(.conclusion=="cancelled")) cancelled, " +
  "\(c(.status!="completed")) pending, \(c(.conclusion=="skipped" or .conclusion=="neutral")) skipped"'

jq -r 'group_by(.name)[] | select((max_by(.at).bad | not) and any(.bad))
       | "NOTE \(.[0].name): an older run with this name failed; newest is \(max_by(.at).conclusion // "pending")"' <<<"$all"

echo "$runs" | jq -r '.[] | select(.status!="completed") | "PENDING \(.name)"'
echo "$runs" | jq -r '.[] | select(.conclusion=="cancelled") | "CANCELLED \(.name)  (no newer run of this name)"'

failed=0
while IFS=$'\t' read -r concl name url app; do
  [[ -z "$name" ]] && continue
  failed=1
  echo "FAIL ($concl) $name  $url"
  # Only GitHub Actions jobs have a log here; the job id is the last number
  # in details_url (…/actions/runs/<run>/job/<job>).
  job=$(sed -nE 's#.*/job/([0-9]+).*#\1#p' <<<"$url")
  if [[ "$app" == "github-actions" && -n "$job" ]]; then
    log=$(gh api "repos/$repo/actions/jobs/$job/logs" 2>/dev/null || true)
    if [[ -z "$log" || "$log" == *"<Error><Code>"* ]]; then
      echo "    (log not available yet or expired; open the url)"; continue
    fi
    printf '%s\n' "$log" \
      | sed -E 's/^[0-9T:.-]+Z //' \
      | grep -E '##\[error\]|Error|ERROR|FAILED|✘|failed|AssertionError|Traceback|exit code [1-9]' \
      | grep -vE 'continue-on-error|::group::|0 failed|\[36;1m|Process completed with exit code' \
      | tail -n "$n" | sed 's/^/    /' || echo "    (no error lines matched; open the url)"
  fi
done < <(echo "$runs" | jq -r '.[] | select(.bad) | "\(.conclusion)\t\(.name)\t\(.url)\t\(.app)"')

if [[ $failed == 1 ]]; then exit 1; fi
# A newest run that was cancelled gave no verdict: not green, not red.
if echo "$runs" | jq -e 'any(.status!="completed" or .conclusion=="cancelled")' >/dev/null; then exit 2; fi
exit 0
