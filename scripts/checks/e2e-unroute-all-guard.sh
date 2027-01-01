#!/usr/bin/env bash
#
# Purpose:  Fail when an E2E spec calls `unrouteAll`, which also removes the
#           stubs the shared fixture installed (MEH-3880).
#
# e2e-unroute-all-guard.sh — BLOCKING guard (MEH-3880): no `unrouteAll` in an
# E2E spec.
#
# WHY THIS EXISTS
#   Specs used `page.unrouteAll()` to swap one stub set for another mid-test.
#   It also removes the routes the `_cloudinary-stub` fixture installs: the
#   unstubbed-/me guard, the Cloudinary stubs and the email-status answer for a
#   fake token. The dashboard then read /users/me/email-status from the real
#   backend, drew a 401, ran the refresh, got 401 and ended the fake session at
#   random. Seen as flaky dashboard specs on 09-10/12/2026 (#6232, #6226, and
#   dashboard-shell / map-02 after them). Playwright runs the newest matching
#   route first, so registering the new stub is the whole swap.
#
# THE RULE
#   In frontend/e2e/**/*.ts, a code line (not a comment) that calls
#   `unrouteAll(` is a finding.
#   KNOWN LIMITS: a call split before `(`, an alias (`const u = page.unrouteAll`)
#   and files other than *.ts are not seen.
#
# ESCAPE HATCH
#   `guard-ok: <reason>` in a comment on the line or either adjacent line,
#   and the spec re-installs what the fixture installed.
#
# USAGE
#   bash scripts/checks/e2e-unroute-all-guard.sh           # exit 1 on a finding
#   bash scripts/checks/e2e-unroute-all-guard.sh <dir>     # scan another tree
#   bash scripts/checks/e2e-unroute-all-guard.sh --self-test
#
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

SCAN_DIR="${1:-frontend/e2e}"

suppressed() {
  local file="$1" line="$2" from to
  from=$(( line > 1 ? line - 1 : 1 ))
  to=$(( line + 1 ))
  grep -qE 'guard-ok: *[^ ]' < <(sed -n "${from},${to}p" "$file" 2>/dev/null)
}

self_test() {
  local tmp expected got real
  tmp="$(mktemp -d)"
  cat > "$tmp/probe.spec.ts" <<'FIXTURE'
await page.unrouteAll({ behavior: "ignoreErrors" });
// No unrouteAll: the newest matching route wins.
await page.route("**/x", (r) => r.fulfill({ status: 200 }));
await page.unrouteAll();
const spacer = 1;
// guard-ok: fixture covers this line on purpose
await page.unrouteAll();
// guard-ok:
await context.unrouteAll();
   * unrouteAll() in a JSDoc line is prose
await page.unroute("**/x");
FIXTURE
  # A real spec that names unrouteAll only in comments must stay silent
  # (MEH-1909: one case anchored to a real file).
  cp frontend/e2e/flows/manual/dashboard-edit-cards.spec.ts "$tmp/real.spec.ts"
  # Lines 1 and 4 (calls), 9 (a bare guard-ok carries no reason). Line 2 and 10
  # are comments, 7 has a reasoned guard-ok, 11 is unroute of one pattern.
  expected="1 4 9"
  got="$(bash "${BASH_SOURCE[0]}" "$tmp" | sed -n 's/^  FAIL .*probe.spec.ts:\([0-9]*\)$/\1/p' | tr '\n' ' ' | sed 's/ $//')"
  real="$(bash "${BASH_SOURCE[0]}" "$tmp" | grep -c 'real.spec.ts' || true)"
  rm -rf "$tmp"
  if [ "$real" != "0" ]; then
    echo "e2e-unroute-all-guard self-test FAIL — flagged dashboard-edit-cards.spec.ts, which names unrouteAll only in comments"
    return 1
  fi
  if [ "$got" = "$expected" ]; then
    echo "e2e-unroute-all-guard self-test PASS — reported lines: $got"
    return 0
  fi
  echo "e2e-unroute-all-guard self-test FAIL — expected lines [$expected], got [$got]"
  return 1
}

if [ "${1:-}" = "--self-test" ]; then
  self_test
  exit $?
fi

[ -d "$SCAN_DIR" ] || { echo "e2e-unroute-all-guard: no such directory $SCAN_DIR"; exit 1; }

echo "e2e-unroute-all-guard (MEH-3880) — scanning: $SCAN_DIR"
echo "Rule: no unrouteAll in a spec; register the new stub, the newest route wins"

findings=0
while IFS=: read -r file line _; do
  [ -n "$file" ] || continue
  suppressed "$file" "$line" && continue
  echo "  FAIL $file:$line"
  findings=$(( findings + 1 ))
done < <(find "$SCAN_DIR" -name '*.ts' -type f -print0 2>/dev/null \
  | xargs -0 -r grep -nE 'unrouteAll\(' \
  | grep -vE '^[^:]+:[0-9]+:[[:space:]]*(//|\*|/\*)')

if [ "$findings" -gt 0 ]; then
  echo "e2e-unroute-all-guard: $findings finding(s). Register the new stub instead (frontend/e2e/CLAUDE.md, _unstubbed-me-guard)."
  exit 1
fi
echo "e2e-unroute-all-guard: OK"
