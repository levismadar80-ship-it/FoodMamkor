/**
 * Spec:     78-cut-labels-phone
 * Purpose:  On a phone, no button, tab, form label, heading or city name has
 *           its words cut («…»). A new cut fails and names the element,
 *           so it stops the PR instead of waiting for someone to read a
 *           screenshot. Sapir 22/12: «איך האתרים הגדולים מונעים».
 * How:      every page is measured at 375, 360 and 320 in one visit by
 *           94-every-page-big-text.spec.ts (_page-looks.ts). Here: the control
 *           of the finder, and the states no address opens (a chosen city).
 *           _cut-labels.ts measures; CUT_ON_PURPOSE is the short list of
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
import { cutLabels } from "./_cut-labels";
import { barePath, settled, watchFailedReads } from "./_owner-sweep";
import { cutAt, PHONE_WIDTHS } from "./_page-looks";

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

async function expectNoCut(page: Page, at: string, widths: readonly number[]): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const { measured, cut } = await cutAt(page, widths);
  expect(measured, `control: ${at} has labels to measure`).toBeGreaterThan(3);
  expect(cut, `words cut on ${at}`).toEqual([]);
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
      <h1 style="width:60px;overflow-wrap:anywhere">planted brokenword</h1>
      <h2 style="width:60px">whole words over lines</h2>
      <button>planted whole</button>
      <button data-allowed><span style="${box}">planted allowed cut</span></button>
      <p style="${box}">planted plain text, not a control</p></body>`);
    const { cut } = await page.evaluate(cutLabels, ["[data-allowed]"]);
    expect(cut).toHaveLength(5);
    for (const name of ["cut button", "cut city", "clamped label", "hidden by", "is broken"]) expect(cut.join("\n")).toContain(name);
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
  for (const [city, widths] of [["תל אביב-יפו", PHONE_WIDTHS], ["מודיעין-מכבים-רעות", [375, 360]]] as const) {
    test(`a chosen city keeps its whole name: ${city}`, async ({ page, baseURL }) => {
      await open(page, `/producers?city=${encodeURIComponent(city)}`, baseURL);
      await expect(page.getByTestId("header-discovery-location")).toContainText(city);
      await expectNoCut(page, `/producers with ${city}`, widths);
    });
  }
});
