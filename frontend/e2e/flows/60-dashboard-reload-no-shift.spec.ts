import type { Route } from "@playwright/test";
import { test, expect, type Page } from "./_cloudinary-stub";
import { signInAs } from "./_real-session";
import { MONTH_SUMMARY_ZERO } from "./_month-summary-stub";

/**
 * Spec:     60-dashboard-reload-no-shift
 * Purpose:  MEH-4112 — a reload of the dashboard home, scrolled to the bottom
 *           on a phone, does not push the «התנתקות» row and the footer out of
 *           view when the overview arrives. The browser restores the scroll
 *           before the overview's reads answer; the loading line under it was
 *           one screen tall, so the row and the footer sat in view, and the
 *           overview pushed both down (CLS 0.299 at 897 ms, PR 5622's run).
 *           The fix hides everything marked data-after-page while a
 *           data-route-loader is on screen (globals.css), and the dashboard's
 *           loaders carry that marker.
 * Touches:  no backend. Every read the dashboard home makes is stubbed (the
 *           MEH-1968 stub rule: the subject is what the page draws while it
 *           waits, not what the server answers). The dashboard read is held
 *           1.5 s on the reload, past the phone project's ~0.7 s window in
 *           which Chromium marks every shift as input (_load-guard.ts).
 * Does NOT: run on WebKit: it has no `layout-shift` entries.
 * Shown failing: without data-route-loader on the page's loading line, the
 *           CLS assertion below goes red (PR body).
 * History:  MEH-4112 (creation).
 */

const json = (r: Route, status: number, body: unknown) =>
  r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const PRODUCER = {
  id: 7, name: "מאפיית שקד", status: "approved", city: "חיפה", phone: "050-1234567", phone_verified: true,
  short_description: "מאפייה שכונתית", description: "מאפייה שכונתית קטנה בלב חיפה",
  images: [], products: [{ id: 1, name: "חלה" }], categories: [{ id: 2, name: "לחמים ואפייה" }],
  locations: [{ id: 1, kind: "branch", is_primary: true, lat: 32.08, lng: 34.78, opening_hours: "א-ה 09:00-17:00" }],
  has_physical_location: true, offers_delivery: false, delivery_areas: [], slug: "shaked",
};

/** The dashboard read answers after `delay` ms; every other read at once. */
async function stubDashboard(page: Page, delay: { ms: number }) {
  await signInAs(page, "producer");
  await page.route("**/producers/me/order-settings", (r) => json(r, 404, { detail: "Not Found" }));
  await page.route("**/producers/me/billing/summary", (r) => json(r, 200, MONTH_SUMMARY_ZERO));
  await page.route("**/producers/me/product-orders**", (r) => json(r, 200, { orders: [], total: 0 }));
  await page.route("**/auth/me", (r) => json(r, 200, { id: 42, email: "owner@example.com", name: "שקד", role: "producer", producer_id: 7 }));
  await page.route("**/users/me/favorites", (r) => json(r, 200, []));
  await page.route("**/producers/me/dashboard", async (r) => {
    if (delay.ms) await new Promise((done) => setTimeout(done, delay.ms));
    await json(r, 200, { producer: { id: 7, name: PRODUCER.name, slug: PRODUCER.slug, status: "approved", availability_state: "accepting_orders", vacation_until: null }, stats: {} });
  });
  await page.route("**/producers/me/analytics**", (r) =>
    json(r, 200, { profile_views: { total: 3, last_7d: 1 }, whatsapp_clicks: { total: 1, last_7d: 0 }, contact_clicks: { total: 0, last_7d: 0 },
      average_rating: null, total_reviews: 0, conversion_rate: "0%", top_cities: [], follower_count: 0, new_followers_this_week: 0 }));
  await page.route("**/producers/me", (r) => json(r, 200, PRODUCER));
}

test.describe("MEH-4112 the dashboard after a reload", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project (engine and device), not the page: only Chromium reports layout shifts, and the shift is the phone's
  test.skip(({ browserName, isMobile }) => browserName !== "chromium" || !isMobile, "Chromium phone only: layout-shift entries, phone layout");

  test("scrolled to the bottom, the overview's arrival does not push the footer", async ({ page }) => {
    const delay = { ms: 0 };
    await stubDashboard(page, delay);
    // Every layout shift of the document, not counting the ones Chromium marks as input.
    await page.addInitScript(() => {
      const w = window as unknown as { __shifts: number[] };
      w.__shifts = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
          if (!e.hadRecentInput) w.__shifts.push(e.value);
        }
      }).observe({ type: "layout-shift", buffered: true });
    });

    await page.goto("/producer/dashboard");
    await expect(page.getByTestId("producer-overview")).toBeVisible({ timeout: 15_000 });
    const footer = page.getByTestId("dashboard-footer");
    await footer.scrollIntoViewIfNeeded();
    // Control: the footer is in view before the reload, so the reload restores a scroll that shows it.
    await expect(footer).toBeInViewport();

    delay.ms = 1500;
    await page.reload();
    // While the dashboard read is held: the loading line shows, the page is
    // still scrolled (the restore happened), and nothing below the page is drawn.
    await expect(page.locator("[data-route-loader]").first()).toBeAttached();
    await expect.poll(() => page.evaluate(() => window.scrollY), { message: "the reload restored a scroll" }).toBeGreaterThan(0);
    await expect(footer).toBeHidden();
    await expect(page.getByTestId("dashboard-mobile-logout")).toBeHidden();
    await expect(page.getByTestId("producer-overview")).toBeVisible({ timeout: 15_000 });
    // The shifts that follow the overview's arrival land within a few frames.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 300)))));
    const shifts = await page.evaluate(() => (window as unknown as { __shifts: number[] }).__shifts);
    const total = shifts.reduce((a, b) => a + b, 0);
    expect(total, `layout shifts after the reload: ${JSON.stringify(shifts)}`).toBeLessThan(0.1);
  });
});
