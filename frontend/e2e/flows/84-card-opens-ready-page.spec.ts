import { test, expect } from "./_cloudinary-stub";
import type { Page, Request } from "@playwright/test";

/**
 * A business page fetched ahead opens on the tap itself, with no wait for the
 * server (lib/use-card-prefetch.js, Sapir 23/12).
 *
 * HOW. Once the card's page has arrived, every further page request to the
 * site is held. A tap that still needs the server then never opens, so the
 * check needs no clock. Which cards are fetched, nothing
 * before the visitor scrolls, the cap and data saver:
 * __tests__/UseCardPrefetch.test.jsx.
 */

/** The whole page, not one of the light parts Next asks for by name. */
const isWholePage = (req: Request) => {
  const h = req.headers();
  return h["rsc"] === "1" && !h["next-router-segment-prefetch"];
};
const pathOf = (href: string) => new URL(href, "http://x").pathname;

const cards = (page: Page) => page.getByTestId("producer-card");

/** Paths whose whole page has fully arrived. */
function wholePages(page: Page) {
  const asked: string[] = [];
  const arrived = new Set<string>();
  page.on("request", (req) => { if (isWholePage(req)) asked.push(pathOf(req.url())); });
  page.on("requestfinished", (req) => { if (isWholePage(req)) arrived.add(pathOf(req.url())); });
  return { asked, arrived };
}

async function holdTheServer(page: Page) {
  await page.route((url) => url.searchParams.has("_rsc"), () => {});
}

const opened = (page: Page) => expect(page.locator("#section-images").filter({ visible: true })).toHaveCount(1);

/** A finger swipes until the page has hydrated and asked for the card nearest
 *  the middle. Without the touchmove the scroll counts as the page's own. */
async function swipeUntilAsked(page: Page, asked: string[]) {
  let step = 0;
  await cards(page).first().evaluate((el) => scrollTo(0, el.getBoundingClientRect().top + scrollY - 200));
  await expect.poll(async () => {
    step = 1 - step;
    await page.evaluate((dy) => {
      document.body.dispatchEvent(new Event("touchmove", { bubbles: true }));
      scrollBy(0, dy);
    }, step ? 1 : -1);
    return asked.length;
  }, { intervals: [500] }).toBeGreaterThan(0);
}

/** The mouse comes to rest on the first card. */
async function hoverUntilAsked(page: Page, asked: string[]) {
  await expect.poll(async () => {
    await page.mouse.move(0, 0);
    await cards(page).first().hover();
    return asked.length;
  }, { intervals: [500] }).toBeGreaterThan(0);
}

const approach = (isMobile: boolean) => (isMobile ? swipeUntilAsked : hoverUntilAsked);

test("the card opens its page while the server does not answer", async ({ page, isMobile }) => {
  const { asked, arrived } = wholePages(page);
  await page.goto("/producers", { waitUntil: "load" });
  await expect(cards(page).first()).toBeVisible();

  await approach(isMobile)(page, asked);
  await expect.poll(() => arrived.has(asked[0])).toBe(true);

  await holdTheServer(page);
  const card = cards(page).filter({ has: page.locator(`a[href^="${asked[0]}"]`) }).first();
  await card.getByTestId("producer-card-media").click();
  await opened(page);
  expect(pathOf(page.url())).toBe(asked[0]);
});
