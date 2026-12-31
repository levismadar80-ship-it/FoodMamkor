// @ts-check
/**
 * Module:   RecentBusinesses
 * Purpose:  On /join, the logos of the businesses that joined last, each a
 *           link to its live page: proof the site is alive and a real page to
 *           look at (QuickFood shows its newest stores the same way). Fully
 *           automatic, nobody marks anything (Sapir 14/12).
 * Touches:  GET /producers?sort=newest — the public list, which already holds
 *           only approved businesses and never a test one (is_business in
 *           backend/app/services/producer_listing.py).
 * Does NOT: say «this week»: the public list carries no approval date, so the
 *           heading says «לאחרונה» and the row is never empty for want of a
 *           new business. A business without a logo is skipped, not drawn as
 *           an initial. Fails soft: no row when the API does not answer.
 * Related:  app/[locale]/join/page.js · frontend/app/[locale]/page.js
 *           (fetchFirstPaint, the same fail-soft read)
 * History:  MEH-4619 (creation, 21/12/2026).
 */

import { getTranslations } from "next-intl/server";
import BusinessLink from "@/components/BusinessLink";
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { optimizeCloudinary } from "@/lib/cloudinary";
import { producerPath } from "@/lib/producer-path";

export const RECENT_MAX = 6;
// Fewer than 3 logos under a plural «בתי עסק» heading reads as an empty shop (cold read 21/12).
export const RECENT_MIN = 3;
// Read more than shown: some newest businesses have no logo yet.
const FETCH_LIMIT = 24;
const LOGO_PX = 112;
const REVALIDATE_SECONDS = 3600;

/**
 * The newest businesses that have a logo, at most RECENT_MAX.
 * @param {unknown} rows
 * @returns {Array<{ id: string, name: string, slug: string | null, logo_url: string }>}
 */
export function pickRecent(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => row && typeof row === "object" && typeof row.logo_url === "string" && row.logo_url && typeof row.name === "string")
    .filter((row) => (row.kind ?? "producer") === "producer")
    .slice(0, RECENT_MAX)
    .map((row) => ({ id: String(row.id), name: row.name, slug: row.slug ?? null, logo_url: row.logo_url }));
}

/**
 * The public list for `query`, fail-soft: [] when the API does not answer.
 * @param {string} query  e.g. "sort=newest" or "category=3&category=7"
 */
async function fetchStrip(query) {
  return (await fetchStripOrNull(query)) ?? [];
}

/**
 * The same read, null when it failed, so a caller can tell «none» from «unknown».
 * @param {string} query
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function fetchStripOrNull(query, { signal } = {}) {
  try {
    const res = await serverFetch(`${API_URL}/producers?${query}&limit=${FETCH_LIMIT}`, {
      next: { revalidate: REVALIDATE_SECONDS },
      signal,
    });
    if (!res.ok) return null;
    return pickRecent(await res.json());
  } catch {
    // serverFetch reported a failed read; null leaves the strip out
    return null;
  }
}

/**
 * A row of business logos, each a link to its page. Renders nothing under
 * RECENT_MIN businesses. MEH-4619: also the «already here» row on each
 * /join/for/<type> page (rule of two: one strip, two callers).
 * @param {{ businesses: ReturnType<typeof pickRecent>, heading: string, testId: string }} props
 */
export function BusinessStrip({ businesses, heading, testId }) {
  if (businesses.length < RECENT_MIN) return null;
  const headingId = `${testId}-heading`;
  return (
    <section className="mb-14 sm:mb-20 text-center" data-testid={testId} aria-labelledby={headingId}>
      <p id={headingId} className="text-sm font-medium text-fg-muted mb-4">
        {heading}
      </p>
      <ul className="flex flex-wrap justify-center gap-4" data-testid={`${testId}-list`}>
        {businesses.map((biz) => (
          <li key={biz.id}>
            <BusinessLink
              href={producerPath(biz) || "/producers"}
              className="flex w-20 flex-col items-center gap-1.5 rounded-md focus-ring"
              data-testid={`${testId}-item`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- REUSES: ProducerCard.jsx:267, the logo through optimizeCloudinary */}
              <img
                src={optimizeCloudinary(biz.logo_url, { width: LOGO_PX })}
                alt=""
                width={56}
                height={56}
                loading="lazy"
                className="h-14 w-14 rounded-full border border-border bg-surface object-cover"
              />
              <span className="line-clamp-3 w-full break-words text-xs text-text">{biz.name}</span>
            </BusinessLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function RecentBusinesses() {
  const recent = await fetchStrip("sort=newest");
  // Under 3 businesses (or the API is down): no heading over a near-empty row.
  if (recent.length < RECENT_MIN) return null;
  const t = await getTranslations("join");
  return <BusinessStrip businesses={recent} heading={t("recent.heading")} testId="join-recent" />;
}
