import { test, expect } from "./_cloudinary-stub";
import type { Page } from "@playwright/test";
import { hydrated } from "./_hydrated";

/**
 * MEH-4239 (Sapir 26/12): a filter panel opens once, with the choices it keeps.
 *
 * WHY. On the phone «סינון» showed one set of choices and swapped it for
 * another a second later. Spec 57 holds "no control arrives or leaves after
 * the first frame", but for the page only: it never opens a panel. Spec 76
 * opens the panel and waits until the choices are quiet, so it steps over the
 * very moment that was wrong.
 *
 * HOW. Every browser read of a list is held back SLOW_MS, the panel is opened
 * while the read is still out, and the choices inside it are recorded on every
 * animation frame. The first set drawn must be the last one. An empty panel
 * that waits (aria-busy) is allowed; a set that changes is not.
 *
 * On a phone the panel hangs from the bottom, so its height is held too: a
 * panel that grows when its choices come moves all of itself.
 *
 * NO MOCKS (e2e/CLAUDE.md): the requests reach the real backend and its real
 * answer is used; only its timing is held, as in spec 64.
 *
 * NOT COVERED: a server slower than the panel's 3 s patience (then it shows
 * every choice and keeps them: __tests__/FacetCounts.test.jsx), and /events or
 * /experiences on a backend whose rows offer nothing to filter by, where the
 * page has no «סינון» to open (__tests__/EventsServerFirstList.test.jsx holds
 * their choices on fixed rows).
 */

const SLOW_MS = 1500;
const CITY = encodeURIComponent("חיפה");
const LISTS = /\/api\/(producers|events|experiences|group-buys)(\/counts)?\/?(\?|$)/;
const SHEET = "#filter-sheet-panel";
const TRIGGER = [
  "header-discovery-filters",
  "home-hero-filter-button",
  "home-filters-button",
  "producers-filters-button",
  "events-filters-button",
]
  .map((id) => `[data-testid="${id}"]:visible`)
  .concat('[data-discovery-slot="filter"] button:visible', '[data-discovery-fallback="map"] button:visible')
  .join(", ");

/** `always`: the page has a «סינון» whatever the backend holds. */
const PAGES = [
  { path: "/", always: true },
  { path: `/?city=${CITY}`, always: true },
  { path: "/producers", always: true },
  { path: `/producers?city=${CITY}`, always: true },
  { path: "/map", always: true },
  { path: "/events", always: false },
  { path: `/events?city=${CITY}`, always: false },
  { path: "/experiences", always: false },
  { path: `/experiences?city=${CITY}`, always: false },
] as const;

// The page under the panel is not this spec's subject: its lists land late on
// purpose, and what they may move is held by specs 50 and 64.
test.use({ loadGuard: "errors" });

const HEIGHT_SLACK_PX = 24;

/** Records each different set of choices the panel draws, and each height it
 *  has (transforms, so the opening slide, do not count), frame by frame. */
async function recordPanel(page: Page) {
  await page.addInitScript((sheet) => {
    const w = window as unknown as { __panelSets: string[]; __panelHeights: number[] };
    w.__panelSets = [];
    w.__panelHeights = [];
    const read = () => {
      const panel = document.querySelector<HTMLElement>(sheet);
      if (panel) {
        w.__panelHeights.push(panel.offsetHeight);
        const names = [...panel.querySelectorAll<HTMLElement>("[aria-pressed], [role=radio], [role=checkbox]")]
          // «מיון» orders the list; it is not a choice the numbers can remove.
          .filter((el) => !el.closest('[role=radiogroup][data-testid*="sort"]') && el.checkVisibility())
          .map((el) => (el.getAttribute("aria-label") || el.textContent || "").replace(/[\s·()\d]+$/, "").trim())
          .sort()
          .join(" | ");
        if (names && names !== w.__panelSets.at(-1)) w.__panelSets.push(names);
      }
      requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  }, SHEET);
}

const panelSets = (page: Page) => page.evaluate(() => (window as unknown as { __panelSets: string[] }).__panelSets);

for (const { path, always } of PAGES) {
  test(`${decodeURIComponent(path)}: «סינון» opened before the numbers arrive draws its choices once`, async ({ page }) => {
    let answered = 0;
    let asked = 0;
    await page.route(LISTS, async (route) => {
      asked += 1;
      await new Promise((resolve) => setTimeout(resolve, SLOW_MS));
      await route.continue();
      answered += 1;
    });
    await recordPanel(page);
    const res = await page.goto(path);
    expect(res?.ok(), `${path} must load 2xx`).toBeTruthy();

    const trigger = page.locator(TRIGGER).first();
    if (always) await expect(trigger, "«סינון» is on the page").toBeVisible();
    // The rows of /events and /experiences decide whether there is a «סינון»:
    // it comes with hydration, or the list answers and there is none.
    await expect.poll(async () => (await trigger.isVisible()) || (asked > 0 && answered === asked)).toBe(true);
    if (!(await trigger.isVisible())) return;
    await hydrated(trigger, "«סינון»");
    await trigger.click();
    await expect(page.locator(SHEET)).toBeVisible();

    // Every read that was out when the panel opened has landed and been drawn.
    await expect.poll(() => asked > 0 && answered === asked, { timeout: 15_000 }).toBe(true);
    await expect(page.locator(SHEET).getByTestId("filter-sheet-choices-pending")).toHaveCount(0);
    if (always) await expect.poll(async () => (await panelSets(page)).length, { message: "the panel drew choices" }).toBeGreaterThan(0);
    await page.evaluate(() => new Promise<void>((done) => {
      let left = 30;
      const tick = () => (--left > 0 ? requestAnimationFrame(tick) : done());
      tick();
    }));

    const sets = await panelSets(page);
    expect(sets, `the panel's choices changed while it was open:\n${sets.join("\n→ ")}`).toHaveLength(Math.min(1, sets.length));

    const heights = await page.evaluate(() => (window as unknown as { __panelHeights: number[] }).__panelHeights);
    const phone = (page.viewportSize()?.width ?? 0) < 1024;
    const change = Math.max(...heights) - Math.min(...heights);
    if (phone) expect(change, `the panel changed height by ${change}px while it was open`).toBeLessThanOrEqual(HEIGHT_SLACK_PX);
  });
}
