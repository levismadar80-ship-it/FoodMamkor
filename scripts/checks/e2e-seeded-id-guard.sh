#!/usr/bin/env bash
#
# Purpose:  Fail when an E2E spec opens or requests a seeded row by a numeric
#           id, because CI and staging number the same rows differently
#           (MEH-4408).
#
# e2e-seeded-id-guard.sh — BLOCKING guard (MEH-4408): an E2E spec never
# navigates to, or requests, a seeded row by a numeric id written in the spec.
#
# WHY THIS EXISTS
#   The CI database is created fresh on every run, so its ids are the seed's
#   insertion order. Staging's database grew by hand over months and numbers
#   the same rows differently. On 07/12/2026 #5964 deep-linked
#   `/producers?category=1&category=4` (meat 1, dairy 4 in the CI seed); on
#   staging dairy is 2, so four tests in producers.spec.ts went red on the
#   staging push run only (47799731322), after a green PR. #5980 fixed it by
#   reading /api/categories once and taking the ids by slug
#   (resolveCategoryIds + catQuery in that spec).
#
# THE RULE
#   In frontend/e2e/**, a non-comment statement that navigates or sends a
#   request — `goto…(` (page.goto and every goto* helper, including a default
#   argument in its signature), `request.get|post|put|patch|delete|fetch(`,
#   `fetch(` — and carries a numeric id of a seeded entity is a finding:
#     query  ?category=1  &producer_id=7  (category, categories, producer,
#            business, event, product, recipe, order, user, city, region,
#            with or without _id, and a bare id=)
#     path   /producers/77  /categories/5  /events/12  … (the entity
#            collections listed in PATH_RE below)
#   A call wrapped over several lines (Prettier) is followed until a line ends
#   in `;` or `{`, at most 8 lines, and reported where the id sits.
#   Read the id at run time instead: by slug or name from the API
#   (`/api/categories`, `/api/producers?q=`), or from the row the test itself
#   created.
#
# ESCAPE HATCH
#   `guard-ok: <reason>` in a comment on the reported line or either adjacent
#   line. The reason says why the id never reaches a real database, e.g.
#   every route the page calls is stubbed with page.route. A bare `guard-ok:`
#   does not count.
#
# KNOWN LIMITS (what this cannot see)
#   - an id held in a variable or constant and used in a later statement
#     (`const ID = 4; goto(\`/producers/${ID}\`)`);
#   - an id compared in an assertion (`toEqual(["1", "4"])`) — the navigation
#     that produced it is what gets flagged;
#   - a request through another client (`api.get(`, `ctx.post(`) or an id in
#     an options object (`{ params: { category: 1 } }`), and an href in a
#     selector (`a[href="/producers/77"]`);
#   - whether a page.route stub really covers the call: that is the reviewer's
#     reading of the guard-ok reason.
#
# USAGE
#   bash scripts/checks/e2e-seeded-id-guard.sh           # exit 1 on a finding
#   bash scripts/checks/e2e-seeded-id-guard.sh <dir>     # scan another tree
#   bash scripts/checks/e2e-seeded-id-guard.sh --self-test
#
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

SCAN_DIR="${1:-frontend/e2e}"

# Literal characters are written as [.] and [(], never with a backslash: the
# patterns reach awk through ENVIRON, and gawk and mawk treat escapes differently.
CALL_RE='(^|[^A-Za-z0-9_])(goto[A-Za-z0-9_]*|request[.](get|post|put|patch|delete|fetch)|fetch)[[:space:]]*[(]'
ENT='(category|categories|producer|business|event|product|recipe|order|user|city|region)'
QUERY_RE="[?&](${ENT}(_ids?)?|id)=[0-9]+"
PATH_RE='/(producers|categories|events|products|recipes|group-buys|rescue-bags|orders|users|businesses|cities|regions|experiences)/[0-9]+([/?#"'"'"'`]|$)'

suppressed() {
  local file="$1" line="$2" from to
  from=$(( line > 1 ? line - 1 : 1 ))
  to=$(( line + 1 ))
  grep -qE 'guard-ok: *[^ ]' < <(sed -n "${from},${to}p" "$file" 2>/dev/null)
}

# "<file>:<line>" for each line of a navigating/requesting statement that
# carries a seeded id.
scan() {
  find "$SCAN_DIR" -type f \( -name '*.ts' -o -name '*.mjs' -o -name '*.js' \) \
    -not -path '*/node_modules/*' -print0 2>/dev/null |
    CALL_RE="$CALL_RE" QUERY_RE="$QUERY_RE" PATH_RE="$PATH_RE" xargs -0 -r awk '
      BEGIN { call = ENVIRON["CALL_RE"]; q = ENVIRON["QUERY_RE"]; p = ENVIRON["PATH_RE"] }
      FNR == 1 { open = 0 }
      {
        comment = ($0 ~ /^[[:space:]]*(\/\/|\*|\/\*)/)
        if (!open && !comment && $0 ~ call) { open = 1; n = 0 }
        if (open) {
          n++
          if (!comment && ($0 ~ q || $0 ~ p)) print FILENAME ":" FNR
          if ($0 ~ /[;{][[:space:]]*(\/\/.*)?$/ || $0 ~ /^[[:space:]]*$/ || n >= 8) open = 0
        }
      }'
}

self_test() {
  local tmp expected got real
  tmp="$(mktemp -d)"
  cat > "$tmp/probe.spec.ts" <<'FIXTURE'
await page.goto("/producers?category=1&category=4");
await gotoFiltered(page, `/producers?${catQuery(CAT_MEAT, CAT_DAIRY)}`);
await page.goto("/he/admin/producers/77/edit");
const res = await page.request.get("/api/events/12");
// await page.goto("/producers?category=1");
expect(writes[0].url).toBe("/admin/producers/301/reject");
// guard-ok: every /api route this page calls is stubbed above
await page.goto("/he/admin/producers/77/edit");
// guard-ok:
await page.goto("/producers?category=5");
await gotoFiltered(
  page,
  "/producers?category=1&vegetarian=1",
);
async function gotoFiltered(page: Page, path = "/producers?category=1"): Promise<void> {
await page.goto("/producers/meshek-24");
await page.goto("/producers?page=2&limit=24");
await fetch(`${BASE}/api/producers?producer_id=9`);
await page.goto("/products/123abc");
const total = 1;
await refetch("/producers?category=1");
FIXTURE
  # A real repo file that deep-links categories through the resolved ids must
  # stay silent (MEH-1909: one case anchored to a real file).
  cp frontend/e2e/flows/manual/producers.spec.ts "$tmp/real-producers.spec.ts"
  # Lines 1 (query), 3 (path), 4 (request), 10 (bare guard-ok), 13 (a wrapped
  # call, reported where the id sits), 15 (a default argument in a goto
  # helper's signature) and 18 (fetch with producer_id). Line 2 reads resolved
  # ids, 5 is a comment, 6 is an assertion on recorded writes, 8 is covered by
  # a reasoned guard-ok, 16 is a slug, 17 is paging, 19 is not a numeric id,
  # 21 is a call whose name only ends in `fetch`.
  expected="1 3 4 10 13 15 18"
  got="$(bash "${BASH_SOURCE[0]}" "$tmp" | sed -n 's/^  FAIL .*probe.spec.ts:\([0-9]*\)$/\1/p' | tr '\n' ' ' | sed 's/ $//')"
  real="$(bash "${BASH_SOURCE[0]}" "$tmp" | grep -c 'real-producers.spec.ts' || true)"
  rm -rf "$tmp"
  if [ "$real" != "0" ]; then
    echo "e2e-seeded-id-guard self-test FAIL — flagged the real producers.spec.ts, which reads ids by slug"
    return 1
  fi
  if [ "$got" = "$expected" ]; then
    echo "e2e-seeded-id-guard self-test PASS — reported lines: $got"
    return 0
  fi
  echo "e2e-seeded-id-guard self-test FAIL — expected lines [$expected], got [$got]"
  return 1
}

if [ "${1:-}" = "--self-test" ]; then
  self_test
  exit $?
fi

[ -d "$SCAN_DIR" ] || { echo "e2e-seeded-id-guard: no such directory $SCAN_DIR"; exit 1; }

echo "e2e-seeded-id-guard (MEH-4408) — scanning: $SCAN_DIR"
echo "Rule: an E2E spec reads a seeded row's id at run time (by slug or name), never from the CI seed"

findings=0
while IFS=: read -r file line; do
  [ -n "$file" ] || continue
  suppressed "$file" "$line" && continue
  echo "  FAIL $file:$line"
  findings=$(( findings + 1 ))
done < <(scan | sort -u -t: -k1,1 -k2,2n)

if [ "$findings" -gt 0 ]; then
  echo "e2e-seeded-id-guard: $findings finding(s). The CI database and staging number the same rows differently (#5964 → #5980)."
  echo "Resolve the id at run time (e.g. resolveCategoryIds in frontend/e2e/flows/manual/producers.spec.ts), or add 'guard-ok: <why no real database sees it>'."
  exit 1
fi
echo "e2e-seeded-id-guard: OK"
