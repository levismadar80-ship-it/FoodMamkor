// @ts-check
"use client";

/**
 * Module:   EmptyPageBusinesses
 * Purpose:  The way on from a page with nothing on it: a row of real
 *           businesses that fit why the visitor came, and a button to the list.
 * Touches:  GET /producers with one filter (lib/empty-page-businesses.js),
 *           unless the server already sent the rows (`initial`).
 * Does NOT: say that the page is empty (ui/EmptyState does), or hide its
 *           button: with fewer than three businesses, or a failed read, the
 *           row is gone and the button stays.
 * States:   loading: card frames in the final size · 0–2: no row · 3 and up:
 *           one row, `cols` cards at most. No open/closed state.
 * Related:  components/ProducerStrip.jsx (the cards), the callers: /cart,
 *           /group-buys, /events, /experiences, /rescue.
 * History:  MEH-3080 follow-up, Sapir 23/12/2026 («לבנות בכל העמודים»).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import ProducerStrip from "@/components/ProducerStrip";
import { buttonLook } from "@/components/ui/Button";
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";
import {
  EMPTY_PAGE_MIN,
  EMPTY_PAGE_READS,
  parseStripBusinesses,
  qualifyingBusinesses,
} from "@/lib/empty-page-businesses";
import { fetchRecentBusinesses } from "@/lib/recent-businesses";
import { getRecentlyViewedIds, recentLayout } from "@/lib/recently-viewed";
import { useApi } from "@/lib/use-api";
import useIsraelToday, { useNow } from "@/lib/use-israel-today";

/** @param {string} name */
const testIds = (name) => ({
  section: `${name}-strip`,
  placeholder: `${name}-strip-loading`,
  rail: `${name}-strip-rail`,
  card: `${name}-strip-card`,
  image: `${name}-strip-image`,
});

/**
 * @param {{
 *   kind: import("@/lib/empty-page-businesses").EmptyPageKind,
 *   initial?: import("@/lib/empty-page-businesses").StripBusiness[] | null,
 *   more?: boolean,
 *   exclude?: Array<string | number | null | undefined>,
 *   cols?: 3 | 4,
 *   className?: string,
 * }} props `more`: the page has something on it, and these come after it.
 */
export default function EmptyPageBusinesses({
  kind, initial = null, more = false, exclude = [], cols = 4, className = "",
}) {
  const t = useTranslations("empty_pages");
  const tRoot = useTranslations();
  const intent = useIntentPrefetch();
  const today = useIsraelToday();
  const read = useApi("/producers", {
    params: EMPTY_PAGE_READS[kind],
    transform: parseStripBusinesses,
    view: "strip",
    fallbackData: initial ?? undefined,
  });
  const loading = read.data === undefined && !read.error;
  const found = qualifyingBusinesses(read.data ?? [], { today, exclude });
  const look = {
    order: { heading: t("order_heading"), tag: tRoot("filter_axes.site_orders.label"), sub: null },
    season: { heading: tRoot("home.seasonal.heading"), tag: null, sub: null },
    visit: {
      heading: more ? t("visit_more_heading") : t("visit_heading"),
      tag: tRoot("map.producer_card.fulfillment.on_site"),
      sub: t("visit_note"),
    },
  }[kind];
  // The cart's list is longer than the row → the button opens the rest of it.
  const rest = kind === "order" && found.length > cols;
  const listHref = rest ? "/producers?site_orders=true" : "/producers";
  // With no row, the empty state above already leaves its own room, and the
  // button starts where its text does: alone in the middle it belonged to nothing.
  const room = more || loading || found.length > 0;

  return (
    <div className={className} data-testid="empty-page-businesses">
      <ProducerStrip
        layout="grid"
        cols={cols}
        items={found.slice(0, cols)}
        heading={look.heading}
        sub={look.sub}
        tag={look.tag}
        placeholderCount={loading ? cols : 0}
        testIds={testIds("empty-page")}
      />
      <div className={room ? "mt-7 flex justify-center" : "flex"}>
        <Link
          prefetch={false}
          {...intent(listHref)}
          href={listHref}
          data-testid="empty-page-all"
          // The rest of the row above it, so it stays in the middle (e2e/_lone-button-check.mjs).
          data-list-end={room ? "" : undefined}
          className={`${buttonLook("primary", "md")}${room ? "" : " w-full sm:w-auto"}`}
        >
          {rest ? t("all_order") : t("all")}
        </Link>
      </div>
    </div>
  );
}

/**
 * «צפית לאחרונה» on the empty cart, from three recent views up (as on home).
 * Render it only after hydration: the views live in this browser.
 * @param {{ cols?: 3 | 4, className?: string }} props
 */
export function RecentlyViewedStrip({ cols = 3, className = "" }) {
  const t = useTranslations("home.recent");
  const now = useNow();
  const [ids] = useState(() => {
    const stored = getRecentlyViewedIds(now.getTime());
    return recentLayout(stored.length) === "shelf" ? stored : [];
  });
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  useEffect(() => {
    if (!ids.length) return undefined;
    let live = true;
    fetchRecentBusinesses(ids).then((found) => live && setRows(found));
    return () => {
      live = false;
    };
  }, [ids]);
  if (!ids.length) return null;
  return (
    <ProducerStrip
      layout="grid"
      cols={cols}
      className={className}
      items={rows && rows.length >= EMPTY_PAGE_MIN ? rows.slice(0, cols) : []}
      heading={t("heading")}
      placeholderCount={rows ? 0 : cols}
      testIds={testIds("recent")}
    />
  );
}
