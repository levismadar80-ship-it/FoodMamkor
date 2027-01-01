// @ts-check
/**
 * Module:   pricing-today
 * Purpose:  The price list's copy values for a page the server prerenders
 *           (MEH-3180). Under cacheComponents a clock read while prerendering
 *           must sit in "use cache", or the build fails on `new Date()`
 *           (blocking-prerender-current-time). The build is therefore the
 *           guard: a server page that calls pricingCopyValues() with no list
 *           does not build.
 * Does NOT: hold a number or choose the rule (lib/pricing.js does).
 * Related:  app/[locale]/page.js fetchFirstPaint (the same pattern).
 * History:  MEH-3180 (creation, 23/12/2026).
 */
import { cacheLife } from "next/cache";
import { israelToday } from "@/lib/israel-date";
import { comingPrices, currentPriceList, launchEnd, pricingCopyValues } from "@/lib/pricing";

/**
 * The ICU values of the list in force today. Re-read every 15 minutes, and a
 * copy older than an hour is never served. The page around it may be up to an
 * hour old too, so a new price list shows everywhere within about two hours
 * of its first Israel midnight.
 * @returns {Promise<ReturnType<typeof pricingCopyValues>>}
 */
export async function pricingCopyValuesToday() {
  "use cache";
  cacheLife({ stale: 300, revalidate: 900, expire: 3600 });
  return pricingCopyValues(currentPriceList());
}

/**
 * What the next price list changes, or null when none is set (business terms §4).
 * @param {boolean} bagsOn `rescueBagsEnabled()`
 */
export async function comingPricesToday(bagsOn) {
  "use cache";
  cacheLife({ stale: 300, revalidate: 900, expire: 3600 });
  // eslint-disable-next-line no-restricted-syntax -- runs only on the server, inside "use cache"; the browser gets the answer, not the clock
  return comingPrices(israelToday(), bagsOn);
}

/** The last day of the launch period while the price page has to show it, or null. */
export async function launchEndToday() {
  "use cache";
  cacheLife({ stale: 300, revalidate: 900, expire: 3600 });
  // eslint-disable-next-line no-restricted-syntax -- as in comingPricesToday
  return launchEnd(israelToday());
}
