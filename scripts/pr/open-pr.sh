#!/usr/bin/env bash
#
# Module:   open-pr.sh
# Purpose:  Open a PR the way workflow rule 46 asks, in one command: check the
#           body with check-body.sh, open a draft with its whole body and every
#           label, then mark it ready once (one full CI run, E2E included).
#           Before that it runs every repo guard and, for a frontend change,
#           the dead-code check (Knip). A body or code they refuse opens nothing
#           (exit 1); for a base other than staging the body is not checked, and
#           it says so. --known-red is for a guard that is red on the base too:
#           it never lets a refused body through.
#           While 30 PRs into staging are open it opens no new one: land what is
#           open first.
# Touches:  GitHub REST API (pulls, issue labels, ccr ready_for_review).
# Does NOT: push (push first, after scripts/merge-staging.sh), subscribe the
#           thread to PR activity (no subscriptions: one scheduled CI check per
#           round), merge, or arm auto-merge (the merge thread decides).
# Related:  .claude/rules/workflow.md rule 46; scripts/merge-staging.sh;
#           scripts/pr/check-body.sh.
# History:  MEH-4443 (Sapir 16/12: «למה אתה לא משתמש בסקריפט כדי לקצר תהליכים?»).
#
# USAGE  bash scripts/pr/open-pr.sh --title "fix: …" --body-file body.md \
#            [--base staging] [--label run-e2e]… [--keep-draft] \
#            [--over-limit "<why this one cannot wait>"] \
#            [--known-red "<guard: why it is not this PR's>"]
#         Past the limit only a PR labelled fixes-staging-red opens by itself.
#         Any other needs --over-limit, and the reason is written in its body.
#         Allow 10 minutes (Bash timeout 600000).
set -euo pipefail

REPO="${OPEN_PR_REPO:-levismadar80-ship-it/FoodMamkor}"
base=staging; title=""; body_file=""; keep_draft=0; over_limit=""; known_red=""; labels=()
# Sapir 30/12/2026: 1,135 PRs were opened in ten days, about 40 a day land, and
# nothing stopped the rest from piling up. GitHub's own limit on open PRs holds
# only people with no write access.
MAX_OPEN=30
while [ $# -gt 0 ]; do
  case "$1" in
    --title) title=$2; shift 2 ;;
    --body-file) body_file=$2; shift 2 ;;
    --base) base=$2; shift 2 ;;
    --label) labels+=("$2"); shift 2 ;;
    --keep-draft) keep_draft=1; shift ;;
    --over-limit) over_limit=${2:?open-pr: --over-limit needs the reason}; shift 2 ;;
    --known-red) known_red=${2:?open-pr: --known-red needs the guard and why}; shift 2 ;;
    *) echo "open-pr: unknown argument $1" >&2; exit 2 ;;
  esac
done
[ -n "$title" ] && [ -f "$body_file" ] || { echo "open-pr: --title and an existing --body-file are required" >&2; exit 2; }

branch="$(git branch --show-current)"
case "$branch" in staging|main|"") echo "open-pr: on '$branch'; run it on a feature branch." >&2; exit 2 ;; esac

# The PR must show what is on this machine: the branch is pushed and current.
local_sha="$(git rev-parse HEAD)"
remote_sha="$(git ls-remote origin "refs/heads/$branch" | cut -f1)"
if [ "$local_sha" != "$remote_sha" ]; then
  echo "open-pr: origin/$branch is '${remote_sha:-missing}', HEAD is $local_sha. Push first." >&2
  exit 2
fi

# Safe to run twice: an open PR for this branch is reused, never duplicated.
owner="${REPO%%/*}"
existing="$(gh api "repos/$REPO/pulls?state=open&head=$owner:$branch" --jq '.[0] | "\(.number) \(.draft)"')"
if [ -n "$existing" ] && [ "$existing" != "null null" ]; then
  pr="${existing% *}"; is_draft="${existing#* }"
  echo "open-pr: already open as #$pr (body left as it is; edit it on the PR)"
else
  if [ "$base" = staging ] && ! printf '%s\n' "${labels[@]-}" | grep -xF fixes-staging-red >/dev/null; then
    # The bots' own PRs (merge queue batches, Dependabot) are not ours to
    # finish. They can fill a page, so read on until 30 are found or a page
    # is not full.
    open=0; page=1; rows=100
    while [ "$rows" -eq 100 ] && [ "$open" -lt "$MAX_OPEN" ]; do
      read -r rows ours < <(gh api "repos/$REPO/pulls?state=open&base=staging&per_page=100&page=$page" \
        --jq '"\(length) \([.[] | select(.user.type != "Bot")] | length)"')
      open=$((open + ours)); page=$((page + 1))
    done
    if [ "$open" -ge "$MAX_OPEN" ]; then
      if [ -z "$over_limit" ]; then
        echo "open-pr: nothing opened. At least $open PRs are open and the limit is $MAX_OPEN." >&2
        echo "  Keep working on the branch, and send the merge thread its name, commit and body file." >&2
        echo "  A fault on the live site, or a near date: --over-limit \"<why it cannot wait>\"." >&2
        exit 1
      fi
      with_reason="$(mktemp)"
      { cat "$body_file"; printf '\n\nOver the limit of %s open PRs: %s\n' "$MAX_OPEN" "$over_limit"; } >"$with_reason"
      body_file="$with_reason"
    fi
  fi
  # What CI would refuse, before CI does (Sapir 30/12/2026): between 29/12 and
  # 30/12 Repo guards turned 50 PR runs red, most of them on a line of the body,
  # and dead code turned more. The three run side by side, so the wait is the
  # longest of them (1-5 min).
  here="$(dirname "$0")"; logs="$(mktemp -d)"
  # check-body.sh compares with staging only, so for another base it proves nothing.
  body_pid=""; code_pid=""
  if [ "$base" != staging ]; then
    echo "open-pr: the body was NOT checked: check-body.sh knows only PRs into staging, this one goes into $base" >&2
  else
    bash "$here/check-body.sh" "$body_file" --title "$title" \
      --labels "$(IFS=,; echo "${labels[*]-}")" >"$logs/body" 2>&1 & body_pid=$!
  fi
  bash "$here/../checks/run-all.sh" >"$logs/guards" 2>&1 & guards_pid=$!
  if [ -n "$(git diff --name-only "origin/$base...HEAD" -- frontend)" ]; then
    if [ -x frontend/node_modules/.bin/knip ]; then
      # Without the generated API client (not in git) Knip reports every file that uses it.
      { [ -d frontend/lib/generated ] || npm --prefix frontend run --silent postinstall; } >"$logs/code" 2>&1 \
        && node "$here/../checks/lint-ratchet.mjs" >>"$logs/code" 2>&1 & code_pid=$!
    else
      echo "open-pr: dead code was NOT checked: no frontend/node_modules (npm ci in frontend/)" >&2
    fi
  fi
  refused=0; red=0
  if [ -n "$body_pid" ] && ! wait "$body_pid"; then
    refused=1
    awk '/^FAIL /{f=1} /^(PASS|WARN|SKIP) /{f=0} f' "$logs/body" >&2
    grep -q '^FAIL ' "$logs/body" || tail -n 5 "$logs/body" >&2
  fi
  if ! wait "$guards_pid"; then
    red=1; echo "FAIL repo guards (full log: $logs/guards)" >&2
    awk '/^───── FAIL/{f=1} /^───── [^F]/{f=0} f' "$logs/guards" | head -n 40 >&2
    grep -q '^───── FAIL' "$logs/guards" || tail -n 5 "$logs/guards" >&2
  fi
  if [ -n "$code_pid" ] && ! wait "$code_pid"; then
    red=1; echo "FAIL dead code (full log: $logs/code)" >&2; tail -n 15 "$logs/code" >&2
  fi
  if [ "$red" -eq 1 ] && [ -n "$known_red" ]; then
    echo "open-pr: opened with a known red: $known_red" >&2; red=0
  fi
  if [ "$refused" -eq 1 ] || [ "$red" -eq 1 ]; then
    echo "open-pr: nothing opened. Fix the lines above, push and run again. A guard that is red on $base too: --known-red \"<guard: why>\"." >&2
    exit 1
  fi
  pr="$(gh api "repos/$REPO/pulls" -f title="$title" -f head="$branch" -f base="$base" \
        -F draft=true -F body=@"$body_file" --jq .number)"
  is_draft=true
  echo "open-pr: draft PR #$pr opened"
fi

# Only labels the PR lacks: every label event on a ready PR starts a CI run.
have="$(gh api "repos/$REPO/issues/$pr/labels" --jq '.[].name')"
missing=(); for l in "${labels[@]}"; do grep -qxF "$l" <<<"$have" || missing+=("$l"); done
if [ ${#labels[@]} -gt 0 ] && [ ${#missing[@]} -eq 0 ]; then
  echo "open-pr: labels already on #$pr"
elif [ ${#missing[@]} -gt 0 ]; then
  args=(); for l in "${missing[@]}"; do args+=(-f "labels[]=$l"); done
  gh api "repos/$REPO/issues/$pr/labels" "${args[@]}" --jq 'map(.name) | join(", ")' \
    | sed 's/^/open-pr: labels: /'
fi

if [ "$keep_draft" -eq 0 ] && [ "$is_draft" != "true" ]; then
  echo "open-pr: #$pr is already ready"
elif [ "$keep_draft" -eq 0 ]; then
  gh api -X POST "repos/$REPO/pulls/$pr/ccr/ready_for_review" >/dev/null
  echo "open-pr: #$pr marked ready (one CI run starts now)"
fi
echo "https://github.com/$REPO/pull/$pr"
