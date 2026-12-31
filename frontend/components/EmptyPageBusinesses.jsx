// @ts-check
"use client";

/**
 * Module:   EmptyPageBusinesses
 * Purpose:  The way on from a page with nothing on it: a row of real
 *           businesses that fit why the visitor came, and a button to the list.
 *           With `recent`, «צפית לאחרונה» above it. This component draws both
 *           rows, so a business is in one of them only (Sapir 29/12/2026).
 * Touches:  GET /producers with one filter (lib/empty-page-businesses.js),
 *           unless the server already sent the rows (`initial`).
 * Does NOT: say that the page is empty (ui/EmptyState does), or hide its
 *           button: with fewer than three businesses, or a failed read, the
 *           row is gone and the button stays.
 * States:   loading: card frames in the final size · 0–2: no row · 3 and up:
 *           one row, `cols` cards at most. «צפית לאחרונה» counts what is left
 *           after the row below took its own. No open/closed state.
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

const RECENT_COLS = 3;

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
 *   recent?: boolean,
 *   exclude?: Array<string | number | null | undefined>,
 *   cols?: 3 | 4,
 *   className?: string,
 * }} props `more`: the page has something on it, and these come after it.
 *   `recent`: «צפית לאחרונה» above the row. Only after hydration: the views live
 *   in this browser.
 */
export default function EmptyPageBusinesses({
  kind, initial = null, more = false, recent = false, exclude = [], cols = 4, className = "",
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
  const cards = found.slice(0, cols);
  const viewed = useRecentRow(recent, cards);
  const look = {
    order: { heading: t("order_heading"), sub: null },
    season: { heading: tRoot("home.seasonal.heading"), sub: null },
    visit: {
      heading: more ? t("visit_more_heading") : t("visit_heading"),
      sub: t("visit_note"),
    },
  }[kind];
  // The cart's list is longer than the row → the button opens the rest of it.
  const rest = kind === "order" && found.length > cols;
  const listHref = rest ? "/producers?site_orders=true" : "/producers";
  // With no row, the empty state above already leaves its own room, and the
  // button starts where its text does: alone in the middle it belonged to nothing.
  // Either row counts: under «צפית לאחרונה» alone it is in the middle too.
  const room = more || loading || found.length > 0 || Boolean(viewed);

  return (
    <div className={className} data-testid="empty-page-businesses">
      {viewed && (
        <ProducerStrip
          layout="grid"
          cols={RECENT_COLS}
          className={loading || cards.length > 0 ? "mb-9" : ""}
          items={viewed.items}
          heading={tRoot("home.recent.heading")}
          placeholderCount={viewed.loading ? RECENT_COLS : 0}
          testIds={testIds("recent")}
        />
      )}
      <ProducerStrip
        layout="grid"
        cols={cols}
        items={cards}
        heading={look.heading}
        sub={look.sub}
        placeholderCount={loading ? cols : 0}
        testIds={testIds("empty-page")}
      />
      <div className={room ? "mt-7 flex justify-center" : "flex"} data-testid="empty-page-foot">
        <Link
          prefetch={false}
          {...intent(listHref)}
          href={listHref}
          data-testid="empty-page-all"
          // The rest of the row above it, so it stays in the middle (e2e/_lone-button-check.mjs).
          data-list-end={room ? "" : undefined}
          className={`${buttonLook("primary", "md")} ${room ? "" : "w-full md:w-auto"}`}
        >
          {rest ? t("all_order") : t("all")}
        </Link>
      </div>
    </div>
  );
}

/**
 * «צפית לאחרונה», from three recent views up (as on home). Not exported: a
 * page that drew it beside another row would have to remember to leave out
 * what that row shows.
 * @param {boolean} asked
 * @param {Array<{ id?: string | number }>} elsewhere the cards of the row below
 * @returns {{ items: any[], loading: boolean } | null} null: no row (not asked
 *   for, or fewer than three are left)
 */
function useRecentRow(asked, elsewhere) {
  const now = useNow();
  const [stored] = useState(() => (asked ? getRecentlyViewedIds(now.getTime()) : []));
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  // Filtered on every render: the row below may change when its read comes back.
  const taken = new Set(elsewhere.map((p) => String(p.id)));
  const isLeft = (/** @type {string | number} */ id) => !taken.has(String(id));
  const wanted = recentLayout(stored.filter(isLeft).length) === "shelf";
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true;
    fetchRecentBusinesses(stored).then((found) => live && setRows(found));
    return () => {
      live = false;
    };
  }, [stored, wanted]);
  if (!wanted) return null;
  if (!rows) return { items: [], loading: true };
  const left = rows.filter((p) => isLeft(p.id));
  return left.length < EMPTY_PAGE_MIN ? null : { items: left.slice(0, RECENT_COLS), loading: false };
}
