// @ts-check
/**
 * Module:   RecentBusinesses
 * Purpose:  On /join, the logos of the businesses that joined last, each a
 *           link to its live page: proof the site is alive and a real page to
 *           look at (QuickFood shows its newest stores the same way). Fully
 *           automatic, nobody marks anything (Sapir 14/12).
 * Touches:  nothing itself; lib/join-recent.js reads the list.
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
import { optimizeCloudinary } from "@/lib/cloudinary";
import { RECENT_MIN, fetchStrip } from "@/lib/join-recent";
import { producerPath } from "@/lib/producer-path";
import { surfaceLook } from "@/components/ui/surface-look";

const LOGO_PX = 112;

/**
 * A row of business logos, each a link to its page. Renders nothing under
 * RECENT_MIN businesses. MEH-4619: also the «already here» row on each
 * /join/for/<type> page (rule of two: one strip, two callers).
 * @param {{ businesses: ReturnType<typeof import("@/lib/join-recent").pickRecent>, heading: string, testId: string }} props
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
                className={`${surfaceLook("white", "round")} h-14 w-14 object-cover`}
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
