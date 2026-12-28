#!/usr/bin/env bash
#
# Purpose:  Fail when an E2E file that writes a fake session token does not
#           import `test` from the shared _cloudinary-stub fixture, which
#           names the unstubbed call instead of losing the login in silence
#           (MEH-4707).
#
# e2e-fake-token-fixture-guard.sh — BLOCKING guard (MEH-4707): an E2E file that
# writes a session token into localStorage imports `test` from the shared
# `_cloudinary-stub` fixture.
#
# WHY THIS EXISTS
#   A spec that fakes a login (a non-JWT string as `token`) loses its session in
#   silence whenever the app adds a signed-in call no stub answers: the backend
#   answers 401, the refresh fails, api.js wipes the token, and the test fails
#   later on an unrelated locator. Spec 30 was patched for it three times
#   (MEH-2168, MEH-2600, MEH-4697). The fixture now fails such a test at once,
#   naming the path (`guardFakeToken401`, flows/_unstubbed-me-guard.ts). A spec
#   that imports `test` straight from @playwright/test skips the fixture and is
#   back to the silent failure — this guard keeps that from happening.
#
# THE RULE
#   A *.ts file under frontend/e2e that calls `setItem("token"` (or 'token'),
#   or stubs a login answer `JSON.stringify({ access_token: … })`, must contain an import of `test` from a path ending in `_cloudinary-stub`.
#   KNOWN LIMITS: a token written through a variable key, through
#   storageState JSON, or a split call is not seen.
#
# ESCAPE HATCH
#   `guard-ok: <reason>` anywhere in the file (e.g. a helper that only exports
#   functions and is used by fixture-based specs).
#
# USAGE
#   bash scripts/checks/e2e-fake-token-fixture-guard.sh           # exit 1 on a finding
#   bash scripts/checks/e2e-fake-token-fixture-guard.sh <dir>     # scan another tree
#   bash scripts/checks/e2e-fake-token-fixture-guard.sh --self-test
#
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

# Two ways a spec fakes a session: it writes the token itself, or a stubbed
# login answers with one (`JSON.stringify({ access_token: "…" })`, spec 30).
SET_TOKEN_RE="setItem\\([[:space:]]*[\"']token[\"']|stringify\\(\\{[^}]*access_token"
FIXTURE_IMPORT_RE="import[[:space:]]*\\{[^}]*(^|[^[:alnum:]_])test([^[:alnum:]_]|$)[^}]*\\}[[:space:]]*from[[:space:]]*[\"'][^\"']*_cloudinary-stub[\"']"

scan() {
  local dir="$1" f found=0 matches rc=0
  matches="$(grep -rlE "$SET_TOKEN_RE" --include='*.ts' "$dir")" || rc=$?
  if [ "$rc" -gt 1 ]; then
    echo "e2e-fake-token-fixture-guard: scan failed" >&2
    return 1
  fi
  while IFS= read -r f; do
    [ -z "$f" ] && continue
    grep -qE 'guard-ok: *[^ ]' "$f" && continue
    if ! grep -qE "$FIXTURE_IMPORT_RE" <<<"$(tr '\n' ' ' < "$f")"; then
      echo "::error file=$f::$f writes a session token but does not import test from _cloudinary-stub (MEH-4707): a fake session there ends in silence on a new signed-in call."
      found=$((found + 1))
    fi
  done < <(printf '%s\n' "$matches" | sort)
  echo "$found"
}

self_test() {
  local tmp got real
  tmp="$(mktemp -d)"
  # Bad: token written, test from @playwright/test.
  cat > "$tmp/bad.spec.ts" <<'FIXTURE'
import { test, expect } from "@playwright/test";
test("x", async ({ page }) => { await page.addInitScript(() => localStorage.setItem("token", "e2e-token")); });
FIXTURE
  # Bad: a stubbed login hands out the token (the spec-30 shape).
  cat > "$tmp/bad-login.spec.ts" <<'FIXTURE'
import { test, type Page } from "@playwright/test";
await page.route("**/api/auth/login", (r) => r.fulfill({ body: JSON.stringify({ access_token: "x", token_type: "bearer" }) }));
FIXTURE
  # Good: a real login reads the token from the response.
  cat > "$tmp/real-login.ts" <<'FIXTURE'
import { test } from "@playwright/test";
const { access_token: token } = await response.json();
FIXTURE
  # Good: multi-line import from the fixture.
  cat > "$tmp/good.spec.ts" <<'FIXTURE'
import {
  test,
  expect,
} from "../_cloudinary-stub";
test("x", async ({ page }) => { await page.addInitScript(() => localStorage.setItem('token', "e2e-token")); });
FIXTURE
  # Good: no token at all.
  cat > "$tmp/notoken.spec.ts" <<'FIXTURE'
import { test } from "@playwright/test";
test("x", async ({ page }) => { await page.goto("/"); });
FIXTURE
  # Suppressed.
  cat > "$tmp/ok.ts" <<'FIXTURE'
// guard-ok: helper, only used by fixture-based specs
export const seed = () => localStorage.setItem("token", "t");
FIXTURE
  got="$(scan "$tmp" | tail -1)"
  rm -rf "$tmp"
  if [ "$got" != "2" ]; then
    echo "self-test FAILED: expected 2 findings (bad.spec.ts, bad-login.spec.ts), got $got"
    return 1
  fi
  # Anchored to a real repo file that must pass.
  real="frontend/e2e/flows/30-login-journey-c.spec.ts"
  if ! grep -qE "$FIXTURE_IMPORT_RE" <<<"$(tr '\n' ' ' < "$real")"; then
    echo "self-test FAILED: real file $real does not match the fixture import pattern"
    return 1
  fi
  echo "self-test passed (6 synthetic files, 2 findings; real file $real matched)"
}

if [ "${1:-}" = "--self-test" ]; then
  self_test
  exit $?
fi

if [ ! -d "${1:-frontend/e2e}" ] || [ ! -r "${1:-frontend/e2e}" ]; then
  echo "e2e-fake-token-fixture-guard: scan root missing or unreadable" >&2
  exit 1
fi

out="$(scan "${1:-frontend/e2e}")" || exit 1
count="$(echo "$out" | tail -1)"
echo "$out" | sed '$d'
checked_matches="$(grep -rlE "$SET_TOKEN_RE" --include='*.ts' "${1:-frontend/e2e}")" || { rc=$?; [ "$rc" -eq 1 ] || exit 1; }
checked="$(printf '%s\n' "$checked_matches" | sed '/^$/d' | wc -l | tr -d ' ')"
if [ "$count" != "0" ]; then
  echo "e2e-fake-token-fixture-guard: $count file(s) of $checked that write a token skip the fixture"
  exit 1
fi
echo "e2e-fake-token-fixture-guard: OK ($checked files write a token, all use the fixture)"
