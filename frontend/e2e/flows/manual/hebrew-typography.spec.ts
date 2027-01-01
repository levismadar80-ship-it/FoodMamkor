import { test, expect, type Page } from "../_cloudinary-stub";

/**
 * Spec:     manual/hebrew-typography (MEH-2488)
 * Purpose:  site-wide Hebrew typesetting, found by a computed-style sweep of 32
 *           public routes at 375 + 1440 (Sapir 28/10: «תחקור אם יש עוד בעיות
 *           כאלו באתר»):
 *             1. Hebrew set in `.font-english` must render in the brand face.
 *                Cormorant ships latin glyphs only, and its size-adjusted
 *                fallback (`local(Times New Roman)`, no unicode-range) caught
 *                every Hebrew glyph, so «היכרות אישית» rendered in a system
 *                serif (Liberation Serif here; whatever the phone has there).
 *             2. Headings never end on a one-word line (`text-wrap: balance`).
 *           The letter-spacing half lives in home-03.spec.ts (trust band) because
 *           it needs that file's API mocks.
 * Touches:  static SSG routes only. No API writes.
 * Fonts:    measured with CDP `CSS.getPlatformFontsForNode` — the faces the
 *           renderer actually used, not the declared stack. Both projects are
 *           Chromium (playwright.config.ts), so CDP is always available.
 */

const FIRST_PAINT = { timeout: 15_000 };

async function renderedFonts(page: Page, selector: string): Promise<{ familyName: string; glyphCount: number }[]> {
  await page.locator(selector).first().waitFor({ state: "visible", ...FIRST_PAINT });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
  const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  expect(nodeId, `${selector} exists`).toBeTruthy();
  const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
  await cdp.detach();
  return fonts.map((f: { familyName: string; glyphCount: number }) => ({ familyName: f.familyName, glyphCount: f.glyphCount }));
}

/** Lines a heading occupies, and the width of its last line as a share of the box. */
async function lastLine(page: Page, selector: string): Promise<{ lines: number; lastShare: number; text: string }> {
  return page.locator(selector).first().evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((r) => r.width > 1);
    const tops = [...new Set(rects.map((r) => Math.round(r.top)))];
    const lastTop = Math.max(...tops);
    const lastWidth = rects.filter((r) => Math.round(r.top) === lastTop).reduce((a, r) => a + r.width, 0);
    return { lines: tops.length, lastShare: lastWidth / el.getBoundingClientRect().width, text: el.textContent ?? "" };
  });
}

test.describe("manual › Hebrew typography (MEH-2488)", () => {
  // MEH-3153: the glyph check reads CSS.getPlatformFontsForNode over CDP, which
  // exists only in Chromium. The same spec runs in the Chromium projects.
  test.skip(({ browserName }) => browserName !== "chromium", "CDP is Chromium-only");

  // MEH-3080 (Sapir 15/12): Rubik sets every text role, .font-english
  // included. Hebrew, Latin and digits there all render in Rubik's two halves,
  // and no glyph falls to a system face (the MEH-2488 failure this spec was
  // written for).
  const allRubik = async (page: Page, selector: string) => {
    const fonts = await renderedFonts(page, selector);
    const total = fonts.reduce((a, f) => a + f.glyphCount, 0);
    expect(total, `${selector}: glyphs were counted — else this check is vacuous`).toBeGreaterThan(0);
    const rubik = fonts.filter((f) => /Rubik/i.test(f.familyName)).reduce((a, f) => a + f.glyphCount, 0);
    expect(rubik, `${selector}: every glyph in Rubik (${JSON.stringify(fonts)})`).toBe(total);
  };

  test("/about/process: Hebrew in the title and in .font-english renders in Rubik, never a system face", async ({ page }) => {
    await page.goto("/about/process");
    for (const selector of ['[data-testid="process-hero"] h1', '[data-testid="process-steps-lead"]']) {
      const text = (await page.locator(selector).first().textContent()) ?? "";
      expect(text, `${selector} carries Hebrew — else this check is vacuous`).toMatch(/[֐-׿]/);
      await allRubik(page, selector);
    }
  });

  test("/en/about/process: Latin in the title renders in Rubik", async ({ page }) => {
    await page.goto("/en/about/process");
    const selector = '[data-testid="process-hero"] h1';
    const text = (await page.locator(selector).first().textContent()) ?? "";
    expect(text).toMatch(/[A-Za-z]/);
    expect(text).not.toMatch(/[֐-׿]/);
    await allRubik(page, selector);
  });

  test("/about/process: digits inside .font-english render in Rubik", async ({ page }) => {
    await page.goto("/about/process");
    const selector = '[data-testid="process-steps"] span.numeric';
    expect((await page.locator(selector).first().textContent()) ?? "").toMatch(/^\d+$/);
    await allRubik(page, selector);
  });

  test("a guide headline at 375 wraps without a one-word last line", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    // MEH-3812: business-story's title lost «שלך» and now fits one line at 375,
    // which leaves balance nothing to do. 29/11 (Refs MEH-3429) the shortened
    // photo guide's title fits one line too. customer-messages wraps to 2 lines;
    // measured locally 29/11: last line 49% with balance, 20% («אליכם») without.
    await page.goto("/about/for-businesses/guides/customer-messages");
    const h1 = "main h1";
    await page.locator(h1).first().waitFor({ state: "visible", ...FIRST_PAINT });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const m = await lastLine(page, h1);
    // The share threshold depends on the copy; the computed style pins the cause.
    expect(await page.locator(h1).first().evaluate((el) => getComputedStyle(el).getPropertyValue("text-wrap-style"))).toBe("balance");
    expect(m.lines, `"${m.text}" must wrap at 375, else balance has nothing to do`).toBeGreaterThanOrEqual(2);
    expect(m.lastShare, `"${m.text}" last line is ${Math.round(m.lastShare * 100)}% of the box`).toBeGreaterThan(0.3);
  });
});
