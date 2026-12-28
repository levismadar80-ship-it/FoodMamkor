#!/usr/bin/env bash
#
# Module:   check-account-skill-drift.sh
# Purpose:  Name every skill that exists both in the repo (.agents/skills) and
#           as an account skill synced into this session, and whose SKILL.md
#           differs. Found 11/12/2026: the four mehamakor-* skills had two
#           copies with conflicting rules, so a session could follow either.
# Touches:  nothing; reads the synced account skills (cloud sessions only:
#           ~/.claude/skills/synced/<id>/<name>/SKILL.md).
# Does NOT: run in CI (CI has no account skills) or fix anything. Since
#           24/12/2026 no repo skill may have an account copy at all; use
#           scripts/skills/account-copy-check.sh, which fails on any copy.
# Usage:    bash scripts/check-account-skill-drift.sh   (exit 1 = drift)
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SYNCED="${ACCOUNT_SKILLS_DIR:-$HOME/.claude/skills/synced}"
shopt -s nullglob
acct=("$SYNCED"/*/*/SKILL.md)
if [ "${#acct[@]}" -eq 0 ]; then
  echo "check-account-skill-drift: no synced account skills under $SYNCED, NOT checked"
  exit 0
fi
drift=0 shared=0
for a in "${acct[@]}"; do
  name="$(basename "$(dirname "$a")")"
  r="$ROOT/.agents/skills/$name/SKILL.md"
  [ -f "$r" ] || continue
  shared=$((shared+1))
  if ! diff -q <(sed -e '$a\' "$a") <(sed -e '$a\' "$r") >/dev/null; then
    echo "DRIFT $name: account copy differs from .agents/skills/$name/SKILL.md ($(diff <(sed -e '$a\' "$a") <(sed -e '$a\' "$r") | grep -c '^[<>]') lines)"
    drift=$((drift+1))
  fi
done
echo "check-account-skill-drift: $shared shared, $drift differ"
[ "$drift" -eq 0 ]
