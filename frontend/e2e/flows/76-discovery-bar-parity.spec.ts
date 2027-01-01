import { answerWithOneRow, isWhatsOn } from "./_whats-on-row";
import { staleRows, type StillNeeded } from "./_known-rows";
import { test, expect } from "./_cloudinary-stub";
import type { Browser, Page } from "@playwright/test";
import { hydrated } from "./_hydrated";
import { scaleText, textScaleReader } from "./_text-scale";

/**
 * MEH-3080 (Sapir 15/12, «כל הכפתורים כאן לא נראים מסודרים, לא עשינו בדיקות
 * בין הפלאפון למחשב»): the discovery pages give the same filter choices on
 * every width, and on desktop they stand in ONE row.
 *
 * WHY A SECOND SPEC. 69-viewport-parity compares what is in <main> only. The
 * phone keeps «סינון» in the top bar and its choices inside a sheet, so 69
 * never saw them, and its allowlist explained each desktop chip as "the phone
 * has it in the sheet" without opening the sheet. This spec opens it.
 *
 * WHAT IT CHECKS, per discovery page:
 *  1. One row (768, 1024, 1280): every visible slot of a DiscoveryBar
 *     (components/DiscoveryBar.jsx) has its vertical centre within ROW_PX of
 *     the others. The desktop events bar stood in two rows before this.
 *  2. Same choices (390 vs 1280): the labels of every filter choice a visitor
 *     can reach, read from the page (pressed/tab/radio/checkbox controls and
 *     chips) plus the opened «סינון» sheet, must be the same set at both
 *     widths, minus KNOWN. Where a choice sits may differ; whether it exists
 *     may not (web.dev content parity; Baymard: phone filters live in a sheet).
 *  3. Not twice: on one width, a choice is not both on the row and in the
 *     sheet.
 *
 * Industry: DiffDroid (UBC) compares one UI model across devices the same
 * way; Chromatic/Happo/Argos shoot widths but cannot tell an intended
 * difference from a gap, which is what KNOWN records.
 *
 * The city dialog is read too: on desktop it holds delivery or pickup, which
 * the phone also offers on its rail. Home's desktop category tiles count as
 * the category choices (they link to each category page).
 *
 *  4. Same on both business lists: /producers and /map put «מיון» in the same
 *     place, with the same options in the same order, and their chip rows show
 *     the kinds of filter in the same order. 1–3 compare one page with itself
 *     across widths, so until 22/12 the map could keep a «מיון» pill on the
 *     page while /producers had it in the sheet, and every test was green.
 *
 *  5. Short: the open panel on a phone stays inside a budget of groups and
 *     height, and its button says how many results wait behind it.
 *
 * NOT COVERED: a signed-in visitor; the /rescue sort (its own options).
 */

const ROUTES = ["/", "/producers", "/map", "/events", "/experiences", "/group-buys"] as const;
/** Pages whose «סינון» asks the server what each choice leaves
 *  (lib/use-facet-counts.js) and hides a choice that leaves nothing. */
const COUNTED: readonly string[] = ["/", "/producers", "/map"];
const ROW_WIDTHS = [768, 1024, 1280] as const;
const ROW_PX = 6;
const LAYOUT_WIDTHS = [390, 768, 1024, 1280] as const;
const AXIS_PX = 4;
// The filter panel on a phone (390×844): six groups, about one and a quarter screens.
const PANEL_MAX_GROUPS = 6;
const PANEL_MAX_PX = 1055;
// The search is the middle part of one pill (city · search · filter) at every
// width, so its own centre is off the axis by design; the pill's box centres.
// On home the phone row is the flower and then the pill (MEH-4821), as the
// header row is on every other page, so the row is what centres there and the
// pill sits half the flower's width (26px) towards the end.
const HOME_SEARCH = { phone: "[data-home-search-entry] > div", desktop: "[data-home-search-entry-desktop] [data-mobile-discovery-cluster]" } as const;

/** How far the centre of `sel` is from the page's vertical axis, in px. */
async function centreOffset(page: Page, sel: string): Promise<number> {
  const box = await page.locator(sel).first().boundingBox();
  expect(box, `${sel} has a box`).not.toBeNull();
  const axis = await page.evaluate(() => document.documentElement.clientWidth / 2);
  return Math.round(box!.x + box!.width / 2 - axis);
}
/** Where a page may have no DiscoveryBar, by design: it holds the kinds only
 *  (city and «סינון» are in the header's bar), so a list with one kind has none.
 *  /producers keeps its own rail; /map shows its phone layout below lg, where
 *  the map would leave no room for a side list. */
const NO_BAR: Record<string, (width: number) => boolean> = {
  // Home's city and «סינון» are inside the hero's search bar (22/12).
  "/": () => true,
  "/producers": () => true,
  "/events": () => true,
  "/experiences": () => true,
  "/map": (width) => width < 1024,
};

type Known = { page: RegExp; side: "phone" | "desktop" | "both"; label: RegExp; reason: string } & StillNeeded;

/** Intended differences. A new difference gets a fix, or a row that says why. */
const KNOWN: readonly Known[] = [
  {
    page: /^\/(producers)?$/,
    side: "phone",
    label: /^(בית עסק אחד בשורה|שני בתי עסק בשורה)$/,
    reason: "Not a filter: how many cards stand in a row, which only a phone has to choose (BusinessListBar.jsx).",
    seenOn: "/producers",
  },
  {
    page: /^\/(producers|map)$/,
    side: "phone",
    label: /^(משלוח|איסוף עצמי)$/,
    reason:
      "Phone shortcut chips on the rail (MEH-3062). Desktop picks the same thing in the city dialog («משלוח בלבד», «איסוף עצמי בלבד»).",
    dataDecides: "a chip is drawn only when enough businesses offer it",
  },
  {
    page: /^\/(producers|map)$/,
    side: "desktop",
    label: /^(משלוח בלבד|איסוף עצמי בלבד|משלוח או איסוף)$/,
    reason:
      "The other half of the row above. Since 22/12 (Sapir, one question once) the city dialog drops «איך מקבלים?» where the page's own chip row already asks it: the phone rail and, on /map, the row below lg.",
    seenOn: "/producers",
  },
  {
    page: /^\/map$/,
    side: "desktop",
    label: /^(משלוח|איסוף עצמי)$/,
    reason:
      "/map keeps its phone row below lg (768): the same shortcut chips as the phone rail. From lg the desktop shell picks them in the city dialog.",
    dataDecides: "a chip is drawn only when enough businesses offer it",
  },
];

type Side = "phone" | "desktop";
/** The side a width is drawn for: the site's md breakpoint. */
const sideOf = (width: number): Side => (width < 768 ? "phone" : "desktop");
/** The bar's three controls, in reading order: under home's title, in the header elsewhere. */
const BAR_IDS: Record<"home" | "header", Record<Side, string[]>> = {
  home: {
    phone: ["home-entry-location", "home-search-entry", "home-hero-filter-button"],
    desktop: ["home-bar-location", "home-search-entry-desktop", "home-filters-button"],
  },
  header: {
    phone: ["header-discovery-location", "header-search-mobile", "header-discovery-filters"],
    desktop: ["header-bar-location", "header-search", "header-filters-button"],
  },
};
const HEADER_BAR = "header [data-mobile-discovery-cluster]:visible";
type Read = { row: string[]; sheet: string[]; city: string[]; tiles: string[]; hasCity: boolean };

async function openContext(browser: Browser, side: Side, width = 1280) {
  return browser.newContext(
    side === "phone"
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width, height: 900 } },
  );
}

/** Labels of the filter choices painted inside `root` (a CSS selector). */
async function choicesIn(page: Page, root: string): Promise<string[]> {
  return page.evaluate((rootSel) => {
    const norm = (s: string | null) =>
      (s || "")
        .replace(/\s+/g, " ")
        .replace(/\s*·\s*\d+$/, "")
        .replace(/\s*\(\d+\)$/, "")
        .trim();
    const out = new Set<string>();
    for (const root of document.querySelectorAll(rootSel)) {
      const sel =
        "[aria-pressed], [role=tab], [role=radio], [role=checkbox], [role=switch], input[type=checkbox], input[type=radio], [data-key], [data-testid=events-view-other]";
      for (const el of root.querySelectorAll<HTMLElement>(sel)) {
        if (el.closest("[aria-hidden='true'], .leaflet-container")) continue;
        // «מיון» is not a filter; where it sits and its options have their own test below.
        if (el.closest('[role=radiogroup][data-testid*="sort"]')) continue;
        if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) {
          // A native radio/checkbox is often visually hidden behind its label.
          if (!(el instanceof HTMLInputElement) || !el.labels?.[0]?.checkVisibility()) continue;
        }
        const label =
          el instanceof HTMLInputElement
            ? el.labels?.[0]?.innerText || el.getAttribute("aria-label")
            : el.getAttribute("aria-label") || el.innerText;
        const text = norm(label);
        if (text) out.add(text);
      }
    }
    return [...out].sort();
  }, root);
}

const SHEET = "#filter-sheet-panel";
const DIALOG = '[role="dialog"][aria-modal="true"]';
/** The city control: the search bar's city part, in the header or under home's title. */
const CITY = {
  phone: '[data-testid="header-discovery-location"]:visible, [data-testid="home-entry-location"]:visible',
  desktop: '[data-testid$="-bar-location"]:visible',
} as const;

/** Read until three reads in a row agree: count-gated chips arrive with the
 *  list, so a read right after `goto` can see the row before its data. */
async function stableChoices(page: Page, root: string): Promise<string[]> {
  let last = "";
  let same = 0;
  let read: string[] = [];
  await expect
    .poll(
      async () => {
        read = await choicesIn(page, root);
        const key = read.join("|");
        same = key === last ? same + 1 : 0;
        last = key;
        return same;
      },
      { message: `${root}: the choices kept changing`, intervals: [300], timeout: 20_000 },
    )
    .toBeGreaterThanOrEqual(2);
  return read;
}

async function readChoices(browser: Browser, route: string, side: Side, width = 1280): Promise<Read> {
  const ctx = await openContext(browser, side, width);
  try {
    const page = await ctx.newPage();
    const res = await page.goto(route);
    expect(res?.ok(), `${route} must load 2xx (${side})`).toBeTruthy();
    await page.locator("main").first().waitFor();
    const row = await stableChoices(page, side === "phone" ? "header, main" : "main");
    const trigger =
      side === "phone"
        ? page.locator('[data-testid="header-discovery-filters"]:visible, [data-testid="home-hero-filter-button"]:visible').first()
        : page
            .locator(
              '[data-testid="home-filters-button"]:visible, [data-testid="header-filters-button"]:visible',
            )
            .first();
    let sheet: string[] = [];
    // These pages always offer «סינון». On a slow load it is drawn after the
    // row has settled, and a count of 0 skipped the whole panel (26/12).
    if (COUNTED.includes(route)) await expect(trigger, `${route}: «סינון» is offered (${side})`).toBeVisible({ timeout: 20_000 });
    if ((await trigger.count()) > 0) {
      await hydrated(trigger, `${route} «סינון» (${side})`);
      await expect(trigger, `${route}: «סינון» is on screen (${side})`).toBeInViewport();
      await trigger.click();
      await expect(page.locator(SHEET), `${route}: «סינון» opens its sheet (${side})`).toBeVisible();
      // The panel holds its choices until their numbers answer (26/12: it drew
      // every choice, then dropped the ones that leave nothing). The first
      // choices it shows are its final ones.
      await expect(page.locator(`${SHEET} [data-testid="filter-sheet-choices-pending"]`)).toHaveCount(0);
      // The panel fades in from opacity 0, and choicesIn skips what is fully
      // transparent: a read on the very first frame found no choices at all.
      await expect(page.locator(SHEET)).not.toHaveCSS("opacity", "0");
      const first = await choicesIn(page, SHEET);
      sheet = await stableChoices(page, SHEET);
      if (COUNTED.includes(route)) {
        expect(sheet, `${route}: «סינון» opens once, with its final choices (${side})`).toEqual(first);
      }
      await page.keyboard.press("Escape");
      await expect(page.locator(SHEET), `${route}: Escape closes «סינון» (${side})`).toBeHidden();
    }
    let city: string[] = [];
    const cityTrigger = page.locator(CITY[side]).first();
    const hasCity = (await cityTrigger.count()) > 0;
    if (hasCity) {
      await hydrated(cityTrigger, `${route} city control (${side})`);
      await cityTrigger.click();
      await expect(page.locator(DIALOG).first(), `${route}: the city control opens its dialog (${side})`).toBeVisible();
      city = await stableChoices(page, DIALOG);
    }
    // Home's desktop category tiles are links, not toggles: read their names.
    const tiles =
      route === "/" && side === "desktop"
        ? (await page.locator('[data-testid="home-category-grid"] a:visible').allInnerTexts()).map((t) => t.trim()).filter(Boolean)
        : [];
    return { row, sheet, city, tiles, hasCity };
  } finally {
    await ctx.close();
  }
}

/** The words of `bar` that an ancestor cuts at the side: partly drawn, not left out whole. */
const wordsCut = (bar: Element): string[] => {
  const cut: string[] = [];
  const walk = document.createTreeWalker(bar, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (!node.textContent?.trim() || !node.parentElement?.checkVisibility({ visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const text = range.getBoundingClientRect();
    for (let box: Element | null = node.parentElement; box && box !== bar; box = box.parentElement) {
      if (getComputedStyle(box).overflowX === "visible") continue;
      const edge = box.getBoundingClientRect();
      const inLine = text.top < edge.bottom - 1 && text.bottom > edge.top + 1;
      if (inLine && (text.left < edge.left - 1 || text.right > edge.right + 1)) cut.push(node.textContent);
    }
  }
  return cut;
};

/** Is this difference on the list? `used` collects the rows that answered yes. */
const explained = (used: Set<Known>) => (route: string, side: Side, label: string) => {
  const rows = KNOWN.filter((k) => (k.side === side || k.side === "both") && k.page.test(route) && k.label.test(label));
  rows.forEach((row) => used.add(row));
  return rows.length > 0;
};

test.describe("MEH-3080 discovery bars: one row on desktop, same choices on every width", () => {
  // The tests open their own widths, so one project is enough.
  test.beforeEach(({ browserName: _ }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move
    test.skip(info.project.name !== "desktop", "opens its own widths; runs in the desktop project only");
  });

  for (const route of ROUTES) {
    test(`${route}: the desktop bar is one row at ${ROW_WIDTHS.join(", ")}`, async ({ browser }) => {
      test.setTimeout(90_000);
      for (const width of ROW_WIDTHS) {
        const ctx = await openContext(browser, "desktop", width);
        try {
          const page = await ctx.newPage();
          await page.goto(route);
          await page.locator("main").first().waitFor();
          await stableChoices(page, "main");
          const rows = await page.evaluate(() =>
            [...document.querySelectorAll<HTMLElement>("[data-discovery-bar]")]
              .filter((bar) => bar.checkVisibility())
              .map((bar) => ({
                id: bar.dataset.testid || "(bar)",
                slots: [...bar.querySelectorAll<HTMLElement>("[data-discovery-slot]")]
                  .filter((s) => s.checkVisibility() && s.getBoundingClientRect().height > 0)
                  .map((s) => {
                    const b = s.getBoundingClientRect();
                    return { name: s.dataset.discoverySlot!, mid: b.top + b.height / 2 };
                  }),
              })),
          );
          // eslint-disable-next-line playwright/no-conditional-in-test -- the route and width are this test's parameters
          // eslint-disable-next-line playwright/no-conditional-expect -- the branch is on this test's own route, width or project, never on what the page shows
          if (!NO_BAR[route]?.(width)) expect(rows.length, `${route} @${width}: a DiscoveryBar is painted`).toBeGreaterThan(0);
          for (const bar of rows) {
            expect(bar.slots.length, `${route} @${width} ${bar.id}: a painted bar holds its controls`).toBeGreaterThan(0);
            const mids = bar.slots.map((s) => s.mid);
            const spread = Math.max(...mids) - Math.min(...mids);
            expect(spread, `${route} @${width} ${bar.id}: slots ${JSON.stringify(bar.slots)} stand in one row`).toBeLessThanOrEqual(ROW_PX);
          }
        } finally {
          await ctx.close();
        }
      }
    });

    test(`${route}: the phone and the desktop offer the same filter choices, none twice`, async ({ browser }) => {
      test.setTimeout(150_000);
      const phone = await readChoices(browser, route, "phone");
      const desktop = await readChoices(browser, route, "desktop");
      // 768: the narrowest desktop row, and on /map the phone layout without
      // the header's city button (the sweep found the city only in «סינון»).
      const tablet = await readChoices(browser, route, "desktop", 768);
      // Control: a dead selector reads nothing at both widths and the sets would
      // be equal. Every discovery page offers at least one choice somewhere.
      expect(phone.row.length + phone.sheet.length, `${route}: the phone read must find choices`).toBeGreaterThan(0);
      expect(desktop.row.length + desktop.sheet.length, `${route}: the desktop read must find choices`).toBeGreaterThan(0);
      // Every width has a city control; a dead selector would hide delivery/pickup.
      expect([phone.hasCity, tablet.hasCity, desktop.hasCity], `${route}: [phone, 768, desktop] city control found`).toEqual([true, true, true]);
      const p = new Set([...phone.row, ...phone.sheet, ...phone.city]);
      const d = new Set([...desktop.row, ...desktop.sheet, ...desktop.city, ...desktop.tiles]);
      const used = new Set<Known>();
      const known = explained(used);
      const onlyPhone = [...p].filter((l) => !d.has(l) && !known(route, "phone", l));
      const onlyDesktop = [...d].filter((l) => !p.has(l) && !known(route, "desktop", l));
      expect(onlyPhone, `${route}: a choice only the phone offers`).toEqual([]);
      expect(onlyDesktop, `${route}: a choice only desktop offers`).toEqual([]);
      // None twice at any width: a choice on the row is not also in «סינון»
      // (Sapir 15/12, «אין פעולה פעמיים»). The phone's row read covers the header too.
      const twice = (r: Read, side: Side) => r.row.filter((l) => r.sheet.includes(l) && !known(route, side, l));
      expect(
        { phone: twice(phone, "phone"), 768: twice(tablet, "desktop"), 1280: twice(desktop, "desktop") },
        `${route}: a choice both on the row and in «סינון»`,
      ).toEqual({ phone: [], 768: [], 1280: [] });
      const t = new Set([...tablet.row, ...tablet.sheet, ...tablet.city, ...tablet.tiles]);
      expect([...d].filter((l) => !t.has(l) && !known(route, "desktop", l)), `${route}: a choice 1280 offers and 768 does not`).toEqual([]);
      expect([...t].filter((l) => !d.has(l) && !known(route, "desktop", l)), `${route}: a choice 768 offers and 1280 does not`).toEqual([]);
      expect(staleRows(KNOWN, route, (row) => used.has(row)), `${route}: a KNOWN row that explains nothing any more`).toEqual([]);
    });
  }

  // Layout rules (Sapir 15/12, «החיפוש לא נמצא במרכז … למה לא הייתה בדיקה»):
  // what a screenshot diff cannot say without a baseline, measured as rules
  // (the Galen-spec idea, in Playwright). Each width is a real viewport.
  for (const route of ROUTES) {
    test(`${route}: the search sits on the page axis and the bar's controls look alike`, async ({ browser }) => {
      test.setTimeout(120_000);
      for (const width of LAYOUT_WIDTHS) {
        const ctx = await openContext(browser, width < 768 ? "phone" : "desktop", width);
        try {
          const page = await ctx.newPage();
          // The bar's controls are there only from two rows of two kinds (_whats-on-row).
          // eslint-disable-next-line playwright/no-conditional-in-test -- the branch is on this test's own route, width or project, never on what the page shows
          if (isWhatsOn(route)) await answerWithOneRow(page, route, true, 3);
          await page.goto(route);
          await page.locator("main").first().waitFor();
          await stableChoices(page, "main");
          // eslint-disable-next-line playwright/no-conditional-in-test -- the branch is on this test's own route, width or project, never on what the page shows
          const search = route === "/" ? HOME_SEARCH[width < 768 ? "phone" : "desktop"] : HEADER_BAR;
          // eslint-disable-next-line playwright/no-conditional-in-test -- the width is this test's parameter: the phone header's search shares its row with the logo
          if (route === "/" || width >= 768) {
            const off = await centreOffset(page, search);
            // eslint-disable-next-line playwright/no-conditional-expect -- the branch is on this test's own route, width or project, never on what the page shows
            expect(Math.abs(off), `${route} @${width}: the search's centre is ${off}px off the page axis`).toBeLessThanOrEqual(AXIS_PX);
          }
          const looks = await page.evaluate(() =>
            [...document.querySelectorAll<HTMLElement>("[data-discovery-bar]")]
              .filter((bar) => bar.checkVisibility())
              .map((bar) => ({
                id: bar.dataset.testid || "(bar)",
                controls: [
                  bar.querySelector<HTMLElement>(':is([data-discovery-slot="chipRow"], [data-testid="producers-category-row"]) [aria-pressed]'),
                  bar.querySelector<HTMLElement>("[data-testid=events-view-other]"),
                  // The end slot too («רשימה / לוח שנה» stood there): left out until 23/12, so it
                  // stood 46px high beside 38px chips and this test was green.
                  bar.querySelector<HTMLElement>('[data-discovery-slot="end"] :is([role=tablist], button)'),
                ]
                  .filter((el): el is HTMLElement => Boolean(el?.checkVisibility()))
                  .map((el) => {
                    const cs = getComputedStyle(el);
                    return { id: el.dataset.testid || el.textContent!.trim().slice(0, 20), h: Math.round(el.getBoundingClientRect().height), radius: cs.borderTopLeftRadius, border: cs.borderTopWidth };
                  }),
              })),
          );
          // The bar holds the row of kinds: city and filter are in the header.
          // /map keeps the phone layout below lg (no bar).
          // eslint-disable-next-line playwright/no-conditional-in-test -- the branch is on this test's own route, width or project, never on what the page shows
          const barFrom = route === "/map" ? 1024 : 768;
          expect(looks.length, `${route} @${width}: discovery bars on the page`).toBeGreaterThanOrEqual(route !== "/" && width >= barFrom ? 1 : 0);
          for (const bar of looks) {
            expect(bar.controls.length, `${route} @${width} ${bar.id}: controls to compare (${JSON.stringify(bar.controls)})`).toBeGreaterThanOrEqual(width < 768 ? 0 : 1);
            const first = bar.controls[0];
            for (const c of bar.controls) {
              expect({ h: c.h, radius: c.radius, border: c.border }, `${route} @${width} ${bar.id}: «${c.id}» looks like «${first.id}» (${JSON.stringify(bar.controls)})`).toEqual({ h: first.h, radius: first.radius, border: first.border });
            }
          }
        } finally {
          await ctx.close();
        }
      }
    });
  }

  // Page against page, not width against width (Sapir 22/12, «למה הכפתור של
  // הסינון שונה ב2 מקומות»).
  type ListControls = { sortPlace: string; options: string[]; chipKinds: string[] };
  async function listControls(browser: Browser, route: "/producers" | "/map", side: Side, width: number): Promise<ListControls> {
    const ctx = await openContext(browser, side, width);
    try {
      const page = await ctx.newPage();
      await page.goto(route);
      await stableChoices(page, "main");
      // The rating option waits for enough reviews in the loaded list, which
      // the two pages load differently; its place is checked when it is there.
      const read = (root: string) =>
        page.evaluate((sel) => {
          // In «סינון» the options are buttons, one of them pressed.
          const group = [...document.querySelectorAll<HTMLElement>(`${sel} [data-testid*="sort"][role=radiogroup], ${sel} [data-testid*="sort"] [role=radiogroup]`)]
            .find((el) => el.checkVisibility());
          if (group) return [...group.querySelectorAll<HTMLElement>("[role=radio]")].map((el) => el.innerText.trim());
          const box = [...document.querySelectorAll<HTMLElement>(`${sel} [data-testid*="sort"]:is(select)`)]
            .find((el) => el.closest("div")?.checkVisibility() && el.getBoundingClientRect().width > 0);
          return box instanceof HTMLSelectElement ? [...box.options].map((o) => o.text) : null;
        }, root);
      const onPage = await read("main");
      const chipKinds = await page.evaluate(() => {
        const kinds: string[] = [];
        const row = document.querySelector('[data-testid="producers-filter-row"], [data-testid="map-service-row"]');
        for (const el of row?.querySelectorAll<HTMLElement>("button") ?? []) {
          if (!el.checkVisibility()) continue;
          const id = el.dataset.testid ?? "";
          const kind = /(promoted|service)-chip-/.test(id) ? "service" : el.closest("[role=toolbar]") && el.hasAttribute("data-roving-chip") ? "category" : "";
          if (kind && kinds.at(-1) !== kind) kinds.push(kind);
        }
        return kinds;
      });
      let options = onPage;
      // eslint-disable-next-line playwright/no-conditional-in-test -- the width is this helper's parameter
      if (width < 1024) {
        const trigger = page
          .locator('[data-testid="header-discovery-filters"]:visible, [data-testid="header-filters-button"]:visible')
          .first();
        await hydrated(trigger, `${route} «סינון»`);
        await expect(trigger).toBeInViewport();
        await trigger.click();
        await expect(page.locator(SHEET)).toBeVisible();
        options = (await read(SHEET)) ?? onPage;
      }
      expect(options, `${route} (${width}): a «מיון» control is on the page or in «סינון»`).not.toBeNull();
      return { sortPlace: onPage ? "page" : "sheet", options: options!, chipKinds };
    } finally {
      await ctx.close();
    }
  }

  // 820: a tablet, where «סינון» is still a sheet on both pages.
  for (const [side, width] of [["phone", 390], ["desktop", 820], ["desktop", 1280]] as const) {
    test(`/producers and /map: same «מיון» and same chip order (${width})`, async ({ browser }) => {
      test.setTimeout(90_000);
      const list = await listControls(browser, "/producers", side, width);
      const map = await listControls(browser, "/map", side, width);
      expect(map.sortPlace, "where «מיון» is").toBe(list.sortPlace);
      const shared = (own: string[], other: string[]) => own.filter((o) => other.includes(o));
      expect(shared(list.options, map.options).length, "«הצטרפו לאחרונה» and «מרחק» are on both").toBeGreaterThanOrEqual(2);
      expect(shared(map.options, list.options), "the options, in order").toEqual(shared(list.options, map.options));
      // eslint-disable-next-line playwright/no-conditional-in-test -- the side is this test's parameter
      const kinds = side === "phone" ? ["category", "service"] : [];
      // eslint-disable-next-line playwright/no-conditional-in-test, playwright/no-conditional-expect -- the desktop rows hold categories only
      if (kinds.length) expect({ list: list.chipKinds, map: map.chipKinds }, "the chip row's kinds, in order").toEqual({ list: kinds, map: kinds });
    });
  }

  // Sapir 22/12, «למה בחרו עיר וסינון מופיע ככה בדף הבית»: on desktop the two
  // stood in a row of their own, away from the search. 26/12: home got one bar
  // and the lists did not, so it is asked of every page.
  for (const route of ROUTES) {
    test(`${route}: one bar holds city, search and «סינון», in that order, at every width`, async ({ browser }) => {
      test.setTimeout(90_000);
      const home = route === "/";
      for (const width of LAYOUT_WIDTHS) {
        const side = sideOf(width);
        const ctx = await openContext(browser, side, width);
        try {
          const page = await ctx.newPage();
          // eslint-disable-next-line playwright/no-conditional-in-test -- the branch is on this test's own route
          if (isWhatsOn(route)) await answerWithOneRow(page, route, true);
          await page.goto(route);
          // eslint-disable-next-line playwright/no-conditional-in-test -- the branch is on this test's own route
          const bar = page.locator(home ? HOME_SEARCH[side] : HEADER_BAR);
          await expect(bar).toHaveCount(1);
          // /group-buys has nothing to put in «סינון»: its one choice is on the row.
          // eslint-disable-next-line playwright/no-conditional-in-test -- the branch is on this test's own route
          const ids = BAR_IDS[home ? "home" : "header"][side].slice(0, route === "/group-buys" ? 2 : 3);
          const boxes = [];
          for (const id of ids) await expect(bar.getByTestId(id), `@${width}: ${id} is in the bar`).toBeVisible();
          // Measured together, once all are there: the last to arrive moves the others.
          for (const id of ids) boxes.push((await bar.getByTestId(id).boundingBox())!);
          const mid = (b: { y: number; height: number }) => b.y + b.height / 2;
          for (const b of boxes) expect(Math.abs(mid(b) - mid(boxes[0])), `@${width}: one row`).toBeLessThanOrEqual(ROW_PX);
          // Hebrew: the first control is the rightmost.
          for (const [i, b] of boxes.slice(1).entries()) expect(boxes[i].x, `@${width}: ${ids[i]} comes before ${ids[i + 1]}`).toBeGreaterThan(b.x);
          await expect(page.locator("main").getByRole("button", { name: /^(סינון|בחרו עיר|בחירת עיר)/ }).locator("visible=true"), `@${width}: no second copy of the same controls`).toHaveCount(home ? 2 : 0);
          // Words with no room are left out whole, never cut.
          const cut = await bar.evaluate(wordsCut);
          expect(cut, `@${width}: words cut in the bar`).toEqual([]);
        } finally {
          await ctx.close();
        }
      }
    });
  }

  // Between the logo and the account the bar was squeezed to 2px at 768 with
  // 200% text, and its buttons lay over the cart. It takes a row of its own.
  test("with 200% text the bar and its search keep their size beside the logo and the account", async ({ browser }) => {
    for (const [width, size] of [[768, "150%"], [768, "200%"], [1024, "200%"], [1280, "200%"]] as const) {
      const ctx = await openContext(browser, "desktop", width);
      try {
        const page = await ctx.newPage();
        await page.goto("/producers");
        const bar = page.locator(HEADER_BAR);
        await expect(bar.getByTestId("header-filters-button")).toBeVisible();
        await scaleText(page, size);
        const reading = await page.evaluate(textScaleReader, await page.locator("header").elementHandle());
        expect(reading.overlapping, `${size} @${width}: controls on top of each other`).toEqual([]);
        expect((await bar.getByTestId("header-search").boundingBox())!.width, `${size} @${width}: the search has room`).toBeGreaterThan(200);
      } finally {
        await ctx.close();
      }
    }
  });

  // Sapir 22/12: «האם זה בסדר שהסינון ארוך כל כך». The panel grew one group at
  // a time and nothing measured it. Measured after the regrouping with
  // the live businesses: 740 to 880px (/map is the longest). A new filter joins a group that
  // is there; a panel that needs more than the budget needs a new layout.
  // /events and /experiences offer «סינון» only when there is something to
  // choose between, so a quiet week has no panel to measure. /group-buys has
  // none: its one choice is on the row at every width.
  for (const route of ["/", "/producers", "/map"] as const) {
    test(`${route}: on a phone the open «סינון» stays short, and its button says how many results`, async ({ browser }) => {
      test.setTimeout(60_000);
      const ctx = await openContext(browser, "phone");
      try {
        const page = await ctx.newPage();
        await page.goto(route);
        const trigger = page.locator('[data-testid="header-discovery-filters"]:visible, [data-testid="home-hero-filter-button"]:visible').first();
        await hydrated(trigger, `${route} «סינון»`);
        await expect(trigger).toBeInViewport();
        await trigger.click();
        const panel = page.locator(SHEET);
        await expect(panel).toBeVisible();
        // Empty choices can look stable while the count request is pending.
        await expect(panel.getByTestId("filter-sheet-choices-pending")).toHaveCount(0);
        await expect(panel.locator("h3:visible").first()).toBeVisible();
        await stableChoices(page, SHEET);
        const size = await panel.evaluate((el) => ({
          // The whole panel as if nothing in it were scrolled away: only its body scrolls.
          height: (el as HTMLElement).offsetHeight + [...el.querySelectorAll('[data-testid="filter-sheet-body"]')]
            .reduce((hidden, body) => hidden + body.scrollHeight - body.clientHeight, 0),
          // Topics that stand open. A folded one is a single row (Sapir 28/12),
          // and the height below still counts it.
          groups: [...el.querySelectorAll("h3")].filter((h) => h.checkVisibility() && !h.querySelector('[aria-expanded="false"]')).length,
        }));
        expect(size.groups, `${route}: the panel names its groups in h3`).toBeGreaterThan(0);
        expect(size.groups, `${route}: open groups in the panel`).toBeLessThanOrEqual(PANEL_MAX_GROUPS);
        expect(size.height, `${route}: height of the panel's content`).toBeLessThanOrEqual(PANEL_MAX_PX);
        await expect(panel.getByTestId("filter-sheet-apply-footer"), `${route}: the button counts`).toContainText(/\d|אחד|אחת|שני|שתי/);
      } finally {
        await ctx.close();
      }
    });
  }

  // 22/12: smooth scrolling took the wheel, so a mouse over the open panel
  // moved the page and the panel's last filters could not be reached.
  test("the mouse wheel over an open «סינון» scrolls the panel, not the page", async ({ browser }) => {
    // 500 high: with the demo data's few choices the panel is only a little
    // taller than its frame at 600, and has less than the 50px below to scroll.
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 500 } });
    try {
      const page = await ctx.newPage();
      await page.goto("/producers");
      const trigger = page.locator('[data-testid="header-filters-button"]:visible');
      await hydrated(trigger, "«סינון»");
      await expect(trigger).toBeInViewport();
      await trigger.click();
      const panel = page.locator(SHEET);
      await expect(panel).toBeVisible();
      // The choices scroll; the panel's title and buttons stay (26/12).
      const body = panel.getByTestId("filter-sheet-body");
      // Wait for real content and a scrollable body before sending the wheel.
      await expect(panel.getByTestId("filter-sheet-choices-pending")).toHaveCount(0);
      await expect.poll(() => body.evaluate((el) => el.scrollHeight - el.clientHeight),
        { message: "the choices have more than 50px to scroll" }).toBeGreaterThan(50);
      let start = -1;
      await expect.poll(async () => {
        const now = await page.evaluate(() => Math.round(scrollY));
        const rested = now === start;
        start = now;
        return rested;
      }, { message: "the page rests after the panel opens", intervals: [200] }).toBe(true);
      const box = (await body.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      // eslint-disable-next-line e2e-sticky/no-bare-wheel -- the wheel over a desktop panel is the subject
      await page.mouse.wheel(0, 200);
      await expect.poll(() => body.evaluate((el) => el.scrollTop), { message: "the panel's choices scrolled" }).toBeGreaterThan(50);
      expect(await page.evaluate(() => Math.round(scrollY)), "the page stayed").toBe(start);
    } finally {
      await ctx.close();
    }
  });

  // 27/12: opened before its counts came, the panel took the focus and the
  // browser scrolled the page to it. Held on purpose, so no fast server hides it.
  test("a desktop «סינון» that waits for its counts never moves the page", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 500 } });
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    try {
      const page = await ctx.newPage();
      await page.route(/[?&]facets=true/, async (route) => {
        await held;
        await route.continue();
      });
      await page.goto("/producers");
      const trigger = page.locator('[data-testid="header-filters-button"]:visible');
      await hydrated(trigger, "«סינון»");
      await expect(trigger).toBeInViewport();
      await trigger.click();
      const panel = page.locator(SHEET);
      await expect(panel).toBeFocused();
      const top = () => page.evaluate(() => Math.round(scrollY));
      expect(await top(), "the page while the panel waits").toBe(0);
      release();
      await expect(panel.getByTestId("filter-sheet-choices-pending")).toHaveCount(0);
      await expect(panel).not.toBeFocused();
      expect(await top(), "the page once the choices are in").toBe(0);
    } finally {
      release();
      await ctx.close();
    }
  });

  test("/: the search opens under the title and docks at the top, at every width", async ({ browser }) => {
    test.setTimeout(90_000);
    for (const width of LAYOUT_WIDTHS) {
      // eslint-disable-next-line playwright/no-conditional-in-test -- the branch is on this test's own route, width or project, never on what the page shows
      const side = sideOf(width);
      const ctx = await openContext(browser, side, width);
      try {
        const page = await ctx.newPage();
        await page.goto("/");
        const bar = page.locator(HOME_SEARCH[side]);
        await expect(bar, `@${width}: the home search bar is shown`).toBeVisible();
        const header = await page.locator("header").first().boundingBox();
        const before = await bar.boundingBox();
        expect(before!.y, `@${width}: at the top of the page the search sits below the header, under the title`).toBeGreaterThan(header!.y + header!.height);
        // eslint-disable-next-line e2e-sticky/no-bare-wheel -- the describe runs in the desktop Chromium project only
        await page.mouse.wheel(0, 1200);
        await expect.poll(async () => Math.round((await bar.boundingBox())!.y), { message: `@${width}: scrolled, the search docks at the top` }).toBeLessThanOrEqual(16);
        const off = await centreOffset(page, HOME_SEARCH[side]);
        expect(Math.abs(off), `@${width}: docked, the search's centre is ${off}px off the page axis`).toBeLessThanOrEqual(AXIS_PX);
        // eslint-disable-next-line playwright/no-conditional-in-test -- the width is this test's parameter: the phone header has no centre search box
        if (side === "desktop") {
          // Docked, the pill takes the header search's own box (kept, invisible,
          // on home): same x, width and y, so nothing jumps between pages.
          const docked = (await bar.boundingBox())!;
          const slot = (await page.getByTestId("header-search").boundingBox())!;
          for (const k of ["x", "y", "width", "height"] as const) {
            // eslint-disable-next-line playwright/no-conditional-expect -- the branch is on this test's own route, width or project, never on what the page shows
            expect(Math.abs(docked[k] - slot[k]), `@${width}: docked ${k} ${Math.round(docked[k])} vs the header search's ${Math.round(slot[k])}`).toBeLessThanOrEqual(2);
          }
        }
      } finally {
        await ctx.close();
      }
    }
  });
});

// Sapir 22/12: Tel Aviv with a category nobody there has showed «clear all»
// with no filter beside it, the chosen category scrolled out of its row, and
// every category of the site as chips running under the chat button.
test.describe("an empty list says what emptied it", () => {
  for (const width of [390, 1280]) {
    test(`/producers: each filter is named, comes off in one tap, and the way out fits the screen (${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.route(/\/producers\?/, (route) => (route.request().resourceType() === "document" ? route.fallback()
        : route.fulfill({ json: [], headers: { "x-total-count": "0", "access-control-expose-headers": "x-total-count" } })));
      const city = "תל אביב-יפו";
      await page.goto(`/producers?city=${encodeURIComponent(city)}&vegetarian=1`);
      const empty = page.getByTestId("producers-filter-empty");
      await expect(empty).toBeVisible();
      const filters = empty.getByTestId("producers-empty-filters");
      await expect(filters.getByRole("button")).toHaveCount(2);
      await expect(filters.getByTestId("producers-empty-filter-city")).toContainText(city);
      // Everything it offers is in the first screen, clear of the chat button.
      const bottom = await empty.getByTestId("producers-empty-clear").evaluate((button) => button.getBoundingClientRect().bottom);
      expect(bottom).toBeLessThan(844);
      await filters.getByTestId("producers-empty-filter-city").click();
      await expect.poll(() => new URL(page.url()).searchParams.has("city")).toBe(false);
      await expect(filters.getByRole("button")).toHaveCount(1);
    });
  }
});
