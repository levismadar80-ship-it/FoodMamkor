// @ts-check
"use client";

/**
 * Module:   HubShell
 * Purpose:  MEH-3013 — the ONE head every «מה קורה» tab renders: H1 and
 *           subtitle, and directly under them the shared tab row. Four routes are four tabs of one hub, so switching tabs
 *           must change the words and the list, never the frame: same type, same tab-row position, same content width.
 * Does NOT: render anything below the tab row. Each tab keeps its own
 *           filters and list; `HUB_CONTENT_CLASS` (lib/hub-layout.js) is the width they share.
 *           The tab row itself (gates, keyboard, in-place switch) is still
 *           owned by ListingHubTabs — this only fixes WHERE it sits.
 * Related:  components/ListingHubTabs.jsx (the row; HUB_TABS lists the four
 *           routes), __tests__/HubShellGuard.test.js (fails when a hub route
 *           builds its own head, or the row is mounted outside this shell).
 * History:  MEH-3013 (creation — /rescue had no hero and its own H1 above the
 *           tabs, /group-buys a short centred hero; both read as another site
 *           next to /events). Hero lifted from EventsClient (MEH-788).
 *           MEH-3113 (low band 150/200px min-height, smaller type: first
 *           event 662→536px at 375, 703→543px at 1440, measured; scrim
 *           kept ≥ 0.6 alpha to the top edge) · 24/12/2026 (the photo band and
 *           the small label above the title are gone: four pages opened with
 *           the same dimmed trees, and the real photos came after them) ·
 *           MEH-4467 27/12/2026 (Sapir: «למה הם לא בנויים על אותם רכיבים»):
 *           one help link, «איך זה עובד?», on every tab · 28/12/2026 (Sapir's
 *           card): it ends the subtitle's sentence. On a line of its own under
 *           the tabs it stood between them and the filters.
 */

import ListingHubTabs from "@/components/ListingHubTabs";
import PageTitle from "@/components/ui/PageTitle";
import { HUB_CONTENT_CLASS } from "@/lib/hub-layout";

/**
 * @param {object} props
 * @param {string} props.active        HUB_TABS[].value of the tab showing
 * @param {string} props.title         the page's only H1
 * @param {string} props.subtitle
 * @param {React.ReactNode} [props.help] optional link that ends the subtitle's line (the FAQ link, «איך זה עובד?»), the same place on every tab (Sapir 28/12)
 * @param {function} [props.onSelect]  passed through to ListingHubTabs
 * @param {React.ReactNode} [props.toolbar] Events discovery controls for the responsive tab row
 * @param {React.ReactNode} [props.action] passed through to ListingHubTabs
 * @param {{ groupBuys?: number | null, rescue?: number | null }} [props.serverSupply] passed through to ListingHubTabs (MEH-3076)
 */
export default function HubShell({ active, title, subtitle, help = null, onSelect = null, action = null, toolbar = null, serverSupply = null }) {
  return (
    <>
      {/* Plain type on the page's own cream: the first picture on the screen is
          the event, the bag or the group itself. */}
      <header data-testid="hub-head" className="pt-6 pb-1 md:pt-10">
        {/* The same box as the tab row and the list, so all three start on one line. */}
        <div className={HUB_CONTENT_CLASS}>
          <PageTitle kind="page">{title}</PageTitle>
          <p data-testid="hub-head-subtitle" className="mt-1 text-sm leading-snug text-fg-muted md:mt-2 md:text-lg">
            {subtitle}
            {help ? <> {help}</> : null}
          </p>
        </div>
      </header>

      <ListingHubTabs active={active} onSelect={onSelect} action={action} toolbar={toolbar} serverSupply={serverSupply} />
    </>
  );
}
