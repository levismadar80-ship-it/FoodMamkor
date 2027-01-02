#!/usr/bin/env bash
#
# Module:   silenced-places-ratchet.sh
# Purpose:  Places in the site's code that silence a check or an error with no
#           reason written may only become fewer: `type: ignore`, `noqa`, `eslint-disable`,
#           `@ts-ignore`, a broad `except` that neither logs nor re-raises, an
#           empty `catch`, a skipped unit test. A PR that adds one writes why,
#           in words, on the same line. Warns until BLOCK_FROM, then fails.
# Touches:  nothing; reads the PR's changed files at both commits.
# Does NOT: keep a baseline (the PR's base commit is the count, so parallel PRs
#           never conflict on it), count skipped browser tests
#           (e2e-self-skip-ratchet.mjs), or judge the reason itself.
# Related:  lib/silenced_places.py (what counts, and its cases), lib/pr-base.sh.
# History:  MEH-4467 (creation: nine try/except/pass had hidden failures).
#
# CONTROL: --self-test runs the scanner's cases and a small repo that must go red.
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
SCAN="$REPO_ROOT/scripts/checks/lib/silenced_places.py"
BLOCK_FROM="2026-12-31"
# shellcheck source=lib/merge-queue-batch.sh
. scripts/checks/lib/merge-queue-batch.sh
# shellcheck source=lib/pr-base.sh
. scripts/checks/lib/pr-base.sh

# judge <found> <today>: prints it, returns 1 from the blocking day
judge() {
  [ -n "$1" ] || return 0
  if [[ "$2" < "$BLOCK_FROM" ]]; then
    echo "WARNING (blocks from $BLOCK_FROM): write the reason on the line, or remove what silences it:"; printf '%s\n' "$1"; return 0
  fi
  echo "write the reason on the line, or remove what silences it:"; printf '%s\n' "$1"; return 1
}

self_test() {
  python3 "$SCAN" --self-test || return 1
  local tmp out; tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' RETURN
  out="$(
    cd "$tmp"; git init -q .; mkdir -p backend/app
    commit() { git add backend; git -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -qm "$1"; }
    printf 'a = 1  # noqa: E1\n' >backend/app/old.py; commit base; base="$(git rev-parse HEAD)"
    printf 'a = 1\n' >backend/app/old.py; printf 'a = 1  # noqa: E1\n' >backend/app/moved.py; commit moved
    python3 "$SCAN" --compare "$base" && echo "moved-ok"
    printf 'b = 1  # noqa: E1\n' >backend/app/new.py; commit added
    python3 "$SCAN" --compare "$base" || echo "added-red"
    printf 'b = 1  # noqa: E1 the import runs a hook\n' >backend/app/new.py; commit reason
    python3 "$SCAN" --compare "$base" && echo "reason-ok"
  )"
  for want in moved-ok added-red reason-ok 'backend/app/new.py:1:'; do
    grep -q "$want" <<<"$out" || { echo "self-test FAIL: no '$want' in: $out"; return 1; }
  done
  { out="$(judge x 2026-12-30)" && grep -q '^WARNING ' <<<"$out"; } || { echo "self-test FAIL: no warning the day before"; return 1; }
  if judge x "$BLOCK_FROM" >/dev/null; then echo "self-test FAIL: passed on the blocking day"; return 1; fi
}

if [ "${1:-}" = "--self-test" ]; then self_test && echo "self-test: every case behaved"; exit; fi
self_test || exit 1
if ! base="$(pr_base)"; then
  echo "silenced-places-ratchet: not judged here (not a PR of its own into staging, or origin/staging is missing)"; exit 0
fi
[ "$base" != "unresolved" ] || { echo "silenced-places-ratchet: this PR's base commit is not in the checkout"; exit 1; }
found="$(python3 "$SCAN" --compare "$base")" || [ -n "$found" ] || { echo "silenced-places-ratchet: the scan itself failed"; exit 1; }
judge "$found" "${SILENCED_TODAY:-$(date -u +%F)}" || exit 1
[ -n "$found" ] || echo "silenced-places-ratchet: no new silenced place without a reason"
