#!/usr/bin/env bash
#
# Module:   identity-check-guard.sh
# Purpose:  Every place in backend/app that builds a new business (`Producer(`)
#           is covered by the one duplicate-business check
#           (services/business_identity.py). Farmerim, 26/11: a second business
#           was opened because each create path had its own partial check, or
#           none. Sapir asked that it never happen again (MEH-4077).
# Touches:  nothing — reads backend/app and prints file:line.
# Does NOT: prove the check is called on every branch of a function (the
#           pytest files do: test_meh3884_business_identity.py,
#           test_meh4077_identity_create_edit.py, the MEH-3921 admin tests), or
#           catch a business built through a helper that is not `Producer(`
#           (bulk insert, raw SQL).
# History:  MEH-4077 (creation).
#
# THE RULE
#   A file under backend/app that constructs `Producer(` must be listed in
#   REGISTRY below, paired with the file that runs the check for it. The
#   check file must contain `queue_identity_alerts` or `identity_matches`.
#   A listed file that no longer builds a Producer fails too (stale row).
#   Comment and docstring prose that mentions `Producer(...)` in backticks is
#   not a construction (the match needs `= Producer(` or `Producer(` at the
#   start of a statement).
#
# ESCAPE HATCH
#   `guard-ok: <reason>` on the line or ±1 (a test fixture, a seed that never
#   runs in production). Prefer a REGISTRY row.
#
# USAGE
#   bash scripts/checks/identity-check-guard.sh               # exit 1 on a violation
#   bash scripts/checks/identity-check-guard.sh --self-test
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

# builder file → the file that runs the identity check for it
REGISTRY="
backend/app/routers/auth_register_producer.py backend/app/routers/auth_register_producer.py
backend/app/services/producer_queries.py backend/app/routers/producers.py
backend/app/services/admin_producer_writes.py backend/app/services/admin_create_duplicates.py
"
CHECK_RE='queue_identity_alerts|identity_matches'
BUILD_RE='(=[[:space:]]*|^[[:space:]]*)Producer\('

# scan DIR → prints "file:line" of every construction (guard-ok skipped)
scan() {
  grep -rnE "$BUILD_RE" "$1" --include='*.py' --exclude-dir=__pycache__ 2>/dev/null \
  | grep -vE '^[^:]+:[0-9]+:[[:space:]]*#' \
  | while IFS=: read -r file line _; do
      from=$(( line > 1 ? line - 1 : 1 ))
      sed -n "${from},$(( line + 1 ))p" "$file" | grep -q 'guard-ok:' && continue
      echo "$file:$line"
    done
}

# check REGISTRY_TEXT HITS → prints one VIOLATION line per problem
check() {
  local registry="$1" hits="$2" file builder checker
  while read -r file; do
    [ -z "$file" ] && continue
    if ! grep -qE "^${file} " <<< "$registry"; then
      echo "VIOLATION $file: builds a business but is not in REGISTRY — run the identity check (services/business_identity.py) and add a row"
    fi
  done <<< "$(cut -d: -f1 <<< "$hits" | sort -u)"
  while read -r builder checker; do
    [ -z "$builder" ] && continue
    if ! grep -q "^${builder}:" <<< "$hits"; then
      echo "VIOLATION $builder: REGISTRY row, but the file builds no Producer( any more — remove the row"
    fi
    if ! grep -qE "$CHECK_RE" "$checker" 2>/dev/null; then
      echo "VIOLATION $checker: named as the identity check for $builder, but calls neither queue_identity_alerts nor identity_matches"
    fi
  done <<< "$registry"
}

self_test() {
  local tmp fails=0 got
  tmp="$(mktemp -d)" || return 1
  mkdir -p "$tmp/app"
  printf '%s\n' 'p = Producer(' '    Producer(name="x")' '# a = Producer(' \
    '    builds `Producer(...)` with no' 'q = Producer(  # guard-ok: seed' \
    'r = ProducerLocation(' > "$tmp/app/a.py"
  printf '%s\n' 'queue_identity_alerts(db)' > "$tmp/app/ok.py"
  printf '%s\n' 'pass' > "$tmp/app/none.py"
  got=$(scan "$tmp/app" | sed 's|.*/||' | tr '\n' ' ')
  [ "$got" = "a.py:1 a.py:2 " ] || { echo "self-test FAIL scan: got [$got]"; fails=1; }
  local hits; hits=$(scan "$tmp/app")
  got=$(check "$tmp/app/a.py $tmp/app/ok.py" "$hits" | wc -l)
  [ "$got" -eq 0 ] || { echo "self-test FAIL listed+checked: $got violations, expected 0"; fails=1; }
  got=$(check "" "$hits" | grep -c "not in REGISTRY")
  [ "$got" -eq 1 ] || { echo "self-test FAIL unlisted: $got, expected 1"; fails=1; }
  got=$(check "$tmp/app/a.py $tmp/app/none.py" "$hits" | grep -c "calls neither")
  [ "$got" -eq 1 ] || { echo "self-test FAIL no-check: $got, expected 1"; fails=1; }
  got=$(check "$tmp/app/none.py $tmp/app/ok.py
$tmp/app/a.py $tmp/app/ok.py" "$hits" | grep -c "builds no Producer")
  [ "$got" -eq 1 ] || { echo "self-test FAIL stale: $got, expected 1"; fails=1; }
  # Anchored on the real tree: the signup router builds a business.
  got=$(scan backend/app | grep -c '^backend/app/routers/auth_register_producer.py:')
  [ "$got" -ge 1 ] || { echo "self-test FAIL anchor: no construction found in auth_register_producer.py"; fails=1; }
  rm -rf "$tmp"
  [ "$fails" -eq 0 ] && echo "identity-check-guard self-test PASS"
  return "$fails"
}

if [ "${1:-}" = "--self-test" ]; then self_test; exit $?; fi
self_test >/dev/null || { echo "$0:1: self-test failed — every result of this guard is void"; self_test; exit 1; }

out=$(check "$REGISTRY" "$(scan backend/app)")
if [ -n "$out" ]; then
  echo "$out" | sed 's/^/  /'
  exit 1
fi
echo "identity-check-guard: PASS"
