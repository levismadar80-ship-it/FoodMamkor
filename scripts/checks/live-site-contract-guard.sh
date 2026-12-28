#!/usr/bin/env bash
#
# Module:   live-site-contract-guard.sh
# Purpose:  FAIL a pull request whose server takes away something the site that
#           is live now still asks for. The site (Vercel) and the server
#           (Railway) go up separately, minutes apart, and a page someone left
#           open runs the old code for longer. A half-shipped release is what
#           stopped CircleCI (08/11/2021) and Knight Capital (2012).
# Touches:  nothing. Reads git, backend/openapi.json and the PR body.
# Does NOT: see the other direction, a new site that asks an old server for a
#           new route (railway_ensure_deployed.py and post-deploy-checks.yml
#           watch that the server arrived); see a route kept out of the
#           contract (include_in_schema=False): the `Live site:` line names it.
# Related:  lib/live_site_contract.py (the comparison), docs/API_VERSIONING.md
#           (the same rule for outside developers, 90 days),
#           ADR-007 (the same order for the database).
# History:  MEH-4467 (creation, 27/12/2026, from the post-mortems reading).
#
# The way out: keep the old route, field or value for one release, or write in
# the PR body `Live site: <why the site that is live now keeps working>`.
# Overrides for the self-test: LIVE_SITE_PR_BODY.

set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1
. scripts/checks/lib/merge-queue-batch.sh
. scripts/checks/lib/pr-base.sh

SPEC="backend/openapi.json"
COMPARE="scripts/checks/lib/live_site_contract.py"
SITE=(frontend/app frontend/components frontend/lib frontend/hooks)

pr_body() {
  if [ -n "${LIVE_SITE_PR_BODY+x}" ]; then printf '%s\n' "$LIVE_SITE_PR_BODY"; return 0; fi
  [ -r "${GITHUB_EVENT_PATH:-}" ] || return 0
  python3 -c 'import json,sys; print((json.load(open(sys.argv[1], encoding="utf-8")).get("pull_request") or {}).get("body") or "")' "$GITHUB_EVENT_PATH" 2>/dev/null
}

has_line() {
  grep -qiE '^[[:space:]]*([-*][[:space:]]+)?(\*\*)?live site:(\*\*)?[[:space:]]*[^[:space:]*]'
}

# verdict LOSSES BODY: 0 nothing lost or answered, 1 lost and unanswered.
verdict() {
  [ -z "$1" ] && { echo "live-site-contract-guard: OK, the live site keeps everything it asks for."; return 0; }
  if has_line <<<"$2"; then
    echo "live-site-contract-guard: OK, the PR body has a Live site: line for:"; printf '%s\n' "$1"; return 0
  fi
  echo "::error file=$SPEC::live-site-contract-guard: the site that is live now still uses what this PR removes from the server. Keep the old one for one release, or write 'Live site: <why it keeps working>' in the PR body."
  printf '%s\n' "$1" | sed "s|^|$SPEC: |"
  return 1
}

self_test() {
  local dir status=0 cases=0
  dir="$(mktemp -d)"
  python3 - "$dir" <<'PY'
import copy, json, sys
def spec():
    answer = {"type": "object", "properties": {"name": {"type": "string"}, "secret_note": {"type": "string"}}}
    body = {"type": "object", "properties": {"kind": {"enum": ["a", "b"]}}}
    js = lambda s: {"content": {"application/json": {"schema": s}}}
    return {"components": {"schemas": {"Out": answer, "In": body}}, "paths": {
        "/x": {"post": {"requestBody": js({"$ref": "#/components/schemas/In"}),
                        "responses": {"200": js({"$ref": "#/components/schemas/Out"})}}},
        "/gone_soon": {"get": {"deprecated": True, "responses": {}}}}}
def case(name, change):
    new = spec(); change(new)
    json.dump(new, open(f"{sys.argv[1]}/{name}.json", "w"))
schemas = lambda s: s["components"]["schemas"]
case("old", lambda s: None)
case("added", lambda s: schemas(s)["Out"]["properties"].update(extra={"type": "string"}))
case("route", lambda s: s["paths"].pop("/x"))
case("deprecated", lambda s: s["paths"].pop("/gone_soon"))
case("field", lambda s: schemas(s)["Out"]["properties"].pop("name"))
case("unused", lambda s: schemas(s)["Out"]["properties"].pop("secret_note"))
case("required", lambda s: schemas(s)["In"].update(required=["kind"]))
case("value", lambda s: schemas(s)["In"]["properties"]["kind"]["enum"].remove("b"))
PY
  run_case() {
    local file="$1" expect="$2" body="$3" got
    cases=$((cases + 1))
    verdict "$(echo name | python3 "$COMPARE" "$dir/old.json" "$dir/$file.json")" "$body" >/dev/null; got=$?
    [ "$got" = "$expect" ] && echo "  [ok] $file → $got" || { echo "  [XX] $file → $got, expected $expect"; status=1; }
  }
  run_case old 0 ''
  run_case added 0 ''
  run_case deprecated 0 ''
  run_case unused 0 ''
  run_case route 1 ''
  run_case field 1 ''
  run_case required 1 ''
  run_case value 1 'We looked at the live site: fine'
  run_case value 0 'Live site: nobody was ever offered b'
  rm -rf "$dir"
  echo "  ran $cases cases"
  return "$status"
}

out="$(self_test 2>&1)" || { echo "$out"; echo "live-site-contract-guard: SELF-TEST FAILED"; exit 1; }
[ "${1:-}" = "--self-test" ] && { echo "$out"; exit 0; }

base="$(pr_base)" || { echo "live-site-contract-guard: skipped, not one PR into staging."; exit 0; }
[ "$base" = "unresolved" ] && { echo "::error::live-site-contract-guard: the base commit is not in the checkout."; exit 1; }
git diff --quiet "$base" HEAD -- "$SPEC" && { echo "live-site-contract-guard: OK, the contract did not change."; exit 0; }

old="$(mktemp)"; trap 'rm -f "$old"' EXIT
git show "$base:$SPEC" >"$old" || exit 1
lost="$(git grep -hoE '[A-Za-z_][A-Za-z0-9_]{2,}' "$base" -- "${SITE[@]}" | sort -u | python3 "$COMPARE" "$old" "$SPEC")" ||
  { echo "::error::live-site-contract-guard: could not compare the contracts."; exit 1; }
verdict "$lost" "$(pr_body)"
