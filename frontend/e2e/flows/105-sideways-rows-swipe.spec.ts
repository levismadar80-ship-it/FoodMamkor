/**
 * Module:   105-sideways-rows-swipe
 * Purpose:  No box around a row that goes sideways changes how it is drawn
 *           (opacity, scale, transform, filter…) while a finger presses it.
 *           Safari on an iPhone then draws the box as a new layer in the middle
 *           of the touch, and the row does not move at all.
 * Why here: The fault itself shows only in Safari on an iPhone, which has a
 *           check of its own before a release (scripts/ios-sim/side_swipe_check.py,
 *           public pages). Its cause is in the styles, which any browser can read:
 *           Chromium is told that every box around the row is pressed, and what it
 *           would draw is compared. Three pages on every run; every page, signed
 *           in ones too, nightly (a seventh a night) and in a local run.
 * Does NOT: move a finger (101-list-view-switch does, on the large card), or open
 *           windows and closed parts of a page.
 * Control:  a row in a box that fades when pressed is found; one whose box fades
 *           only its other half is not.
 * History:  MEH-4467 (31/12/2026, Sapir: «אי אפשר לגלול בין התמונות בצד»). The
 *           card's `active:opacity-95` held every large card's photos still, 25
 *           changes tried on the simulator, run 52977985056.
 */
import type { Page } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { pagesOf } from "../axe-routes";
import { GUEST_PAGES, NOT_TONIGHT, SIGNED_IN_ROLES, expectLoaded, keepRefreshedSession, notProvisioned, openReads, pageTurns, resolvePath, sessionOf } from "./_every-page";

const PHONE = { width: 390, height: 760 };
test.use({ viewport: PHONE });

test.beforeEach(async ({ page, browserName }, info) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the browser and the project, never on the page
  test.skip(browserName !== "chromium" || info.project.name === "desktop", "asks Chromium's own tools, on a phone's width");
  await page.addInitScript(() => {
    try {
      localStorage.setItem("cookieConsent", "essential");
      localStorage.setItem("meh_card_view", "large");
    } catch { /* an embedded player has no storage */ }
  });
});

/** Marks every box around a row that has more to show, and says how many rows there are. */
const markAround = (page: Page) =>
  page.evaluate(() => {
    const rows = [...document.querySelectorAll("body *")].filter((el) => {
      const box = el.getBoundingClientRect();
      return /auto|scroll/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 24 && box.width > 100 && box.height > 10;
    });
    for (const row of rows) for (let el: Element | null = row; el && el !== document.body; el = el.parentElement) el.setAttribute("data-around-row", "");
    // A transition would still be at its start when the look is read.
    const still = document.createElement("style");
    still.textContent = "[data-around-row] { transition: none !important; }";
    document.head.append(still);
    return rows.length;
  });

const looks = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("[data-around-row]")].map((el) => {
      const s = getComputedStyle(el);
      const name = (el as HTMLElement).dataset.testid ?? `${el.tagName.toLowerCase()}.${el.classList[0] ?? ""}`;
      return { name, drawn: [s.opacity, s.scale, s.transform, s.translate, s.rotate, s.filter, s.willChange, s.position].join(" | ") };
    }),
  );

/** The boxes around a row that look different under a finger, and the count of rows read. */
async function changesUnderFinger(page: Page): Promise<{ rows: number; changed: string[] }> {
  const rows = await markAround(page);
  if (rows === 0) return { rows, changed: [] };
  const before = await looks(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
  const { nodeIds } = await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: "[data-around-row]" });
  for (const nodeId of nodeIds) await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: ["active"] });
  const after = await looks(page);
  await cdp.detach();
  return { rows, changed: before.flatMap((was, i) => (after[i] && after[i].drawn !== was.drawn ? [`${was.name}: ${was.drawn} > ${after[i].drawn}`] : [])) };
}

const WHY = "boxes around a sideways row that change under a finger (an iPhone then drops the swipe)";

for (const [name, style, found] of [
  ["a box that fades when pressed is found", ".card:active { opacity: .95 }", 1],
  ["a box that fades only its words is not", ".card:active p { opacity: .95 }", 0],
] as const) {
  test(`control: ${name}`, async ({ page }) => {
    await page.setContent(`<style>${style} .row { display: flex; width: 300px; height: 80px; overflow-x: auto } .row span { flex: 0 0 100% }</style>
      <div class="card"><div class="row"><span>1</span><span>2</span></div><p>text</p></div>`);
    const { rows, changed } = await changesUnderFinger(page);
    expect(rows).toBe(1);
    expect(changed).toHaveLength(found);
  });
}

for (const route of ["/", "/producers", "/producers?q=לחם"]) {
  test(`${route}: a finger can move every sideways row`, async ({ page, request }) => {
    // Every business gets a product with a photo: few of the example ones have a
    // second photo, and without one the large card draws no strip to read.
    const shops = (await (await request.get("/api/producers?limit=100")).json()) as { id: string }[];
    const image_url = "https://res.cloudinary.com/demo/image/upload/bread.jpg";
    await page.route("**/api/search/card-products", (r) =>
      r.fulfill({ json: shops.map(({ id }) => ({ producer_id: id, producer_name: "מאפייה", products: [{ id, name: "לחם", image_url, price_min: "25", variants: [] }] })) }));
    const reads = openReads(page);
    await page.goto(route);
    await expectLoaded(page, reads, route);
    const strip = page.getByTestId("card-photo-swipe").first();
    await expect(strip, "control: the page shows a large card with a strip").toBeVisible();
    await expect.poll(() => strip.evaluate((el) => el.scrollWidth - el.clientWidth), "control: the strip has more to show").toBeGreaterThan(24);
    const { rows, changed } = await changesUnderFinger(page);
    expect(rows, "control: rows were read").toBeGreaterThan(0);
    await expect(strip, "control: the card's strip is one of them").toHaveAttribute("data-around-row", "");
    expect(changed, WHY).toEqual([]);
  });
}

const pageTurn = pageTurns();

/** What changes under a finger on one page, for the test to refuse. */
async function readPage(page: Page, path: string) {
  const reads = openReads(page);
  await page.goto(path);
  await expectLoaded(page, reads, path);
  const { rows, changed } = await changesUnderFinger(page);
  test.info().annotations.push({ type: "sideways rows", description: String(rows) });
  return changed;
}

test.describe("every page a guest can open", () => {
  for (const entry of GUEST_PAGES) {
    const tonight = pageTurn();

    test(entry.route, entry.details ?? {}, async ({ page }) => {
      // eslint-disable-next-line playwright/no-skipped-test -- gated on the night (CI env), never on the page
      test.skip(!tonight(), NOT_TONIGHT);
      expect(await readPage(page, await resolvePath(page, entry)), WHY).toEqual([]);
    });
  }
});

for (const role of SIGNED_IN_ROLES) {
  test.describe(`every page of ${role}`, () => {
    const missing = notProvisioned(role);
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's logins (env), never on the page
    test.skip(missing !== null, missing ?? "");
    test.use({ storageState: async ({}, use) => use(missing === null ? sessionOf(role) : undefined) });
    for (const entry of pagesOf(role)) {
      const tonight = pageTurn();

      test(entry.route, entry.details ?? {}, async ({ page }) => {
        // eslint-disable-next-line playwright/no-skipped-test -- gated on the night (CI env), never on the page
        test.skip(!tonight(), NOT_TONIGHT);
        expect(await readPage(page, await resolvePath(page, entry)), WHY).toEqual([]);
        await keepRefreshedSession(page, role);
      });
    }
  });
}
