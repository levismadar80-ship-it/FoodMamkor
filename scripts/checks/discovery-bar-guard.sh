#!/usr/bin/env bash
#
# Module:   discovery-bar-guard.sh
# Purpose:  City and «סינון» are drawn once, by the bar in the header
#           (components/DiscoverySearchBar.jsx), on every list page and at
#           every width. A page that draws its own city button
#           (<DiscoveryEntryRow) or its own button for the filter panel
#           (aria-controls="filter-sheet-panel") fails.
#           Sapir 15/12: «הכפתורים לא נראים מסודרים» — five pages had five
#           hand-built rows, and a fix to one never reached the others.
#           Sapir 26/12: «להשתמש באותו רכיב» — the shared row still looked
#           different from home's box, so the box itself is on every page.
#           It also keeps one «מיון»: <SortSelect may be rendered only by
#           components/DiscoverySort.jsx (the business lists) and the files in
#           SORT_ALLOWED, and the same for pills named as a sort. Sapir 22/12: the map had its own «מיון» pill and its
#           own option order beside /producers' one in the sheet.
#           It also keeps «stays on screen while scrolling» in shared places:
#           a class that sticks at some widths only (md:sticky, max-sm:fixed)
#           is written in components/ui/discovery-chip.js (filter rows) and
#           components/ui/side-card.js (side columns), or in a STICKY_ALLOWED
#           file. Sapir 26/12: the 15/12 fix shared the row and not this, so a
#           computer lost the categories on the first scroll.
# Touches:  nothing — reads frontend/app and frontend/components.
# Does NOT: check the row's look (e2e/flows/76-discovery-bar-parity.spec.ts
#           measures the bar and the same controls on phone and desktop).
#
# ALLOWED (this list only shrinks; each line says why)
#   A file here draws a city or filter button of its own on purpose.
#
# USAGE
#   bash scripts/checks/discovery-bar-guard.sh               # exit 1 on a violation
#   bash scripts/checks/discovery-bar-guard.sh --self-test
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

OWN_BUTTON='<DiscoveryEntryRow|aria-controls="filter-sheet-panel"'
ALLOWED=(
  # A short list of bags inside another page, which has no bar in the header.
  "frontend/components/rescue/RescueList.jsx"
  # Home without the header's bar: a fallback that is not drawn on the site.
  "frontend/app/[locale]/home/HomeProducersGrid.jsx"
)

SORT_ALLOWED=(
  "frontend/components/DiscoverySort.jsx"
  # /rescue sorts bags, not businesses: pickup hour and price exist only there.
  "frontend/components/rescue/RescueList.jsx"
  # The products of a shop and of a search, by price. Pills only, in the panel.
  "frontend/components/public/ProductPriceFilter.jsx"
)
# The face, or the same choice as pills in the panel (Sapir 30/12).
OWN_SORT='<SortSelect|testId="[^"]*sort'

check_sort() {
  local bad=0 f a ok
  for f in "$@"; do
    grep -qE "$OWN_SORT" "$f" || continue
    ok=0
    for a in "${SORT_ALLOWED[@]}"; do [[ "$f" == *"$a" ]] && ok=1; done
    [[ $ok == 1 ]] && continue
    echo "discovery-bar-guard: $f builds its own «מיון»."
    echo "  Render frontend/components/DiscoverySort.jsx, so every business list has the same options in the same order."
    bad=1
  done
  return $bad
}

STICKY_ALLOWED=(
  "frontend/components/ui/discovery-chip.js"
  "frontend/components/ui/side-card.js"
  # The month beside its day list from md; on a phone it is above the list.
  "frontend/components/CalendarView.jsx"
  # The two answers of a consent page stay above the phone's bottom bar; on a
  # wider screen the whole page fits.
  "frontend/components/StatusPage.jsx"
  # The feature buttons of /join stand beside their panel from 700px only.
  "frontend/components/join/JoinFeatures.jsx"
  # On a phone these tabs wrap to several rows, too tall to keep on screen.
  "frontend/app/[locale]/admin/producers/[id]/edit/page.js"
)
# A width, any other variants after it, then sticky or fixed; or a bar that is
# sticky and let go again from a width up.
WIDTH_RE='(max-|min-)?(sm|md|lg|xl|2xl|\[[0-9.]+(px|rem)\]):'
STICKY_RE="(^|[^a-z-])${WIDTH_RE}([a-z-]+(\[[^]]*\])?:)*!?(sticky|fixed)([^a-z-]|\$)|(sticky|fixed)[ \"].*[ \"\`]${WIDTH_RE}!?static([^a-z-]|\$)"
# Words in a comment are not a class.
code_of() { grep -vE '^[[:space:]]*(//|\*|/\*|\{/\*)' "$1"; }

check_sticky() {
  local bad=0 f a ok
  for f in "$@"; do
    code_of "$f" | grep -E "$STICKY_RE" >/dev/null || continue
    ok=0
    for a in "${STICKY_ALLOWED[@]}"; do [[ "$f" == *"$a" ]] && ok=1; done
    [[ $ok == 1 ]] && continue
    echo "discovery-bar-guard: $f sticks at some widths only, by its own class."
    echo "  Use DISCOVERY_PINNED (components/ui/discovery-chip.js) or SIDE_CARD_STICKY (components/ui/side-card.js), so phone and desktop are decided in one place."
    bad=1
  done
  return $bad
}

check_files() {
  local bad=0 f
  for f in "$@"; do
    grep -qE "$OWN_BUTTON" "$f" || continue
    local ok=0 a
    for a in "${ALLOWED[@]}"; do [[ "$f" == *"$a" ]] && ok=1; done
    [[ $ok == 1 ]] && continue
    echo "discovery-bar-guard: $f draws its own city or «סינון» button."
    echo "  Register the page with useMobileDiscoveryToolbar or useMobileDiscoveryPanel (lib/mobile-discovery-toolbar.ts): the bar in the header shows both."
    bad=1
  done
  return $bad
}

if [[ "${1:-}" == "--self-test" ]]; then
  tmp="$(mktemp -d)"
  printf 'const x = 1;\n' > "$tmp/None.jsx"
  for own in '<DiscoveryEntryRow city={c} />' '<DiscoveryBar city={<DiscoveryEntryRow city={c} />} />' '<Pressable aria-controls="filter-sheet-panel">'; do
    printf '%s\n' "$own" > "$tmp/Own.jsx"
    check_files "$tmp/Own.jsx" >/dev/null && { echo "self-test FAIL: $own passed"; exit 1; }
  done
  # Anchored to the real repo: the pages themselves must pass.
  check_files "$tmp/None.jsx" "frontend/app/[locale]/events/EventsClient.jsx" "frontend/components/ProducersClient.jsx" \
    || { echo "self-test FAIL: a page on the header's bar failed"; exit 1; }
  printf '<SortSelect value={v}><option /></SortSelect>\n' > "$tmp/OwnSort.jsx"
  check_sort "$tmp/OwnSort.jsx" >/dev/null && { echo "self-test FAIL: a page's own sort passed"; exit 1; }
  printf '<PillChoice label={l} testId="bakery-sort" />\n' > "$tmp/OwnSortPills.jsx"
  check_sort "$tmp/OwnSortPills.jsx" >/dev/null && { echo "self-test FAIL: a page's own sort pills passed"; exit 1; }
  check_sort "frontend/components/DiscoverySort.jsx" "$tmp/None.jsx" || { echo "self-test FAIL: the shared sort failed"; exit 1; }
  printf '<div className="mt-2 md:sticky md:top-20">\n' > "$tmp/OwnSticky.jsx"
  check_sticky "$tmp/OwnSticky.jsx" >/dev/null && { echo "self-test FAIL: a page's own md:sticky passed"; exit 1; }
  for own in 'sticky top-0 md:static' 'lg:data-[fit]:sticky' 'min-[900px]:sticky' 'md:!sticky'; do
    printf '<div className="mt-2 %s">\n' "$own" > "$tmp/OwnSticky.jsx"
    check_sticky "$tmp/OwnSticky.jsx" >/dev/null && { echo "self-test FAIL: $own passed"; exit 1; }
  done
  printf '// once md:sticky, now not\n<div className="sticky top-0 md:p-4">\n' > "$tmp/AllWidths.jsx"
  check_sticky "$tmp/AllWidths.jsx" "frontend/components/ui/side-card.js" || { echo "self-test FAIL: sticky at every width, or the shared file, failed"; exit 1; }
  echo "discovery-bar-guard self-test: ok"
  exit 0
fi

mapfile -t FILES < <(grep -rlE --include='*.jsx' --include='*.js' --exclude-dir=node_modules --exclude-dir=__tests__ \
  "$OWN_BUTTON" frontend/app frontend/components 2>/dev/null)
[[ ${#FILES[@]} -gt 0 ]] || { echo "discovery-bar-guard: found no city or filter button at all — the probe is broken"; exit 1; }
check_files "${FILES[@]}" || exit 1
mapfile -t SORTS < <(grep -rlE --include='*.jsx' --include='*.js' --exclude-dir=node_modules --exclude-dir=__tests__ \
  "$OWN_SORT" frontend/app frontend/components 2>/dev/null)
[[ ${#SORTS[@]} -gt 0 ]] || { echo "discovery-bar-guard: found no sort control at all — the probe is broken"; exit 1; }
check_sort "${SORTS[@]}" || exit 1
mapfile -t STICKIES < <(grep -rlE --include='*.jsx' --include='*.js' --exclude-dir=node_modules --exclude-dir=__tests__ \
  "$STICKY_RE" frontend/app frontend/components 2>/dev/null)
[[ ${#STICKIES[@]} -gt 0 ]] || { echo "discovery-bar-guard: found no width-gated sticky at all — the probe is broken"; exit 1; }
check_sticky "${STICKIES[@]}" || exit 1
# An allowance whose file is gone or no longer does what it allows is stale.
stale=0
stale_in() {
  local list="$1" pattern="$2" f; shift 2
  for f in "$@"; do
    # Counted, not `grep -q`: that leaves early, and under pipefail the cut-off writer reads as no match.
    [[ -f "$f" && $(code_of "$f" | grep -cE "$pattern") -gt 0 ]] && continue
    echo "discovery-bar-guard: $list names $f, which no longer needs it (stale): delete the line"
    stale=1
  done
}
stale_in ALLOWED "$OWN_BUTTON" "${ALLOWED[@]}"
stale_in SORT_ALLOWED "$OWN_SORT" "${SORT_ALLOWED[@]}"
stale_in STICKY_ALLOWED "$STICKY_RE" "${STICKY_ALLOWED[@]}"
[[ $stale == 0 ]] || exit 1
echo "discovery-bar-guard: city and «סינון» are the header bar's; ${#FILES[@]} files with their own button, all allowed"
