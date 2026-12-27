import { test, expect } from "./_cloudinary-stub";
import type { Page, Route } from "@playwright/test";
import { hydrated } from "./_hydrated";
import { answerWithOneRow, WHATS_ON } from "./_whats-on-row";

/**
 * MEH-4239 (Sapir 26/12): a filter panel opens once, with the choices it keeps.
 *
 * WHY. On the phone «סינון» showed one set of choices and swapped it for
 * another a second later. Spec 57 holds "no control arrives or leaves after
 * the first frame", but for the page only: it never opens a panel. Spec 76
 * opens the panel and waits until the choices are quiet, so it steps over the
 * very moment that was wrong.
 *
 * HOW. The list reads are held at the network, the panel is opened, and only
 * then are they let go. The choices inside the panel are recorded on every
 * animation frame: none before the answer, and one set, the last one, after.
 * On a phone the panel hangs from the bottom, so its height is held too: a
 * panel that grows when its choices come moves all of itself.
 *
 * The requests reach the real backend and its real answer is used; only their
 * timing is held, as in spec 64. /events and /experiences are the exception:
 * whether they have anything to filter by depends on this week's rows, so the
 * browser's read gets one fixed row (_whats-on-row.ts), for a town that no
 * real row names. Their choices for a real town, known before the answer, are
 * held by __tests__/EventsServerFirstList.test.jsx.
 *
 * NOT COVERED: a server slower than the panel's 3 s patience (then it shows
 * every choice and keeps them: __tests__/FacetCounts.test.jsx).
 */

const CITY = encodeURIComponent("חיפה");
const NO_SUCH_TOWN = encodeURIComponent("עיירה לבדיקה");
const COUNTS = /\/api\/producers\/?\?[^#]*facets=true/;
const SHEET = "#filter-sheet-panel";
const PENDING = "filter-sheet-choices-pending";
const TRIGGER = [
  "header-discovery-filters",
  "header-filters-button",
  "home-hero-filter-button",
  "home-filters-button",
  "producers-filters-button",
]
  .map((id) => `[data-testid="${id}"]:visible`)
  .concat('[data-discovery-slot="filter"] button:visible', '[data-discovery-fallback="map"] button:visible')
  .join(", ");
const HEIGHT_SLACK_PX = 24;

// The page under the panel is not this spec's subject: its lists land late on
// purpose, and what they may move is held by specs 50 and 64.
test.use({ loadGuard: "errors" });

type Recorded = { sets: string[]; heights: number[] };

/** Records each different set of choices the panel draws, and its height where
 *  it is a bottom sheet (transforms, so the opening slide, do not count). */
async function recordPanel(page: Page) {
  await page.addInitScript((sheet) => {
    const w = window as unknown as { __panel: Recorded };
    w.__panel = { sets: [], heights: [] };
    const read = () => {
      const panel = document.querySelector<HTMLElement>(sheet);
      if (panel) {
        w.__panel.heights.push(window.innerWidth < 1024 ? panel.offsetHeight : 0);
        const names = [...panel.querySelectorAll<HTMLElement>("[aria-pressed], [role=radio], [role=checkbox], [role=switch]")]
          // «מיון» orders the list; it is not a choice the numbers can remove.
          .filter((el) => !el.closest('[role=radiogroup][data-testid*="sort"]') && el.checkVisibility())
          .map((el) => (el.getAttribute("aria-label") || el.textContent || "").replace(/[\s·()\d]+$/, "").trim())
          .sort()
          .join(" | ");
        if (names && names !== w.__panel.sets.at(-1)) w.__panel.sets.push(names);
      }
      requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  }, SHEET);
}

const recorded = (page: Page) => page.evaluate(() => (window as unknown as { __panel: Recorded }).__panel);

/** Holds every request `url` matches until `release()`. `next` answers it. */
async function hold(page: Page, url: RegExp, next: (route: Route) => Promise<void>) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let asked = 0;
  await page.route(url, async (route) => {
    asked += 1;
    await gate;
    await next(route);
  });
  return { release, asked: () => asked };
}

async function expectPanelOpensOnce(page: Page, path: string, held: Awaited<ReturnType<typeof hold>>) {
  await recordPanel(page);
  const res = await page.goto(path);
  expect(res?.ok(), `${path} must load 2xx`).toBeTruthy();
  const trigger = page.locator(TRIGGER).first();
  await expect(trigger, "«סינון» is on the page").toBeVisible();
  await hydrated(trigger, "«סינון»");
  await trigger.click();
  const panel = page.locator(SHEET);
  await expect(panel).toBeVisible();
  await expect.poll(held.asked, { message: "the read the panel waits for is out" }).toBeGreaterThan(0);
  expect((await recorded(page)).sets, "choices drawn before anything is known about them").toEqual([]);

  held.release();
  await expect(panel.getByTestId(PENDING)).toHaveCount(0);
  await expect.poll(async () => (await recorded(page)).sets.length, { message: "the panel drew its choices" }).toBeGreaterThan(0);
  // Half a second of frames: a second set comes with the next render or two.
  await page.evaluate(() => new Promise<void>((done) => {
    let left = 30;
    const tick = () => (--left > 0 ? requestAnimationFrame(tick) : done());
    tick();
  }));

  const { sets, heights } = await recorded(page);
  expect(sets, `the panel's choices changed while it was open:\n${sets.join("\n→ ")}`).toHaveLength(1);
  const change = Math.max(...heights) - Math.min(...heights);
  expect(change, `the panel changed height by ${change}px while it was open`).toBeLessThanOrEqual(HEIGHT_SLACK_PX);
}

for (const path of ["/", `/?city=${CITY}`, "/producers", `/producers?city=${CITY}`, "/map"]) {
  test(`${decodeURIComponent(path)}: «סינון» opened before its numbers arrive draws its choices once`, async ({ page }) => {
    const held = await hold(page, COUNTS, (route) => route.continue());
    await expectPanelOpensOnce(page, path, held);
  });
}

for (const route of WHATS_ON) {
  test(`${route}?city=: «סינון» opened before the town's list arrives draws its choices once`, async ({ page }) => {
    // The phone's sheet holds both groups; it is in the header while a list loads.
    await page.setViewportSize({ width: 390, height: 844 });
    await answerWithOneRow(page, route, true);
    // Registered last, so it runs first; fallback() hands over to the row above.
    const held = await hold(page, new RegExp(`/api${route}/?\\?`), (r) => r.fallback());
    await expectPanelOpensOnce(page, `${route}?city=${NO_SUCH_TOWN}`, held);
  });
}
