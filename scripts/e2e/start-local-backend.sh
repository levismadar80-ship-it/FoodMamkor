#!/usr/bin/env bash
# Module:   start-local-backend
# Purpose:  Give one E2E run its own backend: migrate a fresh Postgres, seed the
#           same demo data staging carries, and serve the API on localhost:8080.
#           PR runs use this instead of the shared Railway staging backend, so
#           they no longer queue behind each other or dirty each other's data.
# Touches:  the Postgres at $DATABASE_URL (must be a throwaway local database).
# Does NOT: touch Railway, staging or production. Every seed script refuses a
#           non-local DB host unless RAILWAY_ENVIRONMENT=staging, and this
#           script refuses any DATABASE_URL whose host is not localhost.
# Related:  .github/workflows/e2e.yml (PR runs) · backend/scripts/seed_demo_*.py
# History:  MEH-2973 (creation, Sapir chose «שרת זמני בתוך כל ריצה» 12/11).
#
# Needs: DATABASE_URL, DEMO_OWNER_PASSWORD / DEMO_CONSUMER_PASSWORD /
# DEMO_ADMIN_PASSWORD (the QA accounts global-setup.ts logs in as).
# Writes the uvicorn log to ${BACKEND_LOG:-/tmp/backend.log}.
set -euo pipefail

# The workflow's wait step reads this file and fails at once on a non-zero
# code instead of waiting out its full timeout (reviewer finding, PR #4346).
STATUS_FILE="${BACKEND_STATUS_FILE:-/tmp/backend-setup.status}"
rm -f "$STATUS_FILE"
trap 'echo $? > "$STATUS_FILE"' EXIT

: "${DATABASE_URL:?DATABASE_URL is required}"
# Parse the URL instead of glob-matching it: a substring test would pass
# "...@prod:5432/x?host=prod" or "...@prod/x?a=@localhost:1" (libpq's host=
# query parameter overrides the authority). Reviewer finding, PR #4346.
python3 -I -c 'import sys, urllib.parse as u
p = u.urlsplit(sys.argv[1]); q = u.parse_qs(p.query)
sys.exit(0 if p.hostname in ("localhost", "127.0.0.1") and not ({"host", "hostaddr"} & q.keys()) else 1)' "$DATABASE_URL" \
  || { echo "::error::refusing a non-local DATABASE_URL"; exit 1; }
for v in DEMO_OWNER_PASSWORD DEMO_CONSUMER_PASSWORD DEMO_ADMIN_PASSWORD; do
  if [ -z "${!v:-}" ]; then echo "::error::$v is not set"; exit 1; fi
done

cd "$(dirname "$0")/../../backend"
# config.py reads ENV (not ENVIRONMENT).
export ENV=development PYTHONPATH=.
# A per-run signing key: nothing outside this job ever sees a token it signs.
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-e2e-$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')}"
# Staging runs the rescue-bags pilot in Zichron (golden G4); mirror it.
export RESCUE_BAGS_ENABLED="${RESCUE_BAGS_ENABLED:-true}"
export RESCUE_BAGS_CITIES="${RESCUE_BAGS_CITIES:-זכרון יעקב}"
export CORS_ORIGINS="${CORS_ORIGINS:-http://localhost:3000}"
# The same PUBLIC OAuth client id the CI build bakes into the frontend
# (e2e.yml, MEH-1778). Without it /auth/google answers 503 instead of the 401
# that 32-register-journey-b-oauth B1 asserts. Not a secret.
export GOOGLE_CLIENT_ID="${GOOGLE_CLIENT_ID:-591935721343-jjrco2vpmok72to1fm8rq1ss0i2s0cj7.apps.googleusercontent.com}"
# MEH-3690: POST /auth/google/code answers 503 without a client secret, and B1
# asserts the 401 Google's refusal produces. A placeholder, NOT the real secret:
# Google refuses it (invalid_client) exactly as it refuses B1's fake code, so the
# swap reaches Google and the route maps the refusal to its Hebrew 401. The real
# secret never enters CI.
export GOOGLE_CLIENT_SECRET="${GOOGLE_CLIENT_SECRET:-e2e-placeholder-not-a-real-secret}"
# MEH-4084: staging runs with on-site ordering on; mirror it, so the order
# journey (flows/57-order-journey) has routes to call. Two fixed-code test
# numbers stand in for the WhatsApp code there (MEH-2231; honoured only on a
# local DB host, and never with ENV=production).
export PRODUCT_ORDERS_ENABLED="${PRODUCT_ORDERS_ENABLED:-true}"
export OTP_TEST_NUMBERS="${OTP_TEST_NUMBERS:-0500000091,0500000092,0500000093,0500000094,0500000095}"
export OTP_TEST_CODE="${OTP_TEST_CODE:-246810}"

PY=.venv/bin/python
"$PY" -m alembic upgrade head
# MEH-4467: the site shuffles businesses by md5(id + day). With the same ids in
# every fresh database the order of a run depends on its date alone, so a test
# that leaned on «the first business» fails again when it is run again.
PY=../scripts/e2e/seed-python
"$PY" seed_data.py
"$PY" scripts/seed_demo_producers.py --confirm
"$PY" scripts/seed_demo_business.py
"$PY" scripts/seed_demo_business.py --sync-users
"$PY" scripts/seed_demo_business.py --golden
"$PY" scripts/seed_organizer_demo.py
"$PY" scripts/seed_type_demos.py
"$PY" scripts/seed_order_journey_demo.py
"$PY" scripts/seed_delivery_days_demo.py
"$PY" scripts/seed_persona_demos.py
"$PY" scripts/copy_live_businesses.py
PY=.venv/bin/python
# MEH-4467: every page that opens only from a personal link must have an
# example; this makes each one and undoes it. Fails here when a seed change
# leaves a page with nothing to open. A check, not a step of the seed chain
# staging shares (tests/test_reset_staging.py reads the lines above).
if ! "$PY" scripts/example_links.py --check; then
  echo "::error::a page has no example to open; see docs/SEED_COVERAGE.md" >&2
  exit 1
fi

LOG="${BACKEND_LOG:-/tmp/backend.log}"
# MEH-4295: keep-alive longer than the client's. `next start` proxies /api/*
# through Node's global agent, which keeps an idle socket for 5 s; uvicorn's
# default keep-alive is also 5 s. With equal timers uvicorn can close a socket
# the agent is just reusing, the proxy logs «Failed to proxy … ECONNRESET» and
# the page's request fails (run 47265122341: the outreach prefill GET, so the
# form stayed empty for 20 s). The server must outlive the client, as AWS ALB
# and gunicorn advise for any proxy in front of an app server.
nohup "$PY" -u -m uvicorn app.main:app --host 127.0.0.1 --port 8080 \
  --timeout-keep-alive 75 > "$LOG" 2>&1 &
UVICORN_PID=$!

for i in $(seq 1 30); do
  if ! kill -0 "$UVICORN_PID" 2>/dev/null; then
    echo "::error::uvicorn exited during boot"; tail -50 "$LOG"; exit 1
  fi
  code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/health) || true
  if [ "$code" = "200" ]; then
    echo "local backend ready after ${i}s"
    curl -sS -o /dev/null -w 'by-slug ruach-hasadeh → HTTP %{http_code}\n' \
      http://127.0.0.1:8080/producers/by-slug/ruach-hasadeh
    exit 0
  fi
  sleep 1
done
echo "::error::local backend did not answer /health within 30s"
tail -50 "$LOG"
exit 1
