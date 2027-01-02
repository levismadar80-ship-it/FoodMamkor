import { test, expect } from "./_cloudinary-stub";
import type { Page } from "@playwright/test";
import { hydrated } from "./_hydrated";

/**
 * Once a filter was tapped, the controls above the list stay where they are when
 * the list's answer arrives (issue 8593).
 *
 * On a search, the products row left while the list loaded and the row of tags
 * left when the answer was empty, so «מפה» moved up to 370 px under a finger
 * already on its way: the tap hit nothing and the visitor stayed on the list.
 *
 * The answer is held by the test and let go while the button is pressed down, so
 * the order of events does not depend on the machine. Both kinds of answer are
 * tried, businesses and none, because each moved the page in its own way.
 */

const PRODUCT = {
  id: "00000000-0000-4000-8000-000000000001", name: "לחם מחמצת לבדיקה", image_url: null,
  price_min: "30.00", price_max: "30.00", price_unit: null, variants: [],
  producer_id: "00000000-0000-4000-8000-000000000002", producer_name: "מאפייה לבדיקה",
  producer_slug: "tap-check", producer_city: "חיפה", can_add: false, in_stock: true,
};
/** A row of offers above the list too: with it the list once counted as jumping (CLS 0.25). */
const OFFERS = [{ kind: "event", id: "00000000-0000-4000-8000-000000000003", title: "סדנת לחם לבדיקה", producer_name: "מאפייה לבדיקה", city: "חיפה", date: null }];
const QUERY = "לחם";

/** The list's own request, not the counts of the filter sheet. */
const isList = (url: URL) =>
  url.pathname.endsWith("/producers") && !url.searchParams.has("facets") && url.searchParams.has("limit");

/** Holds every list answer from now on, until the returned function is called. */
async function holdList(page: Page, businesses: unknown[]) {
  let letGo = () => {};
  const gate = new Promise<void>((resolve) => { letGo = resolve; });
  let asked = 0;
  await page.route(isList, async (route) => {
    asked += 1;
    await gate;
    await route.fulfill({ json: businesses, headers: { "x-total-count": String(businesses.length) } });
  });
  return { letGo, asked: () => asked };
}

for (const [answer, empty] of [["no business", true], ["businesses", false]] as const) {
  for (const extra of ["", "&has_delivery=1"]) {
    test(`/producers?q=…${extra}: «map» takes a tap that began before the list answered with ${answer}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 760 });
      await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
      await page.route((url) => url.pathname.endsWith("/search/products"), (route) => route.fulfill({ json: [PRODUCT] }));
      await page.route((url) => url.pathname.endsWith("/search") && url.searchParams.has("offers"), (route) => route.fulfill({ json: { offers: OFFERS } }));
      const first = page.waitForResponse((r) => isList(new URL(r.url())) && r.ok());
      await page.goto(`/producers?q=${encodeURIComponent(QUERY)}${extra}`);

      const bar = page.getByTestId("bottom-nav");
      const map = bar.getByRole("link", { name: "מפה" });
      const skeleton = page.locator('[role="status"][data-card-grid]');
      await expect(map).toBeVisible();
      await expect(skeleton).toHaveCount(0);
      // The products belong to the words alone, so another filter hides the row at once.
      await expect(page.getByTestId("search-product-row")).toHaveCount(extra ? 0 : 1);
      await expect(page.getByTestId("search-offer-row")).toHaveCount(extra ? 0 : 1);

      const chips = page.getByTestId("producers-category-row").locator("button[data-roving-chip]");
      await hydrated(chips.nth(1), "category chip");
      // What the search itself found, given again for the category: never an empty «businesses».
      const found: unknown[] = await (await first).json();
      expect(found.length, "the search found no business to answer with").toBeGreaterThan(0);
      const list = await holdList(page, empty ? [] : found);
      await expect(chips.nth(1)).toBeInViewport({ ratio: 1 });
      await chips.nth(1).click();
      await expect.poll(list.asked).toBeGreaterThan(0);
      await expect(skeleton).toBeVisible();

      const chipTop = (await chips.nth(1).boundingBox())?.y;
      const mapBox = await map.boundingBox();
      const barTop = (await bar.boundingBox())?.y;
      expect(mapBox, "\"map\" has no box while the list loads").not.toBeNull();
      const box = mapBox!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      list.letGo();
      await expect(skeleton).toHaveCount(0);

      // The bar, not the link: a pressed link shrinks a little, which is not a move.
      expect.soft((await bar.boundingBox())?.y, "\"map\" moved when the answer arrived").toBeCloseTo(barTop ?? NaN, 0);
      expect.soft((await chips.nth(1).boundingBox())?.y, "the categories moved when the answer arrived").toBeCloseTo(chipTop ?? NaN, 0);
      await page.mouse.up();
      await expect(page.locator('[data-discovery-chrome-route="/map"]')).toBeAttached();
    });
  }
}
