/**
 * Spec:     78-cut-labels-phone
 * Purpose:  On a phone, no button, tab, form label, heading or city name has
 *           its words cut («…»). A new cut fails here and names the element,
 *           so it stops the PR instead of waiting for someone to read a
 *           screenshot. Sapir 22/12: «איך האתרים הגדולים מונעים».
 * How:      every page of the lists below at 375, then 360 and 320 in the same
 *           load. _cut-labels.ts measures; CUT_ON_PURPOSE is the short list of
 *           words the design cuts, each with its reason. Fix a new cut by
 *           letting the text wrap or giving it room, not by adding an entry.
 * Touches:  nothing, reads only.
 * Does NOT: open every card and dialog. A screen behind a click is held by its
 *           own spec (the delivery cities: manual/dashboard-delivery).
 *           Not seen either: placeholders, plain text links, and /en.
 *           Overflow, tap sizes and axe are other specs (43, MEH-4481).
 * Related:  _cut-labels.ts · e2e/_screen-checks.mjs CHECK 2b (warns, on any
 *           captured screen) · components/DiscoverySearchBar.jsx
 * History:  MEH-4778 (creation).
 */
import { test, expect, type Page } from "./_cloudinary-stub";
import { CUT_ON_PURPOSE, cutLabels } from "./_cut-labels";
import { barePath, FLAGGED, OWNER_FRAME, PAGES, settled, watchFailedReads } from "./_owner-sweep";
import { signInAs } from "./_real-session";

const WIDTHS = [375, 360, 320];
const PUBLIC = [
  "/",
  "/producers",
  "/map",
  "/events",
  "/experiences",
  "/group-buys",
  "/about",
  "/about/for-businesses",
  "/about/for-businesses/guides",
  "/join",
  "/join/tools",
  "/register",
  "/register/producer",
  "/login",
  "/join/pricing",
  "/contact",
];
// A preview leaves on its own (_owner-sweep.ts expectedLanding); a flagged page
// is a 404 by design when its build flag is off.
const OWNER = PAGES.filter((p) => !p.endsWith("/preview") && !FLAGGED[p]);

const read = (page: Page) => page.evaluate(cutLabels, CUT_ON_PURPOSE.map((e) => e.selector));

/** Open a page and wait for its loaders and its own reads (watchFailedReads counts them). */
async function open(page: Page, path: string, baseURL: string | undefined): Promise<void> {
  if (!baseURL) throw new Error("playwright config must set baseURL");
  watchFailedReads(page, new URL(baseURL).origin);
  const answer = await page.goto(path);
  expect(answer?.status(), `control: ${path} answered`).toBe(200);
  await settled(page);
  // A sign-in or error page has labels too, and would pass for the wrong reason.
  expect(barePath(page), "control: still on the page asked for").toBe(path.split("?")[0]);
}

async function expectNoCut(page: Page, at: string, widths: readonly number[] = WIDTHS): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  for (const width of widths) {
    await page.setViewportSize({ width, height: 740 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const { measured, cut } = await read(page);
    expect(measured, `control: ${at} at ${width} has labels to measure`).toBeGreaterThan(3);
    expect.soft(cut, `words cut on ${at} at ${width}px`).toEqual([]);
  }
}

test.describe("no control has its words cut on a phone (MEH-4778)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- a phone check; the desktop project has nothing to measure here
  test.skip(({ isMobile }) => !isMobile, "phone widths only");

  test("control: a cut label is reported, a whole one and a listed one are not", async ({ page }) => {
    const box = "display:block;width:60px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis";
    await page.setContent(`<body style="font-size:16px">
      <button><span style="${box}">planted cut button</span></button>
      <div data-testid="x-city-name" style="${box}">planted cut city name</div>
      <label style="display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;overflow:hidden;width:60px">planted clamped label</label>
      <button style="width:60px;overflow:hidden;white-space:nowrap"><span>planted hidden by its button</span></button>
      <button>planted whole</button>
      <button data-allowed><span style="${box}">planted allowed cut</span></button>
      <p style="${box}">planted plain text, not a control</p></body>`);
    const { cut } = await page.evaluate(cutLabels, ["[data-allowed]"]);
    expect(cut).toHaveLength(4);
    for (const name of ["cut button", "cut city", "clamped label", "hidden by"]) expect(cut.join("\n")).toContain(name);
  });

  // Hiding the words also makes a cut disappear, so where they fit they must show.
  test("the search button keeps its words from 360px up", async ({ page, baseURL }) => {
    for (const path of ["/producers", "/group-buys"]) {
      await open(page, path, baseURL);
      for (const width of [375, 360]) {
        await page.setViewportSize({ width, height: 740 });
        await expect(page.getByTestId("header-search-mobile").getByText("חיפוש"), `${path} at ${width}`).toBeVisible();
      }
    }
  });

  // The longest name in the list needs a third line at 320, so it stops at 360;
  // its full name is in the button's aria-label.
  for (const [city, widths] of [["תל אביב-יפו", WIDTHS], ["מודיעין-מכבים-רעות", [375, 360]]] as const) {
    test(`a chosen city keeps its whole name: ${city}`, async ({ page, baseURL }) => {
      await open(page, `/producers?city=${encodeURIComponent(city)}`, baseURL);
      await expect(page.getByTestId("header-discovery-location")).toContainText(city);
      await expectNoCut(page, `/producers with ${city}`, widths);
    });
  }

  for (const path of PUBLIC) {
    test(`${path}`, async ({ page, baseURL }) => {
      await open(page, path, baseURL);
      await expectNoCut(page, path);
    });
  }

  for (const path of OWNER) {
    test(`${path}`, async ({ page, baseURL }) => {
      await signInAs(page, "producer");
      // The seeded orders on screen are reported as seen 0.8 s later (lib/use-order-seen.js).
      await page.route("**/api/producers/me/product-orders/seen", (route) => route.fulfill({ json: {} }));
      await open(page, path, baseURL);
      await expect(page.locator(OWNER_FRAME).first(), "control: inside the owner dashboard").toBeAttached();
      await expectNoCut(page, path);
    });
  }
});
