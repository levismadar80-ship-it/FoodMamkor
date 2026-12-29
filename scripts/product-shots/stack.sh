#!/usr/bin/env bash
# Module:   product-shots/stack.sh
# Purpose:  The site, running on this machine at one fixed moment, for the
#           product pictures: a throwaway Postgres, the backend with the demo
#           data, a proxy that turns the demo shops into sample shops, and a
#           production build of the frontend. Every clock says the same time
#           (NOW below), so a picture changes only when the screen changes and
#           never because today is another weekday.
# Usage:    bash scripts/product-shots/stack.sh up [--no-build]
#           bash scripts/product-shots/stack.sh frontend   (build the changed code, same data)
#           bash scripts/product-shots/stack.sh down
#           then: node scripts/product-shots/run.mjs
# Needs:    faketime (apt-get install faketime), PostgreSQL 16+, backend/.venv,
#           frontend/node_modules.
# Does NOT: touch staging or production, or use any real password: it
#           makes up the demo ones for each throwaway database.
# Env:      SHOTS_DIR (default /tmp/product-shots): data, logs and process ids.
#           SHOTS_NOW (default in clock.env): another moment, for a test.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$ROOT/scripts/product-shots"
# shellcheck source=clock.env
. "$HERE/clock.env"
NOW="${SHOTS_NOW:-$NOW}"
DIR="${SHOTS_DIR:-/tmp/product-shots}"
PGPORT=5546
PGBIN="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"
FAKE_LIB="$(ls /usr/lib/*/faketime/libfaketime.so.1 2>/dev/null | head -1 || true)"

# initdb refuses to run as root: a container runs it as postgres, CI as itself.
as_pg() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
stop_pid() { [ -s "$DIR/$1.pid" ] && kill "$(cat "$DIR/$1.pid")" 2>/dev/null || true; }

down() {
  LOCAL_FRONTEND_LOG_DIR="$DIR" bash "$ROOT/scripts/local-frontend.sh" --stop || true
  stop_pid proxy
  # start-local-backend.sh keeps no process id, so find the server by its command.
  if [ -s "$DIR/backend.on" ]; then
    local pid
    pid="$(ps -eo pid,args | awk '/[u]vicorn app.main:app .*--port 8080/ {print $1; exit}')"
    [ -n "$pid" ] && kill "$pid" || true
    : > "$DIR/backend.on"
  fi
  local data
  data="$(cat "$DIR/pg.dir" 2>/dev/null || true)"
  [ -n "$data" ] && as_pg "$PGBIN/pg_ctl" -D "$data" -m fast stop >/dev/null 2>&1 || true
  echo "product-shots: stopped."
}

up() {
  [ -n "$FAKE_LIB" ] || { echo "product-shots: faketime is missing (apt-get install faketime)"; exit 1; }
  mkdir -p "$DIR"; chmod 755 "$DIR"
  if curl -s -o /dev/null --max-time 2 http://127.0.0.1:8080/health; then
    echo "product-shots: something already answers on :8080. Run «stack.sh down» or stop it first."; exit 1
  fi
  # One offset for every process, so they agree to the second.
  local off data
  off=$(( $(date -u -d "$NOW" +%s) - $(date -u +%s) ))
  echo "$off" > "$DIR/offset"
  local fake=(env LD_PRELOAD="$FAKE_LIB" FAKETIME="${off}s" FAKETIME_DONT_FAKE_MONOTONIC=1)

  # A new folder per run: nothing is deleted, nothing old is reused.
  data="$(as_pg mktemp -d /var/tmp/product-shots-pg.XXXXXX)"
  echo "$data" > "$DIR/pg.dir"
  as_pg "$PGBIN/initdb" -D "$data" -U postgres -A trust -E UTF8 --locale=C.UTF-8 >"$DIR/initdb.log"
  # Postgres stays on the real clock: under faketime it cut open connections
  # as idle for ten minutes after a few seconds (its timers read the time inside
  # a signal handler). The app and the seeds write their dates from Python.
  as_pg "$PGBIN/pg_ctl" -D "$data" -o "-p $PGPORT -k /tmp" -l "$data/log" -w start >/dev/null

  echo 1 > "$DIR/backend.on"
  # Sign-in for the throwaway database, new on every run; lib.mjs reads it.
  (umask 077; for who in OWNER CONSUMER ADMIN; do printf 'export DEMO_%s_PASSWORD=%s\n' "$who" "Aa1-$(od -An -N12 -tx1 /dev/urandom | tr -d ' \n')"; done > "$DIR/accounts.env")
  # shellcheck disable=SC1091
  . "$DIR/accounts.env"
  "${fake[@]}" DATABASE_URL="postgresql://postgres@localhost:$PGPORT/postgres" \
    CORS_ORIGINS="http://localhost:$FRONTEND_PORT" BACKEND_LOG="$DIR/backend.log" BACKEND_STATUS_FILE="$DIR/backend.status" \
    bash "$ROOT/scripts/e2e/start-local-backend.sh" >"$DIR/seed.log" 2>&1 \
    || { tail -20 "$DIR/seed.log"; echo "product-shots: the backend did not start"; exit 1; }

  nohup node "$HERE/proxy.mjs" >"$DIR/proxy.log" 2>&1 & echo $! > "$DIR/proxy.pid"
  # local-frontend.sh asks the proxy for /health once, so it has to be listening.
  curl -sf -o /dev/null --max-time 5 --retry 30 --retry-delay 1 --retry-connrefused "http://127.0.0.1:$PROXY_PORT/health" \
    || { tail -20 "$DIR/proxy.log"; echo "product-shots: the proxy did not start"; exit 1; }

  frontend "$@"
}

# The frontend gets its clock from clock.cjs and not from faketime: it also
# fetches the demo photos over TLS, and a certificate newer than NOW would
# look not valid yet.
frontend() {
  SHOTS_CLOCK_OFFSET="$(cat "$DIR/offset")" NODE_OPTIONS="--require $HERE/clock.cjs" TZ=UTC \
    NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_RESCUE_BAGS_ENABLED=true \
    LOCAL_FRONTEND_PORT="$FRONTEND_PORT" LOCAL_FRONTEND_API="http://127.0.0.1:$PROXY_PORT" LOCAL_FRONTEND_LOG_DIR="$DIR" \
    bash "$ROOT/scripts/local-frontend.sh" "$@"
  echo "product-shots: the site is up, and its clock started at $NOW."
}

case "${1:-}" in
  up) shift; up "$@" ;;
  frontend) shift; frontend "$@" ;;
  down) down ;;
  *) echo "usage: stack.sh up [--no-build] | frontend [--no-build] | down"; exit 2 ;;
esac
