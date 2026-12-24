/**
 * Module:   golden/public-page
 * Purpose:  Wait for a write to reach a business's public page, within the
 *           cache window the page is built to have, instead of expecting it on
 *           the first load.
 * Why:      The public business page is rendered on the server from fetches
 *           cached for an hour (lib/producer-cache.js), and the browser does
 *           not refetch seeded data (useProducerData). The API drops that
 *           cache about 5 s after a save (services/page_revalidate.py), so a
 *           product or review created a moment earlier can be missing on the
 *           first load. Both checks failing together means that call does not
 *           arrive: on 21/12/2026 staging's login wall refused it (MEH-4758).
 * Does NOT: shorten the cache, or prove freshness faster than the window.
 * Related:  e2e/golden/01-g1-products.spec.ts, 06-c1-customer.spec.ts
 * History:  MEH-2892 (first staging run).
 */
import { expect, type Locator, type Page } from "@playwright/test";

/** Far more than the refresh needs (5 s, then one rebuild) and far less than
 * the hourly expiry, so a refresh that stopped working fails here. */
const PUBLIC_PAGE_FRESHNESS_MS = 150_000;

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
