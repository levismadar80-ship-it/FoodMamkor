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
# Cancelled runs (superseded by a newer push or run) are counted, never
# reported as failures. Exit: 0 all done and none failed · 1 a check failed · 2 still running ·
#       3 usage or API error.
set -euo pipefail

pr="${1:-}"; n="${2:-25}"
[[ "$pr" =~ ^[0-9]+$ ]] || { echo "usage: $0 <pr-number> [lines]" >&2; exit 3; }
repo="${GITHUB_REPOSITORY:-$(git remote get-url origin | sed -E 's#.*github.com[:/]##; s#\.git$##')}"

sha=$(gh api "repos/$repo/pulls/$pr" --jq .head.sha) || exit 3
# Each check name counts once, at its newest run: a draft run or a run a
# later push replaced does not read as a failure (MEH-4178).
# per_page=100 in one window: a missing check is never read as absent
# (CLAUDE.md «Any paginated listing is evidence of PRESENCE»).
runs=$(gh api "repos/$repo/commits/$sha/check-runs?per_page=100" \
  --jq '[.check_runs[] | {name, status, conclusion, url: .details_url, app: .app.slug, at: (.started_at // "")}]
        | group_by(.name) | map(max_by(.at))') || exit 3

echo "$runs" | jq -r --arg sha "${sha:0:9}" '
  def c(f): map(select(f)) | length;
  "head \($sha) · \(length) checks: \(c(.conclusion=="success")) success, " +
  "\(c(.conclusion=="failure" or .conclusion=="timed_out")) failure, \(c(.conclusion=="cancelled")) cancelled, " +
  "\(c(.status!="completed")) pending, \(c(.conclusion=="skipped" or .conclusion=="neutral")) skipped"'

echo "$runs" | jq -r '.[] | select(.status!="completed") | "PENDING \(.name)"'

failed=0
while IFS=$'\t' read -r name url app; do
  [[ -z "$name" ]] && continue
  failed=1
  echo "FAIL $name  $url"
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
done < <(echo "$runs" | jq -r '.[] | select(.conclusion=="failure" or .conclusion=="timed_out") | [.name, .url, .app] | @tsv')

if [[ $failed == 1 ]]; then exit 1; fi
if echo "$runs" | jq -e 'any(.status!="completed")' >/dev/null; then exit 2; fi
exit 0
