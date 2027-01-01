#!/usr/bin/env bash
# Module:   product-shots/open-pr
# Purpose:  Puts the pictures run.mjs replaced on one bot branch and opens a PR
#           to staging, or refreshes the PR that is already open.
# Usage:    in CI only (.github/workflows/product-shots.yml). By hand:
#           `open-pr.sh --body` prints the PR body and touches nothing.
# Touches:  the branch feature/meh-4467-product-pictures, that PR, and an issue
#           when GitHub does not let the token open a PR.
# Does NOT: merge, or add merge-queue: a person or a thread looks at the
#           pictures first.
# Why the branch is overwritten: like Renovate and Dependabot, the bot owns it
#           and every run starts from the newest staging. A branch whose last
#           commit is not the bot's is left alone, and the run fails saying so.
# Why the App token (PR_TOKEN): GitHub refuses a PR by GITHUB_TOKEN in this
#           repo, and one it does allow starts no checks.
set -euo pipefail
cd "$(dirname "$0")/../.."

BRANCH="feature/meh-4467-product-pictures"
TITLE="chore(join): product pictures taken again (MEH-4467)"
BOT="41898282+github-actions[bot]@users.noreply.github.com"
DIR="${SHOTS_DIR:-/tmp/product-shots}"
PATHS=(frontend/public/join frontend/public/images/join)

body() {
  cat <<EOF
The site's screens changed, so the computer took the pictures and clips of them again. Only the ones that changed are here.

$(cat "$DIR/report.md")

**How to check:** the run keeps each picture before and after, in its \`product-pictures\` artifact: ${RUN_URL:-the run}. Look that each picture still shows what the sentence beside it says. A picture that came out wrong is fixed in its recipe (\`scripts/product-shots/recipes.mjs\`), not by hand.

How it works: \`docs/features/product-shots.md\`.

Skills: none fit — pictures taken by a script, no design or copy change
Business types: not needed — no feature changed
Announced: not needed — the same pictures, taken again
Real data: not needed — demo data only
Reviewer: none ran — pictures only, no code; whoever merges looks at them first

Refs MEH-4467
Remaining: nothing for this PR; the card stays open because this run repeats every night
EOF
}
if [ "${1:-}" = --body ]; then body; exit 0; fi
[ -n "${CI:-}" ] || { echo "open-pr.sh runs in CI (or --body)"; exit 2; }

git add -A -- "${PATHS[@]}" frontend/lib/product-shots.json frontend/e2e/visual/product-shots/stills
if git diff --cached --quiet; then echo "No picture changed."; exit 0; fi
git reset --quiet

git config user.name "github-actions[bot]"
git config user.email "$BOT"
url="https://x-access-token:${PUSH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"
# hooksPath=/dev/null: the site's code ran in this checkout and could have left a hook.
push() { git -c core.hooksPath=/dev/null push --quiet "$@"; }

old="$(git ls-remote "$url" "refs/heads/$BRANCH" | cut -f1)"
if [ -n "$old" ]; then
  git fetch --quiet --depth=1 "$url" "$old"
  if [ "$(git log -1 --format=%ae "$old")" != "$BOT" ]; then
    echo "::error::$BRANCH has a commit that is not the bot's. Merge or close its PR, then run again."; exit 1
  fi
fi

git checkout --quiet --detach
git add -A -- "${PATHS[@]}"
git commit --quiet --allow-empty -m "chore(join): the pictures that changed (MEH-4467)"
push --force-with-lease="refs/heads/$BRANCH:$old" "$url" "HEAD:refs/heads/$BRANCH"

body > "$DIR/body.md"
owner="${GITHUB_REPOSITORY%%/*}"
pr="$(GH_TOKEN="$PR_TOKEN" gh api "repos/$GITHUB_REPOSITORY/pulls?state=open&base=staging&head=$owner:$BRANCH" --jq '.[0].number // empty')"
if [ -n "$pr" ]; then
  GH_TOKEN="$PR_TOKEN" gh api -X PATCH "repos/$GITHUB_REPOSITORY/pulls/$pr" -F "body=@$DIR/body.md" --jq '"refreshed " + .html_url'
elif ! GH_TOKEN="$PR_TOKEN" gh api "repos/$GITHUB_REPOSITORY/pulls" -f base=staging -f "head=$BRANCH" -f "title=$TITLE" -F "body=@$DIR/body.md" --jq '"opened " + .html_url'; then
  # The App is missing or lost its right to open PRs: ask for one tap instead.
  link="https://github.com/$GITHUB_REPOSITORY/compare/staging...$BRANCH?expand=1"
  text="The pictures are ready on their branch, and GitHub did not let the bot open the PR. Open it here: $link"
  asked="$(gh api "repos/$GITHUB_REPOSITORY/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100" --jq "[.[] | select(.title == \"$TITLE\")][0].number // empty")"
  if [ -n "$asked" ]; then echo "issue #$asked already asks for it"
  else gh api "repos/$GITHUB_REPOSITORY/issues" -f "title=$TITLE" -f "body=$text" --jq '"asked in " + .html_url'; fi
fi

git add -A -- frontend/lib/product-shots.json frontend/e2e/visual/product-shots/stills
git commit --quiet --allow-empty -m "chore(join): point the pages at the new pictures (MEH-4467)"
push "$url" "HEAD:refs/heads/$BRANCH"
