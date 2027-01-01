#!/usr/bin/env bash
#
# Module:   utc-owner-guard.sh
# Purpose:  One owner reads a datetime as UTC: app.models.utc_datetime.as_utc
#           (a naive value is UTC, an aware one is converted). Before MEH-3531
#           step 5, 40 places in backend/app wrote it by hand
#           (`x.replace(tzinfo=timezone.utc)`), some only for naive values,
#           some unconditionally, which relabels an aware non-UTC time instead
#           of converting it.
# Touches:  nothing — reads backend/app and prints file:line.
# Does NOT: see a UTC zone held in a variable (`tz = timezone.utc;
#           x.replace(tzinfo=tz)`), or `datetime(..., tzinfo=UTC)` (building a
#           time, not reading one).
# History:  MEH-3531 step 5 (creation; codemod scripts/codemods/as_utc.py).
#
# THE RULE
#   No `.replace(tzinfo=<UTC>)` in backend/app outside the owner and the
#   clock (app/utils/clock.py: models import the clock, so the clock cannot
#   import models; its copies are the two below). <UTC> is timezone.utc,
#   dt_timezone.utc, UTC or ZoneInfo("UTC"). Comment lines are skipped.
#
# ESCAPE HATCH
#   `guard-ok: <reason>` on the line or ±1.
#
# USAGE
#   bash scripts/checks/utc-owner-guard.sh              # exit 1 on a violation
#   bash scripts/checks/utc-owner-guard.sh --self-test
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

OWNER="backend/app/models/utc_datetime.py"
CLOCK="backend/app/utils/clock.py"
PATTERN='\.replace\(tzinfo=(timezone\.utc|dt_timezone\.utc|UTC|ZoneInfo\("UTC"\))\)'

# scan DIR... → prints file:line of every hand-written UTC read outside the owners
scan() {
  grep -rnE "$PATTERN" "$@" --include='*.py' --exclude-dir=__pycache__ 2>/dev/null \
  | grep -vE '^[^:]+:[0-9]+:[[:space:]]*#' \
  | while IFS=: read -r file line _; do
      [ "$file" = "$OWNER" ] || [ "$file" = "$CLOCK" ] && continue
      from=$(( line > 1 ? line - 1 : 1 ))
      grep -q 'guard-ok:' < <(sed -n "${from},$(( line + 1 ))p" "$file") && continue
      echo "$file:$line"
    done
}

self_test() {
  local tmp fails=0 got
  tmp="$(mktemp -d)" || return 1
  printf '%s\n' 'a = x.replace(tzinfo=timezone.utc)' 'b = as_utc(x)' \
    '# x.replace(tzinfo=timezone.utc) in a comment' 'c = y.replace(tzinfo=UTC).astimezone(TZ)' \
    'd = z.replace(tzinfo=ZoneInfo("UTC"))' 'e = w.replace(tzinfo=None)' \
    'f = v.replace(tzinfo=UTC)  # guard-ok: fixture' 'g = datetime(2026, 1, 1, tzinfo=UTC)' \
    'h = u.replace(tzinfo=dt_timezone.utc)' > "$tmp/x.py"
  got=$(scan "$tmp" | sed 's|.*/||' | tr '\n' ' ')
  [ "$got" = "x.py:1 x.py:4 x.py:5 x.py:9 " ] || { echo "self-test FAIL synthetic: got [$got]"; fails=1; }
  # Anchored on the real owner: it must hold the pattern, or the pattern is dead.
  got=$(grep -cE "$PATTERN" "$OWNER")
  [ "$got" -ge 1 ] || { echo "self-test FAIL anchor: $OWNER holds $got matches, expected >= 1"; fails=1; }
  rm -rf "$tmp"
  [ "$fails" -eq 0 ] && echo "utc-owner-guard self-test PASS"
  return "$fails"
}

if [ "${1:-}" = "--self-test" ]; then self_test; exit $?; fi
self_test >/dev/null || { echo "$0:1: self-test failed — every result of this guard is void"; self_test; exit 1; }

hits=$(scan backend/app)
if [ -n "$hits" ]; then
  while read -r h; do
    echo "  VIOLATION $h: a datetime read as UTC by hand — use as_utc from app.models.utc_datetime (MEH-3531)"
  done <<< "$hits"
  exit 1
fi
echo "utc-owner-guard: PASS"
