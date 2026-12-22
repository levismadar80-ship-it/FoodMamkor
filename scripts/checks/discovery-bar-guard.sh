#!/usr/bin/env bash
#
# Module:   discovery-bar-guard.sh
# Purpose:  Every discovery page builds its filter row with the shared
#           frontend/components/DiscoveryBar.jsx (city · «סינון» · chip row ·
#           end control, one row from md up). A page is found by the control
#           it cannot avoid: the discovery city button, <DiscoveryEntryRow.
#           A file that renders it without <DiscoveryBar fails.
#           Sapir 15/12: «הכפתורים לא נראים מסודרים» — five pages had five
#           hand-built rows, and a fix to one never reached the others.
#           It also keeps one «מיון»: <SortSelect may be rendered only by
#           components/DiscoverySort.jsx (the business lists) and the files in
#           SORT_ALLOWED. Sapir 22/12: the map had its own «מיון» pill and its
#           own option order beside /producers' one in the sheet.
# Touches:  nothing — reads frontend/app and frontend/components.
# Does NOT: check the row's look (e2e/flows/76-discovery-bar-parity.spec.ts
#           measures one row and the same controls on phone and desktop).
#
# ALLOWED (this list only shrinks; each line says why)
#   A file here renders the city button outside a DiscoveryBar on purpose.
#
# USAGE
#   bash scripts/checks/discovery-bar-guard.sh               # exit 1 on a violation
#   bash scripts/checks/discovery-bar-guard.sh --self-test
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

ALLOWED=(
  # /producers: its row is one rail shared with the phone's scrolling rail
  # (sticky «סינון», VisualOrderGuard order); already one row on desktop
  # (city · «סינון» · categories), measured by the parity spec. Move it into
  # DiscoveryBar when the rail is split from the phone row.
  "frontend/components/ProducersClient.jsx"
  # /map: the city line sits above the bar because the list pane is
  # 320–640px wide, a phone's width; the bar itself is in FilterChipsBar.jsx.
  "frontend/app/[locale]/map/MapClient.jsx"
)

SORT_ALLOWED=(
  "frontend/components/DiscoverySort.jsx"
  # /rescue sorts bags, not businesses: pickup hour and price exist only there.
  "frontend/components/rescue/RescueList.jsx"
)

check_sort() {
  local bad=0 f a ok
  for f in "$@"; do
    grep -q "<SortSelect" "$f" || continue
    ok=0
    for a in "${SORT_ALLOWED[@]}"; do [[ "$f" == *"$a" ]] && ok=1; done
    [[ $ok == 1 ]] && continue
    echo "discovery-bar-guard: $f builds its own «מיון»."
    echo "  Render frontend/components/DiscoverySort.jsx, so every business list has the same options in the same order."
    bad=1
  done
  return $bad
}

check_files() {
  local bad=0 f
  for f in "$@"; do
    grep -q "<DiscoveryEntryRow" "$f" || continue
    grep -q "<DiscoveryBar" "$f" && continue
    local ok=0 a
    for a in "${ALLOWED[@]}"; do [[ "$f" == *"$a" ]] && ok=1; done
    [[ $ok == 1 ]] && continue
    echo "discovery-bar-guard: $f renders the discovery city control without <DiscoveryBar>."
    echo "  Put the row in frontend/components/DiscoveryBar.jsx slots (city, filter, chipRow, end)."
    bad=1
  done
  return $bad
}

if [[ "${1:-}" == "--self-test" ]]; then
  tmp="$(mktemp -d)"
  printf '<DiscoveryEntryRow city={c} />\n' > "$tmp/Bad.jsx"
  printf '<DiscoveryBar city={<DiscoveryEntryRow city={c} />} />\n' > "$tmp/Good.jsx"
  printf 'const x = 1;\n' > "$tmp/None.jsx"
  check_files "$tmp/Bad.jsx" >/dev/null && { echo "self-test FAIL: a bare city row passed"; exit 1; }
  check_files "$tmp/Good.jsx" "$tmp/None.jsx" || { echo "self-test FAIL: a DiscoveryBar page failed"; exit 1; }
  # Anchored to the real repo: events must pass, and must fail without the bar.
  sed 's/<DiscoveryBar/<NotTheBar/g' "frontend/app/[locale]/events/EventsClient.jsx" > "$tmp/Events.jsx"
  check_files "$tmp/Events.jsx" >/dev/null && { echo "self-test FAIL: events without the bar passed"; exit 1; }
  check_files "frontend/app/[locale]/events/EventsClient.jsx" || { echo "self-test FAIL: real events page failed"; exit 1; }
  printf '<SortSelect value={v}><option /></SortSelect>\n' > "$tmp/OwnSort.jsx"
  check_sort "$tmp/OwnSort.jsx" >/dev/null && { echo "self-test FAIL: a page's own sort passed"; exit 1; }
  check_sort "frontend/components/DiscoverySort.jsx" "$tmp/None.jsx" || { echo "self-test FAIL: the shared sort failed"; exit 1; }
  echo "discovery-bar-guard self-test: ok"
  exit 0
fi

mapfile -t FILES < <(grep -rl --include='*.jsx' --include='*.js' --exclude-dir=node_modules --exclude-dir=__tests__ \
  "<DiscoveryEntryRow" frontend/app frontend/components 2>/dev/null)
[[ ${#FILES[@]} -gt 0 ]] || { echo "discovery-bar-guard: found no discovery page at all — the probe is broken"; exit 1; }
check_files "${FILES[@]}" || exit 1
mapfile -t SORTS < <(grep -rl --include='*.jsx' --include='*.js' --exclude-dir=node_modules --exclude-dir=__tests__ \
  "<SortSelect" frontend/app frontend/components 2>/dev/null)
[[ ${#SORTS[@]} -gt 0 ]] || { echo "discovery-bar-guard: found no sort control at all — the probe is broken"; exit 1; }
check_sort "${SORTS[@]}" || exit 1
echo "discovery-bar-guard: ${#FILES[@]} discovery files, all on DiscoveryBar or allowed"
