import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";

/**
 * MEH-107 — Calendar View on /events.
 * The toggle swaps between list and calendar modes; the calendar
 * always shows the current-month grid with day cells ≥ 44×44 for touch.
 */
const CALENDAR_URL = `/events?city=${encodeURIComponent("תל אביב")}`;

test.describe("Calendar view on /events", () => {
  // Mock the /events API so CalendarView renders regardless of DB state.
  // Without this, an empty response hits the events.length === 0 branch and
  // CalendarView is never mounted — role="grid" aria-label="לוח שנה" never appears.
  // MEH-2233: an unfiltered /events arrival now renders the server's list and
  // makes no browser request, so the stub would never be hit. A ?city= arrival
  // still fetches in the browser, which keeps this spec independent of the DB.
  test.beforeEach(async ({ page }) => {
    await page.route("**/api/events**", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify([
          {
            id: 1,
            title: "אירוע בדיקה",
            event_date: "2026-05-15",
            event_time: null,
            city: "תל אביב",
            category: "סדנה",
            price: 0,
            producer_name: "חוות בדיקה",
            image_url: null,
            description: null,
          },
        ]),
      })
    );
  });

  test("toggle swaps to calendar mode and renders the grid", async ({ page }) => {
    await page.goto(CALENDAR_URL);
    await page.waitForLoadState("domcontentloaded");
    // View-mode tablist is always rendered (not data-dependent) — explicit wait
    // avoids flaky getByRole assertions if React hydration is still settling.
    await expect(page.locator('[role="tablist"][aria-label="מצב תצוגה"]')).toBeVisible({ timeout: 20_000 });

    const listTab = page.getByRole("tab", { name: "רשימה", exact: true });
    const calendarTab = page.getByRole("tab", { name: "לוח שנה", exact: true });

    await expect(listTab).toBeVisible();
    await expect(calendarTab).toBeVisible();
    await expect(listTab).toHaveAttribute("aria-selected", "true");

    // The tabs are server HTML: a click before React owns them is dropped.
    await hydrated(calendarTab, "the calendar tab");
    await calendarTab.click();

    await expect(calendarTab).toHaveAttribute("aria-selected", "true");
    const grid = page.getByRole("grid", { name: "לוח שנה" });
    await expect(grid).toBeVisible();

    await expect(page.getByRole("button", { name: "חודש קודם" })).toBeVisible();
    await expect(page.getByRole("button", { name: "חודש הבא" })).toBeVisible();
  });

  test("day cells meet the 44px touch target", async ({ page }) => {
    await page.goto(CALENDAR_URL);
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator('[role="tablist"][aria-label="מצב תצוגה"]')).toBeVisible({ timeout: 20_000 });
    const calendarTab = page.getByRole("tab", { name: "לוח שנה", exact: true });
    // Dropped on WebKit in run 51138287766: the click came before hydration.
    await hydrated(calendarTab, "the calendar tab");
    await calendarTab.click();
    // Said on its own: in run 51896668882 (26/12, WebKit, once) the grid never came, and nothing told a lost press from a list that was not read.
    await expect(calendarTab, "the press on the calendar tab was taken").toHaveAttribute("aria-selected", "true");

    const grid = page.getByRole("grid", { name: "לוח שנה" });
    await expect(grid).toBeVisible();

    // Day cells are the only buttons inside the grid that carry aria-pressed.
    const dayCell = grid.locator("button[aria-pressed]").first();
    await expect(dayCell).toBeVisible();
    const box = await dayCell.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  });
});

// MEH-2400 — the breadcrumb's first crumb ("בית") is a real pointer target:
// 24×24 CSS px minimum (WCAG 2.5.8). The vitest cell pins the Tailwind
// utilities; this one measures the rendered box, so a purge or a config change
// that stops producing the box goes red here. Before the fix the 27/10 sweep
// measured this exact element at 20×20 on /events at 375 and 1440. Both
// Playwright projects (desktop 1440, mobile Pixel 5 at 393) run this spec, so both
// widths are measured on every CI run.
// MEH-2668: #3973 (MEH-2653) removed the breadcrumb from the /events LIST on
// purpose, so the guard moved off it. MEH-3080 (15/12): a page right under home
// draws no trail, so it runs on a search of /producers («בית › כל בתי העסק»),
// which needs no fixture data and no session. The trail is desktop only.
test.describe("Breadcrumb target size (MEH-2400) — on a /producers search", () => {
  test("the first crumb renders at least 24×24", async ({ page }, testInfo) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move: the trail is lg-only (Breadcrumb.jsx)
    test.skip(testInfo.project.name !== "desktop", "the breadcrumb is desktop only");
    await page.goto("/producers?q=%D7%9C%D7%97%D7%9D");
    const crumb = page.getByTestId("breadcrumb-nav").getByRole("link").first();
    await expect(crumb).toBeVisible({ timeout: 20_000 });
    const box = await crumb.boundingBox();
    expect(box, "crumb has a box").not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(24);
    expect(box!.height).toBeGreaterThanOrEqual(24);
  });
});
