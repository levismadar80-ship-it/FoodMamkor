#!/usr/bin/env bash
#
# Module:   backup-restore-verify
# Purpose:  The restore drill from docs/BACKUPS.md §3 as a script: pg_dump a
#           SOURCE database, pg_restore it into an EMPTY target, then assert the
#           restored copy is complete — every table the models define exists in
#           it, every per-table row count matches the source,
#           no role lost a permission (§3ב), and (optionally) the BACKUPS.md checks: table count == EXPECTED_TABLES from the CI
#           gate workflow, and named tables are non-empty. Exit non-zero on any
#           assertion failure; exit 0 only when the copy is provably whole.
# Touches:  READS the source database (pg_dump, plus one READ ONLY psql
#           transaction that holds the snapshot and counts rows — it never
#           writes there).
#           WRITES only into the target database (pg_restore), which must be
#           empty, and creates there, without login, the roles its grants
#           name. --self-test additionally creates and drops throwaway
#           databases — and one SELECT-only login role — whose names ALL
#           begin with `meh1517_`, on the admin URL it is given (localhost
#           only — it refuses any other host).
# Does NOT: take backups of staging or production, talk to Railway, upload the
#           dump anywhere, or decide the schedule. The workflow that wires
#           this is .github/workflows/backup-restore-verify.yml (weekly cron
#           + workflow_dispatch, running this script's --self-test as a
#           control before the real drill).
#           It is also NOT scripts/restore_from_backup.py, which pulls a dump
#           out of R2 for the MEH-408 DR drill; this one dumps from a live
#           connection and compares, and the two share no code.
# Related:  docs/BACKUPS.md:61-109 (the drill this implements, incl. the three
#           verification queries at :84-98) ·
#           scripts/ci/schema_tables.py (Base.metadata, the source of truth
#           for the table count; EXPECTED_TABLES in pr-checks.yml is retired) ·
#           backend/app/models/*.py (`__tablename__` + module-level
#           `Table(` — the table list is DERIVED from here at run time, never
#           typed; 38 → 40 → 42 in five weeks is why, MEH-1517 Phase 0 §2).
# History:  MEH-1517 (creation — replaces the manual drill of MEH-1442 chunk 2
#           that sat undone from 22/07) · MEH-2912 (source row counts come from
#           the snapshot pg_dump dumps, not a live read after the restore —
#           see source_snapshot()).
#
# USAGE
#   backup-restore-verify.sh --source URL --target URL [options]
#   backup-restore-verify.sh --compare-only --source URL --target URL [options]
#   backup-restore-verify.sh --self-test [--admin-url URL]
#
# OPTIONS
#   --source URL               connection string that is READ (pg_dump)
#   --target URL               connection string that is WRITTEN (pg_restore);
#                              must contain zero public base tables
#   --compare-only             skip dump + restore; run only the assertions
#                              against two databases that already exist
#   --models PATH              models file, or a directory of them, to derive
#                              the table list from (default: backend/app/models)
#   --expect-table-count N|auto
#                              BACKUPS.md אימות א': the target's base-table
#                              count (excluding alembic_version) must equal N.
#                              `auto` counts the models' tables at run time
#                              (scripts/ci/schema_tables.py --count).
#   --expect-nonempty t1,t2    BACKUPS.md אימות ב': each named table in the
#                              target must have COUNT(*) > 0
#   --dump PATH                where to write the dump (default: mktemp);
#                              deleted on exit unless --keep-dump
#   --keep-dump                do not delete the dump file on exit
#   --admin-url URL            (--self-test only) a superuser-ish connection to
#                              a LOCALHOST server on which meh1517_* databases
#                              may be created and dropped.
#                              default: postgresql://postgres:postgres@localhost:5432/postgres
#
# EXIT CODES
#   0  every assertion held (or every self-test case behaved)
#   1  an assertion failed — the restored copy is NOT whole
#   2  usage / preflight error (missing tool, unreadable models file, target
#      not empty, non-localhost admin URL in --self-test)
#
# WHY THE TABLE LIST IS DERIVED AND NOT LISTED
#   Three measurements of EXPECTED_TABLES in five weeks gave three values
#   (38 · 40 · 42). A list typed into this file would be stale within weeks and
#   would then PASS a restore that silently lost the newest table — the exact
#   false green a drill exists to catch. Reading the model modules at run time means a
#   new table is covered the day it lands. The self-test anchors this: it
#   asserts the derived count equals Base.metadata's count, so the two
#   sources of truth cannot drift apart unnoticed either (MEH-1909: a probe
#   must be validated against the repo's REAL shape, not only fixtures).
#
# WHY ROW COUNTS AND NOT JUST TABLE COUNTS
#   BACKUPS.md's checks are "42 tables" and "three tables non-empty". A restore
#   that dropped every row of `favorites` passes both. Per-table row equality
#   between source and restored copy is the assertion that actually says
#   "nothing was lost", and it is cheap: one COUNT(*) per table per side.
#
# WHAT A GREEN HERE DOES AND DOES NOT MEAN (read before trusting one)
#   With a SEEDED CI database as --source, a green proves the DRILL MECHANICS:
#   pg_dump/pg_restore work on this schema, and the comparison would catch a
#   loss. It says NOTHING about whether the real staging/production backup is
#   restorable — that needs a real source (STAGING_DATABASE_URL_READONLY,
#   approved on MEH-1517 14/08, not yet created). The card itself calls a
#   synthetic-only drill "green forever while the real backup is broken";
#   the patch doc keeps that distinction explicit rather than blurring it.
#
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 2

# A directory: every *.py in it is read (see derive_tables). `--models` also
# accepts a single file, which is what the self-test fixtures pass.
MODELS_FILE="backend/app/models"
# rtl-ok: a workflow FILENAME, not a padding class (same false positive dnm-matcher-guard.sh documents)
WORKFLOW_FILE=".github/workflows/pr-checks.yml"
DB_PREFIX="meh1517_"              # every throwaway database name starts with this
DEFAULT_ADMIN_URL="postgresql://postgres:postgres@localhost:5432/postgres"

SOURCE_URL=""; TARGET_URL=""; COMPARE_ONLY=0; EXPECT_TABLE_COUNT=""
EXPECT_NONEMPTY=""; DUMP_FILE=""; KEEP_DUMP=0; SELF_TEST=0; ADMIN_URL="$DEFAULT_ADMIN_URL"

usage() { sed -n '/^# USAGE/,/^# EXIT CODES/p' "$0" | sed 's/^# \{0,1\}//'; }

while [ $# -gt 0 ]; do
  case "$1" in
    --source)             SOURCE_URL="$2"; shift 2 ;;
    --target)             TARGET_URL="$2"; shift 2 ;;
    --compare-only)       COMPARE_ONLY=1; shift ;;
    --models)             MODELS_FILE="$2"; shift 2 ;;
    --expect-table-count) EXPECT_TABLE_COUNT="$2"; shift 2 ;;
    --expect-nonempty)    EXPECT_NONEMPTY="$2"; shift 2 ;;
    --dump)               DUMP_FILE="$2"; shift 2 ;;
    --keep-dump)          KEEP_DUMP=1; shift ;;
    --self-test)          SELF_TEST=1; shift ;;
    --admin-url)          ADMIN_URL="$2"; shift 2 ;;
    -h|--help)            usage; exit 0 ;;
    *) echo "backup-restore-verify: unknown argument '$1'" >&2; usage >&2; exit 2 ;;
  esac
done

export PGCONNECT_TIMEOUT="${PGCONNECT_TIMEOUT:-10}"

# ── helpers ──────────────────────────────────────────────────────────────────
die()  { echo "backup-restore-verify: $*" >&2; exit 2; }
note() { printf '  %s\n' "$*"; }

need_tools() {
  local t
  for t in psql pg_dump pg_restore; do
    command -v "$t" >/dev/null 2>&1 || die "'$t' not on PATH (apt install postgresql-client)"
  done
}

# The list of tables the models define. Two forms exist in the model modules and BOTH
# are read, because EXPECTED_TABLES=42 while there are only 41 `__tablename__`
# lines — the 42nd is the module-level association table
# `producer_recipe_products = Table("producer_recipe_products", …)` in
# models/recipes.py. A derivation that read only `__tablename__` would be off by
# one and would never notice a lost association table.
derive_tables() {
  local f="$1"
  local -a files
  # A directory means "every model module in it": the models were split out of
  # models.py into one file per area (MEH-3269), and a derivation that kept
  # reading models.py alone would compare 8 tables and report success.
  if [ -d "$f" ]; then
    files=("$f"/*.py)
  else
    files=("$f")
  fi
  local x
  for x in "${files[@]}"; do
    [ -r "$x" ] || die "models file not readable: $x"
  done
  {
    grep -ohE '__tablename__[[:space:]]*=[[:space:]]*"[A-Za-z0-9_]+"' "${files[@]}" | grep -oE '"[A-Za-z0-9_]+"' || true
    # `name = Table(` on one line, the table name string on the next.
    grep -h -A1 -E '=[[:space:]]*Table\([[:space:]]*$' "${files[@]}" | grep -oE '^[[:space:]]*"[A-Za-z0-9_]+"' || true
  } | tr -d '" \t' | grep . | LC_ALL=C sort -u || true   # strip quotes + indent, keep the newlines
}

# How many tables the models define, as Base.metadata counts them
# (scripts/ci/schema_tables.py, the same source the CI gate compares against
# since the hand-kept EXPECTED_TABLES in pr-checks.yml was retired). A job with
# no backend venv (staging-drill) falls back to the grep derivation above;
# there the self-test anchor «derived == Base.metadata» compares the grep with
# itself and cannot fail, so it only has teeth where backend/.venv exists (the
# `mechanics` job, which runs the self-test, has one).
live_expected_tables() {
  local v py="${SCHEMA_PYTHON:-backend/.venv/bin/python}"
  if [ -x "$py" ]; then
    v="$("$py" scripts/ci/schema_tables.py --count 2>/dev/null | tail -1)"
    [[ "$v" =~ ^[0-9]+$ ]] || die "could not count the models' tables with $py scripts/ci/schema_tables.py"
  else
    v="$(derive_tables "$MODELS_FILE" | grep -c .)"
  fi
  printf '%s' "$v"
}

q() { # $1=url  $2=sql  → single scalar, no decoration
  psql "$1" -X -v ON_ERROR_STOP=1 -tAc "$2"
}

base_table_count() {
  q "$1" "SELECT COUNT(*) FROM information_schema.tables
          WHERE table_schema='public' AND table_type='BASE TABLE'
            AND table_name <> 'alembic_version';"
}

# A table name reaches the SQL below as a literal. derive_tables() only yields
# [A-Za-z0-9_]+, but --expect-nonempty is operator-supplied, so refuse anything
# else here instead of trusting the caller — one guard for both readers.
_ident() { # $1=candidate → 0 if a plain identifier, else 1 (+ stderr)
  local LC_ALL=C # bracket ranges follow LC_COLLATE; pin them to ASCII whoever sources this
  case "$1" in
    *[!A-Za-z0-9_]*|"") echo "refusing non-identifier table name: '$1'" >&2; return 1 ;;
  esac
}

table_exists() { # $1=url $2=table → 0/1
  _ident "$2" || return 1
  [ "$(q "$1" "SELECT COUNT(*) FROM information_schema.tables
               WHERE table_schema='public' AND table_type='BASE TABLE'
                 AND table_name='$2';")" = "1" ]
}

row_count() { # $1=url $2=table → number, or the literal MISSING
  _ident "$2" || return 1 # a rejected name errors out; it must not read as MISSING
  if table_exists "$1" "$2"; then
    q "$1" "SELECT COUNT(*) FROM \"$2\";"
  else
    printf 'MISSING'
  fi
}

# Every SOURCE-side number the drill compares, read from ONE snapshot — the
# same snapshot pg_dump dumps (MEH-2912). Counting the source live after the
# restore made any write that landed in between a false red: the first real
# staging-drill run failed only on producer_page_views, 180347 → 180344, from
# staging traffic during the run. No tolerance is the fix; the same snapshot is.
#
# One psql session on the source:
#   BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY
#   pg_export_snapshot()                  → \gset → \setenv
#   COUNT(*) per model table + the public base-table count, in that snapshot
#   \! pg_dump --snapshot=<that id>       the transaction stays open throughout,
#                                         so the snapshot stays importable
#   COMMIT
# The counts run BEFORE pg_dump, not after it: their AccessShareLocks are then
# held until COMMIT, across the whole dump. Counting after the dump left a gap
# between pg_dump releasing its locks and the COUNTs taking theirs, in which a
# TRUNCATE or a table rewrite on the source — neither is MVCC-safe — would make
# a COUNT disagree with the snapshot (a false red), and a table dropped after
# the snapshot would still be listed in information_schema but fail its COUNT.
# Measured on psql 16 before relying on it: \! does NOT interpolate :vars (it
# passes `:v` through literally) while \setenv does, so the id travels as an
# environment variable; and a failed \! leaves psql's exit code 0, so pg_dump's
# exit code is written to a file and checked here. The source URL reaches
# pg_dump the same way, as an environment variable — never in the script text
# and never printed. Needs nothing beyond what ci_backup_ro has: neither
# pg_export_snapshot() nor SET TRANSACTION SNAPSHOT (pg_dump --snapshot)
# requires a privilege (self-test case (k) runs it as a SELECT-only role).
#
# $1 = dump file to write, or "" (--compare-only: count only, no dump);
# $2.. = the model tables. Fills the global SRC_COUNT[table] (a number or
# MISSING) and SRC_COUNT[$SRC_BASE_KEY]. Any failure exits 2 — a source that
# could not be read in one snapshot has not been compared.
SRC_BASE_KEY="__base_tables__"   # cannot collide: derived names never start with "__"
source_snapshot() {
  local dump="$1"; shift
  local t script out rc rcfile="" k v
  declare -gA SRC_COUNT=()

  script="BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY;"$'\n'
  # The session sits idle in its transaction while pg_dump runs; a server-side
  # idle / transaction timeout would kill it mid-drill. Both are user-settable;
  # transaction_timeout exists from PG 17, so it is set only where it exists
  # (\g /dev/null: its one-or-zero-row result must not reach the parsed output).
  script+="SET LOCAL idle_in_transaction_session_timeout = 0;"$'\n'
  script+="SELECT set_config('transaction_timeout', '0', true) WHERE current_setting('server_version_num')::int >= 170000 \\g /dev/null"$'\n'
  if [ -n "$dump" ]; then
    script+="SELECT pg_export_snapshot() AS meh2912_snapshot \\gset"$'\n'
    script+="\\setenv MEH2912_SNAPSHOT :meh2912_snapshot"$'\n'
  fi
  for t in "$@"; do
    _ident "$t" || die "refusing to count a non-identifier table name: '$t'"
    script+="SELECT COUNT(*) AS meh2912_exists FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name='$t' \\gset"$'\n'
    script+="\\if :meh2912_exists"$'\n'
    script+="SELECT '$t|' || COUNT(*) FROM \"$t\";"$'\n'
    script+="\\else"$'\n'
    script+="SELECT '$t|MISSING';"$'\n'
    script+="\\endif"$'\n'
  done
  script+="SELECT '$SRC_BASE_KEY|' || COUNT(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> 'alembic_version';"$'\n'
  if [ -n "$dump" ]; then
    # shellcheck disable=SC2016  # expanded by the shell psql's \! starts, not here
    script+='\! pg_dump "$MEH2912_SOURCE_URL" -Fc -f "$MEH2912_DUMP_FILE" --snapshot="$MEH2912_SNAPSHOT" </dev/null; echo "$?" > "$MEH2912_DUMP_RC"'$'\n'
  fi
  script+="COMMIT;"$'\n'

  # Created only now, with nothing that can die() between here and its rm.
  [ -z "$dump" ] || rcfile="$(mktemp -t meh2912-dumprc.XXXXXX)"
  set +e
  out="$(printf '%s' "$script" \
         | MEH2912_SOURCE_URL="$SOURCE_URL" MEH2912_DUMP_FILE="$dump" MEH2912_DUMP_RC="$rcfile" \
           psql "$SOURCE_URL" -X -q -tA -v ON_ERROR_STOP=1 -f -)"; rc=$?
  set -e
  local dump_rc=""
  if [ -n "$dump" ]; then
    dump_rc="$(cat "$rcfile" 2>/dev/null || true)"; rm -f "$rcfile"
    if [ -n "$dump_rc" ] && [ "$dump_rc" != "0" ]; then
      die "pg_dump --snapshot failed (exit $dump_rc)"
    fi
  fi
  [ "$rc" -eq 0 ] || die "reading the source in one snapshot failed (psql exit $rc)"
  if [ -n "$dump" ] && [ "$dump_rc" != "0" ]; then
    die "pg_dump never ran inside the snapshot session"
  fi

  while IFS='|' read -r k v; do
    [ -z "$k" ] || SRC_COUNT["$k"]="$v"
  done <<< "$out"
  for k in "$@" "$SRC_BASE_KEY"; do
    v="${SRC_COUNT[$k]:-}"
    case "$v" in
      MISSING) [ "$k" != "$SRC_BASE_KEY" ] || die "source snapshot returned no base-table count" ;;
      ''|*[!0-9]*) die "source snapshot returned no row count for '$k'" ;;
    esac
  done
}

# ── who may read what ────────────────────────────────────────────────────────
# A copy can hold every row and still be broken: roles are not in a dump at all,
# and --no-acl drops the grants, so `mcp_reader` (the site chat's role) and
# `app_runtime` come back with no rights while every row count matches. Measured
# 02/01/2027: 23 column grants in the source, 0 in the copy, and a green drill.
# Read from pg_catalog and not information_schema, which shows a SELECT-only
# role (ci_backup_ro) only its own grants.
ACL_SQL="
  SELECT c.relowner AS owner, a.grantee, c.relname || '' AS what, a.privilege_type AS priv
    FROM pg_class c, aclexplode(c.relacl) a WHERE c.relnamespace = 'public'::regnamespace
  UNION ALL
  SELECT c.relowner, a.grantee, c.relname || '.' || t.attname, a.privilege_type
    FROM pg_class c JOIN pg_attribute t ON t.attrelid = c.oid AND NOT t.attisdropped, aclexplode(t.attacl) a
   WHERE c.relnamespace = 'public'::regnamespace
  UNION ALL
  SELECT n.nspowner, a.grantee, 'schema public', a.privilege_type
    FROM pg_namespace n, aclexplode(n.nspacl) a WHERE n.nspname = 'public'
  UNION ALL
  SELECT d.defaclrole, a.grantee, 'future objects of type ' || d.defaclobjtype::text, a.privilege_type
    FROM pg_default_acl d, aclexplode(d.defaclacl) a"

# One line per right a named role holds on something it does not own.
grants_of() { # $1=url
  q "$1" "SELECT DISTINCT r.rolname || ': ' || x.priv || ' on ' || x.what
          FROM ($ACL_SQL) x JOIN pg_roles r ON r.oid = x.grantee
          WHERE x.grantee <> x.owner AND r.rolname !~ '^pg_';" | LC_ALL=C sort
}

# The roles a dump's GRANT lines name, created (without login) where missing.
create_missing_roles() {
  local sql
  sql="$(q "$SOURCE_URL" "SELECT DISTINCT format('CREATE ROLE %I NOLOGIN', r.rolname)
          FROM ($ACL_SQL) x JOIN pg_roles r ON r.oid IN (x.grantee, x.owner)
          WHERE r.rolname !~ '^pg_';")"
  local line name
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    name="${line#CREATE ROLE }"; name="${name% NOLOGIN}"
    name="${name#\"}"; name="${name%\"}"
    _ident "$name" 2>/dev/null || die "refusing a role name that is not a plain identifier: $name"
    [ "$(q "$TARGET_URL" "SELECT COUNT(*) FROM pg_roles WHERE rolname = '$name';")" != "0" ] \
      || q "$TARGET_URL" "$line;" >/dev/null
  done <<< "$sql"
}

# ── the drill ────────────────────────────────────────────────────────────────
run_drill() {
  need_tools
  [ -n "$SOURCE_URL" ] || die "--source is required"
  [ -n "$TARGET_URL" ] || die "--target is required"

  local tables n_tables fail=0 t src tgt
  mapfile -t tables < <(derive_tables "$MODELS_FILE")
  n_tables=${#tables[@]}
  [ "$n_tables" -gt 0 ] || die "derived ZERO tables from $MODELS_FILE — refusing to compare nothing"

  # --expect-nonempty is the one operator-supplied name list. Reject a bad name
  # HERE, at preflight (exit 2, named), so it never reaches row_count() inside
  # the assertion loop — there, under set -e, the bare rc=1 would kill the
  # script with no FAIL line and an exit code the contract reserves for
  # assertions.
  if [ -n "$EXPECT_NONEMPTY" ]; then
    local t
    while IFS= read -r t; do
      t="${t// /}"; [ -n "$t" ] || continue
      _ident "$t" 2>/dev/null || die "invalid table name in --expect-nonempty: '$t'"
    done < <(printf '%s\n' "$EXPECT_NONEMPTY" | tr ',' '\n')
  fi

  echo "backup-restore-verify (MEH-1517)"
  note "models:  $MODELS_FILE → $n_tables tables"

  if [ "$COMPARE_ONLY" -eq 0 ]; then
    # A restore into a populated target would either fail on conflicts or, worse,
    # leave pre-existing rows that make the counts LOOK right. Refuse.
    local pre
    pre="$(base_table_count "$TARGET_URL")"
    if [ "$pre" != "0" ]; then
      echo "FAIL  target is not empty ($pre base tables) — the drill restores into an EMPTY database only." >&2
      exit 2
    fi

    if [ -z "$DUMP_FILE" ]; then
      DUMP_FILE="$(mktemp --suffix=.dump -t meh1517-drill.XXXXXX)"
    fi
    if [ "$KEEP_DUMP" -eq 0 ]; then
      # shellcheck disable=SC2064  # expand now: DUMP_FILE is final at this point
      trap "rm -f '$DUMP_FILE'" EXIT
    fi

    # docs/BACKUPS.md:48 — custom format, exactly as the manual dump, taken
    # from the snapshot the source rows are counted in (MEH-2912).
    note "dump:    pg_dump -Fc --snapshot (source is only ever READ)"
    note "source:  rows counted in the SAME snapshot pg_dump dumped"
    source_snapshot "$DUMP_FILE" "${tables[@]}"
    [ -s "$DUMP_FILE" ] || die "dump file is empty: $DUMP_FILE"

    # docs/BACKUPS.md §3ב — the roles first, then a restore that keeps the grants.
    note "restore: roles, then pg_restore --no-owner → target"
    create_missing_roles
    pg_restore --no-owner -d "$TARGET_URL" "$DUMP_FILE"
  else
    note "mode:    --compare-only (no dump, no restore)"
    note "source:  rows counted in one REPEATABLE READ snapshot"
    source_snapshot "" "${tables[@]}"
  fi

  # ── assertion 1: every model table exists in the copy, with the same rows ──
  echo
  echo "Per-table row counts (source → restored copy):"
  for t in "${tables[@]}"; do
    src="${SRC_COUNT[$t]}"                 # from the dump's snapshot, never re-read live
    tgt="$(row_count "$TARGET_URL" "$t")"
    if [ "$tgt" = "MISSING" ]; then
      printf '  FAIL  %-36s %8s → %s\n' "$t" "$src" "MISSING in restored copy"
      fail=1
    elif [ "$src" != "$tgt" ]; then
      printf '  FAIL  %-36s %8s → %-8s (row count differs)\n' "$t" "$src" "$tgt"
      fail=1
    else
      printf '  ok    %-36s %8s → %s\n' "$t" "$src" "$tgt"
    fi
  done

  # ── assertion 2: the copy has the same number of base tables as the source ─
  local src_n tgt_n
  src_n="${SRC_COUNT[$SRC_BASE_KEY]}"     # same snapshot as the row counts
  tgt_n="$(base_table_count "$TARGET_URL")"
  echo
  if [ "$src_n" != "$tgt_n" ]; then
    echo "  FAIL  base-table count: source=$src_n restored=$tgt_n"
    fail=1
  else
    note "ok    base-table count: source=$src_n restored=$tgt_n"
  fi

  # ── assertion 3 (BACKUPS.md אימות א'): table count == EXPECTED_TABLES ──────
  if [ -n "$EXPECT_TABLE_COUNT" ]; then
    local want="$EXPECT_TABLE_COUNT"
    [ "$want" = "auto" ] && want="$(live_expected_tables)"
    if [ "$tgt_n" != "$want" ]; then
      echo "  FAIL  restored table count=$tgt_n, expected $want (BACKUPS.md אימות א' — tables the models define)"
      fail=1
    else
      note "ok    restored table count = $want (tables the models define)"
    fi
  fi

  # ── assertion 4 (BACKUPS.md אימות ב'): named tables are non-empty ──────────
  if [ -n "$EXPECT_NONEMPTY" ]; then
    while IFS= read -r t; do
      t="${t// /}"; [ -n "$t" ] || continue
      tgt="$(row_count "$TARGET_URL" "$t")"
      if [ "$tgt" = "MISSING" ] || [ "$tgt" = "0" ]; then
        echo "  FAIL  $t must be non-empty in the restored copy (got: $tgt) — an empty backup is the MEH-1349 data-drift shape"
        fail=1
      else
        note "ok    $t non-empty ($tgt rows)"
      fi
    done < <(printf '%s\n' "$EXPECT_NONEMPTY" | tr ',' '\n')   # the trailing \n is load-bearing: `read` drops an unterminated last item
  fi

  # ── assertion 5 (BACKUPS.md §3ב): nobody lost a right on the way ───────────
  local src_grants tgt_grants lost
  src_grants="$(grants_of "$SOURCE_URL")"; tgt_grants="$(grants_of "$TARGET_URL")"
  lost="$(LC_ALL=C comm -23 <(printf '%s\n' "$src_grants") <(printf '%s\n' "$tgt_grants"))"
  if [ -n "$lost" ]; then
    echo "  FAIL  $(printf '%s\n' "$lost" | grep -c .) permissions lost in the restored copy (BACKUPS.md §3ב), for example:"
    printf '%s\n' "$lost" | sed -n '1,5s/^/          /p'
    fail=1
  else
    note "ok    permissions: all $(printf '%s\n' "$src_grants" | grep -c . || true) of the source are in the copy"
  fi

  echo
  if [ "$fail" -ne 0 ]; then
    echo "backup-restore-verify: FAIL — the restored copy is NOT a whole copy of the source."
    exit 1
  fi
  echo "backup-restore-verify: OK — $n_tables model tables present, every row count matches, no permission lost."
  exit 0
}

# ── self-test ────────────────────────────────────────────────────────────────
# Repo precedent: scripts/checks/dnm-matcher-guard.sh --self-test. A drill that
# has never been seen going red is a green light of unknown wiring (MEH-1619).
# Every case below either anchors on a REAL repo file or breaks the restored
# copy in one specific way and requires the script to say so.
self_test() {
  need_tools

  # Safety: the only server this will ever create/drop databases on is local.
  case "$ADMIN_URL" in
    *@localhost[:/]*|*@127.0.0.1[:/]*) ;;
    *) die "--self-test refuses a non-localhost admin URL ($ADMIN_URL)" ;;
  esac

  local pass=0 total=0 rc out
  # GLOBALS, not locals: the EXIT trap below runs drop_dbs AFTER this function
  # has returned, and under `set -u` an unbound $src_db there kills the trap
  # with exit 1 — a `|| true` does not cover -u — leaving the databases behind
  # and turning an 11/11 into a red exit. Measured 03/09 with BASH_XTRACEFD.
  SELFTEST_SRC_DB="${DB_PREFIX}selftest_src"; SELFTEST_TGT_DB="${DB_PREFIX}selftest_tgt"
  # Case (k) reads the source through a SELECT-only login role; it is
  # cluster-wide, so it carries the prefix too and is dropped with the databases.
  SELFTEST_RO_ROLE="${DB_PREFIX}selftest_ro"; SELFTEST_RO_PW="${DB_PREFIX}selftest_ro_pw"
  local src_db="$SELFTEST_SRC_DB" tgt_db="$SELFTEST_TGT_DB"
  local base="${ADMIN_URL%/*}"            # strip the trailing /dbname
  local src_url="$base/$src_db" tgt_url="$base/$tgt_db"

  check() { # $1=label $2=expected-exit $3=actual-exit [$4=required substring of output]
    total=$((total+1))
    if [ "$3" -eq "$2" ] && { [ -z "${4:-}" ] || printf '%s' "$out" | grep -qF "$4"; }; then
      echo "  ok   $1 (exit $3)"; pass=$((pass+1))
    else
      echo "  FAIL $1 (exit $3, wanted $2${4:+, output must contain: $4})"
      printf '%s\n' "$out" | sed 's/^/       | /' | tail -25
    fi
  }
  admin() { psql "$ADMIN_URL" -X -v ON_ERROR_STOP=1 -q -c "$1"; }
  drop_dbs() {   # reads the globals on purpose — see the note above
    admin "DROP DATABASE IF EXISTS \"$SELFTEST_SRC_DB\";" >/dev/null
    admin "DROP DATABASE IF EXISTS \"$SELFTEST_TGT_DB\";" >/dev/null
    admin "DROP ROLE IF EXISTS \"$SELFTEST_RO_ROLE\";" >/dev/null   # after the databases: its grants live there
  }
  fresh_dbs() { drop_dbs; admin "CREATE DATABASE \"$src_db\";" >/dev/null; admin "CREATE DATABASE \"$tgt_db\";" >/dev/null; }
  sql_on() { psql "$1" -X -v ON_ERROR_STOP=1 -q -c "$2"; }
  # Put one table of the target back to exactly the source's content.
  refresh_table() { pg_dump "$src_url" -Fc -t "$1" | pg_restore --no-owner --clean --if-exists -d "$tgt_url"; }

  echo "backup-restore-verify --self-test"
  note "admin: $ADMIN_URL   throwaway databases: $src_db, $tgt_db"
  trap 'drop_dbs 2>/dev/null || true' EXIT

  # (a) REAL-REPO ANCHOR — the derivation must recognise this repo's model modules,
  #     not just a fixture (MEH-1909). It must also agree with the live
  #     table count of Base.metadata; if those two ever disagree, one of them is stale and
  #     a drill built on the stale one would pass a lossy restore.
  local derived n_derived live
  derived="$(derive_tables "$MODELS_FILE")"
  n_derived="$(printf '%s\n' "$derived" | grep -c .)"
  live="$(live_expected_tables)"
  out="derived=$n_derived Base.metadata=$live"
  if [ "$n_derived" -ge 30 ] && printf '%s\n' "$derived" | grep -qx producers && printf '%s\n' "$derived" | grep -qx users \
     && printf '%s\n' "$derived" | grep -qx producer_recipe_products; then rc=0; else rc=1; fi
  check "real models dir: >=30 tables derived, incl. producers/users and the Table() form ($out)" 0 "$rc"
  [ "$n_derived" = "$live" ] && rc=0 || rc=1
  check "real anchor: derived table count ($n_derived) == Base.metadata count ($live)" 0 "$rc"

  # Build a synthetic SOURCE carrying every derived table, seeded so that row
  # counts are distinguishable (table i gets 1..5 rows), plus alembic_version.
  fresh_dbs
  local i=0 t sql=""
  while IFS= read -r t; do
    sql+="CREATE TABLE \"$t\" (id serial PRIMARY KEY, note text);"
    sql+="INSERT INTO \"$t\" (note) SELECT 'row' FROM generate_series(1, $((i % 5 + 1)));"
    i=$((i+1))
  done <<< "$derived"
  sql+="CREATE TABLE alembic_version (version_num varchar(32) PRIMARY KEY);"
  sql+="INSERT INTO alembic_version VALUES ('selftest');"
  sql_on "$src_url" "$sql"

  # (b) GREEN — a faithful dump → restore → compare must pass, with both
  #     BACKUPS.md checks on (table count = the count the copy actually has;
  #     the three named tables non-empty).
  set +e
  out="$(bash "$0" --source "$src_url" --target "$tgt_url" \
          --expect-table-count "$n_derived" --expect-nonempty producers,users,producer_reviews 2>&1)"; rc=$?
  set -e
  check "faithful restore is GREEN" 0 "$rc" "every row count matches"

  # (c) RED — refuse to restore into a target that is not empty (the target now
  #     holds the restored copy from (b)).
  set +e
  out="$(bash "$0" --source "$src_url" --target "$tgt_url" 2>&1)"; rc=$?
  set -e
  check "restore into a NON-EMPTY target is refused" 2 "$rc" "target is not empty"

  # (d) RED — a table dropped from the restored copy. The caller's own
  #     construction: this is the case the drill exists for.
  sql_on "$tgt_url" 'DROP TABLE "favorites";'
  set +e
  out="$(bash "$0" --compare-only --source "$src_url" --target "$tgt_url" 2>&1)"; rc=$?
  set -e
  check "a table DROPPED from the copy is RED and named" 1 "$rc" "favorites"
  printf '%s' "$out" | grep -q "MISSING in restored copy" && rc=0 || rc=1
  check "...and the failure says MISSING, not 'row count differs'" 0 "$rc"
  refresh_table favorites

  # (e) RED — rows lost from a table that still exists. Table count is still
  #     right, BACKUPS.md's checks would still pass; only row equality sees it.
  sql_on "$tgt_url" 'DELETE FROM "producer_page_views" WHERE ctid = (SELECT ctid FROM "producer_page_views" LIMIT 1);'
  set +e
  out="$(bash "$0" --compare-only --source "$src_url" --target "$tgt_url" 2>&1)"; rc=$?
  set -e
  check "rows LOST from an existing table is RED (row count differs)" 1 "$rc" "producer_page_views"
  refresh_table producer_page_views

  set +e
  out="$(bash "$0" --compare-only --source "$src_url" --target "$tgt_url" 2>&1)"; rc=$?
  set -e
  check "control: copy made faithful again is GREEN" 0 "$rc" "every row count matches"

  # (f) RED — BACKUPS.md אימות א' with a wrong expectation.
  set +e
  out="$(bash "$0" --compare-only --source "$src_url" --target "$tgt_url" --expect-table-count 999 2>&1)"; rc=$?
  set -e
  check "wrong --expect-table-count is RED" 1 "$rc" "expected 999"

  # (g) RED — BACKUPS.md אימות ב' on an emptied table. Emptied on BOTH sides so
  #     the row-equality assertion stays green and ONLY the non-empty check can
  #     be the cause of the red (a red with two causes proves as little as a
  #     green with two).
  sql_on "$tgt_url" 'DELETE FROM "users";'
  sql_on "$src_url" 'DELETE FROM "users";'
  set +e
  out="$(bash "$0" --compare-only --source "$src_url" --target "$tgt_url" --expect-nonempty users 2>&1)"; rc=$?
  set -e
  check "--expect-nonempty on an EMPTY table is RED" 1 "$rc" "users must be non-empty"

  # (h) RED — a models file that yields no tables must not compare nothing.
  local empty_models; empty_models="$(mktemp)"; echo "# no tables here" > "$empty_models"
  set +e
  out="$(bash "$0" --compare-only --source "$src_url" --target "$tgt_url" --models "$empty_models" 2>&1)"; rc=$?
  set -e
  rm -f "$empty_models"
  check "a models file deriving ZERO tables is a preflight error, not a pass" 2 "$rc" "derived ZERO tables"

  # (i) the identifier guard, exercised on row_count() ITSELF — not through
  #     the CLI. (g) drives the CLI with a valid name and (j) below covers the
  #     CLI's preflight rejection; this is the reader every path funnels into,
  #     so it has to refuse on its own without either caller. The control
  #     first: a valid name for a table that does not exist must still read
  #     MISSING (exit 0), so the rejection below cannot be "everything errors".
  set +e
  out="$(row_count "$tgt_url" "no_such_table_here" 2>&1)"; rc=$?
  set -e
  check "row_count on a VALID name of an absent table reads MISSING (control)" 0 "$rc" "MISSING"
  set +e
  out="$(row_count "$tgt_url" 'favorites" OR 1=1 --' 2>&1)"; rc=$?
  set -e
  check "row_count on a NON-identifier is rc=1 and names the refusal" 1 "$rc" "refusing non-identifier"
  printf '%s' "$out" | grep -qF "MISSING" && rc=1 || rc=0
  check "...and its output does NOT read MISSING (a rejection is not an absence)" 0 "$rc"

  # (j) the CLI side of the same guard: a bad name in --expect-nonempty is a
  #     PREFLIGHT error (exit 2, named) — not a bare rc=1 from set -e killing
  #     the assertion loop with no FAIL line. Before the preflight check this
  #     exact invocation exited 1, the code the contract reserves for assertions.
  set +e
  out="$(bash "$0" --compare-only --source "$src_url" --target "$tgt_url" --expect-nonempty 'users" OR 1=1 --' 2>&1)"; rc=$?
  set -e
  check "--expect-nonempty with a NON-identifier is a PREFLIGHT error (exit 2, named)" 2 "$rc" "invalid table name in --expect-nonempty"

  # (k) MEH-2912 — a source that is being WRITTEN TO while the drill runs. The
  #     first real staging-drill run went red on producer_page_views (180347 →
  #     180344) because live traffic landed between the dump and a source count
  #     taken later. A `pg_dump` shim writes rows into the source just BEFORE
  #     and just AFTER the real pg_dump, so both writes land after the drill's
  #     snapshot was taken and before the point where the old drill counted:
  #       - counted live after the restore (the old drill): RED, the source has
  #         7 more rows than the restored copy;
  #       - counted first, dumped later without a shared snapshot: RED, the
  #         pre-dump write is in the copy and not in the count;
  #       - pg_dump ignoring --snapshot: RED for the same reason;
  #       - counted and dumped in ONE snapshot: GREEN, neither write is in
  #         either number.
  #     The source is read through a SELECT-only, non-superuser role, the shape
  #     of ci_backup_ro on staging, so pg_export_snapshot() + pg_dump
  #     --snapshot are shown to need nothing more than that.
  local ro_url hostpart ppv_before ppv_after ppv_copy shim_dir real_pg_dump
  hostpart="${base##*@}"                  # host:port, whatever userinfo the admin URL carries
  ro_url="${base%%://*}://$SELFTEST_RO_ROLE:$SELFTEST_RO_PW@$hostpart/$src_db"
  admin "DROP DATABASE \"$tgt_db\";" >/dev/null
  admin "CREATE DATABASE \"$tgt_db\";" >/dev/null
  admin "CREATE ROLE \"$SELFTEST_RO_ROLE\" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '$SELFTEST_RO_PW';" >/dev/null
  sql_on "$src_url" "GRANT CONNECT ON DATABASE \"$src_db\" TO \"$SELFTEST_RO_ROLE\";
                     GRANT USAGE ON SCHEMA public TO \"$SELFTEST_RO_ROLE\";
                     GRANT SELECT ON ALL TABLES IN SCHEMA public TO \"$SELFTEST_RO_ROLE\";
                     GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO \"$SELFTEST_RO_ROLE\";"
  # Control first: the role really is SELECT-only and not a superuser, or the
  # green below would say nothing about ci_backup_ro.
  set +e
  out="$(psql "$ro_url" -X -v ON_ERROR_STOP=1 -tAc 'SELECT rolsuper FROM pg_roles WHERE rolname = current_user;' 2>&1)"; rc=$?
  set -e
  [ "$rc" -eq 0 ] && [ "$out" = "f" ] && rc=0 || rc=1
  check "control: the (k) source role is NOT a superuser" 0 "$rc"
  set +e
  out="$(psql "$ro_url" -X -v ON_ERROR_STOP=1 -qc 'INSERT INTO "producer_page_views" (note) VALUES ($$ro$$);' 2>&1)"; rc=$?
  set -e
  check "control: the (k) source role cannot INSERT (SELECT-only)" 1 "$rc" "permission denied"

  real_pg_dump="$(command -v pg_dump)"
  shim_dir="$(mktemp -d)"
  cat > "$shim_dir/pg_dump" <<'SHIM'
#!/usr/bin/env bash
# backup-restore-verify --self-test (k) shim: write to the source around the real pg_dump.
set -euo pipefail
psql "$MEH2912_WRITE_URL" -X -q -v ON_ERROR_STOP=1 -c "INSERT INTO \"producer_page_views\" (note) SELECT 'before-dump' FROM generate_series(1, 3);"
"$MEH2912_REAL_PG_DUMP" "$@"
psql "$MEH2912_WRITE_URL" -X -q -v ON_ERROR_STOP=1 -c "INSERT INTO \"producer_page_views\" (note) SELECT 'after-dump' FROM generate_series(1, 4);"
SHIM
  chmod +x "$shim_dir/pg_dump"
  ppv_before="$(q "$src_url" 'SELECT COUNT(*) FROM "producer_page_views";')"
  set +e
  out="$(PATH="$shim_dir:$PATH" MEH2912_WRITE_URL="$src_url" MEH2912_REAL_PG_DUMP="$real_pg_dump" \
          bash "$0" --source "$ro_url" --target "$tgt_url" 2>&1)"; rc=$?
  set -e
  rm -rf "$shim_dir"
  check "rows WRITTEN to the source between the dump and the count are GREEN" 0 "$rc" "every row count matches"
  # ...and the green is not a no-op shim: the 3 + 4 rows really landed in the
  # source, and the copy holds the snapshot (neither write), not the live table.
  ppv_after="$(q "$src_url" 'SELECT COUNT(*) FROM "producer_page_views";')"
  ppv_copy="$(q "$tgt_url" 'SELECT COUNT(*) FROM "producer_page_views";')"
  out="source before=$ppv_before after=$ppv_after restored=$ppv_copy"
  [ "$ppv_after" -eq $((ppv_before + 7)) ] && rc=0 || rc=1
  check "control: the shim really wrote 7 rows into the source ($out)" 0 "$rc"
  [ "$ppv_copy" -eq "$ppv_before" ] && rc=0 || rc=1
  check "control: the restored copy holds the snapshot, neither write ($out)" 0 "$rc"

  # (l) The case above granted a role rights, so the source now has some. The
  #     copy has them too; taking one away must be RED and named, while every
  #     row count still matches. Then the whole `--no-acl` restore, as it was.
  set +e
  out="$(bash "$0" --compare-only --source "$ro_url" --target "$tgt_url" --models "$MODELS_FILE" 2>&1)"
  set -e
  printf '%s' "$out" | grep -qE 'ok +permissions: all [1-9]' && rc=0 || rc=1
  check "a restored copy keeps the grants (read as a SELECT-only role)" 0 "$rc" "permissions: all"
  sql_on "$tgt_url" "REVOKE SELECT ON \"categories\" FROM \"$SELFTEST_RO_ROLE\";"
  refresh_table producer_page_views
  set +e
  out="$(bash "$0" --compare-only --source "$src_url" --target "$tgt_url" 2>&1)"; rc=$?
  set -e
  check "a LOST permission is RED and named" 1 "$rc" "$SELFTEST_RO_ROLE: SELECT on categories"
  printf '%s' "$out" | grep -qE 'FAIL.*(row count|MISSING|base-table)' && rc=1 || rc=0
  check "...and it is the only thing that is red" 0 "$rc"

  echo "  $pass/$total self-test cases behaved correctly"
  [ "$pass" -eq "$total" ]
}

if [ "$SELF_TEST" -eq 1 ]; then
  self_test || exit 1
  exit 0
fi
run_drill
