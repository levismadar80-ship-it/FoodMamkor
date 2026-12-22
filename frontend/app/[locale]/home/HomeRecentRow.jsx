// @ts-check
"use client";

/**
 * Module:   HomeRecentRow
 * Purpose:  One or two recently viewed businesses as a short row of links
 *           right under the home search, instead of a near-empty shelf.
 * Does NOT: show three or more (HomeRecentlyViewed in HomeStaticBlocks.jsx
 *           keeps those as the shelf after the businesses), or load the
 *           businesses (lib/use-home-page.js).
 * Related:  lib/recently-viewed.js (recentLayout, recentPrepaintScript)
 * History:  MEH-3080 (Sapir 22/12, «מאשרת»): a lone card under a big heading
 *           in the middle of the page looked empty; Booking keeps «continue
 *           your search» as a small line under the search box.
 *
 * First frame: hidden in the server HTML; the inline script after it shows
 * the frame before the first paint when storage holds one or two fresh views,
 * so the businesses below never move when the names arrive.
 */

import { useEffect, useLayoutEffect, useState } from "react";
import Image from "next/image";
import { Leaf } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { producerPath } from "@/lib/producer-path";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import { SkeletonBlock } from "@/components/Skeleton";
import { getRecentlyViewedIds, recentLayout, recentPrepaintScript, COMPACT_MAX } from "@/lib/recently-viewed";

const useIsomorphicLayoutEffect = globalThis.window === undefined ? useEffect : useLayoutEffect;
export const RECENT_ROW_PREPAINT_SCRIPT = recentPrepaintScript(1, COMPACT_MAX);
// One height for the frame, loaded or not: a 44px pill (the tap size on a phone) plus 2px above and below.
// The display class yields to `hidden`: a plain `flex` beats it, and every visitor would get the frame.
const ROW = "max-w-7xl mx-auto px-4 py-0.5 min-h-12 [&:not([hidden])]:flex items-center gap-2 overflow-x-auto scrollbar-hide";
const PILL = "inline-flex shrink-0 items-center gap-2 h-11 max-w-[14rem] rounded-full border border-border bg-surface ps-1 pe-3";

/** @param {{ biz: any }} props */
function RecentPill({ biz }) {
  const src = optimizeCloudinary(biz.images?.[0], { aspectRatio: IMAGE_RATIOS.strip, width: 64 });
  const [failed, setFailed] = useState(false);
  return (
    <Link href={producerPath(biz)} data-testid="home-recent-row-link"
      className={`${PILL} text-sm text-fg hover:border-primary/40 transition-colors focus-ring`}>
      <span className="relative size-8 shrink-0 overflow-hidden rounded-full bg-green-50 text-primary flex items-center justify-center" aria-hidden="true">
        {src && !failed
          ? <Image src={src} alt="" fill sizes="32px" className="object-cover" onError={() => setFailed(true)} />
          : <Leaf size={16} />}
      </span>
      <span className="truncate" dir="auto">{biz.name}</span>
    </Link>
  );
}

/**
 * What the row draws: nothing, a loading frame, or the links.
 * @param {{ mounted: boolean, count: number, items: any[], settled: boolean }} state
 * @returns {{ hide: boolean, loading: boolean, shown: any[] }}
 */
export function recentRowState({ mounted, count, items, settled }) {
  if (!mounted) return { hide: false, loading: true, shown: [] };
  if (recentLayout(count) !== "row") return { hide: true, loading: false, shown: [] };
  const shown = items.slice(0, COMPACT_MAX);
  if (shown.length > 0) return { hide: false, loading: false, shown };
  return { hide: settled, loading: !settled, shown };
}

/** @param {{ items: any[], settled?: boolean }} props */
export function HomeRecentRow({ items, settled = true }) {
  const tr = useTranslations();
  const [mounted, setMounted] = useState(false);
  const [count, setCount] = useState(/** @type {number | null} */ (null));
  useIsomorphicLayoutEffect(() => {
    // Once: on Back the page is shown again and this effect re-runs, but the
    // businesses are not loaded again. A new count would drop the row and move the list.
    setCount((known) => known ?? getRecentlyViewedIds().length);
    setMounted(true);
  }, []);
  const { hide, loading, shown } = recentRowState({ mounted, count: count ?? 0, items, settled });
  if (hide) return null;
  const label = tr("home.recent.heading");
  return (
    <>
      <nav aria-label={label} data-testid="home-recent-row" className={ROW}
        aria-busy={loading || undefined} hidden={!mounted || undefined} suppressHydrationWarning>
        <span className="shrink-0 text-sm text-fg-muted">{label}</span>
        {loading
          ? <SkeletonBlock as="span" tone="brand" className={`${PILL} w-32`} aria-hidden="true" />
          : shown.map((biz) => <RecentPill key={biz.id} biz={biz} />)}
      </nav>
      {!mounted && <script dangerouslySetInnerHTML={{ __html: RECENT_ROW_PREPAINT_SCRIPT }} />}
    </>
  );
}
