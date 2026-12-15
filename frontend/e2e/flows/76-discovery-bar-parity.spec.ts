import { test, expect } from "./_cloudinary-stub";
import type { Browser, Page } from "@playwright/test";
import { hydrated } from "./_hydrated";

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
 * NOT COVERED: the choices inside the city dialog (66-discovery-city-parity
 * owns that dialog), a signed-in visitor, sort (a select, read by 69).
 */

const ROUTES = ["/", "/producers", "/map", "/events", "/experiences", "/group-buys"] as const;
const ROW_WIDTHS = [768, 1024, 1280] as const;
const ROW_PX = 6;

type Known = { page: RegExp; side: "phone" | "desktop" | "both"; label: RegExp; reason: string };

/** Intended differences. A new difference gets a fix, or a row that says why. */
const KNOWN: readonly Known[] = [
  {
    page: /^\/$/,
    side: "phone",
    label: /.*/,
    reason:
      "Home's phone category chip row pins under the header after scroll; desktop offers the same categories as photo tiles that link to each category page (ADR-046 row 5). 69 holds that pair.",
  },
];

type Side = "phone" | "desktop";
type Read = { row: string[]; sheet: string[] };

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
        "[aria-pressed], [role=tab], [role=radio], [role=checkbox], [role=switch], input[type=checkbox], input[type=radio], [data-key]";
      for (const el of root.querySelectorAll<HTMLElement>(sel)) {
        if (el.closest("[aria-hidden='true'], .leaflet-container")) continue;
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

async function readChoices(browser: Browser, route: string, side: Side): Promise<Read> {
  const ctx = await openContext(browser, side);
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
              '[data-discovery-slot="filter"] button:visible, [data-testid="producers-filters-button"]:visible',
            )
            .first();
    let sheet: string[] = [];
    if ((await trigger.count()) > 0) {
      await hydrated(trigger, `${route} «סינון» (${side})`);
      await trigger.click();
      await expect(page.locator(SHEET), `${route}: «סינון» opens its sheet (${side})`).toBeVisible();
      sheet = await stableChoices(page, SHEET);
    }
    return { row: row.filter((l) => !sheet.includes(l) || side === "desktop"), sheet };
  } finally {
    await ctx.close();
  }
}

const explained = (route: string, side: Side, label: string) =>
  KNOWN.some((k) => (k.side === side || k.side === "both") && k.page.test(route) && k.label.test(label));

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
          // /producers keeps its own rail (scripts/checks/discovery-bar-guard.sh ALLOWED).
          // eslint-disable-next-line playwright/no-conditional-in-test -- the route is this test's parameter
          if (route !== "/producers") expect(rows.length, `${route} @${width}: a DiscoveryBar is painted`).toBeGreaterThan(0);
          for (const bar of rows) {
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
      test.setTimeout(90_000);
      const phone = await readChoices(browser, route, "phone");
      const desktop = await readChoices(browser, route, "desktop");
      // Control: a dead selector reads nothing at both widths and the sets would
      // be equal. Every discovery page offers at least one choice somewhere.
      expect(phone.row.length + phone.sheet.length, `${route}: the phone read must find choices`).toBeGreaterThan(0);
      expect(desktop.row.length + desktop.sheet.length, `${route}: the desktop read must find choices`).toBeGreaterThan(0);
      const p = new Set([...phone.row, ...phone.sheet]);
      const d = new Set([...desktop.row, ...desktop.sheet]);
      const onlyPhone = [...p].filter((l) => !d.has(l) && !explained(route, "phone", l));
      const onlyDesktop = [...d].filter((l) => !p.has(l) && !explained(route, "desktop", l));
      expect(onlyPhone, `${route}: a choice only the phone offers`).toEqual([]);
      expect(onlyDesktop, `${route}: a choice only desktop offers`).toEqual([]);
      const twice = desktop.row.filter((l) => desktop.sheet.includes(l));
      expect(twice, `${route}: a desktop choice both on the row and in «סינון»`).toEqual([]);
    });
  }
});
