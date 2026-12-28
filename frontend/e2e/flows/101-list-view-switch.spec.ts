import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";

/**
 * MEH-4467 (Sapir 28/12/2026): on a phone the line above a list of businesses
 * chooses two cards in a row, one large card, or the map.
 * WHAT IT CHECKS, in a real layout (BusinessListBar.test.jsx has the logic):
 *  1. The choice is painted on the first frame of the next page: a list that
 *     starts with two and turns into one would move under the finger.
 *  2. «מפה» floats over the list only after the line has scrolled away, clear of
 *     the bottom bar.
 *  3. From the map, Back returns to the same place and a view button to the list.
 *  4. With no results the sheet's line is a message, so the list has its own link.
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
  const large = page.locator('[data-view-option="large"]');
  await hydrated(large, "large view button");
  expect(await columns(page, "producers-grid")).toBe(2);
  await large.click();
  await expect.poll(() => columns(page, "producers-grid")).toBe(1);
  const photo = (await page.getByTestId("producer-card-media").first().boundingBox())!;
  expect(photo.width / photo.height).toBeCloseTo(4 / 3, 1);
  expect(photo.width).toBeGreaterThan(PHONE.width * 0.85);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  // Before any script of the page ran: the server's HTML is already one in a row.
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator("html")).toHaveAttribute("data-card-view", "large");
  await expect(page.getByTestId("home-producers-grid")).toBeAttached();
  expect(await columns(page, "home-producers-grid")).toBe(1);
});

test("«מפה» floats once the line has scrolled away, and Back returns to the same place", async ({ page }) => {
  await page.goto("/producers");
  const floating = page.getByTestId("producers-map-link");
  await hydrated(page.getByTestId("list-view-map"), "map link");
  await expect(floating).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, 1200));
  await expect(floating).toBeVisible();
  const [pill, bar] = [(await floating.boundingBox())!, (await page.getByTestId("bottom-nav").boundingBox())!];
  expect(pill.y + pill.height).toBeLessThan(bar.y);
  const before = await page.evaluate(() => window.scrollY);
  await floating.click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/map");
  // The phone's own Back returns to the same place; the button is a link to the list.
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/producers");
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(120);
  await page.goForward();
  await page.getByTestId("map-bottom-sheet").locator('[data-view-option="two"]').click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/producers");
});

test("a map with nothing to show still leads to the list", async ({ page }) => {
  await page.goto("/map?q=zzzxxxqqq");
  await expect(page.getByTestId("sheet-filtered-zero")).toBeVisible();
  // The wide screen has the same link in its side panel, not drawn here.
  const link = page.getByTestId("map-matching-list").filter({ visible: true });
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute("href", /^\/producers\?q=zzzxxxqqq/);
});
