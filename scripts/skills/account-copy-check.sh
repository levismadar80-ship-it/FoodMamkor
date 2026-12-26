#!/usr/bin/env bash
#
# Module:   account-copy-check
# Purpose:  Fail when a repo skill (.agents/skills/<name>/SKILL.md) also has a
#           copy in Sapir's claude.ai account (synced into a session under
#           ~/.claude/skills/synced/*/<name>/), and say whether the copy still
#           matches. One home per skill (ADR-035): the repo. Compared: the body after the frontmatter
#           (a saved skill card rewrites the frontmatter's formatting, so the
#           frontmatter itself is not compared byte for byte).
# Touches:  nothing — read-only.
# Does NOT: run in CI (CI has no account copy), nor fix a difference. A
#           copy is fixed by its owner deleting it in claude.ai (Customize > Skills).
# History:  03/12/2026 — the account copy of mehamakor-daily-outreach was a
#           week stale (it still opened with «פרסומת · מהמקור») while the
#           repo copy had moved on; a message went out from the stale copy.
#           24/12/2026 — Sapir deleted the six account copies; since then any
#           copy fails, also one that matches, because it goes stale later.
#
# USAGE
#   bash scripts/skills/account-copy-check.sh   # exit 1 if any repo skill has an account copy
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
echo "account-copy-check: copies=$((same + diff_n)) same=$same diff=$diff_n"
if [ $((same + diff_n)) -gt 0 ]; then
  echo "account-copy-check: the repo is the only home. Delete these copies in claude.ai (Customize > Skills)"
  exit 1
fi
