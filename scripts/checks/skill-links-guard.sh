#!/usr/bin/env bash
#
# Module:   skill-links-guard.sh
# Purpose:  Prove scripts/check-skill-links.mjs tells a broken checkout from a
#           good one, and that this repo's own links are good.
# Does NOT: see Sapir's own computer: it holds the detector only.
# Why:      CI runs on Linux, where git always writes real symlinks, so CI can
#           never see the Windows failure itself (links stored as text files,
#           project skills silently not loaded; found 11/12/2026). What CI can
#           hold is the detector: if it ever stops going red on a
#           core.symlinks=false clone, this guard goes red.
# Cases:    1. fixture repo cloned with core.symlinks=false  -> checker exit 1
#           2. same fixture cloned normally                    -> checker exit 0
#           3. this repo                                       -> checker exit 0
# Touches:  only a mktemp directory.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CHECK="$ROOT/scripts/check-skill-links.mjs"
command -v node >/dev/null 2>&1 || { echo "FAIL skill-links-guard: node not on PATH, nothing checked (this is not a pass)"; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
fails=0

# A fixture shaped like ours: .agents/skills/x/SKILL.md + .claude/skills/x -> link.
src="$TMP/src"
mkdir -p "$src/.agents/skills/demo" "$src/.claude/skills"
echo "# demo" > "$src/.agents/skills/demo/SKILL.md"
ln -s ../../.agents/skills/demo "$src/.claude/skills/demo"
git -C "$src" init -q
git -C "$src" -c user.name=g -c user.email=g@example.com add -A
git -C "$src" -c user.name=g -c user.email=g@example.com commit -qm fixture

expect() { # NAME WANT_EXIT DIR
  local out code
  out=$(node "$CHECK" "$3" 2>&1); code=$?
  if [ "$code" -eq "$2" ]; then
    echo "PASS $1: exit $code"
  else
    echo "FAIL $1: wanted exit $2, got $code"; printf '%s\n' "$out" | sed 's/^/    /'
    fails=$((fails+1))
  fi
}

git -c core.symlinks=false clone -q "$src" "$TMP/text-links"
# Control: the clone really stored the link as a plain file, or case 1 proves nothing.
if [ -L "$TMP/text-links/.claude/skills/demo" ]; then
  echo "FAIL control: core.symlinks=false still made a real link, case 1 is void"; exit 1
fi
expect "core.symlinks=false clone (links are text files)" 1 "$TMP/text-links"

git -c core.symlinks=true clone -q "$src" "$TMP/real-links"
expect "normal clone (real links)" 0 "$TMP/real-links"

expect "this repo" 0 "$ROOT"

[ "$fails" -eq 0 ] || { echo "skill-links-guard: $fails failed"; exit 1; }
echo "skill-links-guard: all cases pass"
