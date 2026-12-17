#!/usr/bin/env bash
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
# SECOND RULE — the fake token only shrinks (MEH-4707, Sapir 17/12)
#   Playwright's auth guide: sign in once in setup, reuse the saved
#   storageState, one account per role. A mocked dashboard/admin spec signs in
#   with signInAs() (flows/_real-session.ts) instead of the fake "e2e-token".
#   A file that still writes `setItem("token", "e2e-token")` must be listed in
#   FAKE_TOKEN_ALLOWED below, with its reason. The list only shrinks.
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

# Files that may still fake a session, each with the reason.
#   28-register-success-state: tests the register flow, whose answer IS the
#   new session; there is no seeded account to reuse (Playwright's guide: a
#   test of the sign-in flow itself starts without storageState).
FAKE_TOKEN_ALLOWED="frontend/e2e/flows/28-register-success-state.spec.ts"
FAKE_TOKEN_RE="setItem\\([[:space:]]*[\"']token[\"'][[:space:]]*,[[:space:]]*[\"']e2e-token[\"']"

ratchet() {
  local dir="$1" f found=0
  while IFS= read -r f; do
    [ -z "$f" ] && continue
    case " $FAKE_TOKEN_ALLOWED " in *" $f "*) continue ;; esac
    echo "::error file=$f::$f signs in with the fake \"e2e-token\" (MEH-4707): use signInAs(page, role) from flows/_real-session.ts, a real seeded session per Playwright's auth guide."
    found=$((found + 1))
  done < <(grep -rnE "$FAKE_TOKEN_RE" --include='*.ts' "$dir" 2>/dev/null | grep -vE '^[^:]+:[0-9]+:[[:space:]]*(//|\*)' | cut -d: -f1 | sort -u)
  # A spec on a real session that passes a request on with route.continue()
  # skips the write block (continue goes to the network, fallback chains to
  # the context route), so a write would reach the shared demo account.
  while IFS= read -r f; do
    [ -z "$f" ] && continue
    grep -qE '_real-session' "$f" || continue
    echo "::error file=$f::$f calls signInAs and passes a request on with .continue(): use .fallback() so an unstubbed write still meets the block (MEH-4707)."
    found=$((found + 1))
  done < <(grep -rlE '\.continue\(\)' --include='*.ts' "$dir" 2>/dev/null | sort)
  echo "$found"
}

scan() {
  local dir="$1" f found=0
  while IFS= read -r f; do
    [ -z "$f" ] && continue
    grep -qE 'guard-ok: *[^ ]' "$f" && continue
    if ! tr '\n' ' ' < "$f" | grep -qE "$FIXTURE_IMPORT_RE"; then
      echo "::error file=$f::$f writes a session token but does not import test from _cloudinary-stub (MEH-4707): a fake session there ends in silence on a new signed-in call."
      found=$((found + 1))
    fi
  done < <(grep -rlE "$SET_TOKEN_RE" --include='*.ts' "$dir" 2>/dev/null | sort)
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
  if ! tr '\n' ' ' < "$real" | grep -qE "$FIXTURE_IMPORT_RE"; then
    echo "self-test FAILED: real file $real does not match the fixture import pattern"
    return 1
  fi
  # Ratchet: a fake-token spec outside the list is a finding; the allowed one is not.
  tmp="$(mktemp -d)"
  printf '%s\n' 'await page.addInitScript(() => localStorage.setItem("token", "e2e-token"));' > "$tmp/fake.spec.ts"
  printf '%s\n' 'await signInAs(page, "producer");' > "$tmp/real.spec.ts"
  printf '%s\n' '// was: localStorage.setItem("token", "e2e-token")' 'await signInAs(page, "producer");' > "$tmp/comment.spec.ts"
  printf '%s\n' 'import { signInAs } from "./_real-session";' 'await page.route("**/x", (r) => r.continue());' > "$tmp/cont.spec.ts"
  got="$(ratchet "$tmp" | tail -1)"
  rm -rf "$tmp"
  if [ "$got" != "2" ]; then
    echo "self-test FAILED: ratchet expected 2 findings (fake.spec.ts, cont.spec.ts), got $got"
    return 1
  fi
  if ! grep -qE "$FAKE_TOKEN_RE" frontend/e2e/flows/28-register-success-state.spec.ts; then
    echo "self-test FAILED: the allowed real file no longer matches FAKE_TOKEN_RE (drop it from the list)"
    return 1
  fi
  echo "self-test passed (6 synthetic files, 2 findings; real file $real matched; ratchet 2 of 4)"
}

if [ "${1:-}" = "--self-test" ]; then
  self_test
  exit $?
fi

out="$(scan "${1:-frontend/e2e}")"
count="$(echo "$out" | tail -1)"
echo "$out" | sed '$d'
checked="$(grep -rlE "$SET_TOKEN_RE" --include='*.ts' "${1:-frontend/e2e}" 2>/dev/null | wc -l | tr -d ' ')"
if [ "$count" != "0" ]; then
  echo "e2e-fake-token-fixture-guard: $count file(s) of $checked that write a token skip the fixture"
  exit 1
fi
rout="$(ratchet "${1:-frontend/e2e}")"
rcount="$(echo "$rout" | tail -1)"
echo "$rout" | sed '$d'
if [ "$rcount" != "0" ]; then
  echo "e2e-fake-token-fixture-guard: $rcount finding(s): a fake session outside FAKE_TOKEN_ALLOWED, or .continue() on a real session"
  exit 1
fi
echo "e2e-fake-token-fixture-guard: OK ($checked files write a token, all use the fixture; fake token only in the allowed list)"
