#!/usr/bin/env bash
# MEH-4275 — lint the SQL of every Alembic revision a PR ADDS with squawk
# (squawkhq.com), so a lock that would freeze production is caught before merge.
# History is not re-linted: old revisions already ran.
#
# Each new revision is rendered offline (`alembic upgrade <down>:<rev> --sql`,
# no database) and squawk runs on that SQL. FAIL_RULES fail the run; WARN_RULES
# only annotate; squawk's style rules (bigint, identity, text over varchar) are
# ignored. Measured 8/12 over the 17 revisions added since 4/12: FAIL_RULES
# would have stopped 3 (a plain CREATE INDEX), WARN_RULES annotated 11. The WARN rules are cheap on tables of
# hundreds of rows (a CHECK/FK scan), and prefer-timestamp-tz waits for step C
# of MEH-4443: the code still compares naive datetimes, so a new timestamptz
# column today would break those comparisons. Promote a rule by moving it.
#
# require-lock-timeout cannot fire on a normal revision: env.py emits
# `SET lock_timeout` at the top of every rendered script. It fires when a
# revision sets the limit back to 0.
#
# A revision that knows a rule does not apply to it says so in its own file,
# with the reason (a waiver without one is refused; every waiver is printed):
#     # squawk-ok: <rule> — <why>
# e.g. `changing-column-type` for timestamp → timestamptz, which PostgreSQL
# 12+ does without a rewrite when the session TimeZone is UTC (MEH-4443 step C).
# A waiver covers the whole revision, so keep one change per revision.
#
# A revision that destroys data (`ban-drop-table`, `ban-drop-column`, and our
# own `deletes-rows`: DELETE FROM, TRUNCATE or MERGE ... THEN DELETE in the
# rendered SQL, sql_removes_rows.py), and a revision whose SQL cannot be read at
# all (`not-renderable`), must also say how the data comes back (MEH-4467):
#     # squawk-ok: ban-drop-column — nothing reads it since #7000; way back: the daily backup
# It cannot see an UPDATE that overwrites values, or rows deleted through the
# connection of a revision waived as not-renderable: the reviewer reads those.
#
# Nothing here reads as clean without having checked: a missing tool, a bad
# base ref, a revision that cannot be rendered, SQL squawk cannot parse or a
# squawk crash all fail the run. The only tolerated skip is a merge revision
# (several parents), and only when its upgrade() is empty. A revision that truly cannot be rendered
# offline (it reads data through the connection) needs
#     # squawk-ok: not-renderable — <why>; way back: <the backup or the steps>
#
# Usage: scripts/ci/squawk-new-revisions.sh [--base <ref>] [--self-test]
# Needs: backend/.venv with alembic, jq, and squawk ($SQUAWK, default the
# lockfile-pinned copy: `npm ci --ignore-scripts --prefix scripts/ci/squawk`).
set -euo pipefail

FAIL_RULES=(
  require-concurrent-index-creation
  adding-not-nullable-field
  adding-required-field
  ban-drop-column
  ban-drop-table
  changing-column-type
  require-lock-timeout
  syntax-error
)
WARN_RULES=(
  constraint-missing-not-valid
  adding-foreign-key-constraint
  prefer-timestamp-tz
)

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BACKEND="$ROOT/backend"
SQUAWK="${SQUAWK:-$ROOT/scripts/ci/squawk/node_modules/.bin/squawk}"
PG_VERSION="${PG_VERSION:-18}"
BASE="origin/staging"
SELF_TEST=0
while [ $# -gt 0 ]; do
  case "$1" in
    --base) BASE="$2"; shift 2 ;;
    --self-test) SELF_TEST=1; shift ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

for tool in jq git "$SQUAWK" "$BACKEND/.venv/bin/alembic"; do
  command -v "$tool" >/dev/null 2>&1 || { echo "::error::squawk lint: $tool not found" >&2; exit 2; }
done

summary() { if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "$*" >>"$GITHUB_STEP_SUMMARY"; fi; }

# The parent of a revision: one id, BASE (none), MERGE (several parents, does
# nothing) or MERGE-OPS (several parents and an upgrade() that does something,
# which cannot be rendered offline).
parent_of() {
  (cd "$BACKEND" && .venv/bin/python - "$1" <<'PY'
import ast
import sys
from alembic.config import Config
from alembic.script import ScriptDirectory
r = ScriptDirectory.from_config(Config("alembic.ini")).get_revision(sys.argv[1])
d = r.down_revision
if d is None:
    print("BASE")
elif isinstance(d, str):
    print(d)
else:
    up = [n for n in ast.parse(open(r.path, encoding="utf-8").read()).body
          if isinstance(n, ast.FunctionDef) and n.name == "upgrade"]
    idle = all(isinstance(n, ast.Pass) or (isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant))
               for f in up for n in f.body)
    print("MERGE" if idle else "MERGE-OPS")
PY
  )
}

# Render one revision's upgrade SQL to stdout; alembic's errors go to stderr.
render() {
  # No database is touched in offline mode; the URL only names the dialect.
  (cd "$BACKEND" && env -u DATABASE_URL_PRODUCTION -u DATABASE_URL_STAGING -u MIGRATION_DATABASE_URL \
    ENV=development DATABASE_URL=postgresql://lint@localhost/lint \
    .venv/bin/alembic upgrade "$1:$2" --sql)
}

# Lint one SQL file against one rule set ("fail" or "warn"). Prints
# `file:line rule message` for each counted finding.
lint() {
  local sql="$1" ok_rules="$2" set="${3:-fail}" rules_json
  if [ "$set" = warn ]; then
    rules_json="$(printf '%s\n' "${WARN_RULES[@]}" | jq -R . | jq -s .)"
  else
    rules_json="$(printf '%s\n' "${FAIL_RULES[@]}" | jq -R . | jq -s .)"
  fi
  local json rc=0
  json="$("$SQUAWK" --reporter json --pg-version "$PG_VERSION" "$sql")" || rc=$?
  # squawk exits 0 (no findings) or 1 (findings); anything else is a crash.
  if [ "$rc" -gt 1 ] || ! jq -e 'type == "array"' >/dev/null 2>&1 <<<"$json"; then
    echo "LINT-ERROR squawk failed on $sql (exit $rc)"
    return 0
  fi
  # Our own rule, on the rendered SQL: rows removed.
  if [ "$set" = fail ] && [[ " $ok_rules " != *" deletes-rows "* ]]; then
    local rows line
    rows="$("$BACKEND/.venv/bin/python" "$ROOT/scripts/ci/sql_removes_rows.py" "$sql")" \
      || { echo "LINT-ERROR sql_removes_rows.py failed on $sql"; return 0; }
    for line in $rows; do
      echo "$sql:$line deletes-rows This revision removes rows. Say why, and how they come back."
    done
  fi
  jq -r --argjson rules "$rules_json" --arg ok "$ok_rules" '
      ($ok | split(" ") | map(select(length > 0))) as $skip
      | .[] | select(.rule_name as $r | ($rules | index($r)) and (($skip | index($r)) | not))
      | "\(.file):\(.line) \(.rule_name) \(.message)"' <<<"$json"
}

# A waiver of a rule that guards data also names the way back: words, not «none».
waiver_ok() {  # rule reason
  case "$1" in ban-drop-table|ban-drop-column|deletes-rows|not-renderable) ;; *) return 0 ;; esac
  local back
  back="$(sed -nE 's/.*[Ww]ay back:[[:space:]]*(.*[^[:space:].])[[:space:].]*$/\1/p' <<<"$2")"
  [ -n "$back" ] || return 1
  ! grep -qiE '^(none|no|nope|n/?a|not? (needed|possible|applicable)|nothing|unknown|tbd|todo|\?+|-+|אין|לא)$' <<<"$back"
}

# The id a revision file declares, whatever its type hint says.
revision_id() { sed -nE 's/^revision([[:space:]]*:[^=]*)?[[:space:]]*=[[:space:]]*["'"'"']([0-9a-zA-Z_]+)["'"'"'].*/\2/p' "$1" | head -1; }

if [ "$SELF_TEST" = 1 ]; then
  # Control: a statement each counted rule must flag, and a clean one.
  tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
  printf "SET lock_timeout = '5s';\nCREATE INDEX ix_a ON producers (name);\n" >"$tmp/bad.sql"
  printf "SET lock_timeout = '5s';\nALTER TABLE producers ADD COLUMN note text;\n" >"$tmp/good.sql"
  printf "ALTER TABLE producers ADD COLUMN at timestamp;\n" >"$tmp/nolock.sql"
  out_bad="$(lint "$tmp/bad.sql" "")"; out_good="$(lint "$tmp/good.sql" "")"
  out_nolock="$(lint "$tmp/nolock.sql" "")"; out_tz="$(lint "$tmp/nolock.sql" "" warn)"; out_ok="$(lint "$tmp/bad.sql" "require-concurrent-index-creation")"
  fail=0
  printf "SET lock_timeout = '5s';\nDELETE FROM producers WHERE id = 1;\n" >"$tmp/rows.sql"
  grep -q "rows.sql:2 deletes-rows" <<<"$(lint "$tmp/rows.sql" "")" || { echo "self-test: DELETE FROM not flagged"; fail=1; }
  [ -z "$(lint "$tmp/rows.sql" "deletes-rows")" ] || { echo "self-test: squawk-ok did not silence deletes-rows"; fail=1; }
  printf "SET lock_timeout = '5s';\n-- delete from the page\nDELETE FROM alembic_version WHERE version_num = 'a';\nALTER TABLE b ADD CONSTRAINT c FOREIGN KEY (a) REFERENCES a (id) ON DELETE CASCADE NOT VALID;\n" >"$tmp/norows.sql"
  out_norows="$(lint "$tmp/norows.sql" "")"
  [ -z "$out_norows" ] || { echo "self-test: bookkeeping or ON DELETE read as removed rows: $out_norows"; fail=1; }
  # Each shape the old line-by-line reading missed, and what is not a removal.
  shape() { printf "SET lock_timeout = '5s';\n%s\n" "$2" >"$tmp/shape.sql"; [ "$("$BACKEND/.venv/bin/python" "$ROOT/scripts/ci/sql_removes_rows.py" "$tmp/shape.sql" | wc -l)" = "$1" ] || { echo "self-test: expected $1 removal(s) in: $2"; fail=1; }; }
  shape 1 $'DELETE\n  FROM producers;'
  shape 1 'DELETE /* old */ FROM public."producers" WHERE id = 1;'
  shape 1 'DELETE FROM users USING alembic_version;'
  shape 1 'WITH gone AS (DELETE FROM ONLY users RETURNING id) INSERT INTO old SELECT id FROM gone;'
  shape 1 'TRUNCATE users, orders;'
  shape 1 'MERGE INTO users u USING old o ON u.id = o.id WHEN MATCHED THEN DELETE;'
  shape 1 $'DO $$ BEGIN EXECUTE \'DELETE FROM users\'; END $$;'
  shape 1 "INSERT INTO t VALUES ('it''s -- fine'); DELETE FROM users;"
  shape 0 "COMMENT ON TABLE users IS 'never DELETE FROM users here; TRUNCATE neither';"
  shape 0 'REVOKE UPDATE, TRUNCATE ON users FROM app;'
  shape 0 'CREATE TRIGGER t BEFORE DELETE OR TRUNCATE ON users EXECUTE FUNCTION f();'
  shape 0 $'CREATE FUNCTION f() RETURNS void AS $f$ DELETE FROM users $f$ LANGUAGE sql;'
  shape 0 'DELETE FROM public.alembic_version;'
  waiver_ok ban-drop-table "nobody reads it" && { echo "self-test: a drop waived with no way back"; fail=1; }
  waiver_ok ban-drop-table "nobody reads it; way back:" && { echo "self-test: an empty way back passed"; fail=1; }
  waiver_ok ban-drop-table "nobody reads it; way back: the daily backup" || { echo "self-test: a full waiver was refused"; fail=1; }
  waiver_ok not-renderable "it reads rows" && { echo "self-test: an unreadable revision waived with no way back"; fail=1; }
  for none in none "None." n/a "not needed" - אין; do
    waiver_ok deletes-rows "old; way back: $none" && { echo "self-test: «way back: $none» passed"; fail=1; }
  done
  printf 'revision_note = "x"\nrevision: Union[str, None] = "abc123"\n' >"$tmp/typed.py"
  [ "$(revision_id "$tmp/typed.py")" = abc123 ] || { echo "self-test: a typed revision id was not read"; fail=1; }
  waiver_ok changing-column-type "no rewrite" || { echo "self-test: a waiver of another rule was refused"; fail=1; }
  grep -q "require-concurrent-index-creation" <<<"$out_bad" || { echo "self-test: CREATE INDEX without CONCURRENTLY not flagged"; fail=1; }
  [ -z "$out_good" ] || { echo "self-test: a clean statement was flagged: $out_good"; fail=1; }
  grep -q "prefer-timestamp-tz" <<<"$out_tz" || { echo "self-test: timestamp column not warned"; fail=1; }
  grep -q "prefer-timestamp-tz" <<<"$out_nolock" && { echo "self-test: a WARN rule failed the run"; fail=1; }
  grep -q "require-lock-timeout" <<<"$out_nolock" || { echo "self-test: missing lock_timeout not flagged"; fail=1; }
  [ -z "$out_ok" ] || { echo "self-test: squawk-ok did not silence its rule: $out_ok"; fail=1; }
  printf "SET lock_timeout = '5s';\nCREATE INDEX ix_b ON producers (\n" >"$tmp/broken.sql"
  grep -q "syntax-error" <<<"$(lint "$tmp/broken.sql" "")" || { echo "self-test: unparsable SQL read as clean"; fail=1; }
  # Anchored to a real revision (MEH-1909): rendering works on this runner.
  real="2bfca0f512a7"
  if ! render "$(parent_of "$real")" "$real" >"$tmp/real.sql" || ! grep -q "SET lock_timeout = '5s'" "$tmp/real.sql"; then
    echo "self-test: could not render revision $real with the env.py lock_timeout"; fail=1
  fi
  [ "$fail" = 0 ] && echo "self-test: OK (2 failing cases, 1 warning, 1 clean, 1 silenced, 1 unparsable, 16 removed-rows cases, 11 waivers, 1 real revision rendered)"
  exit "$fail"
fi

git -C "$ROOT" rev-parse --verify --quiet "$BASE^{commit}" >/dev/null || { echo "::error::squawk lint: base $BASE is not a commit"; exit 2; }
list="$(git -C "$ROOT" diff --no-renames --name-only --diff-filter=A "$BASE"...HEAD -- 'backend/alembic/versions/*.py')" || exit 2
files=()
[ -z "$list" ] || mapfile -t files <<<"$list"
if [ "${#files[@]}" -eq 0 ]; then
  echo "No new Alembic revision in this PR."
  exit 0
fi

out="$(mktemp -d)"; trap 'rm -rf "$out"' EXIT
summary "## squawk on new revisions (MEH-4275)"
found=0
for f in "${files[@]}"; do
  rev="$(revision_id "$ROOT/$f")"
  if [ -z "$rev" ]; then echo "::error file=$f::no revision id found, so nothing was linted"; found=1; continue; fi
  waivers="$(sed -nE 's/^# *squawk-ok: *([a-z-]+)(.*)$/\1\t\2/p' "$ROOT/$f")"
  ok_rules=""
  while IFS=$'\t' read -r rule why; do
    [ -n "$rule" ] || continue
    why="$(sed -E 's/^[[:space:]—:-]+//' <<<"$why")"
    if [ -z "$why" ]; then
      echo "::error file=$f::squawk-ok: $rule has no reason"; found=1; continue
    fi
    if ! waiver_ok "$rule" "$why"; then
      echo "::error file=$f::squawk-ok: $rule can lose data; add 'way back: <the backup or the steps>' to the reason"; found=1; continue
    fi
    echo "::notice file=$f::$rev waives $rule: $why"
    summary "- \`$rev\` waives \`$rule\`: $why"
    ok_rules="$ok_rules $rule"
  done <<<"$waivers"
  parent="$(parent_of "$rev")" || { echo "::error file=$f::$rev: alembic cannot load it"; found=1; continue; }
  if [ "$parent" = MERGE ]; then
    echo "$rev: merge revision, nothing to lint"; summary "- \`$rev\`: merge revision"; continue
  fi
  if [ "$parent" = MERGE-OPS ]; then
    echo "::error file=$f::$rev merges two heads and also changes something, which cannot be linted; put the change in a revision after an empty merge"; found=1; continue
  fi
  [ "$parent" != BASE ] || parent="base"
  sql="$out/$(basename "$f" .py).sql"
  if ! render "$parent" "$rev" >"$sql" 2>"$sql.err" || [ ! -s "$sql" ]; then
    if [[ " $ok_rules " == *" not-renderable "* ]]; then
      echo "$rev: not rendered (waived)"; continue
    fi
    echo "::error file=$f::$rev cannot be rendered offline; fix it or add '# squawk-ok: not-renderable — <why>; way back: <how>'"
    tail -5 "$sql.err"; found=1; continue
  fi
  findings="$(lint "$sql" "$ok_rules")"
  warnings="$(lint "$sql" "$ok_rules" warn)"
  if [ -n "$warnings" ]; then
    while IFS= read -r line; do
      echo "::warning file=$f::$rev ${line#*:}"
      summary "- \`$rev\` (warning) ${line#*:}"
    done <<<"$warnings"
  fi
  if [ -n "$findings" ]; then
    found=1
    while IFS= read -r line; do
      echo "::error file=$f::$rev ${line#*:}"
      summary "- \`$rev\` ${line#*:}"
    done <<<"$findings"
  else
    echo "$rev: clean${ok_rules:+ (squawk-ok: $ok_rules)}"
    summary "- \`$rev\`: clean${ok_rules:+ (squawk-ok: $ok_rules)}"
  fi
done
if [ "$found" = 1 ]; then
  echo "Fix each finding (docs/MIGRATIONS.md «נעילות»: the CONCURRENTLY recipe, NOT VALID then VALIDATE, Expand-Contract), or add '# squawk-ok: <rule> — <why>' to the revision."
fi
exit "$found"
