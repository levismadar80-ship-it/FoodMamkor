import { WHATS_ON_ROW_TITLE, answerWithOneRow } from "./_whats-on-row";
import { test, expect } from "./_cloudinary-stub";
import type { Page } from "@playwright/test";

// MEH-2980: «אירועים» ↔ «חוויות» is one screen with two URLs. The switch used
// to router.push between two force-dynamic routes, so app/[locale]/loading.js
// replaced the WHOLE page (hero + tabs + list) for a beat, the hub remounted,
// and the list was fetched twice — the flash in Sapir's 12/11 screen
// recording. MEH-3463: both routes now sit under one layout
// (app/[locale]/(whats-on)/layout.js) that renders the hub once, and the
// switch is a real router.push — the URL is the only source of the tab.
//
// What this pins, without any wall-clock budget (testing.md, MEH-2972):
//   1. the hub DOM survives the switch — a marker set on the tab row before
//      the click is still there after it (a remount drops it);
//   2. the tab row is painted in every animation frame sampled across the
//      switch (MEH-2109 removed the route loader this used to sample);
//   3. exactly one list request per switch;
//   4. the URL and the selected tab follow the switch, and Back restores both.

const HUB = '[data-testid="listing-hub-tabs"]';
// The hub's own box is `display: contents` on a computer (its bar sticks to the
// page), so «on screen» is asked of the row a visitor sees.
const ROW = '[role="tablist"]';
const FRAMES = 90; // ~1.5 s at 60 fps — counted in frames, not milliseconds

async function startSampler(page: Page) {
  await page.evaluate(({ frames, hub, row }) => {
    const w = window as unknown as { __hubSamples: Array<{ hub: boolean }>; __hubDone: boolean };
    w.__hubSamples = [];
    w.__hubDone = false;
    let n = 0;
    const tick = () => {
      w.__hubSamples.push({
        // A hidden copy (see liveHub) must not count as "the row is on screen".
        hub: [...document.querySelectorAll(`${hub} ${row}`)].some((el) =>
          (el as HTMLElement).checkVisibility()
        ),
      });
      n += 1;
      if (n < frames) requestAnimationFrame(tick);
      else w.__hubDone = true;
    };
    requestAnimationFrame(tick);
  }, { frames: FRAMES, hub: HUB, row: ROW });
}

async function readSamples(page: Page) {
  await page.waitForFunction(() => (window as unknown as { __hubDone: boolean }).__hubDone === true);
  return page.evaluate(() => (window as unknown as { __hubSamples: Array<{ hub: boolean }> }).__hubSamples);
}

// The DOM can hold a second, HIDDEN hub row next to the live one (CI runs
// 43283502922 and 43286869935: strict mode found 2 elements, one "hidden",
// and the hidden one could appear after the count had already read 1). The
// user only ever sees one, so every locator and the marker address the
// visible row; nothing here asserts how many hidden copies exist.
const liveHub = (page: Page) => page.locator(HUB).filter({ has: page.locator(ROW).filter({ visible: true }) });
const keptHub = (page: Page) =>
  page.locator(`${HUB}[data-meh2980="kept"]`).filter({ has: page.locator(ROW).filter({ visible: true }) });
// MEH-3080 (Sapir 15/12): one city control. Phone: the top bar's city button
// shows the city; desktop: the same bar's city part. «סינון» is not opened here: a
// town whose events offer no choice has no «סינון» button (EventsClient
// showChipRow), so its sheet is checked on the whole list, below.
async function expectCity(page: Page, value: string) {
  const mobile = await page.evaluate(() => matchMedia("(max-width: 767px)").matches);
  if (mobile) {
    await expect(page.getByTestId("header-discovery-location").filter({ visible: true })).toContainText(value);
  } else {
    await expect(page.getByTestId("header-bar-location").filter({ visible: true })).toContainText(value);
  }
}
// MEH-3773: the hidden copy carries HubShell's <h1> too, so a bare "h1" can
// resolve to two headings, one hidden (strict-mode red, run 45292234580, en,
// mobile). The user reads one title; address the visible one.
const liveH1 = (page: Page) => page.locator("h1").filter({ visible: true });

async function openHub(page: Page, path: string) {
  await page.goto(path);
  const hub = liveHub(page);
  await expect(hub).toHaveCount(1, { timeout: 15_000 });
  return hub;
}

for (const locale of ["he", "en"] as const) {
  const prefix = locale === "en" ? "/en" : "";

  test(`${locale}: events ↔ experiences switches in place — tab row never blank, no remount, one fetch`, async ({ page }) => {
    // MEH-2233: the server paints the first rows, and the client then refreshes
    // them QUIETLY (no skeleton, so no aria-busy). That mount request must have
    // answered before counting starts, or it lands in listCalls and reads as a
    // second fetch for the switch (first attempt of run 44840371067, both locales).
    const mountList = page.waitForResponse((res) => /\/api\/experiences\/?$/.test(new URL(res.url()).pathname));
    const hub = await openHub(page, `${prefix}/experiences`);
    await expect(hub.locator('[data-tab-value="experiences"]')).toHaveAttribute("aria-selected", "true");
    // Let the first list load settle before counting.
    await mountList;
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });

    // Marker on the live node: survives only if the hub is NOT remounted.
    await page.evaluate(({ hub, row }) => {
      const live = [...document.querySelectorAll(hub)].find((el) => el.querySelector(row)?.checkVisibility());
      (live as HTMLElement).dataset.meh2980 = "kept";
    }, { hub: HUB, row: ROW });

    const listCalls: string[] = [];
    page.on("request", (req) => {
      const path = new URL(req.url()).pathname;
      if (/\/api\/events\/?$/.test(path) || /\/api\/experiences\/?$/.test(path)) listCalls.push(path);
    });

    await startSampler(page);
    await hub.locator('[data-tab-value="events"]').click();
    const samples = await readSamples(page);

    await expect(page).toHaveURL(new RegExp(`${prefix}/events$`));
    await expect(hub.locator('[data-tab-value="events"]')).toHaveAttribute("aria-selected", "true");
    expect(samples).toHaveLength(FRAMES);
    expect(samples.filter((s) => !s.hub), "tab row vanished during the switch").toEqual([]);
    await expect(keptHub(page), "hub remounted on switch").toHaveCount(1);
    await expect.poll(() => listCalls.length).toBe(1);
    expect(listCalls[0]).toMatch(/\/events\/?$/);
    const eventsTitle = await page.title();
    expect(eventsTitle).not.toBe("");

    // Back returns to the experiences tab, still in place.
    await startSampler(page);
    await page.goBack();
    const back = await readSamples(page);
    await expect(page).toHaveURL(new RegExp(`${prefix}/experiences$`));
    await expect(hub.locator('[data-tab-value="experiences"]')).toHaveAttribute("aria-selected", "true");
    expect(back.filter((s) => !s.hub), "tab row vanished on Back").toEqual([]);
    await expect(keptHub(page), "hub remounted on Back").toHaveCount(1);
    // One more list request for the Back — read after the 90-frame window, so
    // a late duplicate would already be in the array.
    expect(listCalls, "list fetched more than once on Back").toHaveLength(2);
    expect(listCalls[1]).toMatch(/\/experiences\/?$/);
    // The title follows the tab both ways.
    await expect.poll(() => page.title()).not.toBe(eventsTitle);
  });

  test(`${locale}: Back restores the filters the URL carries`, async ({ page }) => {
    const city = "חיפה";
    // The URL keeps the stored name; /en shows the town in English (PR #7381).
    const shown = { he: city, en: "Haifa" }[locale];
    const hub = await openHub(page, `${prefix}/events?city=${encodeURIComponent(city)}`);
    await expectCity(page, shown);

    await hub.locator('[data-tab-value="experiences"]').click();
    await expect(page).toHaveURL(new RegExp(`${prefix}/experiences$`));
    // (No input check here: a tab with no rows and no filter hides its filter
    // bar, so the address bar is the witness that the reset happened.)
    expect(new URL(page.url()).search).toBe("");

    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${prefix}/events\\?city=`));
    await expect(hub.locator('[data-tab-value="events"]')).toHaveAttribute("aria-selected", "true");
    // The address bar and the list agree: the city filter is back in state.
    await expectCity(page, shown);
  });

  test(`${locale}: leaving the hub and coming Back lands on the tab the URL names`, async ({ page }) => {
    // Start on /experiences, switch in place to /events, leave through a real
    // router navigation, then Back. Next restores that history entry with the
    // tree it was pushed with (the /experiences page), so the tab must come
    // from the path, not from the mounted route's initialTab.
    const hub = await openHub(page, `${prefix}/experiences`);
    await hub.locator('[data-tab-value="events"]').click();
    await expect(page).toHaveURL(new RegExp(`${prefix}/events$`));

    await page.locator(`a[href="${prefix || "/"}"]`).first().click();
    await expect(page).not.toHaveURL(/\/events$/);

    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${prefix}/events$`));
    await expect(liveHub(page).locator('[data-tab-value="events"]')).toHaveAttribute("aria-selected", "true", {
      timeout: 15_000,
    });
  });
}

// MEH-2984 pinned that a hub tab of the OTHER group (/group-buys → «אירועים»)
// arrived without the route-level loader: the tab row's Link prefetched the
// ISR route. MEH-3125 split the hub into two nav entries, so /group-buys no
// longer has an events tab and that path is gone. The way across is now the
// «אירועים» nav link, which — like every site-chrome Link — carries
// prefetch={false} on purpose (MEH-2850, +137 KB per page otherwise), so a
// no-loader assertion would test a prefetch that is switched off. What this
// pins instead is the split itself: the link leaves the opportunities group
// and lands in the events group. MEH-4821: a tab of the other group shows when
// that group has something to show, since the phone's bar has one tab for both;
// so what is pinned here is the page and its one selected tab, not the row's length.
const EVENTS_GROUP = /\/(events|experiences)$/;
for (const locale of ["he", "en"] as const) {
  const prefix = locale === "en" ? "/en" : "";

  test(`${locale}: /group-buys → «אירועים» nav link lands in the events group`, async ({ page }) => {
    await page.goto(`${prefix}/group-buys`);
    // MEH-3076: with the rescue tab's supply read on the server, a lone
    // «קבוצות רכישה» tab row is not drawn at all, so the row cannot be the
    // readiness signal here. The hub's H1 is server-rendered with the page;
    // once it shows, a 0 below is not 0 merely because nothing rendered yet.
    await expect(liveH1(page)).toBeVisible({ timeout: 15_000 });
    const link = page
      // Header on desktop, the pill on mobile (the header copy is hidden
      // there); the first visible link into the events group either way.
      .locator(`a[href="${prefix}/events"], a[href="${prefix}/experiences"]`)
      .filter({ visible: true })
      .first();
    await expect(link).toBeVisible({ timeout: 15_000 });
    await link.click();

    await expect(page).toHaveURL(EVENTS_GROUP);
    const hub = liveHub(page);
    await expect(hub).toHaveCount(1, { timeout: 15_000 });
    // The events hub also carries its list/calendar view switch (its own
    // tablist, `toolbar` in ListingHubTabs), so count the group tabs only.
    await expect(hub.locator('[role="tab"][aria-selected="true"]:is([data-tab-value="events"], [data-tab-value="experiences"])')).toHaveCount(1);
    await expect(hub.locator('[data-tab-value="groupBuys"][aria-selected="true"], [data-tab-value="rescue"][aria-selected="true"]')).toHaveCount(0);
    await expect(liveH1(page)).toBeVisible();
  });
}


// Deep links force a recoverable filtered state even when the seed is empty.
test("mobile event and experience routes share one city filter and keep the view toggle", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ["/events", "/experiences"]) {
    await openHub(page, `${route}?city=${encodeURIComponent("חיפה")}`);
    await expectCity(page, "חיפה");
    const calendar = page.locator('[role="tab"][data-tab-value="calendar"]').filter({ visible: true });
    await calendar.click();
    await expect(calendar).toHaveAttribute("aria-selected", "true");
  }
});

test.describe("/events with its one row fixed", () => {
  test.use({ loadGuard: "errors" }); // see _whats-on-row

  test("the phone's «סינון» on /events has no city field of its own", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await answerWithOneRow(page, "/events", true);
    await openHub(page, "/events");
    await expect(page.getByText(WHATS_ON_ROW_TITLE).filter({ visible: true }).first()).toBeVisible();
    const trigger = page.getByTestId("header-discovery-filters").filter({ visible: true });
    await expect(trigger).toHaveCount(1);
    await expect(trigger).toBeInViewport();
    await trigger.click();
    const sheet = page.locator("#filter-sheet-panel");
    await expect(sheet.getByTestId("events-sheet-refinements")).toBeVisible();
    await expect(sheet.getByRole("combobox"), "«סינון» has no city field").toHaveCount(0);
    await sheet.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});

// Contract across public discovery pages. Keep this set in step when a new
// public listing gains filters. Rescue is gated, so its on/off cases are
// exercised separately from this unconditional navigation set.
// Home has one bar (Sapir 15/12): it opens under the title and docks into the
// header row once the list is reached, so its filter button is the hero's own.
const reachResults: Record<string, (page: Page) => Promise<void>> = {
  "/": async (page) => {
    await page.getByTestId("home-producers-grid").getByTestId("producer-card").nth(4)
      .evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  },
};
// /group-buys has no «סינון»: its one choice stands on the row (Sapir 26/12).
for (const route of ["/", "/producers", "/map"]) {
  test(`mobile discovery opens a single Header filter panel on ${route}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(route);
    await (reachResults[route] ?? (async () => {}))(page);
    const trigger = page.getByTestId(route === "/" ? "home-hero-filter-button" : "header-discovery-filters").filter({ visible: true });
    await expect(trigger).toHaveCount(1);
    const panelId = await trigger.getAttribute("aria-controls");
    expect(panelId).not.toBeNull();
    await trigger.click();
    await expect(page.locator(`#${panelId}`).filter({ visible: true })).toHaveCount(1);
  });
}
