/**
 * Module:   golden/public-page
 * Purpose:  Wait for a write to reach a business's public page, within the
 *           cache window the page is built to have, instead of expecting it on
 *           the first load.
 * Why:      The public business page is rendered on the server from fetches
 *           cached for 60 s (`next: { revalidate: 60 }`,
 *           app/[locale]/[slug]/page.js), and the browser does not refetch
 *           seeded data (useProducerData). A product or review created seconds
 *           earlier is therefore missing on the first load by design. The
 *           first golden run on staging (11/12/2026, run 48678457947) failed
 *           both such checks for this reason alone; every API step had passed.
 *           Next serves the stale copy once after expiry and rebuilds in the
 *           background, so reloading until it shows is the correct wait.
 * Does NOT: shorten the cache, or prove freshness faster than the window.
 * Related:  e2e/golden/01-g1-products.spec.ts, 06-c1-customer.spec.ts
 * History:  MEH-2892 (first staging run).
 */
import { expect, type Locator, type Page } from "@playwright/test";

/** The page's 60 s revalidate, then one stale serve while Next rebuilds it
 * (~120 s worst case): 150 s is that window with room, not a runner-speed
 * budget. `/producers/by-slug` sets no Cache-Control, so no edge window adds. */
export const PUBLIC_PAGE_FRESHNESS_MS = 150_000;

export async function expectOnPublicPage(
  page: Page,
  url: string,
  target: (page: Page) => Locator,
): Promise<void> {
  await expect(async () => {
    // toPass checks its bound between attempts only, so cap each load too.
    await page.goto(url, { timeout: 30_000 });
    await expect(target(page)).toBeVisible({ timeout: 5_000 });
  }).toPass({ intervals: [10_000], timeout: PUBLIC_PAGE_FRESHNESS_MS });
}
