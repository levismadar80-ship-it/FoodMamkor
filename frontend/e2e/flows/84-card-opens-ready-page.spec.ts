import { test, expect } from "./_cloudinary-stub";
import type { Page } from "@playwright/test";
import { cutPages } from "./_cut-pages";
import { hydrated } from "./_hydrated";

/**
 * A card opens its page after the network dropped while the list was read
 * (MEH-4467, 25/12).
 *
 * WHY. For two days a card's whole page was fetched before the tap
 * (lib/use-card-prefetch.js). When that fetch was cut, Next kept the half it
 * got, and the tap did nothing until a reload, with the network back. Which
 * cards are fetched ahead and when: __tests__/UseCardPrefetch.test.jsx.
 */

const card = (page: Page) => page.getByTestId("producer-card").first();

/** A finger swipes and the list rests. Without the touchmove the scroll counts as the page's own. */
async function swipe(page: Page) {
  await card(page).evaluate((el) => scrollTo(0, el.getBoundingClientRect().top + scrollY - 200));
  for (const dy of [1, -1]) {
    await page.evaluate((by) => {
      document.body.dispatchEvent(new Event("touchmove", { bubbles: true }));
      scrollBy(0, by);
    }, dy);
    // eslint-disable-next-line playwright/no-wait-for-timeout -- the wait is the subject: the fetch ahead starts when the list has rested 200 ms, and the cut ends 300 ms after its answer
    await page.waitForTimeout(1_500);
  }
}

/** The mouse rests on the card. */
async function hover(page: Page) {
  for (let i = 0; i < 2; i++) {
    await page.mouse.move(0, 0);
    await card(page).hover();
    // eslint-disable-next-line playwright/no-wait-for-timeout -- as in swipe()
    await page.waitForTimeout(1_500);
  }
}

test("the network dropped while the card was looked at: the tap opens its page", async ({ page, isMobile }) => {
  const net = await cutPages(page);
  await page.goto("/producers", { waitUntil: "load" });
  await hydrated(card(page), "the first card");
  await (isMobile ? swipe : hover)(page);

  await net.restore();
  await card(page).getByTestId("producer-card-media").click();

  await expect(page.locator("#section-images").filter({ visible: true })).toHaveCount(1, { timeout: 15_000 });
  expect((await net.seen()).whole, "control: the page came from the server, whole").toContain(new URL(page.url()).pathname);
});
