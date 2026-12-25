#!/usr/bin/env bash
#
# Module:   open-pictures-pr.sh
# Purpose:  After site-pictures.mjs retook the pictures of our screens, put the
#           changed ones in one PR to staging, with before and after side by
#           side, for a person to look at.
# Touches:  a new feature branch and a PR on GitHub. Never staging, never a merge.
# Related:  frontend/e2e/marketing/site-pictures.mjs, the site_pictures job of
#           .github/workflows/recurring-checks.yml.
# History:  MEH-4407 (Sapir 24/12/2026: pictures that do not go stale).
#
# USAGE  GH_TOKEN=<app token> bash scripts/ops/open-pictures-pr.sh <report.md>
#        --body-only <report.md>   prints the PR body and stops (no token needed)
set -euo pipefail

body_only=0
if [ "${1:-}" = "--body-only" ]; then body_only=1; shift; fi
report="${1:?the report file of site-pictures.mjs --report}"
repo="${GITHUB_REPOSITORY:-levismadar80-ship-it/FoodMamkor}"
paths=(frontend/public/images/guides/dashboard frontend/public/join/orders)
# Matches the allowed names (scripts/checks, workflow rule 3).
branch="feature/meh-4407-weekly-pictures-$(date -u +%Y%m%d%H%M)"

if [ ! -f "$report" ]; then echo "::error::pictures: no report file at $report"; exit 1; fi
# A picture taken for the first time is untracked, so git diff alone misses it.
mapfile -t changed < <(git diff --name-only -- "${paths[@]}"; git ls-files --others --exclude-standard -- "${paths[@]}")
if [ "${#changed[@]}" -eq 0 ]; then echo "pictures: nothing changed, no PR."; exit 0; fi

body() { # <before sha> <after sha>
  local raw="https://raw.githubusercontent.com/$repo" file
  cat <<TXT
Some of our screens changed, so the pictures of them in the guides and on /join/orders were taken again (weekly run, demo business on staging). Look at each pair before merging: the new picture should be the same screen, whole and in Hebrew.

| Picture | Before | After |
|---|---|---|
TXT
  for file in "${changed[@]}"; do
    local was="new picture"
    if git cat-file -e "$1:$file" 2>/dev/null; then was="<img src=\"$raw/$1/$file\" width=\"220\">"; fi
    echo "| \`${file##*/}\` | $was | <img src=\"$raw/$2/$file\" width=\"220\"> |"
  done
  printf '\n## What the script measured\n\n'
  cat "$report"
  cat <<'TXT'

Skills: none fit — pictures retaken by a script, no code and no copy
Business types: none — pictures of the demo business only
Privacy: none — demo business and sample data only

Real data: n/a — demo business, pictures only

Refs MEH-4407
Remaining: whoever looks at the pairs adds the Reviewer line; the check stays red until then
TXT
}

before="$(git rev-parse HEAD)"
if [ "$body_only" = 1 ]; then body "$before" "$before"; exit 0; fi

open="$(gh api "repos/$repo/pulls?state=open&base=staging&per_page=100" --paginate \
  --jq '.[] | select(.head.ref | startswith("feature/meh-4407-weekly-pictures")) | "\(.created_at[:10]) \(.html_url)"')"
if [ -n "$open" ]; then
  # Oldest first: the pictures wait on a person, and a green run every week
  # would hide that nobody came.
  if [[ "$(sort <<<"$open" | head -1)" < "$(date -u -d '8 days ago' +%Y-%m-%d)" ]]; then
    echo "::error::pictures: a PR of this job has been open for over a week, so new pictures are not coming in: $open"
    exit 1
  fi
  echo "::notice::pictures: an earlier PR of this job is still open ($open), so no second one."
  exit 0
fi

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
# hooksPath=/dev/null: no git hook that npm installed runs beside this token.
git -c core.hooksPath=/dev/null switch --quiet --create "$branch"
git add -- "${changed[@]}"
git -c core.hooksPath=/dev/null commit --quiet -m "chore: retake the pictures of our screens (MEH-4407)"
git -c core.hooksPath=/dev/null push --quiet \
  "https://x-access-token:${GH_TOKEN}@github.com/${repo}.git" "HEAD:refs/heads/$branch"
out="${RUNNER_TEMP:-/tmp}/pictures-body.md"
body "$before" "$(git rev-parse HEAD)" > "$out"
gh pr create --repo "$repo" --base staging --head "$branch" \
  --title "chore: retake ${#changed[@]} pictures of our screens" --body-file "$out"
