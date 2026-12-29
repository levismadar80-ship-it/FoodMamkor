#!/usr/bin/env bash
#
# Module:   local-frontend.sh
# Purpose:  One command that leaves a fresh production build of the frontend
#           answering on a local port, for a Playwright probe or a spec run:
#           stop the server that holds the port, build, start, wait until a
#           page answers 200, print the URL. Sibling of scripts/local-backend.sh.
# Touches:  frontend/.next (the build), one `next start` process, a log file
#           under ${LOCAL_FRONTEND_LOG_DIR:-/tmp}.
# Does NOT: start a backend (scripts/local-backend.sh does, and has to answer
#           first), run any test, or stop the server at the end (`--stop` does).
# History:  MEH-4059 (creation, Sapir 30/11). Three results of the flicker
#           work were void because an old `next start` still held the port:
#           the new server exited with EADDRINUSE, the old build kept
#           answering, and the probe measured code that was no longer there.
#           A fourth run started the server without the env the config
#           requires. This script makes each of those a loud failure.
#           MEH-4467 (issue 8225): the default API was production, and a build
#           is hundreds of requests to it. It is the local backend now, and
#           next.config.js refuses production (lib/production-api-guard.cjs).
#
#   bash scripts/local-frontend.sh            build + serve on :3108
#   bash scripts/local-frontend.sh --no-build serve the build that is there
#   bash scripts/local-frontend.sh --stop     stop the server on the port
#
# Env knobs:
#   LOCAL_FRONTEND_PORT  (default 3108)
#   LOCAL_FRONTEND_API   (default http://localhost:8000)
#   LOCAL_FRONTEND_LOG_DIR (default /tmp)
set -euo pipefail

cd "$(dirname "$0")/../frontend"
PORT="${LOCAL_FRONTEND_PORT:-3108}"
API="${LOCAL_FRONTEND_API:-http://localhost:8000}"
LOG_DIR="${LOCAL_FRONTEND_LOG_DIR:-/tmp}"
BUILD_LOG="$LOG_DIR/local-frontend-build.log"
SERVE_LOG="$LOG_DIR/local-frontend-serve.log"
export BACKEND_URL="$API" NEXT_PUBLIC_API_URL="$API" NEXT_PUBLIC_SITE_URL="http://localhost:$PORT"

port_answers() { curl -s -o /dev/null --max-time 3 "http://localhost:$PORT/" 2>/dev/null; }

# stop_server — by process name, never `pkill -f` (the invoking shell would
# match, testing.md «A probe must not count itself»). Then prove the port is
# free: a server that survives is the failure this script exists for.
stop_server() {
  local pid i
  for pid in $(ps -eo pid,comm | awk '$2 ~ /^next-server/ {print $1}'); do
    kill "$pid" 2>/dev/null || true
  done
  for i in 1 2 3 4 5 6 7 8 9 10; do
    port_answers || return 0
    sleep 1
  done
  echo "local-frontend: something still answers on :$PORT after stopping every next-server. Free the port or set LOCAL_FRONTEND_PORT." >&2
  return 1
}

stop_server
if [ "${1:-}" = "--stop" ]; then echo "local-frontend: stopped, :$PORT is free."; exit 0; fi

if ! curl -sf -o /dev/null --max-time 10 "$API/health"; then
  echo "local-frontend: no server answers at $API/health. Start one first:" >&2
  echo "  nohup bash scripts/local-backend.sh >/tmp/local-backend.log 2>&1 &" >&2
  exit 1
fi

if [ "${1:-}" != "--no-build" ]; then
  echo "local-frontend: building (log: $BUILD_LOG) ..."
  if ! npx next build >"$BUILD_LOG" 2>&1; then
    tail -30 "$BUILD_LOG" >&2
    echo "local-frontend: BUILD FAILED — nothing is being served." >&2
    exit 1
  fi
fi
[ -f .next/BUILD_ID ] || { echo "local-frontend: no build in frontend/.next — run without --no-build." >&2; exit 1; }
BUILD_ID="$(cat .next/BUILD_ID)"

nohup npx next start -p "$PORT" >"$SERVE_LOG" 2>&1 &
SERVER_PID=$!
for i in $(seq 1 60); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    tail -15 "$SERVE_LOG" >&2
    echo "local-frontend: the server exited before it answered — nothing is being served." >&2
    exit 1
  fi
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://localhost:$PORT/producers" 2>/dev/null || true)"
  if [ "$code" = "200" ]; then
    echo "local-frontend: build $BUILD_ID is answering on http://localhost:$PORT (API: $API, log: $SERVE_LOG)"
    echo "  PLAYWRIGHT_BASE_URL=http://localhost:$PORT npx playwright test <spec> --trace off"
    exit 0
  fi
  sleep 1
done
tail -15 "$SERVE_LOG" >&2
echo "local-frontend: no 200 from /producers after 60 s (last answer: ${code:-none})." >&2
exit 1
