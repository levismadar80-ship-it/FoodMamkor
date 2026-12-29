/**
 * Module:   _long-product-list
 * Purpose:  The demo business's page with a long product list: the real
 *           answer of GET /producers/{id} with 12 rows added on the way to the
 *           page, so the list folds on every target a run reads.
 * Does NOT: write a product anywhere. Why the answer is added to and not
 *           mocked: the header of 47-products-show-all.spec.ts.
 * Related:  47-products-show-all.spec.ts, 69-viewport-parity.spec.ts.
 * History:  MEH-3021 (creation, inside 47) · MEH-4467 (own file: 69 opened a
 *           shop that only a freshly seeded database has, and staging answered 404).
 */
import type { APIRequestContext, Page, Route } from "@playwright/test";

import { expect } from "./_cloudinary-stub";
import type { FeedProducer } from "./_producer-fixture";

export const SYNTHETIC = 12;
/** `DEMO_SLUG` in backend/scripts/seed_demo_business.py. */
const DEMO_SLUG = "ruach-hasadeh";

type Product = { id: string; name: string; image_url: string | null; price_min: number };

export function syntheticProducts(): Product[] {
  return Array.from({ length: SYNTHETIC }, (_, i) => ({
    id: `e2e-meh3021-${i + 1}`,
    name: `מוצר בדיקה ${i + 1}`,
    // No photo on any of them: photo-first ordering would otherwise move them
    // around the real rows and the deep-link target's position would depend
    // on the seed.
    image_url: null,
    price_min: 10 + i,
    price_max: null,
    description: null,
  })) as Product[];
}

/** Real payload + synthetic rows. The page then sees the full list. */
export async function serveLongList(page: Page, producer: FeedProducer): Promise<void> {
  const exact = new RegExp(`/api/producers/${producer.id}(\\?.*)?$`);
  await page.route(exact, async (route: Route) => {
    const real = await route.fetch();
    const body = await real.json();
    body.products = [...(body.products || []), ...syntheticProducts()];
    await route.fulfill({ response: real, json: body });
  });
}

export async function longListProducer(request: APIRequestContext): Promise<FeedProducer> {
  // MEH-3435: "any approved business" picked the lowest id in the feed, which
  // can be a business another spec creates and removes mid-run — the detail
  // fetch then answered 404. The seeded demo business (DEMO_SLUG in
  // backend/scripts/seed_demo_business.py, seeded by
  // scripts/e2e/start-local-backend.sh and on staging) is never removed.
  // The seed has a stable slug. Fetch just that business rather than paging
  // the shared directory on every repeat of the desktop and mobile suites.
  const response = await request.get(`/api/producers/by-slug/${DEMO_SLUG}`);
  expect(response.status(), `Lookup of seeded business ${DEMO_SLUG}`).toBe(200);
  const detail: FeedProducer = await response.json();
  expect(detail.slug).toBe(DEMO_SLUG);
  expect(detail.id).toMatch(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);
  return detail;
}
