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
#            [--known-red "<guard: why it is not this PR's>"]
#         Allow 10 minutes (Bash timeout 600000).
set -euo pipefail

REPO="${OPEN_PR_REPO:-levismadar80-ship-it/FoodMamkor}"
base=staging; title=""; body_file=""; keep_draft=0; known_red=""; labels=()
while [ $# -gt 0 ]; do
  case "$1" in
    --title) title=$2; shift 2 ;;
    --body-file) body_file=$2; shift 2 ;;
    --base) base=$2; shift 2 ;;
    --label) labels+=("$2"); shift 2 ;;
    --keep-draft) keep_draft=1; shift ;;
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
