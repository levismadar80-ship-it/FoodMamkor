#!/usr/bin/env bash
#
# Module:   account-copy-check
# Purpose:  Compare each skill that lives both in the repo
#           (.agents/skills/<name>/SKILL.md) and in Sapir's claude.ai account
#           (synced into a session under ~/.claude/skills/synced/*/<name>/)
#           and report any that differ. One home per skill (ADR-035): the
#           repo is the source. Compared: the body after the frontmatter
#           (a saved skill card rewrites the frontmatter's formatting, so the
#           frontmatter itself is not compared byte for byte).
# Touches:  nothing — read-only.
# Does NOT: run in CI (CI has no account copy), nor fix a difference. A
#           difference is fixed by a propose_skills card with the repo text.
# History:  03/12/2026 — the account copy of mehamakor-daily-outreach was a
#           week stale (it still opened with «פרסומת · מהמקור») while the
#           repo copy had moved on; a message went out from the stale copy.
#
# USAGE
#   bash scripts/skills/account-copy-check.sh   # exit 1 if any pair differs
#
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SYNCED_GLOB="${ACCOUNT_SKILLS_DIR:-$HOME/.claude/skills/synced}"

shopt -s nullglob
dirs=("$SYNCED_GLOB"/*/)
if [ ${#dirs[@]} -eq 0 ]; then
  echo "account-copy-check: no account skills in this session ($SYNCED_GLOB) — nothing compared"
  exit 0
fi

# Body = everything after the second «---» line; surrounding blank lines dropped.
body() { awk 'n>=2{print} /^---[[:space:]]*$/{n++}' "$1" | sed -e '/./,$!d' | sed -e :a -e '/^\n*$/{$d;N;ba' -e '}'; }

same=0; diff_n=0
for d in "${dirs[@]}"; do
  for acct in "$d"*/SKILL.md; do
    name="$(basename "$(dirname "$acct")")"
    repo="$ROOT/.agents/skills/$name/SKILL.md"
    [ -f "$repo" ] || continue
    if cmp -s <(body "$acct") <(body "$repo"); then
      echo "SAME  $name"; same=$((same + 1))
    else
      echo "DIFF  $name  (account $(wc -c <"$acct") bytes, repo $(wc -c <"$repo") bytes)"
      diff_n=$((diff_n + 1))
    fi
  done
done
echo "account-copy-check: compared=$((same + diff_n)) same=$same diff=$diff_n"
[ "$diff_n" -eq 0 ]
