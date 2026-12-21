#!/usr/bin/env bash
#
# Module:   access-staleness.sh
# Purpose:  Warn when a row of docs/ACCESS.md §2 (GitHub Apps) or §5 (outside
#           accounts) was never checked against the live settings page, or
#           was last checked more than MAX_DAYS ago.
# Touches:  nothing — reads docs/ACCESS.md, prints to stdout.
# Does NOT: fail CI. A date must never red or warn on a PR that did not cause
#           it, so it always exits 0 and prints the word WARNING only on a
#           scheduled or manual run: the weekly job of recurring-checks.yml
#           runs run-all.sh and files its WARNING lines as one issue
#           («בדיקה שבועית: אזהרות בריפו»). On a PR it prints counts only.
#           Whether a recorded thing exists at all is the PR guard
#           access-register-guard.sh.
# Related:  docs/ACCESS.md §10, scripts/checks/expiry-register-check.sh (same
#           table-between-markers idea).
# History:  MEH-4234 follow-up, 20/12/2026.
#
# Reads every table between <!-- last-checked:start --> and
# <!-- last-checked:end -->; the last cell of a row is YYYY-MM-DD or
# `unchecked`.
# Usage:    access-staleness.sh [today YYYY-MM-DD] [file]
# Exit:     0 always, except 2 when no rows are found or `today` is not a
#           date (a dead probe must not read as "all checked").
set -euo pipefail

MAX_DAYS=120
TODAY="${1:-$(TZ=Asia/Jerusalem date +%F)}"
FILE="${2:-$(cd "$(dirname "$0")/../.." && pwd)/docs/ACCESS.md}"

rows=$(awk '/<!-- last-checked:start -->/{on=1;next} /<!-- last-checked:end -->/{on=0} on' "$FILE" \
  | grep '^|' | grep -v 'Last checked |$' | grep -Ev '^\|[ :|-]+$' || true)
if [ -z "$rows" ]; then
  echo "ACCESS ERROR: no rows between the last-checked markers in $FILE — every result of this run is void" >&2
  exit 2
fi
if ! today_s=$(date -u -d "$TODAY" +%s 2>/dev/null); then
  echo "ACCESS ERROR: '$TODAY' is not a date — every result of this run is void" >&2
  exit 2
fi

n=0; stale=0; never=0
while IFS= read -r line; do
  n=$((n+1))
  item=$(echo "$line" | awk -F'|' '{gsub(/^ +| +$/,"",$2); print $2}')
  last=$(echo "$line" | awk -F'|' '{gsub(/^ +| +$/,"",$(NF-1)); print $(NF-1)}')
  if [[ "$last" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && last_s=$(date -u -d "$last" +%s 2>/dev/null); then
    days=$(( (today_s - last_s) / 86400 ))
    if [ "$days" -gt "$MAX_DAYS" ]; then
      echo "ACCESS STALE: $item — last checked $last ($days days ago)"
      stale=$((stale+1))
    fi
  else
    echo "ACCESS UNCHECKED: $item — '$last'"
    never=$((never+1))
  fi
done <<< "$rows"
echo "access-staleness: $n rows as of $TODAY — $stale older than $MAX_DAYS days, $never never checked"
case "${GITHUB_EVENT_NAME:-}" in
  schedule|workflow_dispatch)
    if [ $((stale + never)) -gt 0 ]; then
      echo "WARNING: $((stale + never)) rows of docs/ACCESS.md need a live check (§6 review): the lines above"
    fi ;;
esac
