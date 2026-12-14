/**
 * Module:   73-back-to-business-page-place.spec
 * Purpose:  MEH-2863 — Back from an event to the business page it was opened
 *           from returns to the same place on that page, within 80 px, on a
 *           phone and on a desktop. It also stays there a second later, so a
 *           late layout change cannot move the reader after the first frame.
 * Does NOT: cover Back after a full reload of the event page (a reload drops
 *           every kept page; the browser restores the scroll on its own), or
 *           the list pages (flows/58-back-keeps-the-list.spec.ts).
 * Related:  next.config.js (`cacheComponents`: the business page stays alive
 *           while the event page is open), flows/58-back-keeps-the-list.spec.ts,
 *           backend/scripts/seed_demo_business.py (the seeded business and its
 *           upcoming event).
 * History:  MEH-2863. Measured 09/11 on staging before the keep-alive change:
 *           Back left desktop at 57 px (was 2452) and the phone at 4460 (was
 *           3395). Measured again 14/12 on production in Chromium at 1280 and
 *           500 px: the page came back where it was. This spec holds that, in
 *           the mobile and desktop projects and in the nightly WebKit run.
 */
import { test, expect } from "./_cloudinary-stub";
import { stableCatalog } from "./_stable-catalog";

/** The card's DoD: «הגלילה בטווח של ±80px מהמקור». */
const TOLERANCE_PX = 80;
/** Below this the event link sits near the top, and a reset to 0 would pass. */
const MIN_START_Y = 300;

type EventRow = { id: string; owner_kind?: string; owner_slug?: string | null; title?: string };

let target: { slug: string; eventId: string } | null = null;

test.beforeAll(async ({ request }) => {
  const res = await request.get("/api/events");
  expect(res.ok(), `GET /api/events → ${res.status()}`).toBe(true);
  const rows = stableCatalog((await res.json()) as EventRow[]);
  const row = rows.find((r) => r.owner_kind === "producer" && r.owner_slug);
  // The seed always has one (seed_demo_business.py, DEMO_EVENT): no row is a
  // broken backend, never a reason to skip.
  expect(row, "a business with an upcoming event in GET /api/events").toBeTruthy();
  target = { slug: String(row!.owner_slug), eventId: String(row!.id) };
});

test("Back from an event returns to the same place on the business page", async ({ page }) => {
  const { slug, eventId } = target!;
  await page.goto(`/${slug}`);
  await expect(page.locator("main h1").first()).toBeVisible();

  // The business page lists its upcoming events; open one from the middle of
  // the screen, the way a reader would after scrolling down to it.
  const link = page.locator(`main a[href$="/events/${eventId}"]`).first();
  await expect(link).toBeAttached({ timeout: 15_000 });
  await link.evaluate((el) => el.scrollIntoView({ block: "center" }));
  // Let the page finish moving (images, the map box) before reading the place.
  await expect
    .poll(async () => {
      const a = await page.evaluate(() => Math.round(window.scrollY));
      await page.waitForTimeout(250);
      const b = await page.evaluate(() => Math.round(window.scrollY));
      return a === b ? b : -1;
    }, { timeout: 10_000 })
    .toBeGreaterThan(-1);
  const before = await page.evaluate(() => Math.round(window.scrollY));
  expect(before, "the event link must sit far enough down for the check to mean anything").toBeGreaterThan(MIN_START_Y);

  await link.click();
  await page.waitForURL((u) => u.pathname.endsWith(`/events/${eventId}`));
  await expect(page.locator("main h1").first()).toBeVisible();

  await page.goBack();
  await page.waitForURL((u) => u.pathname.endsWith(`/${slug}`));

  const offBy = () => page.evaluate((y) => Math.abs(Math.round(window.scrollY) - y), before);
  await expect.poll(offBy, { message: `scrollY after Back vs ${before}`, timeout: 5_000 }).toBeLessThanOrEqual(TOLERANCE_PX);
  // A second later it is still there: nothing that loads after Back moves her.
  await page.waitForTimeout(1_000);
  expect(await offBy(), `scrollY one second after Back vs ${before}`).toBeLessThanOrEqual(TOLERANCE_PX);
});
