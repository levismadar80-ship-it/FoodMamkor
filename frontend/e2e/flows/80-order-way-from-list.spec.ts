/**
 * Module:   80-order-way-from-list.spec.ts
 * Purpose:  MEH-3080: «משלוח» or «איסוף עצמי» chosen on the list is the way the
 *           order sheet opens on, at a business that offers both.
 * Touches:  the seeded business /delivery-days-demo, read only. No order is sent.
 * Does NOT: test a business's own delivery days (60-delivery-days-buyer.spec.ts),
 *           which sends real codes (5/hour per IP) and so cannot be burned in ×10
 *           together with these.
 * Related:  lib/chosen-way.js, components/public/OrderSheet.jsx
 */
import { test, expect } from "./_cloudinary-stub";
import { LOCAL_BACKEND, NO_LOCAL_BACKEND, MANY } from "./_delivery-days-shared";

/**
 * GET /producers is 120/minute per IP and the PR burn-in repeats this spec ×10
 * from one IP. Measured 23/12: a run spends about six (the server's own reads
 * count), so from the fifth repeat on some got 429 and an empty list.
 * REUSES: 57-order-journey.spec.ts CODE_REPEATS.
 */
const LIST_REPEATS = 3;

// eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);

for (const [way, filter] of [["משלוח", "has_delivery"], ["איסוף עצמי", "pickup_points"]] as const) {
  test(`«${way}» chosen on the list: the order sheet opens on it`, async ({ page }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's repeat index, not on the page
    test.skip(test.info().repeatEachIndex >= LIST_REPEATS, "the list route's 120/minute per IP");
    await page.addInitScript(() => window.localStorage.setItem("cookieConsent", "essential"));
    await page.goto(`/producers?${filter}=1`);
    await page.locator(`main a[href*="/${MANY.slug}"]`).first().click();
    await page.waitForURL(new RegExp(`/${MANY.slug}`));
    await page.getByTestId("order-add").first().click();
    await expect(page.getByTestId("order-bar-open")).toBeInViewport();
    await page.getByTestId("order-bar-open").click();
    const ways = page.getByTestId("order-sheet").getByTestId("order-sheet-fulfilment");
    await expect(ways.getByRole("radio", { name: way })).toHaveAttribute("aria-checked", "true");
  });
}
