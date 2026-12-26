#!/usr/bin/env bash
# scripts/check_env_drift.sh — env var drift gate (MEH-491)
#
# BLOCKS PRs that read an env var the code uses but no .env.example
# documents. WARNS on the reverse (var documented but not read) so dead
# entries get cleaned up without blocking unrelated work.
#
# Sources scanned:
#   - backend/app/**/*.py + backend/scripts/**/*.py — `os.getenv("X")`,
#     `os.environ["X"]`, `os.environ.get("X")`, plus pydantic-settings
#     fields in backend/app/config.py (lowercase field names → UPPERCASE
#     env names per pydantic-settings convention).
#   - frontend/**/*.{js,jsx,ts,tsx,mjs,cjs} — `process.env.X`.
#
# Documented set = union of:
#   - .env.example (root, docker-compose)
#   - backend/.env.example (Railway service vars)
#   - frontend/.env.example (Vercel env vars)
#
# Skipped:
#   - test files (tests/, test_*.py, *.test.{js,ts,tsx})
#   - dynamically-keyed access (os.getenv(some_var)) — regex requires
#     a literal quoted UPPERCASE name; computed keys silently ignored
#   - SYSTEM_EXCLUDE list — runtime/platform vars (CI, NODE_ENV, etc.)

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# Platform / runtime vars set by Vercel / Railway / GitHub Actions / Next.js
# itself — not user-provided app config, so excluded from the gate.
# VERCEL_AUTOMATION_BYPASS_SECRET (MEH-1241): canonical Vercel-provided
# Deployment-Protection automation secret — same platform-var class as the
# legacy alias VERCEL_BYPASS_SECRET beside it; excluded, not app config.
# PW_WEBKIT (MEH-1788): Playwright harness switch that opts the two webkit
# projects into playwright.config.ts. Same class as TEST_URL beside it — it
# configures the TEST RUNNER, not the application. Listing it in .env.example
# would tell every developer to set a variable the app never reads, which is
# the opposite of what that file is for.
# GITHUB_SHA / GITHUB_REPOSITORY (MEH-1853): injected by the Actions runner into
# every job, never set by a human and never read by the app — the same category as
# RAILWAY_GIT_COMMIT_SHA and VERCEL_ENV already on this list. Documenting them in
# `.env.example` would be actively wrong: it would tell a reader they are theirs to
# configure. Read by frontend/e2e/qa-meh1853-cls.mjs, which resolves the commit it
# was launched from so it can refuse to measure an undeployed build.
# QA_BASE_URL / PLAYWRIGHT_CHROMIUM_PATH (MEH-1516): same class as TEST_URL /
# PW_WEBKIT above — optional overrides for the CI screenshot-capture tool
# (frontend/scripts/qa-ci-screenshots.mjs), not application config. Both have
# working defaults (localhost:3000, Playwright's own bundled browser) when
# unset; listing them in .env.example would tell a developer they're theirs
# to configure, which they aren't.
# E2E_CLOUDINARY_STUB / E2E_CLOUDINARY_COUNT (MEH-1925): same class again —
# knobs for frontend/e2e/flows/_cloudinary-stub.ts (the Playwright fixture
# that stubs Cloudinary image delivery in flows/**). Neither is set in CI;
# the committed default is "stub, don't count." STUB=0 switches one local
# measurement run to the unstubbed baseline arm, COUNT points it at a file
# to log matched requests to. Not application config — the app never reads
# either.
# STATE_CHECKS (MEH-3080): same class as E2E_CLOUDINARY_STUB — the mode of the
# `stateChecks` Playwright fixture in frontend/e2e/flows/_cloudinary-stub.ts
# ("warn" by default, "fail" to make a finding red). Not application config.
# E2E_ROUTE_MAP (MEH-4467): same class — the file the route recorder in
# frontend/e2e/flows/_route-map.ts writes to; set only by the staging E2E run
# so the smart selector can map pages to specs. Unset = recorder off.
# EVERY_FORM (MEH-4467): same class — the nightly job in e2e.yml sets it so
# frontend/e2e/flows/97-every-form.spec.ts runs there and in no other CI run.
# GITHUB_EVENT_NAME / GITHUB_RUN_ID (MEH-4300): the same, read by
# frontend/e2e/flows/82-random-taps.spec.ts for when it runs and its seed.
# VERCEL_GIT_COMMIT_REF: a Vercel system variable (the deployed branch), set by
# Vercel on every deployment, same class as VERCEL_ENV. Read by
# frontend/lib/sentry-environment.js to label staging events "staging".
# NEXT_PHASE (MEH-3628): set by Next.js itself to the build/server phase
# ("phase-production-build", ...), same class as NEXT_RUNTIME beside it. Read by
# frontend/lib/map-ssr-producers.js so `next build` does not fetch producers while
# prerendering /map. Never set by a human, so it does not belong in .env.example.
SYSTEM_EXCLUDE_RE='^(CI|NODE_ENV|NEXT_RUNTIME|NEXT_PHASE|VERCEL_ENV|VERCEL_GIT_COMMIT_REF|VERCEL_BYPASS_SECRET|VERCEL_AUTOMATION_BYPASS_SECRET|VERCEL_URL|RAILWAY_GIT_COMMIT_SHA|GITHUB_SHA|GITHUB_REPOSITORY|GITHUB_EVENT_NAME|GITHUB_RUN_ID|SKIP_ENV_VALIDATION|TEST_URL|PW_WEBKIT|QA_BASE_URL|PLAYWRIGHT_CHROMIUM_PATH|E2E_CLOUDINARY_STUB|E2E_CLOUDINARY_COUNT|STATE_CHECKS|E2E_ROUTE_MAP|EVERY_FORM|PATH|HOME|USER|PYTHONPATH)$'

# ─── 1. Backend code vars ───────────────────────────────────────────────────
# os.getenv("X") / os.environ["X"] / os.environ.get("X")
backend_runtime=$(
  grep -rEho 'os\.(getenv|environ\.get)\(['\''"]([A-Z_][A-Z0-9_]+)' \
    backend/app backend/scripts backend/seed_data.py 2>/dev/null \
    | grep -oE '[A-Z_][A-Z0-9_]+' || true
)
backend_subscript=$(
  grep -rEho 'os\.environ\[['\''"]([A-Z_][A-Z0-9_]+)' \
    backend/app backend/scripts backend/seed_data.py 2>/dev/null \
    | grep -oE '[A-Z_][A-Z0-9_]+' || true
)
# pydantic-settings: 4-space indented lowercase field names in
# backend/app/config.py map to UPPERCASE env vars.
backend_settings=$(
  grep -E '^    [a-z_][a-z0-9_]+:' backend/app/config.py 2>/dev/null \
    | sed -E 's/^    ([a-z_][a-z0-9_]+):.*/\1/' \
    | tr '[:lower:]' '[:upper:]' || true
)

backend_code=$(
  printf '%s\n%s\n%s\n' "$backend_runtime" "$backend_subscript" "$backend_settings" \
    | grep -v '^$' | grep -vE "$SYSTEM_EXCLUDE_RE" | sort -u
)

# ─── 2. Frontend code vars ──────────────────────────────────────────────────
frontend_code=$(
  grep -rEho 'process\.env\.([A-Z_][A-Z0-9_]+)' \
    --include='*.js' --include='*.jsx' --include='*.ts' --include='*.tsx' \
    --include='*.mjs' --include='*.cjs' \
    --exclude-dir='node_modules' --exclude-dir='.next' \
    --exclude='*.test.*' \
    frontend 2>/dev/null \
    | grep -oE '[A-Z_][A-Z0-9_]+' \
    | grep -vE "$SYSTEM_EXCLUDE_RE" \
    | sort -u || true
)

# ─── 3. Documented vars (union of all .env.example) ────────────────────────
documented=$(
  grep -hE '^[A-Z_][A-Z0-9_]+=' \
    .env.example backend/.env.example frontend/.env.example 2>/dev/null \
    | sed 's/=.*//' \
    | sort -u || true
)

# ─── 4. Compute drift ──────────────────────────────────────────────────────
all_code=$(printf '%s\n%s\n' "$backend_code" "$frontend_code" | grep -v '^$' | sort -u)
missing=$(comm -23 <(printf '%s\n' "$all_code") <(printf '%s\n' "$documented") || true)
unused=$(comm -13 <(printf '%s\n' "$all_code") <(printf '%s\n' "$documented") || true)

# ─── 5. Report ─────────────────────────────────────────────────────────────
report=$(
  echo "## env drift report (MEH-491)"
  echo ""
  echo "- vars used in code: $(echo "$all_code" | grep -c .)"
  echo "- vars documented in .env.example files: $(echo "$documented" | grep -c .)"
  echo ""
  if [ -n "$missing" ]; then
    echo "### ❌ BLOCK — used in code but NOT in any .env.example"
    echo ""
    echo "$missing" | sed 's/^/- /'
    echo ""
  else
    echo "### ✅ no missing vars (all code reads are documented)"
    echo ""
  fi
  if [ -n "$unused" ]; then
    echo "### ⚠️  WARN — documented in .env.example but NOT read in code"
    echo ""
    echo "$unused" | sed 's/^/- /'
    echo ""
  fi
)

echo "$report"

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  echo "$report" >> "$GITHUB_STEP_SUMMARY"
fi

[ -z "$missing" ]
