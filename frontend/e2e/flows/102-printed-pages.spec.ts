/**
 * Spec:     102-printed-pages
 * Purpose:  What a business prints comes out on paper whole (MEH-4467): the
 *           counter card, the four layouts of the QR kit and the day's order
 *           sheet. Each one is printed to a real PDF and its sheets are
 *           counted; its words are measured against the paper, so a line that
 *           runs off the edge, a word cut by the card's own box, a blank
 *           second sheet or a site header on the paper fails here.
 * Touches:  the PR run's own backend, read only (the seeded owner's record;
 *           the delivery-days seed's day).
 * Does NOT: check colours or a printer's margins, nor WebKit's own paging
 *           (`page.pdf` is Chromium only; the measuring runs everywhere).
 * Related:  __tests__/PrintedPages.test.js: a new page that prints itself
 *           must be added here.
 * History:  MEH-4467 (creation)
 */
import type { Page } from "@playwright/test";

import { test, expect } from "./_cloudinary-stub";
import { buildHasFlagOn } from "./_owner-sweep";
import { LOCAL_BACKEND, MANY, NO_LOCAL_BACKEND, ownerContext, seededOrders } from "./_delivery-days-shared";
import { signInAs } from "./_real-session";
import limits from "../../lib/server-form-constants.json";

const PX_PER_MM = 96 / 25.4;
/** The longest name a business can have: the card has to hold it too. */
const LONGEST_NAME = "מאפיית משפחת כהן־אברהמי ובנותיה, לחמי מחמצת ומאפים מהכפר"
  .slice(0, limits.field_max.ProducerRegister.producer_name);

type Paper = { name: string; width: number; height: number; margin: number };
/** Millimetres, portrait; `margin` is what the page's own @page asks for. */
const A4: Paper = { name: "A4", width: 210, height: 297, margin: 0 };
const A5: Paper = { name: "A5", width: 148, height: 210, margin: 0 };
const A4_MARGINS: Paper = { ...A4, margin: 12 };

/** Lays the page out as `paper` would, and lists every word that is not whole on it. */
async function offPaper(page: Page, paper: Paper, { oneSheet }: { oneSheet: boolean }) {
  const px = (mm: number) => Math.round(mm * PX_PER_MM);
  await page.emulateMedia({ media: "print" });
  await page.setViewportSize({ width: px(paper.width - 2 * paper.margin), height: px(paper.height - 2 * paper.margin) });
  return page.evaluate(
    ({ width, height, single }) => {
      const SLACK = 1.5; // px: rounding of mm to px
      const out: string[] = [];
      const seen: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = (node.textContent ?? "").trim();
        const el = node.parentElement;
        if (!text || !el || el.closest(".sr-only") || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const box = range.getBoundingClientRect();
        if (box.width < 2 || box.height < 2) continue;
        const say = (what: string) => out.push(`${what}: «${text.slice(0, 40)}»`);
        seen.push(text);
        if (el.closest("header, footer, nav")) say("site chrome on the paper");
        const top = box.top + window.scrollY;
        const bottom = box.bottom + window.scrollY;
        if (box.left < -SLACK || box.right > width + SLACK) say("runs off the side");
        if (single && (top < -SLACK || bottom > height + SLACK)) say("falls below the sheet");
        for (let up: Element | null = el; up && up !== document.body; up = up.parentElement) {
          const style = getComputedStyle(up);
          if (style.overflowX === "visible" && style.overflowY === "visible") continue;
          const clip = up.getBoundingClientRect();
          // A line's box is taller than its letters, so a fifth of it above and below is air.
          const lines = [...range.getClientRects()].filter((line) => line.width > 1);
          if (lines.some((line) => line.left < clip.left - SLACK || line.right > clip.right + SLACK || line.top + line.height / 5 < clip.top - SLACK || line.bottom - line.height / 5 > clip.bottom + SLACK)) {
            say("cut by its own box");
            break;
          }
        }
      }
      // A picture has no words: a code cut by the card or the sheet can't be scanned.
      for (const el of document.querySelectorAll<HTMLElement>("img, svg, canvas")) {
        if (el.parentElement?.closest("svg") || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        const box = el.getBoundingClientRect();
        if (box.width < 2 || box.height < 2) continue;
        const say = (what: string) => out.push(`${what}: <${el.tagName.toLowerCase()}> ${el.getAttribute("alt") ?? ""}`);
        const bottom = box.bottom + window.scrollY;
        if (box.left < -SLACK || box.right > width + SLACK) say("picture runs off the side");
        if (single && bottom > height + SLACK) say("picture falls below the sheet");
        for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
          if (getComputedStyle(up).overflow === "visible") continue;
          const clip = up.getBoundingClientRect();
          if (box.left < clip.left - SLACK || box.right > clip.right + SLACK || box.top < clip.top - SLACK || box.bottom > clip.bottom + SLACK) {
            say("picture cut by its own box");
            break;
          }
        }
      }
      return { out, words: seen.join(" ") };
    },
    { width: px(paper.width - 2 * paper.margin), height: px(paper.height - 2 * paper.margin), single: oneSheet },
  );
}

/** How many sheets really come out of the printer; null where the browser can't say. */
async function sheets(page: Page): Promise<number | null> {
  if (page.context().browser()?.browserType().name() !== "chromium") return null;
  const pdf = await page.pdf({ preferCSSPageSize: true, format: "A4", printBackground: true });
  return (pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length;
}

async function expectOnOneSheet(page: Page, paper: Paper, what: string) {
  const { out, words } = await offPaper(page, paper, { oneSheet: true });
  expect.soft(out, `${what}: every word whole on ${paper.name}`).toEqual([]);
  expect.soft([1, null], `${what}: sheets of paper`).toContain(await sheets(page));
  return words;
}

/** The owner's own record, with `name` in place of the seed's when one is given. */
async function openAsOwner(page: Page, path: string, name?: string) {
  await signInAs(page, "producer");
  if (name) {
    await page.route("**/producers/me", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), name } });
    });
  }
  await page.goto(path);
}

test.describe("what a business prints is whole on the paper (MEH-4467)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  // Page errors still fail. The shift guard is off: turning a loaded page to
  // paper drops the site header, and that move is this spec's, not a visitor's.
  test.use({ loadGuard: "errors" });

  test("control: a wide line, a cut word and a second sheet are found", async ({ page }) => {
    const longPage = `<div style="height:300mm"></div><p>דף שני</p>`;
    await page.setContent(`<body style="margin:0"><p style="white-space:nowrap;width:2000px">${"מילה ".repeat(80)}</p>
      <div style="height:10px;overflow:hidden"><p style="font-size:40px;margin:0">חתוך</p></div><nav>תפריט</nav>
      <div style="width:50px;height:50px;overflow:hidden"><svg width="100" height="100"></svg></div>${longPage}</body>`);
    const { out } = await offPaper(page, A4, { oneSheet: true });
    for (const what of ["runs off the side", "cut by its own box", "site chrome on the paper", "falls below the sheet", "picture cut by its own box"]) {
      expect(out.join("\n")).toContain(what);
    }
    // Without the wide line: the browser shrinks a page that is too wide until it fits one sheet.
    await page.setContent(`<body style="margin:0">${longPage}</body>`);
    expect([2, null]).toContain(await sheets(page));
  });

  for (const [kind, name] of [["the seed's name", undefined], ["the longest name", LONGEST_NAME]] as const) {
    // The card belongs to the surprise-bags pilot, off in the PR run's build:
    // there the page has to be a 404. The nightly @example run builds with it on.
    test(`the counter card, ${kind}`, { tag: "@example" }, async ({ page, request }) => {
      const pilotOn = await buildHasFlagOn(request, "/rescue");
      await openAsOwner(page, "/producer/dashboard/rescue/counter-card", name);
      await expect(page.locator("main")).toContainText(pilotOn ? /./ : "404", { timeout: 20_000 });
      // eslint-disable-next-line playwright/no-skipped-test -- gated on the build's pilot flag, read off /rescue, never on this page; the nightly @example run has it on
      test.skip(!pilotOn, "the surprise-bags pilot is off in this build: the page is a 404, asserted above");
      const shownName = page.getByTestId("counter-card-business-name");
      await expect(shownName).not.toBeEmpty({ timeout: 20_000 });
      const written = (await shownName.textContent()) ?? "";
      const words = await expectOnOneSheet(page, A5, "counter card");
      expect(words).toContain(written);
      await expect(page.getByTestId("counter-step-mark")).toBeVisible();
    });

    test(`every layout of the QR kit, ${kind}`, async ({ page }) => {
      await openAsOwner(page, "/producer/dashboard/qr-card", name);
      const print = page.getByTestId("print-kit-print");
      await expect(print).toBeEnabled({ timeout: 20_000 });
      const formats = await page.getByTestId("print-kit-format").locator("[data-value]").evaluateAll((all) =>
        all.map((el) => el.getAttribute("data-value") ?? ""),
      );
      expect(formats.length).toBeGreaterThan(3);
      for (const format of formats) {
        await page.emulateMedia({ media: "screen" });
        await page.getByTestId("print-kit-format").locator(`[data-value="${format}"]`).click();
        const layout = page.getByTestId(`print-kit-${format}`);
        await expect(layout.locator("svg").first()).toBeVisible();
        const words = await expectOnOneSheet(page, A4, `QR kit, ${format}`);
        expect(words.length, `${format} has words on it`).toBeGreaterThan(10);
      }
    });
  }

  test("the day's order sheet: every order on paper, none cut between two sheets", async ({ page, browser }) => {
    await page.goto("/");
    const owner = await ownerContext(browser, new URL(page.url()).origin, MANY.owner);
    try {
      const seeded = await seededOrders(owner);
      const sheet = await owner.newPage();
      await sheet.goto(`/producer/dashboard/orders/day?d=${seeded.day}`);
      await expect(sheet.getByTestId("order-day-row").first()).toBeVisible({ timeout: 20_000 });
      const { out, words } = await offPaper(sheet, A4_MARGINS, { oneSheet: false });
      expect(out, "every word whole on A4").toEqual([]);
      for (const buyer of [seeded.pickupA, seeded.pickupB, seeded.delivery, seeded.krayot]) expect(words).toContain(buyer);
      const split = await sheet.getByTestId("order-day-row").evaluateAll((rows) =>
        rows.filter((row) => getComputedStyle(row).breakInside !== "avoid").length,
      );
      expect(split, "orders the printer may cut in two").toBe(0);
      const printed = await sheets(sheet);
      expect(printed === null || printed > 0, `sheets that came out: ${printed}`).toBe(true);
    } finally {
      await owner.close();
    }
  });
});
