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
#           It also keeps «stays on screen while scrolling» in shared places:
#           a class that sticks at some widths only (md:sticky, max-sm:fixed)
#           is written in components/ui/discovery-chip.js (filter rows) and
#           components/ui/side-card.js (side columns), or in a STICKY_ALLOWED
#           file. Sapir 26/12: the 15/12 fix shared the row and not this, so a
#           computer lost the categories on the first scroll.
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

STICKY_ALLOWED=(
  "frontend/components/ui/discovery-chip.js"
  "frontend/components/ui/side-card.js"
  # The month beside its day list from md; on a phone it is above the list.
  "frontend/components/CalendarView.jsx"
  # The two answers of a consent page stay above the phone's bottom bar; on a
  # wider screen the whole page fits.
  "frontend/components/StatusPage.jsx"
  # Beside the text from lg; on a phone the same card is in the page itself. It
  # sticks only while it fits the window, which a script measures.
  "frontend/app/[locale]/producer/[id]/components/ContactSidebar.jsx"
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

mapfile -t FILES < <(grep -rl --include='*.jsx' --include='*.js' --exclude-dir=node_modules --exclude-dir=__tests__ \
  "<DiscoveryEntryRow" frontend/app frontend/components 2>/dev/null)
[[ ${#FILES[@]} -gt 0 ]] || { echo "discovery-bar-guard: found no discovery page at all — the probe is broken"; exit 1; }
check_files "${FILES[@]}" || exit 1
mapfile -t SORTS < <(grep -rl --include='*.jsx' --include='*.js' --exclude-dir=node_modules --exclude-dir=__tests__ \
  "<SortSelect" frontend/app frontend/components 2>/dev/null)
[[ ${#SORTS[@]} -gt 0 ]] || { echo "discovery-bar-guard: found no sort control at all — the probe is broken"; exit 1; }
check_sort "${SORTS[@]}" || exit 1
mapfile -t STICKIES < <(grep -rlE --include='*.jsx' --include='*.js' --exclude-dir=node_modules --exclude-dir=__tests__ \
  "$STICKY_RE" frontend/app frontend/components 2>/dev/null)
[[ ${#STICKIES[@]} -gt 0 ]] || { echo "discovery-bar-guard: found no width-gated sticky at all — the probe is broken"; exit 1; }
check_sticky "${STICKIES[@]}" || exit 1
echo "discovery-bar-guard: ${#FILES[@]} discovery files, all on DiscoveryBar or allowed"
