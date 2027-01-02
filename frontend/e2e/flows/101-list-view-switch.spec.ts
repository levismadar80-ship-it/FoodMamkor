import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";
import { fingerDrag } from "./_real-touch";
import { cardBadges } from "../../lib/badges";
import type { ProducerSummary } from "../../types/entities";

/**
 * MEH-4467 (Sapir 28/12/2026): on a phone the line above a list of businesses
 * chooses two cards in a row or one large card, with one button (31/12); the
 * map is the bottom bar's.
 * WHAT IT CHECKS, in a real layout (BusinessListBar.test.jsx has the logic):
 *  1. The choice is painted on the first frame of the next page: a list that
 *     starts with two and turns into one would move under the finger.
 *  2. Once the line has scrolled away «מפה» is still at hand, once: the tab of
 *     the bottom bar, which opens this list's map.
 *  3. From the map, Back returns to the same place and a view button to the list.
 *  4. On the large card a finger brings in a product with its name and price,
 *     clear of the dots, and a tap still opens the business.
 *  5. With no results the sheet's line is a message, so the list has its own link.
 */
const PHONE = { width: 390, height: 760 };
test.use({ viewport: PHONE });

const columns = (page: import("@playwright/test").Page, grid: string) =>
  page.getByTestId(grid).evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name === "desktop", "the switch is on phones only");
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
});

test("the large card is kept from the list to home, from the first paint", async ({ page }) => {
  await page.goto("/producers");
  const large = page.getByTestId("list-view-toggle");
  await hydrated(large, "large view button");
  expect(await columns(page, "producers-grid")).toBe(2);
  await large.click();
  await expect.poll(() => columns(page, "producers-grid")).toBe(1);
  const photo = (await page.getByTestId("producer-card-media").first().boundingBox())!;
  expect(photo.width / photo.height).toBeCloseTo(4 / 3, 1);
  expect(photo.width).toBeGreaterThan(PHONE.width * 0.85);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // Before any script of the page ran: the server's HTML is already one in a row.
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator("html")).toHaveAttribute("data-card-view", "large");
  await expect(page.getByTestId("home-producers-grid")).toBeAttached();
  expect(await columns(page, "home-producers-grid")).toBe(1);
});

test("one «מפה» stays at hand once the line has scrolled away, and Back returns to the same place", async ({ page }) => {
  await page.goto("/producers");
  const bar = page.getByTestId("bottom-nav");
  const atHand = bar.getByRole("link", { name: "מפה" });
  await hydrated(page.getByTestId("list-view-toggle"), "view button");
  await page.evaluate(() => window.scrollTo(0, 1200));
  await expect(page.getByTestId("list-view-switch")).not.toBeInViewport();
  await expect(page.getByTestId("producers-map-link")).toBeHidden(); // the wide screens' button
  await expect(atHand).toBeInViewport();
  const before = await page.evaluate(() => window.scrollY);
  await atHand.click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/map");
  // The phone's own Back returns to the same place; the button is a link to the list.
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/producers");
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(120);
  await page.goForward();
  await page.getByTestId("map-bottom-sheet").getByTestId("list-view-toggle").click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/producers");
});

test("a finger on the large card brings in a product with its name and price", async ({ page, request }) => {
  const rows = await (await request.get("/api/producers?limit=100")).json();
  const long = "לחם מחמצת כפרי עם אגוזים ודבש מהגליל העליון";
  const image_url = "https://res.cloudinary.com/demo/image/upload/bread.jpg";
  let asked = 0;
  await page.route("**/api/search/card-products", async (route) => {
    asked += 1;
    await route.fulfill({
      json: rows.map((row: { id: string }) => ({ producer_id: row.id, producer_name: "מאפייה", products: [{ id: row.id, name: long, image_url, price_min: "25", variants: [] }] })),
    });
  });
  await page.addInitScript(() => localStorage.setItem("meh_card_view", "large"));
  // It has badges, which must give their place to the product's name and price. It
  // is searched for by name: businesses that earlier tests opened come first in the
  // list, and can fill its first page with cards that have none.
  const badged = rows.find((row: ProducerSummary) => row.images?.some(Boolean) && cardBadges(row, new Date()).length > 0);
  expect(badged, "a business with a photo and a badge").toBeTruthy();
  await page.goto(`/producers?q=${encodeURIComponent(badged.name)}`);
  // Held by its address: the cards get their rows of photos in no fixed order, so
  // «the first card with a row» can become another card in the middle of the test.
  const address = await page.getByTestId("producer-card").filter({ has: page.getByTestId("card-photo-product") }).filter({ has: page.getByTestId("card-badge-strip") }).first().locator("a[href]").first().getAttribute("href");
  const card = page.getByTestId("producer-card").filter({ has: page.locator(`a[href="${address}"]`) });
  const strip = card.getByTestId("card-photo-swipe");
  await expect(strip).toBeVisible();
  await strip.scrollIntoViewIfNeeded();
  const badges = card.getByTestId("card-badge-strip");
  await expect(badges).toBeVisible();
  const start = (await strip.boundingBox())!;
  const y = start.y + start.height / 2;
  // On a Hebrew page the next photo waits on the left: the finger goes right, past
  // the half, because one that stops before it goes back to the photo it was on.
  const real = await fingerDrag(page, { x: start.x + start.width * 0.15, y }, 0, start.width * 0.7);
  // WebKit in Playwright has no real finger, so there the strip is scrolled.
  // eslint-disable-next-line playwright/no-conditional-in-test -- gated on the engine, which the page cannot move; what is checked after it is the same
  if (!real) await strip.evaluate((el) => el.scrollTo({ left: -el.clientWidth, behavior: "instant" }));
  await expect.poll(() => strip.evaluate((el) => Math.round(Math.abs(el.scrollLeft)) - el.clientWidth), "one whole photo further").toBe(0);
  await expect(badges).toBeHidden();
  const label = card.getByTestId("card-photo-product");
  await expect(label).toBeInViewport();
  await expect(label).toContainText("25");
  // A long name is cut, not the price, and the label stays off the dots.
  const [pill, dots, photo] = [(await label.boundingBox())!, (await card.getByTestId("card-photo-dots").boundingBox())!, (await strip.boundingBox())!];
  expect(pill.x).toBeGreaterThan(dots.x + dots.width);
  expect(pill.x + pill.width).toBeLessThanOrEqual(photo.x + photo.width);
  expect(asked, "one answer serves every card").toBe(1);
  await strip.click();
  await expect.poll(() => new URL(page.url()).pathname).not.toBe("/producers"); // /producer/<id>, or the business's own address
});

test("a map with nothing to show still leads to the list", async ({ page }) => {
  // The empty answer is given here: the real search also asks Google what the
  // words mean, so letters like these can find something on some days (as in 16).
  const answered: (string | null)[] = [];
  await page.route(/\/producers\?/, (route) => {
    const asked = new URL(route.request().url()).searchParams;
    if (route.request().resourceType() === "document" || asked.has("_rsc") || !asked.has("q")) return route.fallback();
    answered.push(asked.get("q"));
    return route.fulfill({ json: [], headers: { "x-total-count": "0", "access-control-expose-headers": "x-total-count" } });
  });
  await page.goto("/map?q=zzzxxxqqq");
  await expect(page.getByTestId("sheet-filtered-zero")).toBeVisible();
  // The wide screen has the same link in its side panel, not drawn here.
  const link = page.getByTestId("map-matching-list").filter({ visible: true });
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute("href", /^\/producers\?q=zzzxxxqqq/);
  expect(answered, "the empty answer came from this test").toContain("zzzxxxqqq");
});
