import { test, expect } from "./_cloudinary-stub";
import type { Page, TestInfo } from "@playwright/test";
import { hydrated } from "./_hydrated";
// @ts-expect-error TS7016 — untyped JS module
import { israelToday } from "../../lib/israel-date";
// @ts-expect-error TS7016 — untyped JS module
import { EVENT_CATEGORIES, EXPERIENCE_CATEGORIES } from "../../lib/event-categories";

/**
 * MEH-3080 (Sapir 15/12, «יש הרבה חוסר תיאום… איך אף בדיקה לא עלתה על זה»):
 * the phone got one city control in the top bar, and the desktop kept four
 * forms of its own (home «עיר ומשלוח» opening another panel, a typed field on
 * /map, nothing on /producers). 69-viewport-parity compares the two widths,
 * but only inside <main>: the top bar, where the phone keeps its city button,
 * is out of it, and its allowlist had a row for each desktop city form.
 *
 * This spec is the cross-width check: on each discovery page, at the width the
 * project runs, there is exactly ONE visible city control, it opens the same
 * location dialog, and the dialog's title is the same on every page. Run under
 * both the desktop and the mobile project, it fails when either width grows a
 * second form or loses the shared one.
 */

const ROUTES = ["/", "/producers", "/map", "/events", "/experiences", "/group-buys"] as const;
/** Pages with no «סינון» to open: the desktop bar of /group-buys holds its one
 *  filter (the status chips) itself. */
const NO_SHEET: Record<"phone" | "desktop", readonly string[]> = {
  phone: [],
  desktop: ["/group-buys"],
};
/**
 * «סינון» on /events and /experiences exists only while the list has a row for
 * today, tomorrow or the weekend (EventsClient hasWhenChips). The backend's own
 * rows move in and out of those days: on 22/12 a staging experience did, and
 * the check that /experiences has no «סינון» went red with no code change. So
 * the browser's read of the list is answered here with one row: dated tomorrow
 * (still a shortcut day if Israel's midnight passes mid-test) and with a
 * category, so the sheet draws both its groups; or open to arrange, with none.
 */
const WHATS_ON = ["/events", "/experiences"] as const;
type WhatsOnRoute = (typeof WHATS_ON)[number];
async function openWithOneRow(page: Page, route: WhatsOnRoute, dated: boolean) {
  const [y, m, d] = israelToday().split("-").map(Number);
  const tomorrow = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  const category = (route === "/events" ? EVENT_CATEGORIES : EXPERIENCE_CATEGORIES)[0].key;
  const list = new RegExp(`/api${route}/?(?:\\?|$)`);
  await page.route(list, (r) => r.fulfill({ json: [{
    id: "00000000-0000-4000-8000-000000003080", producer_id: "00000000-0000-4000-8000-000000000001",
    producer_name: "עסק לבדיקה", title: "שורה לבדיקת הסינון", description: "", category: dated ? category : null,
    event_date: dated ? tomorrow : null, event_time: dated ? "20:00:00" : null, by_arrangement: !dated,
    city: "חיפה", location: null, price: 0, image_url: null, is_active: true, max_participants: null,
    registered_count: 0, spots_left: null, created_at: "2026-01-01T00:00:00Z",
  }] }));
  await page.goto(route);
  await expect(page.getByText("שורה לבדיקת הסינון").locator("visible=true").first()).toBeVisible();
}
const isWhatsOn = (route: string): route is WhatsOnRoute => (WHATS_ON as readonly string[]).includes(route);
const isDesktop = (info: TestInfo) => info.project.name === "desktop";

/** The one city control each width shows (DiscoveryEntryRow on desktop; on the phone the header button, or the hero row on the home page). */
function cityControl(page: Page, info: TestInfo) {
  return isDesktop(info)
    ? page.locator('[data-testid$="-bar-location"]:visible')
    : page.locator(':is([data-testid="header-home-location"],[data-testid="header-discovery-location"],[data-testid="home-entry-location"]):visible');
}

/** Retired desktop forms: none may come back beside the shared row. */
const LEGACY = ["#map-city-search-desktop", '[data-testid="home-location-control"]'];

/** Opens «סינון» on the page already loaded and checks it asks for no city. */
async function expectSheetWithoutCity(page: Page, info: TestInfo, route: string) {
  await expect(cityControl(page, info)).toHaveCount(1, { timeout: 20_000 });
  // eslint-disable-next-line playwright/no-conditional-in-test -- the branch is on this test's own route, width or project, never on what the page shows
  if (NO_SHEET[isDesktop(info) ? "desktop" : "phone"].includes(route)) {
    // eslint-disable-next-line playwright/no-conditional-expect -- the branch is on this test's own route, width or project, never on what the page shows
    await expect(page.getByRole("button", { name: /^סינון/ }).locator("visible=true"), "no «סינון» button: read this page's sheet here once it has one").toHaveCount(0);
    // eslint-disable-next-line playwright/no-conditional-expect -- the branch is on this test's own route, width or project, never on what the page shows
    await expect(page.locator("main").getByRole("combobox").locator("visible=true"), "a city or search field on the page itself").toHaveCount(0);
    return;
  }
  // eslint-disable-next-line playwright/no-conditional-in-test -- the branch is on this test's own route, width or project, never on what the page shows
  const trigger = isDesktop(info)
    ? page.getByRole("button", { name: /^סינון/ }).locator("visible=true").first()
    : page.getByTestId("header-discovery-filters").locator("visible=true");
  await hydrated(trigger, `${route} filter trigger`);
  await trigger.click();
  const panel = page.locator("#filter-sheet-panel");
  await expect(panel).toBeVisible();
  // Inputs only: the phone's sheet opens with the sort, a native <select>,
  // whose implicit role is combobox too.
  await expect(panel.locator('input[role="combobox"], input[type="search"], input[type="text"]'), "a city or search field inside «סינון»").toHaveCount(0);
  await expect(panel.getByText(/חיפוש לפי עיר/), "a city section inside «סינון»").toHaveCount(0);
}

test.describe("discovery pages: one city control, one dialog, at every width", () => {
  const titles = new Map<string, string>();

  for (const route of ROUTES) {
    test(`${route}: one city control opens the location dialog`, async ({ page }, info) => {
      await page.goto(route);
      const control = cityControl(page, info);
      await expect(control, "exactly one visible city control").toHaveCount(1, { timeout: 20_000 });
      for (const legacy of LEGACY) await expect(page.locator(`${legacy}:visible`), `retired control ${legacy}`).toHaveCount(0);
      await hydrated(control, `${route} city control`);
      await control.click();
      const dialog = page.locator('[role="dialog"][aria-labelledby="location-modal-title"]');
      await expect(dialog).toBeVisible();
      const title = (await page.locator("#location-modal-title").innerText()).trim();
      expect(title.length, "the dialog has a title").toBeGreaterThan(0);
      titles.set(route, title);
    });
  }

  // MEH-3080 review (15/12): with a city chosen, /producers desktop said it twice
  // (the row and a green city chip). The city is a control once per screen.
  for (const route of ["/producers", "/map"] as const) {
    test(`${route}: a chosen city is named by one control`, async ({ page }, info) => {
      const city = "תל אביב-יפו";
      await page.goto(`${route}?city=${encodeURIComponent(city)}`);
      const control = cityControl(page, info);
      await expect(control).toHaveCount(1, { timeout: 20_000 });
      await hydrated(control, `${route} city control`);
      await expect(control).toHaveAccessibleName(new RegExp(city));
      const named = page.getByRole("button", { name: new RegExp(city) }).locator("visible=true");
      await expect(named, `buttons naming ${city}`).toHaveCount(1);
    });
  }

  // MEH-3080 (Sapir 15/12, «שורה אחת, כמו בטלפון»): the desktop bar of
  // /producers is one row (city · «סינון» · categories); delivery day, «למתי?»
  // and the service chips live in «סינון» and the city dialog.
  test("/producers desktop: the filter bar is one row", async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- the phone keeps its scrolling rail
    test.skip(!isDesktop(info), "desktop layout");
    await page.goto("/producers");
    const control = cityControl(page, info);
    await expect(control).toHaveCount(1, { timeout: 20_000 });
    await expect(page.getByTestId("producers-category-row")).toBeVisible();
    const bottom = await page.getByTestId("producers-results-toolbar").evaluate((el) => el.getBoundingClientRect().top);
    const tops = await page.locator("main button:visible").evaluateAll((els, limit) =>
      els.map((el) => el.getBoundingClientRect()).filter((r) => r.top > 80 && r.top < limit && r.height > 0).map((r) => Math.round(r.top + r.height / 2)), bottom);
    expect(tops.length, "the bar has controls").toBeGreaterThan(3);
    expect(Math.max(...tops) - Math.min(...tops), `button centres: ${tops.join(",")}`).toBeLessThanOrEqual(8);
  });

  // MEH-3080 (Sapir 15/12, «יש כאן כפילות… איך הבדיקות החדשות לא מצאו את זה»):
  // the «סינון» sheet of /events, /experiences and /group-buys carried a second
  // city field under the top bar's city button. It shows only once the sheet is
  // open, so the checks above, which read the closed page, never saw it.
  for (const route of ROUTES.filter((r) => r !== "/" && !isWhatsOn(r))) {
    test(`${route}: the «סינון» sheet has no city field of its own`, async ({ page }, info) => {
      await page.goto(route);
      await expectSheetWithoutCity(page, info, route);
    });
  }

  test.describe("the what's-on lists, their one row fixed", () => {
    // The answered row replaces the ones in the server HTML: a shift the test
    // makes and no visitor sees (as in 48-chip-row). Errors stay guarded.
    test.use({ loadGuard: "errors" });

    for (const route of WHATS_ON) {
      test(`${route}: the «סינון» sheet has no city field of its own`, async ({ page }, info) => {
        await openWithOneRow(page, route, true);
        await expectSheetWithoutCity(page, info, route);
      });

      // The other state of the same button: nothing to pick by date or category,
      // so no «סינון» that would open an empty sheet (MEH-3080).
      test(`${route}: no «סינון» when no row has a date or a category to pick`, async ({ page }, info) => {
        await openWithOneRow(page, route, false);
        await expect(cityControl(page, info)).toHaveCount(1, { timeout: 20_000 });
        await expect(page.getByRole("button", { name: /^סינון/ }).locator("visible=true")).toHaveCount(0);
        await expect(page.locator("main").getByRole("combobox").locator("visible=true"), "a city or search field on the page itself").toHaveCount(0);
      });
    }
  });

  test("the dialog reads the same on every page", async ({ page }, info) => {
    // Run on its own (retry, --grep) the map is empty: measure it here instead.
    for (const route of ROUTES.filter((r) => !titles.has(r))) {
      await page.goto(route);
      const control = cityControl(page, info);
      await expect(control).toHaveCount(1, { timeout: 20_000 });
      await hydrated(control, `${route} city control`);
      await control.click();
      titles.set(route, (await page.locator("#location-modal-title").innerText()).trim());
    }
    expect(new Set(titles.values()).size, `titles: ${JSON.stringify(Object.fromEntries(titles))}`).toBe(1);
  });
});
