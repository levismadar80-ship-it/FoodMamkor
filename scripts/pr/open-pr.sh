#!/usr/bin/env bash
#
# Module:   open-pr.sh
# Purpose:  Open a PR the way workflow rule 46 asks, in one command: as a
#           draft with its whole body and every label, then mark it ready once
#           (one full CI run, E2E included).
# Touches:  GitHub REST API (pulls, issue labels, ccr ready_for_review).
# Does NOT: push (push first, after scripts/merge-staging.sh), subscribe the
#           thread to PR activity (no subscriptions: one scheduled CI check per
#           round), merge, or arm auto-merge (the merge thread decides).
# Related:  .claude/rules/workflow.md rule 46; scripts/merge-staging.sh.
# History:  MEH-4443 (Sapir 16/12: «למה אתה לא משתמש בסקריפט כדי לקצר תהליכים?»).
#
# USAGE  bash scripts/pr/open-pr.sh --title "fix: …" --body-file body.md \
#            [--base staging] [--label run-e2e]… [--keep-draft]
set -euo pipefail

REPO="${OPEN_PR_REPO:-levismadar80-ship-it/FoodMamkor}"
base=staging; title=""; body_file=""; keep_draft=0; labels=()
while [ $# -gt 0 ]; do
  case "$1" in
    --title) title=$2; shift 2 ;;
    --body-file) body_file=$2; shift 2 ;;
    --base) base=$2; shift 2 ;;
    --label) labels+=("$2"); shift 2 ;;
    --keep-draft) keep_draft=1; shift ;;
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
