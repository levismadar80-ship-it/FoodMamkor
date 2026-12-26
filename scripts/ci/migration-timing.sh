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
#           It also runs each revision BACK and forward again on that copy, and
#           compares the schema each time: the way back must exist before a
#           release needs it (GitLab runs every migration both ways). MEH-4467.
# Touches:  WRITES only the --target database (it upgrades it). --self-test
#           creates and drops throwaway databases named meh4458_* on the
#           --admin-url it is given (localhost only).
# Does NOT: dump or restore anything (the workflow does that, the same way the
#           restore drill does), read production, or upload anything.
#           Times on the staging copy are a LOWER bound for production, which
#           holds more rows.
# Related:  .github/workflows/migration-timing.yml (docs/ci/migration-timing.patch.md)
#           · scripts/ci/backup-restore-verify.sh (the drill whose restore this
#           reuses) · docs/MIGRATIONS.md · .mergify.yml (a PR with a revision
#           does not enter the queue without this job green).
# History:  MEH-4458 (creation) · MEH-4467 (back and forward again; blocking).
#
# USAGE
#   migration-timing.sh --target URL [--alembic-dir DIR] [--max-seconds N]
#   migration-timing.sh --self-test --admin-url URL
#
# EXIT  0 every pending revision ran, each within --max-seconds (or none pending)
#       1 a revision failed, took longer than --max-seconds, or does not go
#         back and forward to the same schema
#       2 usage error
#
# The schema is compared, not the rows: a downgrade() that returns a column
# empty passes here. What is lost for good is squawk's question («way back:»).
#
# A revision that cannot go back says so in its own file, with the reason:
#   # no-way-back: <why, and what to do instead>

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

current_rev() { q "SELECT string_agg(version_num, ',' ORDER BY version_num COLLATE \"C\") FROM alembic_version" 2>/dev/null; }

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

# The revisions the database at $1 (its heads, comma separated) does not have,
# oldest first, one per line: id, its first parent, the file. One at a time, so
# two siblings and the merge above them are three steps and each goes back alone
# (`upgrade +1` ran them together, and going back then left a sibling behind).
pending_revisions() {
  local bin="$ALEMBIC_BIN" py
  [ -z "$bin" ] && bin="$(cd "$ALEMBIC_DIR" && pwd)/.venv/bin/alembic"
  py="$(dirname "$bin")/python"
  [ -x "$py" ] || py="python3"
  (cd "$ALEMBIC_DIR" && "$py" -P - "$1" <<'PY'
import sys
from alembic.config import Config
from alembic.script import ScriptDirectory

scripts = ScriptDirectory.from_config(Config("alembic.ini"))
applied = set()
for head in sys.argv[1].split(","):
    applied |= {r.revision for r in scripts.iterate_revisions(head, "base")}
for r in reversed(list(scripts.iterate_revisions("heads", "base"))):
    if r.revision not in applied:
        down = r.down_revision
        parent = down[0] if isinstance(down, (tuple, list)) else down
        print(r.revision, parent or "-", r.path, sep="\t")
PY
  )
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

# The schema as text, one object per line: columns, constraints, indexes, enum
# values, sequences, views, triggers, functions. Column ORDER is left out (a
# column added back lands last). No row values.
schema() {
  q "WITH ns AS (SELECT oid FROM pg_namespace WHERE nspname = 'public')
     SELECT 'column ' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
            || CASE WHEN a.attnotnull THEN ' not null' ELSE '' END || ' ' || a.attidentity::text || a.attgenerated::text
            || COALESCE(' default ' || pg_get_expr(d.adbin, d.adrelid), '')
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
       LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE c.relnamespace IN (SELECT oid FROM ns) AND c.relkind IN ('r','p') AND a.attnum > 0 AND NOT a.attisdropped
     UNION ALL SELECT 'table ' || c.relname FROM pg_class c
       WHERE c.relnamespace IN (SELECT oid FROM ns) AND c.relkind IN ('r','p')
     UNION ALL SELECT 'constraint ' || c.relname || '.' || k.conname || ' ' || pg_get_constraintdef(k.oid)
       FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
       WHERE c.relnamespace IN (SELECT oid FROM ns) AND k.contype <> 'n'
     UNION ALL SELECT 'index ' || indexdef FROM pg_indexes WHERE schemaname = 'public'
     UNION ALL SELECT 'enum ' || t.typname || ' ' || string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder)
       FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
       WHERE t.typnamespace IN (SELECT oid FROM ns) GROUP BY t.typname
     UNION ALL SELECT 'sequence ' || sequencename FROM pg_sequences WHERE schemaname = 'public'
     UNION ALL SELECT 'view ' || viewname || ' ' || md5(definition) FROM pg_views WHERE schemaname = 'public'
     UNION ALL SELECT 'trigger ' || c.relname || '.' || t.tgname || ' ' || pg_get_triggerdef(t.oid)
       FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
       WHERE c.relnamespace IN (SELECT oid FROM ns) AND NOT t.tgisinternal
     UNION ALL SELECT 'function ' || p.oid::regprocedure || ' ' || md5(p.prosrc) FROM pg_proc p
       WHERE p.pronamespace IN (SELECT oid FROM ns)
         AND NOT EXISTS (SELECT 1 FROM pg_depend x WHERE x.objid = p.oid AND x.deptype = 'e')" | LC_ALL=C sort
}

# The reason the revision in file $1 gives for having no way back, or nothing.
# An empty reason does not count.
no_way_back() { sed -nE 's/^#[[:space:]]*no-way-back:[[:space:]]*([^[:space:]].*)$/\1/p' "$1" | head -1; }

# The schema the revisions alone build at the heads $1 (comma separated), in a
# database of its own next to the target. It only ever moves forward, so the
# caller asks in the order of the steps. Empty output = it could not be built.
CODE_DB=""
code_schema() {
  local target="$TARGET" h
  TARGET="${target%/*}/meh4458_from_code"
  for h in ${1//,/ }; do
    alembic_cmd upgrade "$h" >/dev/null 2>&1 || { TARGET="$target"; return 1; }
  done
  schema
  TARGET="$target"
}
start_code_db() {
  [ -z "$CODE_DB" ] || return 0
  psql "$TARGET" -X -q -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS meh4458_from_code" \
    -c "CREATE DATABASE meh4458_from_code" >/dev/null 2>&1 && CODE_DB=1
}
drop_code_db() { [ -z "$CODE_DB" ] || psql "$TARGET" -X -q -c "DROP DATABASE IF EXISTS meh4458_from_code" >/dev/null 2>&1; }

# Is $2 (the schema now) what it should be: $1 (the schema it had), or, where the
# copy was not what the revisions build, what they do build at the heads $3?
# Two such cases, neither a fault of the PR: staging holds something no revision
# made, and Postgres prints an old CHECK of a RESTORED copy in other words than
# the same CHECK made anew. A line that is gone and that the revisions build, or
# a line that is new and that they do not, is a real gap: 1, and DIFF holds it.
DIFF=""
same_schema() {
  local code gone new
  DIFF=""
  [ "$1" != "$2" ] || return 0
  gone=$(LC_ALL=C comm -23 <(echo "$1") <(echo "$2")); new=$(LC_ALL=C comm -13 <(echo "$1") <(echo "$2"))
  if [ -n "$2" ] && start_code_db && code=$(code_schema "$3") && [ -n "$code" ]; then
    DIFF=$(LC_ALL=C comm -12 <(echo "$gone") <(echo "$code") | sed '/^$/d; s/^/< /'
      LC_ALL=C comm -23 <(echo "$new") <(echo "$code") | sed '/^$/d; s/^/> /')
    if [ -z "$DIFF" ]; then
      echo "::notice::at $3 the copy of staging was not what the revisions build; now it is (< the copy, > the revisions):"
      { echo "$gone" | sed '/^$/d; s/^/< /'; echo "$new" | sed '/^$/d; s/^/> /'; } | head -20
      return 0
    fi
  else
    DIFF=$({ echo "$gone" | sed '/^$/d; s/^/< /'; echo "$new" | sed '/^$/d; s/^/> /'; })
  fi
  DIFF=$(echo "$DIFF" | head -20)
  return 1
}

# Take revision $1 (its first parent $2, its file $3) back and forward again.
# $4 and $5 = the heads and the schema before it, $6 and $7 = after it. Sets
# WAY_BACK to the cell of the summary table. 0 = fine, 1 = a gap, 2 = a gap and
# the database is no longer where it was (the caller stops).
way_back() {
  local id="$1" parent="$2" file="$3" from="$4" at_from="$5" to="$6" at_to="$7" log reason gap=0
  reason=$(no_way_back "$file")
  if [ -n "$reason" ]; then
    WAY_BACK="waived: $reason"; echo "::notice::revision $id has no way back: $reason"
    return 0
  fi
  if [ "$parent" = "-" ]; then WAY_BACK="not run (a first revision)"; return 0; fi
  log=$(mktemp)
  # id@parent: only this revision, also when a sibling of it is applied.
  if ! alembic_cmd downgrade "$id@$parent" >"$log" 2>&1; then
    WAY_BACK="**failed**"
    echo "::error::revision $id does not go back to $parent. Fix downgrade(), or write '# no-way-back: <why>' in the revision."
    error_lines "$log"; rm -f "$log"
    if [ "$(current_rev)" = "$to" ] && [ "$(schema)" = "$at_to" ]; then return 1; fi
    return 2
  fi
  WAY_BACK="ok"
  if [ "$(current_rev)" != "$from" ]; then
    WAY_BACK="**failed**"
    echo "::error::going back from $id left the database at $(current_rev), not at $from"
    rm -f "$log"; return 2
  fi
  if ! same_schema "$at_from" "$(schema)" "$from"; then
    WAY_BACK="**leaves a difference**"; gap=1
    echo "::error::after going back from $id, the schema is not what it was at $from (< before, > after going back):"
    echo "$DIFF"
  fi
  if ! alembic_cmd upgrade "$id" >"$log" 2>&1; then
    [ "$gap" -eq 1 ] || WAY_BACK="**forward again failed**"
    echo "::error::revision $id went back, but does not run a second time:"
    error_lines "$log"; rm -f "$log"
    return 2
  fi
  rm -f "$log"
  if ! same_schema "$at_to" "$(schema)" "$to"; then
    [ "$gap" -eq 1 ] || WAY_BACK="**forward again differs**"
    echo "::error::revision $id, run a second time, builds another schema (< first, > second):"
    echo "$DIFF"
    return 2
  fi
  return "$gap"
}

summary() { [ -n "${GITHUB_STEP_SUMMARY:-}" ] && printf '%s\n' "$1" >> "$GITHUB_STEP_SUMMARY"; printf '%s\n' "$1"; }

run_timing() {
  [ -n "$TARGET" ] || { echo "--target is required" >&2; exit 2; }
  local heads start
  heads=$(alembic_cmd heads 2>/dev/null | awk '{print $1}' | LC_ALL=C sort | tr '\n' ',' | sed 's/,$//')
  start=$(current_rev)
  if [ -z "$heads" ]; then echo "::error::alembic heads printed nothing (wrong --alembic-dir?)"; exit 1; fi
  if [ -z "$start" ]; then echo "::error::the target has no alembic_version row; restore it first"; exit 1; fi
  summary "### Migrations on a copy of staging (MEH-4458)"
  summary ""
  summary "From \`$start\` to head \`$heads\`. Limit per revision: ${MAX_SECONDS}s. Staging holds fewer rows than production, so these times are a lower bound."
  summary ""
  summary "| revision | seconds | tables rewritten (rows) | back and forward again | result |"
  summary "|---|---|---|---|---|"
  local failed=0 steps=0 before after t0 t1 secs rev new id parent file rewritten log schema_before schema_after back result pending
  log=$(mktemp)
  if ! pending=$(pending_revisions "$start" 2>"$log"); then
    echo "::error::cannot list the revisions after $start:"
    error_lines "$log"
    if grep -qE "Can't locate revision|No such revision" "$log"; then
      echo "::error::staging is at a revision this branch does not have: merge origin/staging into the branch."
    fi
    rm -f "$log"; return 1
  fi
  while IFS=$'\t' read -r id parent file; do
    [ -n "$id" ] || continue
    steps=$((steps + 1))
    rev=$(current_rev); before=$(tables); schema_before=$(schema)
    # Two failed readings are both empty and would compare as equal.
    if [ -z "$schema_before" ]; then echo "::error::could not read the schema of the copy"; failed=1; break; fi
    t0=$(date +%s.%N)
    if ! alembic_cmd upgrade "$id" >"$log" 2>&1 </dev/null; then
      t1=$(date +%s.%N); secs=$(awk -v a="$t0" -v b="$t1" 'BEGIN{printf "%.1f", b-a}')
      summary "| \`$id\` | $secs | | | **failed** |"
      echo "::error::revision $id failed on the staging copy (row values removed from the log):"
      error_lines "$log"
      failed=1; break
    fi
    t1=$(date +%s.%N); secs=$(awk -v a="$t0" -v b="$t1" 'BEGIN{printf "%.1f", b-a}')
    after=$(tables); new=$(current_rev); schema_after=$(schema)
    if [ "$new" = "$rev" ]; then echo "::error::upgrade $id did not move from $rev"; failed=1; break; fi
    if [ -z "$schema_after" ]; then echo "::error::could not read the schema after $id"; failed=1; break; fi
    # Same oid, other relfilenode = the table's storage was written anew.
    rewritten=$(join -t'|' -j1 <(echo "$before" | sort -t'|' -k1,1) <(echo "$after" | sort -t'|' -k1,1) \
      | awk -F'|' '$3 != $6 && $1 != "" {printf "%s%s (%s)", sep, $2, $4; sep=", "}')
    result="ok"
    if awk -v s="$secs" -v m="$MAX_SECONDS" 'BEGIN{exit !(s > m)}'; then
      result="**over ${MAX_SECONDS}s**"; failed=1
      echo "::error::revision $id took ${secs}s, over the ${MAX_SECONDS}s limit"
    fi
    [ -n "$rewritten" ] && echo "::warning::revision $id rewrote: $rewritten"
    back=0
    way_back "$id" "$parent" "$file" "$rev" "$schema_before" "$new" "$schema_after" </dev/null || back=$?
    if [ "$back" -ne 0 ]; then failed=1; [ "$result" = ok ] && result="**no way back**"; fi
    summary "| \`$id\` | $secs | ${rewritten:-none} | $WAY_BACK | $result |"
    [ "$back" -ne 2 ] || break
  done <<<"$pending"
  # Nothing left unseen: a list that stopped short would read as clean.
  if [ "$failed" -eq 0 ] && [ "$(current_rev)" != "$heads" ]; then
    echo "::error::the copy ended at $(current_rev), not at $heads"; failed=1
  fi
  drop_code_db
  rm -f "$log"
  [ "$steps" -eq 0 ] && summary "| (none pending) | | | | ok |"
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
  local dir base fails=0 out rc out2 rc2
  dir=$(mktemp -d)
  base="${ADMIN_URL%/*}"
  trap 'rm -rf "$dir"; for d in meh4458_ok meh4458_slow meh4458_fail meh4458_leak meh4458_cast meh4458_branch meh4458_back meh4458_stays meh4458_twice meh4458_waived meh4458_sibling meh4458_drift meh4458_check meh4458_from_code; do psql "$ADMIN_URL" -X -q -c "DROP DATABASE IF EXISTS $d" >/dev/null 2>&1; done' RETURN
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
  rev() {  # id down body [body of downgrade] [a comment line]
    cat > "$dir/versions/$1.py" <<PY
from alembic import op
revision = "$1"
down_revision = $2
def upgrade():
    $3
def downgrade():
    ${4:-pass}
${5:-}
PY
  }
  rev r1 None 'op.execute("CREATE TABLE t (id int, note text); INSERT INTO t SELECT g, NULL FROM generate_series(1, 1000) g")'
  rev r2 '"r1"' 'op.execute("ALTER TABLE t ALTER COLUMN id TYPE bigint")' 'op.execute("ALTER TABLE t ALTER COLUMN id TYPE int")'
  rev r3 '"r2"' 'op.execute("SELECT 1")'

  # Each case: make a DB, stamp it at r1 (by running r1), then time r2..head.
  start_at_r1() {
    psql "$ADMIN_URL" -X -q -c "DROP DATABASE IF EXISTS $1" -c "CREATE DATABASE $1" >/dev/null
    TARGET="$base/$1"; ALEMBIC_DIR="$dir"
    alembic_cmd upgrade r1 >/dev/null 2>&1 || { echo "self-test setup failed"; exit 1; }
  }

  echo "── case 1 (green): r2 rewrites t and goes back, r3 is quick → exit 0, rewrite named"
  start_at_r1 meh4458_ok
  out=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  if [ $rc -eq 0 ] && echo "$out" | grep -q '`r2` .* t (.* | ok | ok |' && echo "$out" | grep -q '`r3` .* none'; then echo "   PASS"; else echo "   FAIL (rc=$rc)"; echo "$out"; fails=1; fi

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

  echo "── case 6 (green): a branch point (r2 → a, b → merge m) is three steps, each back and forward"
  rm -f "$dir/versions/r3.py"
  rev a '"r2"' 'op.execute("CREATE TABLE a (id int)")' 'op.execute("DROP TABLE a")'
  rev b '"r2"' 'op.execute("CREATE TABLE b (id int)")' 'op.execute("DROP TABLE b")'
  rev m '("a", "b")' 'pass'
  start_at_r1 meh4458_branch
  alembic_cmd upgrade r2 >/dev/null 2>&1
  out=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  if [ $rc -eq 0 ] && [ "$(echo "$out" | grep -cE '^. .(a|b|m). .* none . ok . ok .$')" -eq 3 ]; then echo "   PASS"; else echo "   FAIL (rc=$rc)"; echo "$out"; fails=1; fi

  echo "── case 6b: the copy already has a; b and the merge are new → green; b that leaves its table → red, named"
  start_at_r1 meh4458_sibling
  alembic_cmd upgrade a >/dev/null 2>&1
  out=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  rev b '"r2"' 'op.execute("CREATE TABLE IF NOT EXISTS b (id int)")'
  start_at_r1 meh4458_sibling
  alembic_cmd upgrade a >/dev/null 2>&1
  out2=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc2=$?
  if [ $rc -eq 0 ] && [ $rc2 -eq 1 ] && echo "$out2" | grep -q 'after going back from b' && echo "$out2" | grep -q '> table b' && echo "$out2" | grep -qE '^. .m. .* ok . ok .$'; then echo "   PASS"; else echo "   FAIL (rc=$rc, rc2=$rc2)"; echo "$out"; echo "$out2"; fails=1; fi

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

  # The way back (MEH-4467): r3 adds a column or an index, the downgrade differs.
  rm -f "$dir/versions/a.py" "$dir/versions/b.py" "$dir/versions/m.py"
  local add='op.execute("ALTER TABLE t ADD COLUMN extra text")'
  echo "── case 8 (red): downgrade() raises → exit 1, its message not printed"
  rev r3 '"r2"' "$add" 'raise RuntimeError("zzzzzzz")'
  start_at_r1 meh4458_back
  out=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  if [ $rc -eq 1 ] && echo "$out" | grep -q 'r3 does not go back to r2' && ! echo "$out" | grep -q 'zzzzzzz'; then echo "   PASS"; else echo "   FAIL (rc=$rc)"; echo "$out"; fails=1; fi

  echo "── case 9 (red): downgrade() is empty and exits 0, but the column stays → exit 1"
  rev r3 '"r2"' 'op.execute("ALTER TABLE t ADD COLUMN IF NOT EXISTS extra text")'
  start_at_r1 meh4458_stays
  out=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  if [ $rc -eq 1 ] && echo "$out" | grep -q '> column t.extra text'; then echo "   PASS"; else echo "   FAIL (rc=$rc)"; echo "$out"; fails=1; fi

  echo "── case 10 (red): goes back, but the row it added stays, so it does not run again → exit 1"
  rev r3 '"r2"' 'op.execute("INSERT INTO t VALUES (5000, NULL); CREATE UNIQUE INDEX one ON t (id)")' 'op.execute("DROP INDEX one")'
  start_at_r1 meh4458_twice
  out=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  if [ $rc -eq 1 ] && echo "$out" | grep -q 'does not run a second time'; then echo "   PASS"; else echo "   FAIL (rc=$rc)"; echo "$out"; fails=1; fi

  echo "── case 11: '# no-way-back:' with a reason passes and is shown; with none it does not count"
  rev r3 '"r2"' "$add" 'raise RuntimeError("no")' '# no-way-back: the old values are in the backup'
  start_at_r1 meh4458_waived
  out=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  rev r3 '"r2"' "$add" 'raise RuntimeError("no")' '# no-way-back:'
  start_at_r1 meh4458_waived
  out2=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc2=$?
  if [ $rc -eq 0 ] && echo "$out" | grep -q 'waived: the old values are in the backup' && [ $rc2 -eq 1 ]; then echo "   PASS"; else echo "   FAIL (rc=$rc, rc2=$rc2)"; echo "$out"; echo "$out2"; fails=1; fi

  echo "── case 12: the copy has a default no revision made. Back to what the revisions build → green, said; to a third value → red"
  rev r3 '"r2"' 'op.execute("ALTER TABLE t ALTER COLUMN note SET DEFAULT chr(98)")' 'op.execute("ALTER TABLE t ALTER COLUMN note DROP DEFAULT")'
  start_at_r1 meh4458_drift
  q "ALTER TABLE t ALTER COLUMN note SET DEFAULT chr(97)" >/dev/null
  out=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  rev r3 '"r2"' 'op.execute("ALTER TABLE t ALTER COLUMN note SET DEFAULT chr(98)")' 'op.execute("ALTER TABLE t ALTER COLUMN note SET DEFAULT chr(99)")'
  start_at_r1 meh4458_drift
  q "ALTER TABLE t ALTER COLUMN note SET DEFAULT chr(97)" >/dev/null
  out2=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc2=$?
  if [ $rc -eq 0 ] && echo "$out" | grep -q 'was not what the revisions build' && [ $rc2 -eq 1 ] && echo "$out2" | grep -q 'leaves a difference'; then echo "   PASS"; else echo "   FAIL (rc=$rc, rc2=$rc2)"; echo "$out"; echo "$out2"; fails=1; fi

  echo "── case 13 (green): a CHECK over varchar that a restore reworded, dropped and made again by the way back"
  local check="ALTER TABLE t ADD CONSTRAINT kind CHECK (k IN ('a', 'b'))" made reworded
  rev r2 '"r1"' "op.execute(\"ALTER TABLE t ADD COLUMN k varchar(5); $check\")" 'op.execute("ALTER TABLE t DROP COLUMN k")'
  rev r3 '"r2"' 'op.execute("ALTER TABLE t DROP CONSTRAINT kind")' "op.execute(\"$check\")"
  start_at_r1 meh4458_check
  alembic_cmd upgrade r2 >/dev/null 2>&1
  made=$(q "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'kind'")
  q "ALTER TABLE t DROP CONSTRAINT kind" >/dev/null; q "ALTER TABLE t ADD CONSTRAINT kind $made" >/dev/null
  reworded=$(q "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'kind'")
  out=$(GITHUB_STEP_SUMMARY= run_timing 2>&1); rc=$?
  # The premise too: if Postgres stops rewording it, this case proves nothing.
  if [ -n "$made" ] && [ "$made" != "$reworded" ] && [ $rc -eq 0 ]; then echo "   PASS"; else echo "   FAIL (rc=$rc)"; echo "$made"; echo "$reworded"; echo "$out"; fails=1; fi

  if [ $fails -eq 0 ]; then echo "self-test: all 14 cases behave"; else echo "self-test FAILED"; fi
  return $fails
}

if [ "$SELF_TEST" -eq 1 ]; then self_test; exit $?; fi
run_timing; exit $?
