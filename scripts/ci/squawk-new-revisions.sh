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
# own `deletes-rows` and `updates-rows`: DELETE, TRUNCATE, UPDATE, MERGE or
# ON CONFLICT DO UPDATE in the rendered SQL, sql_removes_rows.py), and a revision
# whose SQL cannot be read at all (`not-renderable`), must also say how the data
# comes back (MEH-4467):
#     # squawk-ok: ban-drop-column — nothing reads it since #7000; way back: the daily backup
#
# Sapir decides what deletes or changes existing data (24/12/2026); additions do
# not wait for her. A waiver of a rule in SAPIR_RULES counts only when the file
# also links her message, one line for the whole revision:
#     # sapir-ok: https://claude.ai/code/project/...cmsg_...
# The line is a record and not a lock: the script reads that a link is there, not
# what it says. The reviewer opens it.
#
# What it cannot see: code a revision runs only online. A file that branches on
# as_sql or is_offline_mode is therefore stopped (`online-branch`) until it says
# what the online side does, and the reviewer reads that. A rename passes too: it
# loses no data, but breaks code that still uses the old name.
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
  ban-drop-schema
  ban-drop-type
  ban-drop-sequence
  ban-drop-extension
  changing-column-type
  require-lock-timeout
  syntax-error
)
# What Sapir decides: a waiver of these needs her linked word.
SAPIR_RULES=" ban-drop-column ban-drop-table ban-drop-schema ban-drop-type ban-drop-sequence ban-drop-extension changing-column-type adding-not-nullable-field deletes-rows updates-rows not-renderable "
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
  # squawk's own ignore comment would silence a rule with no waiver to read.
  if [ "$set" = fail ] && grep -qi 'squawk-ignore' "$sql"; then
    echo "$sql:$(grep -ni 'squawk-ignore' "$sql" | head -1 | cut -d: -f1) squawk-ignore Use a '# squawk-ok:' line in the revision file instead."
  fi
  # Our own rules, on the rendered SQL: rows removed or rewritten.
  if [ "$set" = fail ]; then
    local rows line rule
    rows="$("$BACKEND/.venv/bin/python" "$ROOT/scripts/ci/sql_removes_rows.py" "$sql")" \
      || { echo "LINT-ERROR sql_removes_rows.py failed on $sql"; return 0; }
    while read -r line rule; do
      [ -n "$line" ] && [[ " $ok_rules " != *" $rule "* ]] || continue
      echo "$sql:$line $rule This revision removes or rewrites rows. Say why, and how they come back."
    done <<<"$rows"
  fi
  jq -r --argjson rules "$rules_json" --arg ok "$ok_rules" '
      ($ok | split(" ") | map(select(length > 0))) as $skip
      | .[] | select(.rule_name as $r | ($rules | index($r)) and (($skip | index($r)) | not))
      | "\(.file):\(.line) \(.rule_name) \(.message)"' <<<"$json"
}

# A waiver of a rule that guards data also names the way back: words, not «none».
waiver_ok() {  # rule reason
  case "$1" in ban-drop-table|ban-drop-column|deletes-rows|updates-rows|not-renderable) ;; *) return 0 ;; esac
  local back
  back="$(sed -nE 's/.*[Ww]ay back:[[:space:]]*(.*[^[:space:].])[[:space:].]*$/\1/p' <<<"$2")"
  [ -n "$back" ] || return 1
  ! grep -qiE '^(none|no|nope|n/?a|not? (needed|possible|applicable)|nothing|unknown|tbd|todo|\?+|-+|אין|לא)$' <<<"$back"
}

# A rule of SAPIR_RULES is waived only in a file that links her message.
sapir_ok() {  # rule file
  [[ "$SAPIR_RULES" == *" $1 "* ]] || return 0
  grep -qE '^[[:space:]]*# *sapir-ok: *https://claude\.ai/[^[:space:]]*cmsg_[0-9A-Za-z]{20,}' "$2"
}

# Why a waiver is refused, or nothing when it counts.
refusal() {  # rule reason file
  if [ -z "$2" ]; then
    echo "has no reason"
  elif ! waiver_ok "$1" "$2"; then
    echo "can lose data; add 'way back: <the backup or the steps>' to the reason"
  elif ! sapir_ok "$1" "$3"; then
    echo "deletes or changes existing data, which Sapir decides; after her yes add a line at the start of the file's comments: '# sapir-ok: <claude.ai link to her message, with its cmsg_ id>'"
  fi
}

# A revision that runs other code online than the SQL read here.
online_branch() {  # file ok_rules
  [[ " $2 " != *" online-branch "* ]] && grep -qE '\bas_sql\b|is_offline_mode' "$1"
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
  shape() {  # count sql [rule]
    local got
    printf "SET lock_timeout = '5s';\n%s\n" "$2" >"$tmp/shape.sql"
    got="$("$BACKEND/.venv/bin/python" "$ROOT/scripts/ci/sql_removes_rows.py" "$tmp/shape.sql" | cut -d' ' -f2)"
    if [ "$1" = 0 ]; then [ -z "$got" ]; else [ "$got" = "${3:-deletes-rows}" ]; fi || { echo "self-test: expected $1 ${3:-deletes-rows}, got «$got» in: $2"; fail=1; }
  }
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
  # Rewritten rows, and what only looks like one.
  shape 1 "UPDATE users SET name = 'a';" updates-rows
  shape 1 $'UPDATE ONLY public."users" AS u\n  SET name = o.name FROM old o;' updates-rows
  shape 1 'INSERT INTO t (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET n = 2;' updates-rows
  shape 1 'MERGE INTO users u USING old o ON u.id = o.id WHEN MATCHED THEN UPDATE SET n = 1;' updates-rows
  shape 1 $'DO $$ BEGIN UPDATE users SET n = 1; END $$;' updates-rows
  shape 1 $'DO $$ BEGIN EXECUTE format(\'UPDATE %I SET n = 1\', \'users\'); END $$;' updates-rows
  shape 1 $'DO $$ BEGIN EXECUTE $q$DELETE FROM users$q$; END $$;'
  shape 1 $'DO $$ BEGIN ALTER TABLE users DROP COLUMN a; END $$;' ban-drop-column
  shape 1 $'DO $$ BEGIN DROP TABLE users; END $$;' ban-drop-table
  shape 1 'CREATE TABLE gone AS WITH d AS (DELETE FROM users RETURNING *) SELECT * FROM d;'
  shape 0 $'DO $$ BEGIN ALTER TABLE users DROP CONSTRAINT ck_a; END $$;'
  shape 0 'CREATE TABLE b (a uuid REFERENCES a (id) ON DELETE CASCADE ON UPDATE SET NULL);'
  shape 0 "UPDATE alembic_version SET version_num = 'b' WHERE version_num = 'a';"
  shape 0 'ALTER TABLE b ADD FOREIGN KEY (a) REFERENCES a (id) ON UPDATE SET NULL;'
  shape 0 'SELECT id FROM users FOR UPDATE;'
  shape 0 'INSERT INTO t (id) VALUES (1) ON CONFLICT DO NOTHING;'
  printf "SET lock_timeout = '5s';\nUPDATE users SET n = 1;\n" >"$tmp/upd.sql"
  grep -q "upd.sql:2 updates-rows" <<<"$(lint "$tmp/upd.sql" "deletes-rows")" || { echo "self-test: UPDATE not flagged"; fail=1; }
  [ -z "$(lint "$tmp/upd.sql" "updates-rows")" ] || { echo "self-test: squawk-ok did not silence updates-rows"; fail=1; }
  printf "SET lock_timeout = '5s';\n-- squawk-ignore require-concurrent-index-creation\nCREATE INDEX ix_a ON producers (name);\n" >"$tmp/ignore.sql"
  grep -q "ignore.sql:2 squawk-ignore" <<<"$(lint "$tmp/ignore.sql" "")" || { echo "self-test: a squawk-ignore comment passed"; fail=1; }
  # Her word: missing, not a message link, there, and not needed.
  link="https://claude.ai/code/project/chan_1?thread=cmsg_012An1cYf6zVpChkmTfa5HWa"
  printf '# squawk-ok: ban-drop-table — x; way back: y\n' >"$tmp/w0.py"
  printf '# sapir-ok: she agreed\n' >"$tmp/w1.py"
  printf '# sapir-ok: %s\n' "$link" >"$tmp/w2.py"
  for rule in ban-drop-column ban-drop-table ban-drop-schema ban-drop-type ban-drop-sequence ban-drop-extension changing-column-type adding-not-nullable-field deletes-rows updates-rows not-renderable; do
    sapir_ok "$rule" "$tmp/w0.py" && { echo "self-test: $rule waived without Sapir's word"; fail=1; }
    sapir_ok "$rule" "$tmp/w1.py" && { echo "self-test: $rule waived with no link"; fail=1; }
    sapir_ok "$rule" "$tmp/w2.py" || { echo "self-test: $rule refused with her link"; fail=1; }
  done
  [[ "$(refusal ban-drop-table "x; way back: the backup" "$tmp/w0.py")" == *Sapir* ]] || { echo "self-test: a waived drop without her word was not refused"; fail=1; }
  [ -z "$(refusal ban-drop-table "x; way back: the backup" "$tmp/w2.py")" ] || { echo "self-test: a waived drop with her word was refused"; fail=1; }
  [[ "$(refusal require-lock-timeout "" "$tmp/w2.py")" == *reason* ]] || { echo "self-test: a waiver with no reason passed"; fail=1; }
  printf '    if op.get_context().as_sql:\n        return\n' >"$tmp/online.py"
  online_branch "$tmp/online.py" "" || { echo "self-test: an online branch was not flagged"; fail=1; }
  online_branch "$tmp/online.py" "online-branch" && { echo "self-test: a waived online branch was flagged"; fail=1; }
  online_branch "$tmp/w2.py" "" && { echo "self-test: a plain revision read as an online branch"; fail=1; }
  printf "SET lock_timeout = '5s';\nDROP TYPE mood CASCADE;\n" >"$tmp/type.sql"
  grep -q "ban-drop-type" <<<"$(lint "$tmp/type.sql" "")" || { echo "self-test: DROP TYPE not flagged"; fail=1; }
  sapir_ok require-lock-timeout "$tmp/w0.py" || { echo "self-test: a lock waiver asked for Sapir"; fail=1; }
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
  [ "$fail" = 0 ] && echo "self-test: OK (2 failing cases, 1 warning, 1 clean, 1 silenced, 1 unparsable, 32 changed-rows cases, 11 waivers, 37 of her word, 3 online branches, 1 real revision rendered)"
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
    refused="$(refusal "$rule" "$why" "$ROOT/$f")"
    if [ -n "$refused" ]; then
      echo "::error file=$f::squawk-ok: $rule $refused"; found=1; continue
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
  if online_branch "$ROOT/$f" "$ok_rules"; then
    echo "::error file=$f::$rev runs other code online than the SQL read here; add '# squawk-ok: online-branch — <what the online side does>' (deleting or changing data there waits for Sapir)"; found=1
  fi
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
  echo "Fix each finding (docs/MIGRATIONS.md «נעילות»: the CONCURRENTLY recipe, NOT VALID then VALIDATE, Expand-Contract), or add '# squawk-ok: <rule> — <why>' to the revision. What deletes or changes existing data also needs Sapir's yes and '# sapir-ok: <link to her message>' (.claude/rules/db.md)."
fi
exit "$found"
