#!/usr/bin/env bash
#
# Module:   migration-timing
# Purpose:  Run the Alembic revisions a database does not have yet, ONE AT A
#           TIME, against a restored copy of real data, and report for each:
#           how long it took, which existing tables it rewrote (their
#           relfilenode changed: ALTER TYPE, a volatile DEFAULT, VACUUM FULL),
#           and whether it failed on the data. GitLab runs every merge
#           request's migrations on a copy of production and publishes the
#           times (docs.gitlab.com/development/migration_style_guide: a regular
#           migration should take 3 minutes or less, post-deploy 10). MEH-4458.
# Touches:  WRITES only the --target database (it upgrades it). --self-test
#           creates and drops throwaway databases named meh4458_* on the
#           --admin-url it is given (localhost only).
# Does NOT: dump or restore anything (the workflow does that, the same way the
#           restore drill does), read production, or upload anything.
#           Times on the staging copy are a LOWER bound for production, which
#           holds more rows.
# Related:  .github/workflows/migration-timing.yml (docs/ci/migration-timing.patch.md)
#           · scripts/ci/backup-restore-verify.sh (the drill whose restore this
#           reuses) · docs/MIGRATIONS.md.
# History:  MEH-4458 (creation).
#
# USAGE
#   migration-timing.sh --target URL [--alembic-dir DIR] [--max-seconds N]
#   migration-timing.sh --self-test --admin-url URL
#
# EXIT  0 every pending revision ran, each within --max-seconds (or none pending)
#       1 a revision failed, or took longer than --max-seconds
#       2 usage error

set -uo pipefail

ALEMBIC_DIR="backend"
MAX_SECONDS=180
TARGET=""
ADMIN_URL=""
SELF_TEST=0
ALEMBIC_BIN="${ALEMBIC_BIN:-}"

while [ $# -gt 0 ]; do
  case "$1" in
    --target) TARGET="$2"; shift 2 ;;
    --alembic-dir) ALEMBIC_DIR="$2"; shift 2 ;;
    --max-seconds) MAX_SECONDS="$2"; shift 2 ;;
    --self-test) SELF_TEST=1; shift ;;
    --admin-url) ADMIN_URL="$2"; shift 2 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

q() { psql "$TARGET" -X -v ON_ERROR_STOP=1 -tAc "$1"; }

# oid|relname|relfilenode|reltuples of every ordinary or partitioned table in public.
tables() {
  q "SELECT c.oid, c.relname, c.relfilenode, GREATEST(c.reltuples, 0)::bigint
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r','p') ORDER BY c.oid"
}

current_rev() { q "SELECT string_agg(version_num, ',') FROM alembic_version" 2>/dev/null; }

alembic_cmd() {
  local bin="$ALEMBIC_BIN"
  [ -z "$bin" ] && bin="$(cd "$ALEMBIC_DIR" && pwd)/.venv/bin/alembic"
  [ -x "$bin" ] || bin="alembic"
  # Only the target: drop any staging/production URL a runner might carry,
  # so config.py can never pick one (it does when ENV is staging/production).
  (cd "$ALEMBIC_DIR" && env -u DATABASE_URL_PRODUCTION -u DATABASE_URL_STAGING \
    -u RAILWAY_ENVIRONMENT ENV=development \
    DATABASE_URL="$TARGET" MIGRATION_DATABASE_URL="$TARGET" "$bin" "$@")
}

# The error lines of an alembic log, WITHOUT row values: Postgres puts them in
# DETAIL («Key (email)=(…)», «Failing row contains (…)») and SQLAlchemy in
# [parameters: …]. A bad cast puts the value in the message itself
# (`invalid input syntax for type integer: "…"`). The log is public; the copy
# holds real staging rows. So a quoted string is shown only when a word before it
# says it is a name (table "x"), and a message the revision itself wrote
# (RAISE EXCEPTION, RuntimeError, a log line) or a Python error while binding a
# row is hidden: only its kind is shown. Alembic's own errors about the chain stay.
error_lines() {
  grep -E '^(sqlalchemy|psycopg|FAILED|ERROR|alembic\.util|[A-Za-z_]+(Error|Exception):)' "$1" \
    | sed -E 's/DETAIL:.*//; s/\[parameters:.*//; s/Key \(.*//; s/Failing row contains.*//
        /^(FAILED|ERROR|alembic\.util)/{/Can.t locate revision|[Mm]ultiple head|Ambiguous walk|not up to date/!s/^(FAILED|ERROR( \[[A-Za-z_.]+\])?|alembic\.util[A-Za-z_.]*).*/\1: (message hidden)/}
        s/(\(builtins\.[A-Za-z]+\)).*/\1 (message hidden)/
        s/(RaiseException\)?:?) .*/\1 (message written by the revision, hidden)/
        s/^([A-Za-z_]+(Error|Exception)):.*/\1: (message written by the revision, hidden)/
        s/\b(relation|table|column|constraint|index|type|schema|function|sequence|extension) "([A-Za-z0-9_.]+)"/\1 <\2>/g
        s/".*/(value removed)/' \
    | tail -10
}

summary() { [ -n "${GITHUB_STEP_SUMMARY:-}" ] && printf '%s\n' "$1" >> "$GITHUB_STEP_SUMMARY"; printf '%s\n' "$1"; }

run_timing() {
  [ -n "$TARGET" ] || { echo "--target is required" >&2; exit 2; }
  local heads start
  heads=$(alembic_cmd heads 2>/dev/null | awk '{print $1}' | sort | tr '\n' ',' | sed 's/,$//')
  start=$(current_rev)
  if [ -z "$heads" ]; then echo "::error::alembic heads printed nothing (wrong --alembic-dir?)"; exit 1; fi
  if [ -z "$start" ]; then echo "::error::the target has no alembic_version row; restore it first"; exit 1; fi
  summary "### Migrations on a copy of staging (MEH-4458)"
  summary ""
  summary "From \`$start\` to head \`$heads\`. Limit per revision: ${MAX_SECONDS}s. Staging holds fewer rows than production, so these times are a lower bound."
  summary ""
  summary "| revision | seconds | tables rewritten (rows) | result |"
  summary "|---|---|---|---|"
  local failed=0 steps=0 before after t0 t1 secs rev rewritten log
  log=$(mktemp)
  while :; do
    rev=$(current_rev)
    [ "$(echo "$rev" | tr ',' '\n' | sort | tr '\n' ',' | sed 's/,$//')" = "$heads" ] && break
    steps=$((steps + 1))
    if [ "$steps" -gt 200 ]; then echo "::error::more than 200 steps; stopping"; failed=1; break; fi
    before=$(tables)
    t0=$(date +%s.%N)
    local label="" ok=1
    if ! alembic_cmd upgrade +1 >"$log" 2>&1; then
      ok=0
      if grep -q "Ambiguous walk" "$log"; then
        # A branch point (two children before a merge): +1 cannot choose.
        # Time the rest as one step and say so.
        label=" (the rest, as one step: branch point)"
        t0=$(date +%s.%N)
        alembic_cmd upgrade heads >"$log" 2>&1 && ok=1
      fi
    fi
    if [ "$ok" -eq 0 ]; then
      t1=$(date +%s.%N); secs=$(awk -v a="$t0" -v b="$t1" 'BEGIN{printf "%.1f", b-a}')
      summary "| after \`$rev\`$label | $secs | | **failed** |"
      echo "::error::the revision after $rev failed on the staging copy (row values removed from the log):"
      error_lines "$log"
      if grep -q "Can't locate revision" "$log"; then
        echo "::error::staging is at a revision this branch does not have: merge origin/staging into the branch."
      fi
      failed=1; break
    fi
    t1=$(date +%s.%N); secs=$(awk -v a="$t0" -v b="$t1" 'BEGIN{printf "%.1f", b-a}')
    after=$(tables)
    # Same oid, other relfilenode = the table's storage was written anew.
    rewritten=$(join -t'|' -j1 <(echo "$before" | sort -t'|' -k1,1) <(echo "$after" | sort -t'|' -k1,1) \
      | awk -F'|' '$3 != $6 && $1 != "" {printf "%s%s (%s)", sep, $2, $4; sep=", "}')
    local new; new=$(current_rev)
    local result="ok"
    if awk -v s="$secs" -v m="$MAX_SECONDS" 'BEGIN{exit !(s > m)}'; then
      result="**over ${MAX_SECONDS}s**"; failed=1
      echo "::error::revision $new took ${secs}s, over the ${MAX_SECONDS}s limit"
    fi
    [ -n "$rewritten" ] && echo "::warning::revision $new rewrote: $rewritten"
    summary "| \`$new\`$label | $secs | ${rewritten:-none} | $result |"
    if [ "$new" = "$rev" ]; then echo "::error::upgrade +1 did not move from $rev"; failed=1; break; fi
  done
  rm -f "$log"
  [ "$steps" -eq 0 ] && summary "| (none pending) | | | ok |"
  return $failed
}

# ── self-test: a throwaway Alembic project with one revision per case ──
self_test() {
  case "$ADMIN_URL" in
    *@localhost:*|*@localhost/*|*@127.0.0.1:*|*@127.0.0.1/*) ;;
    *) echo "--self-test needs a localhost --admin-url" >&2; exit 2 ;;
  esac
  [ -n "$ALEMBIC_BIN" ] || ALEMBIC_BIN="$(command -v alembic || true)"
  [ -x "$ALEMBIC_BIN" ] || { echo "set ALEMBIC_BIN to an alembic executable" >&2; exit 2; }
  local dir base fails=0
  dir=$(mktemp -d)
  base="${ADMIN_URL%/*}"
  trap 'rm -rf "$dir"; for d in meh4458_ok meh4458_slow meh4458_fail meh4458_leak meh4458_branch; do psql "$ADMIN_URL" -X -q -c "DROP DATABASE IF EXISTS $d" >/dev/null 2>&1; done' RETURN
  mkdir -p "$dir/versions"
  cat > "$dir/alembic.ini" <<'INI'
[alembic]
script_location = .
INI
  cat > "$dir/env.py" <<'PY'
import os
from alembic import context
from sqlalchemy import create_engine
url = os.environ["DATABASE_URL"]
with create_engine(url).connect() as conn:
    context.configure(connection=conn, target_metadata=None, transaction_per_migration=True)
    with context.begin_transaction():
        context.run_migrations()
    conn.commit()
PY
  cat > "$dir/script.py.mako" <<'M'
M
  rev() {  # id down body
    cat > "$dir/versions/$1.py" <<PY
from alembic import op
revision = "$1"
down_revision = $2
def upgrade():
    $3
def downgrade():
    pass
PY
  }
  rev r1 None 'op.execute("CREATE TABLE t (id int, note text); INSERT INTO t SELECT g, NULL FROM generate_series(1, 1000) g")'
  rev r2 '"r1"' 'op.execute("ALTER TABLE t ALTER COLUMN id TYPE bigint")'
  rev r3 '"r2"' 'op.execute("SELECT 1")'

  # Each case: make a DB, stamp it at r1 (by running r1), then time r2..head.
  start_at_r1() {
    psql "$ADMIN_URL" -X -q -c "DROP DATABASE IF EXISTS $1" -c "CREATE DATABASE $1" >/dev/null
    TARGET="$base/$1"; ALEMBIC_DIR="$dir"
    alembic_cmd upgrade r1 >/dev/null 2>&1 || { echo "self-test setup failed"; exit 1; }
  }

  echo "── case 1 (green): r2 rewrites t, r3 is quick → exit 0, rewrite named"
  start_at_r1 meh4458_ok
  out=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  if [ $rc -eq 0 ] && echo "$out" | grep -q '`r2` .* t (' && echo "$out" | grep -q '`r3` .* none'; then echo "   PASS"; else echo "   FAIL (rc=$rc)"; echo "$out"; fails=1; fi

  echo "── case 2 (red): r3 sleeps 2s with --max-seconds 1 → exit 1"
  rev r3 '"r2"' 'op.execute("SELECT pg_sleep(2)")'
  start_at_r1 meh4458_slow
  out=$(MAX_SECONDS=1; GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  if [ $rc -eq 1 ] && echo "$out" | grep -q 'over 1s'; then echo "   PASS"; else echo "   FAIL (rc=$rc)"; echo "$out"; fails=1; fi

  echo "── case 3 (red): r3 sets NOT NULL on a column full of NULLs → exit 1"
  rev r3 '"r2"' 'op.execute("ALTER TABLE t ALTER COLUMN note SET NOT NULL")'
  start_at_r1 meh4458_fail
  out=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  if [ $rc -eq 1 ] && echo "$out" | grep -q 'failed' && echo "$out" | grep -q 'null value'; then echo "   PASS"; else echo "   FAIL (rc=$rc)"; echo "$out"; fails=1; fi

  echo "── case 4 (red, no data in log): a unique index over duplicate rows → exit 1, value not printed"
  rev r3 '"r2"' 'op.execute("UPDATE t SET note = repeat(chr(122), 7); CREATE UNIQUE INDEX u ON t (note)")'
  start_at_r1 meh4458_leak
  out=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  if [ $rc -eq 1 ] && echo "$out" | grep -qi 'unique' && ! echo "$out" | grep -q 'zzzzzzz'; then echo "   PASS"; else echo "   FAIL (rc=$rc)"; echo "$out"; fails=1; fi

  echo "── case 5 (red, no data in log): a cast that meets a word → exit 1, value not printed"
  rev r3 '"r2"' 'op.execute("UPDATE t SET note = repeat(chr(122), 7); ALTER TABLE t ALTER COLUMN note TYPE integer USING note::integer")'
  start_at_r1 meh4458_cast
  out=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  if [ $rc -eq 1 ] && echo "$out" | grep -q 'invalid input syntax' && ! echo "$out" | grep -q 'zzzzzzz'; then echo "   PASS"; else echo "   FAIL (rc=$rc)"; fails=1; fi

  echo "── case 6 (green): a branch point (r2 → a, b → merge m) is timed as one step"
  rm -f "$dir/versions/r3.py"
  rev a '"r2"' 'op.execute("SELECT 1")'
  rev b '"r2"' 'op.execute("SELECT 1")'
  rev m '("a", "b")' 'pass'
  start_at_r1 meh4458_branch
  alembic_cmd upgrade r2 >/dev/null 2>&1
  out=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  if [ $rc -eq 0 ] && echo "$out" | grep -q 'branch point'; then echo "   PASS"; else echo "   FAIL (rc=$rc)"; echo "$out"; fails=1; fi

  echo "── case 7 (no data in log): every message shape that can carry a value is cleaned, names stay"
  printf '%s\n' 'psycopg.errors.X: unit "zzzzzzz" not recognized for type timestamp' \
    'psycopg.errors.Y: "zzzzzzz" is not a valid binary digit' \
    'sqlalchemy.exc.ProgrammingError: (psycopg.errors.RaiseException) bad phone zzzzzzz' \
    'RuntimeError: row zzzzzzz is bad' \
    "sqlalchemy.exc.StatementError: (builtins.ValueError) invalid literal for int() with base 10: 'zzzzzzz'" \
    'FAILED: cannot convert phone zzzzzzz' \
    'ERROR [alembic.runtime.migration] bad phone zzzzzzz' \
    "FAILED: Can't locate revision identified by 'abc123'" \
    'psycopg.errors.NotNullViolation: null value in column "note" of relation "t"' > "$dir/messages.log"
  out=$(error_lines "$dir/messages.log")
  if [ "$(echo "$out" | wc -l)" -eq 9 ] && echo "$out" | grep -q "identified by .abc123" && echo "$out" | grep -q 'column <note> of relation <t>' && ! echo "$out" | grep -q 'zzzzzzz'; then echo "   PASS"; else echo "   FAIL"; fails=1; fi

  if [ $fails -eq 0 ]; then echo "self-test: all 7 cases behave (2 green, 4 red, 1 log text)"; else echo "self-test FAILED"; fi
  return $fails
}

if [ "$SELF_TEST" -eq 1 ]; then self_test; exit $?; fi
run_timing; exit $?
