import { test, expect, type Page } from "./_cloudinary-stub";
import { pagesOf, type ScanEntry, type SweepRole } from "../axe-routes";
import {
  GUEST_PAGES,
  SIGNED_IN_ROLES,
  crashHeading,
  expectAsked,
  keepRefreshedSession,
  notProvisioned,
  openWhole,
  resolvePath,
  sessionOf,
} from "./_every-page";
import { RUN_FIXTURE_NAME, stableCatalog } from "./_stable-catalog";
import { readTextScale, scaleText, type TextScaleReading } from "./_text-scale";
import { readLabels } from "./_label-faults";
import { brokenWords, namesOf, withLongNames, wideFaults, WIDE } from "./_filled-page";
import { readList } from "./_list-read";
import { cutAt, expectLooks, PHONE_WIDTHS } from "./_page-looks";
import { unevenFields } from "./_uneven-fields";
import { iconAlone } from "./_icon-alone";

/**
 * Spec:  94-every-page-big-text (MEH-4467)
 *
 * Every page of ../axe-routes.ts, as the role that uses it, on a 375px phone
 * with 200% text (WCAG 1.4.4): the page does not scroll sideways and no
 * control sits past either side of the screen. A new page is opened unasked,
 * because AxeRouteCoverage.test.js refuses a page that is not in that list.
 *
 * In the same visit, before the text grows, `_page-looks.ts` measures the page
 * at its normal size: finger size, whole words, room above a heading, a tablet's
 * width and dark mode. Until 29/12/2026 each of these opened pages of its own
 * (specs 78, 80 and 89), 13 to 48 of the public ones, and left out the rest.
 *
 * 24/12/2026: the six pages of spec 44 were the only ones measured, and 20
 * others had a control or a line past the edge: every owner dashboard page
 * («עוזרת»), the row tools of events and workshops, the owner's «ביטול» on a
 * new event, seven admin pages.
 *
 * Before the text grows, the same loaded page is read at three widths for a
 * short button label in two lines and an odd one in a row (_label-faults.ts),
 * and for a lost value, very long names and a very wide screen
 * (_filled-page.ts, 31/12/2026): no page is opened for it.
 *
 * Limits: each page as it opens, so a dialog, a closed row or a second tab is
 * not measured here (96 presses what opens them, and `_state-checks.ts`
 * measures every window any flow opens). Words cut by an edge with no «…» are
 * found; a label shortened with «…» is not (`_page-looks.ts` reads that, at the
 * normal size). At 320px with 200% nothing is held. CSS reflow
 * only: the size is set after load, as in spec 44.
 */

const WIDTH = 375;
const HEIGHT = 812;
/** Phone, tablet, computer: where a label breaks is a matter of width. */
const LABEL_WIDTHS = [1280, 768, WIDTH];
const SETTLE_MS = 8_000;
/** One page load each: the most businesses one test opens. */
const MOST_BUSINESSES = 5;
/** TABS of app/[locale]/admin/producers/[id]/edit/page.js; a control below compares it with the page. */
const FORM_SECTIONS = ["details", "products", "delivery", "events", "owner", "badges", "orders", "tools"] as const;

async function open(page: Page, entry: ScanEntry): Promise<void> {
  const target = await resolvePath(page, entry);
  await openWhole(page, target, entry.lands);
  expect(await brokenWords(page), `${target} shows words, not a value the code lost`).toEqual([]);
}

/** The loaded page on a very wide screen, at three usual widths, and with the longest names a business may have. */
async function expectWhole(page: Page, entry: ScanEntry, names: () => Promise<string[]>): Promise<void> {
  await page.setViewportSize(WIDE);
  await expect.poll(() => wideFaults(page), { message: `${entry.route} on a ${WIDE.width}px screen` }).toEqual([]);
  for (const width of LABEL_WIDTHS) {
    await page.setViewportSize({ width, height: HEIGHT });
    await expect.poll(async () => (await readLabels(page)).faults, { message: `labels of ${entry.route} at ${width}px` }).toEqual([]);
  }
  // Read until it holds: a card counts again how many badges fit once its size changed.
  await withLongNames(page, await names(), () => expect(async () => {
    const r = await readTextScale(page);
    expect([...r.offscreen, ...r.unreachable, ...r.squeezed, ...r.cut, ...r.overlapping], `${entry.route} with the longest names`).toEqual([]);
    expect(r.overflowX, `${entry.route} with the longest names scrolls sideways: ${r.wide.join()}`).toBeLessThanOrEqual(0);
  }).toPass({ timeout: 5_000 }));
}

async function expectFits(page: Page, entry: ScanEntry, role?: SweepRole): Promise<void> {
  const names = namesOf(page);
  await open(page, entry);
  // The page is open: the rest of how it looks is measured here, at the normal size.
  if (role) await expectLooks(page, role, entry);
  await expectWhole(page, entry, names);
  let last: TextScaleReading | null = null;
  await expect(async () => {
    // Written again on every attempt: a re-render of <html> can drop it (spec 44, MEH-3436).
    await scaleText(page, "200%");
    const first = await readTextScale(page);
    await scaleText(page, "200%");
    last = await readTextScale(page);
    expect(last.rootPx, "control: the text is twice its size").toBe(32);
    expect(last.controls, "control: the page has controls to measure").toBeGreaterThan(3);
    expect(last.offscreen, `controls past the edge of a ${WIDTH}px screen`).toEqual([]);
    expect(last.unreachable, "controls of a fixed bar or window that no scroll reaches").toEqual([]);
    expect(last.squeezed, "text squeezed to a few letters a line").toEqual([]);
    expect(last.cut, "words cut by the edge of a card or a row").toEqual([]);
    expect(last.overlapping, "two controls drawn over each other").toEqual([]);
    expect(last.overflowX, `the page scrolls sideways; past the edge: ${JSON.stringify(last.wide, null, 1)}`).toBeLessThanOrEqual(0);
    expect(first, "the layout stands still").toEqual(last);
  }).toPass({ timeout: SETTLE_MS });
}

test.use({ viewport: { width: WIDTH, height: HEIGHT }, loadGuard: "errors" }); // the text grows on a loaded page, so every page shifts by design (spec 44)

test.beforeEach(({ page: _page }, info) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gates on the Playwright project, which the product cannot move
  test.skip(!info.project.use.isMobile, "a phone check; the width is set here, so desktop would repeat it");
});

test.describe("control: the reader sees what does not fit", () => {
  const html = (row: string) =>
    `<html dir="rtl"><meta name="viewport" content="width=device-width"><body style="margin:0"><main>${row}</main></body></html>`;
  const buttons = (style: string) =>
    `<div style="display:flex;gap:8px;${style}">${["שמירה", "ביטול", "תצוגה מקדימה", "שכפול"].map((w, i) => `<button data-testid="tool-${i}" style="flex-shrink:0;font-size:1rem;padding:0 1.5rem">${w}</button>`).join("")}</div>`;

  test("a row that cannot wrap is found, in the page's width and by name", async ({ page }) => {
    await page.setContent(html(buttons("")));
    await scaleText(page, "200%");
    const r = await readTextScale(page);
    expect(r.overflowX).toBeGreaterThan(50);
    expect(r.offscreen.join()).toContain("@tool-3");
    expect(JSON.stringify(r), "a name says where, never the words of the page").not.toContain("שכפול");
    expect(r.wide.length).toBeGreaterThan(0);
  });

  test("a row clipped to 1px for screen readers is not counted", async ({ page }) => {
    await page.setContent(html(`<div style="position:absolute;width:1px;height:1px;overflow:hidden">${buttons("")}</div>`));
    await scaleText(page, "200%");
    expect(await readTextScale(page)).toMatchObject({ controls: 0, offscreen: [] });
  });

  test("the same row that wraps, or that scrolls sideways, is clean", async ({ page }) => {
    for (const style of ["flex-wrap:wrap", "overflow-x:auto"]) {
      await page.setContent(html(buttons(style)));
      await scaleText(page, "200%");
      expect(await readTextScale(page), style).toMatchObject({ controls: 4, overflowX: 0, offscreen: [], wide: [] });
    }
    // The press area of a chip hangs under its row, which is not a window that scrolls down.
    const chips = buttons("overflow-x:auto;position:relative;height:40px").replace("</div>", '<i style="position:absolute;top:0;width:1px;height:45px"></i></div>');
    await page.setContent(html(`<div role="dialog" style="position:fixed;inset:0;overflow:hidden">${chips}</div>`));
    await scaleText(page, "200%");
    expect((await readTextScale(page)).offscreen, "a row of chips in a window").toEqual([]);
  });

  test("words cut by the edge of a card are found; «…», a scroller and words that wrap are not", async ({ page }) => {
    const card = (box: string, words: string) =>
      `<div style="width:150px;overflow:hidden;font-size:1rem"><p data-testid="price" style="margin:0;${box}">${words}</p></div>`;
    await page.setContent(html(card("white-space:nowrap", "הזמנה במהמקור עכשיו")));
    await scaleText(page, "200%");
    expect((await readTextScale(page)).cut.join()).toContain("@price");
    for (const style of ["white-space:nowrap;overflow:hidden;text-overflow:ellipsis", "white-space:nowrap;overflow-x:auto", ""]) {
      await page.setContent(html(card(style, "הזמנה במהמקור עכשיו")));
      await scaleText(page, "200%");
      expect((await readTextScale(page)).cut, style || "wraps").toEqual([]);
    }
    // A window drawn inside a clipping panel, as the calendar in the filters of /map, is not clipped by it.
    await page.setContent(html(card("position:fixed;inset:0", "הזמנה במהמקור עכשיו").replace("150px;", "150px;height:50px;")));
    await scaleText(page, "200%");
    expect((await readTextScale(page)).cut, "a window inside a panel").toEqual([]);
  });

  test("a short label in two lines and an odd one in a row are found; room, two lines on purpose and the chosen tab are not", async ({ page }) => {
    const row = (style: string, last: string, attrs = "") =>
      `<div style="display:flex">${["חלב", "לחם", "דבש"].map((w) => `<button style="font-size:14px">${w}</button>`).join("")}<button ${attrs} style="font-size:14px;${style}">${last}</button></div>`;
    for (const [what, body, found] of [
      ["narrow", row("width:60px", "כל הקטגוריות"), 1],
      ["wide", row("width:160px", "כל הקטגוריות"), 0],
      ["on purpose", row("width:60px", '<span style="display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2">כל הקטגוריות</span>'), 0],
      ["on purpose, with a scrap in the second line", row("width:170px;flex:none;font-family:Arial;text-align:start", '<span data-two-lines>What would you like to do?</span>'), 1],
      ["the same in two even lines", row("width:170px;flex:none;font-family:Arial;text-align:start", '<span data-two-lines style="display:block;text-wrap:balance">What would you like to do?</span>'), 0],
      ["a hyphen left at the end of a line", row("width:80px;text-align:start", "מופיע ב-Claude"), 1],
      ["smaller", row("font-size:12px", "הכול"), 1],
      ["chosen", row("font-weight:700", "הכול", 'aria-current="page"'), 0],
    ] as const) {
      await page.setContent(html(body));
      const { read, faults } = await readLabels(page);
      expect(read, `control: ${what} was read`).toBeGreaterThan(2);
      expect(faults, what).toHaveLength(found);
    }
  });

  test("a lost value, a page stuck to one side, and a long name that does not fit are found; the same page in order is not", async ({ page }) => {
    const card = (style: string) => `<h1 style="margin:0">${"דף ".repeat(9)}</h1><p data-testid="card" style="width:150px;margin:0;${style}">מאפייה</p>`;
    await page.setContent(html(`<p>סך הכול NaN ש״ח, undefined</p>`));
    expect(await brokenWords(page)).toEqual(["NaN", "undefined"]);
    await page.setContent(html("<p>null-safe.example, 12 ש״ח</p>"));
    expect(await brokenWords(page)).toEqual([]);

    await page.setViewportSize(WIDE);
    for (const [margin, found] of [["0", 1], ["0 auto", 0]] as const) {
      await page.setContent(html(`<div style="width:900px;margin:${margin}"><h1>דף</h1><p>מילים</p><button style="width:100%">שליחה</button></div>`));
      expect(await wideFaults(page), margin).toHaveLength(found);
    }

    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    for (const [style, fits] of [["overflow:hidden;white-space:nowrap", false], ["overflow-wrap:anywhere", true]] as const) {
      await page.setContent(html(card(style)));
      let cut = 0;
      const places = await withLongNames(page, ["מאפייה"], async () => void (cut += (await readTextScale(page)).cut.length));
      expect(places, "control: the name was swapped").toBe(1);
      expect(cut === 0, style).toBe(fits);
      await expect(page.getByTestId("card"), "the name is put back").toHaveText("מאפייה");
    }
  });

  test("text squeezed to a letter a line is found; a long word in a narrow card is not", async ({ page }) => {
    const row = (width: string) => `<div style="display:flex"><p data-testid="name" style="width:${width};overflow-wrap:anywhere;margin:0">מאפיית המחמצת</p></div>`;
    await page.setContent(html(row("1px")));
    await scaleText(page, "200%");
    expect((await readTextScale(page)).squeezed.join()).toContain("@name");
    await page.setContent(html(row("3em")));
    await scaleText(page, "200%");
    expect((await readTextScale(page)).squeezed).toEqual([]);
  });

  test("an icon button drawn over a control's words is found", async ({ page }) => {
    const heart = (pull: string) => `<button aria-label="שמירה" style="margin-inline-start:${pull};padding:0;border:0"><svg width="24" height="24"></svg></button>`;
    for (const [pull, found] of [["-2rem", 1], ["0", 0]] as const) {
      await page.setContent(html(`<div style="display:flex;align-items:center"><a href="#">מאפיית המחמצת</a>${heart(pull)}</div>`));
      await scaleText(page, "200%");
      expect((await readTextScale(page)).overlapping, pull).toHaveLength(found);
    }
  });

  test("an icon that its list has scrolled under the row below is not over that row; one drawn there is", async ({ page }) => {
    const icon = '<button aria-label="הסבר" style="display:block;padding:0;border:0"><svg width="24" height="24"></svg></button>';
    for (const [overflow, found] of [["auto", 0], ["visible", 1]] as const) {
      await page.setContent(html(`<div style="height:40px;overflow:${overflow}"><div style="height:28px"></div>${icon}</div><button style="display:block;padding:0;border:0">הצגה</button>`));
      await scaleText(page, "200%");
      expect((await readTextScale(page)).overlapping, overflow).toHaveLength(found);
    }
  });

  test("two controls drawn over each other are found; links that wrap in a sentence are not", async ({ page }) => {
    const tabs = ["סקירה", "הזמנות"].map((w) => `<a href="#" style="width:20px;white-space:nowrap">${w}</a>`).join("");
    await page.setContent(html(`<div style="display:flex">${tabs}</div>`));
    await scaleText(page, "200%");
    expect((await readTextScale(page)).overlapping).toHaveLength(1);
    await page.setContent(html(`<p style="width:200px">בלחיצה מאשרים את <a href="#">תנאי השימוש באתר</a> ואת <a href="#">מדיניות הפרטיות המלאה</a></p>`));
    await scaleText(page, "200%");
    expect((await readTextScale(page)).overlapping).toEqual([]);
  });

  test("an icon left alone above its sentence is found; one beside it is not", async ({ page }) => {
    const line = (width: number, wrap: string) => page.setContent(html(`<p style="display:flex;flex-wrap:${wrap};width:${width}px"><svg width="16" height="16"></svg><span>עוד חסרים פרטים לפני השליחה לבדיקה</span></p>`));
    await line(120, "wrap");
    expect((await page.evaluate(iconAlone)).alone, "the sentence dropped under it").toHaveLength(1);
    await line(400, "wrap");
    expect(await page.evaluate(iconAlone)).toEqual({ measured: 1, alone: [] });
    await line(120, "nowrap");
    expect((await page.evaluate(iconAlone)).alone, "a row that may not wrap").toHaveLength(0);
    const box = (clip: string) => page.setContent(html(`<p style="display:flex;flex-wrap:wrap;align-content:flex-end;height:20px;line-height:20px;width:80px;margin-top:40px;overflow:${clip}"><svg width="16" height="16"></svg><span>מודיעין־מכבים</span></p>`));
    await box("hidden");
    expect((await page.evaluate(iconAlone)).alone, "an icon its own box hides").toHaveLength(0);
    await box("visible");
    expect((await page.evaluate(iconAlone)).alone, "the same icon, in sight").toHaveLength(1);
  });

  test("two boxes of one row at different heights or of different sizes are found; an even row is not", async ({ page }) => {
    const field = (label: string, height = 44) => `<div style="width:140px"><label>${label}<input style="display:block;width:120px;height:${height}px;box-sizing:border-box"></label></div>`;
    const row = (...fields: string[]) => page.setContent(html(`<div style="display:flex;gap:8px">${fields.join("")}</div>`));
    await row(field("מחיר"), field("מקסימום משתתפים, לא חובה"));
    expect((await page.evaluate(unevenFields)).uneven, "a label of two lines").toHaveLength(1);
    await row(field("כותרת"), field("קטגוריה", 38));
    expect((await page.evaluate(unevenFields)).uneven, "a smaller box").toHaveLength(1);
    await row(field("מחיר"), field("מקסימום"));
    expect(await page.evaluate(unevenFields)).toEqual({ measured: 2, uneven: [] });
  });
});

test("control: a 200 that shows another page is refused", async ({ page }) => {
  const shell = (body: string) => page.route("**/contact", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body }));
  await shell("<h1>יצירת קשר</h1>");
  await page.goto("/contact");
  await expectAsked(page, "/contact");
  await shell(`<h1>${crashHeading("he")}</h1>`);
  await page.goto("/contact");
  await expect(expectAsked(page, "/contact")).rejects.toThrow("did not crash");
  await shell('<h1>כניסה</h1><script>history.replaceState(null, "", "/login")</script>');
  await page.goto("/contact");
  await expect(expectAsked(page, "/contact")).rejects.toThrow("stays on its own address");
});

test.describe("200% text on every public page", () => {
  for (const entry of GUEST_PAGES) {
    test(entry.route, entry.details ?? {}, async ({ page }) => {
      await expectFits(page, entry, "guest");
    });
  }
});

for (const role of SIGNED_IN_ROLES) {
  test.describe(`200% text on every page, signed in as ${role}`, () => {
    const reason = notProvisioned(role);
    // eslint-disable-next-line playwright/no-skipped-test -- gates on the login fixture and its password, not on the product (specs 12 and 25)
    test.skip(reason !== null, reason ?? "");
    test.use({ storageState: async ({}, use) => use(sessionOf(role)) });

    for (const entry of pagesOf(role)) {
      test(entry.route, entry.details ?? {}, async ({ page }) => {
        await expectFits(page, entry, role);
        // A lost session lands on /login, whose controls would all fit.
        expect(new URL(page.url()).pathname, "still signed in").not.toMatch(/\/login$/);
        await keepRefreshedSession(page, role);
      });
    }
  });
}

/**
 * The page list opens one business per page, the first by id, and ids are drawn
 * again with every seed. So the edit form of a business that delivers, the
 * longest form there is, was opened on some runs only: 25/12/2026 it passed
 * locally and failed the burn-in, up to 317px too wide. Here it is every one.
 */
test.describe("200% text on the edit form of every business that delivers", () => {
  const reason = notProvisioned("admin");
  // eslint-disable-next-line playwright/no-skipped-test -- as above: the login fixture, not the product
  test.skip(reason !== null, reason ?? "");
  test.use({ storageState: async ({}, use) => use(sessionOf("admin")) });

  test("delivery fields, zones and opening hours stay on the screen", async ({ page }) => {
    const res = await readList(page.request, "/api/producers?limit=100");
    const rows = (await res.json()) as Array<{ id: string; name: string; offers_delivery?: boolean }>;
    // Not stableCatalog: the business it leaves out, «delivery-days-demo», has the zones.
    const delivering = rows
      .filter((row) => row.offers_delivery && !RUN_FIXTURE_NAME.test(row.name))
      .slice(0, MOST_BUSINESSES);
    expect(delivering.length, "a seeded business delivers").toBeGreaterThan(0);
    for (const { id } of delivering) {
      const path = `/admin/producers/${id}/edit?tab=delivery`;
      await expectFits(page, { route: path });
      await expect(page.getByTestId("delivery-default-block"), `${path} shows the delivery fields`).toBeVisible();
    }
  });

  // One section a test: all eight in one took 37-47 s on WebKit, of the 45 s a
  // test has, and the last section was cut off (MEH-4888, run 52038596414).
  const firstForm = async (page: Page): Promise<string> => {
    const res = await readList(page.request, "/api/producers?limit=100");
    const [row] = stableCatalog((await res.json()) as Array<{ id: string }>);
    return `/admin/producers/${row.id}/edit`;
  };

  test("control: FORM_SECTIONS is every section the form has", async ({ page }) => {
    await open(page, { route: await firstForm(page) });
    const tabs = await page.getByTestId("admin-content").getByRole("tab").evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.tabValue));
    expect(tabs).toEqual([...FORM_SECTIONS]);
    await keepRefreshedSession(page, "admin");
  });

  for (const section of FORM_SECTIONS) {
    test(`section «${section}» of the form, one business`, async ({ page }) => {
      await expectFits(page, { route: `${await firstForm(page)}?tab=${section}` });
      // An address the page does not know opens «details», which would fit too.
      const opened = page.getByTestId("admin-content").getByRole("tab", { selected: true });
      await expect(opened, `the section «${section}» is the one measured`).toHaveAttribute("data-tab-value", section);
      await keepRefreshedSession(page, "admin");
    });
  }
});

/**
 * The same gap on the public page: with no photo the name is drawn on the
 * colored panel, and at 200% it stood a letter a line (25/12/2026, 23 of 37
 * seeded businesses; the first by id has a photo on some seeds only).
 */
test("200% text on the page of a business with no photo keeps the words of its name", async ({ page }) => {
  const res = await readList(page.request, "/api/producers?limit=100");
  const rows = stableCatalog((await res.json()) as Array<{ id: string; images?: unknown[] }>);
  const bare = rows.filter((row) => !row.images?.length).slice(0, MOST_BUSINESSES);
  expect(bare.length, "a seeded business has no photo").toBeGreaterThan(0);
  for (const { id } of bare) {
    await expectFits(page, { route: `/producer/${id}` });
    await expect(page.getByTestId("masthead-name-block"), `${id} draws its name on the panel`).toBeVisible();
  }
});

/**
 * The same panel at the normal size: at 320px the ornament beside the name left
 * it narrower than a word (30/12/2026). The names with the longest words are
 * measured, so the check does not wait for one of them to be the first by id.
 */
test("the name of a business with no photo is never cut inside a word, on any phone", async ({ page }) => {
  const longest = (name: string) => Math.max(...name.split(/\s+/).map((word) => word.length));
  const res = await readList(page.request, "/api/producers?limit=100");
  const rows = stableCatalog((await res.json()) as Array<{ id: string; name: string; images?: unknown[] }>);
  const bare = rows
    .filter((row) => !row.images?.length)
    .sort((a, b) => longest(b.name) - longest(a.name))
    .slice(0, MOST_BUSINESSES);
  expect(bare.length, "a seeded business has no photo").toBeGreaterThan(0);
  for (const { id, name } of bare) {
    await open(page, { route: `/producer/${id}` });
    await expect(page.getByTestId("masthead-name-block"), `${name} is drawn on the panel`).toBeVisible();
    const { cut } = await cutAt(page, PHONE_WIDTHS);
    expect.soft(cut.filter((row) => row.includes(": h1 ")), name).toEqual([]);
  }
});
