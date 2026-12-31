import { test, expect, type Page } from "./_cloudinary-stub";

// Reading progress and the brand colours of the browser's own controls
// (Sapir 07/12/2026, thread «Add small delightful touches to the site").
//
// The line is CSS only: a scroll-driven animation on the article's view
// timeline (app/globals.css «Reading progress»). It must be empty while the
// article has not started, partial in the middle, and full where the article
// ends (not at the footer). A browser without scroll-driven animation must not
// draw it at all, because a line stuck at 0 would read as broken.

const ARTICLE = "/about/why-local";

const barWidth = (page: Page) =>
  page.getByTestId("reading-progress").evaluate((el) => el.getBoundingClientRect().width);

/** Scroll so the article's end sits `offset` px above the bottom of the screen. */
async function scrollArticleEndTo(page: Page, offset: number) {
  await page.evaluate((off) => {
    const article = document.querySelector("article:has(> .reading-progress)");
    if (!article) throw new Error("no article with a reading-progress line");
    const end = article.getBoundingClientRect().bottom + window.scrollY;
    window.scrollTo(0, end - window.innerHeight + off);
  }, offset);
}

test("the reading line grows with the article and is full where the article ends", async ({ page }) => {
  // The suite runs with reduced motion on; the line is off then (the reduced-motion test below), so this one asks for motion.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(ARTICLE);
  const supported = await page.evaluate(() => CSS.supports("animation-timeline: view()"));
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the browser engine, which the product cannot move; the next test covers engines without it
  test.skip(!supported, "this engine has no scroll-driven animation");

  const viewport = await page.evaluate(() => window.innerWidth);
  await expect.poll(() => barWidth(page)).toBeLessThan(2);

  // Halfway through the article: part of the way, not empty and not full.
  await page.evaluate(() => {
    const article = document.querySelector("article:has(> .reading-progress)");
    if (!article) throw new Error("no article");
    const r = article.getBoundingClientRect();
    window.scrollTo(0, r.top + window.scrollY + (r.height - window.innerHeight) / 2);
  });
  await expect.poll(() => barWidth(page)).toBeGreaterThan(viewport * 0.2);
  expect(await barWidth(page)).toBeLessThan(viewport * 0.8);

  // The article's last line at the bottom of the visible area: the line is
  // full, although the page (footer) goes on. The timeline leaves out the
  // root's scroll-padding (view-timeline-inset: auto), the band the BottomNav
  // and the header cover, so «visible» ends above it.
  const padBottom = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0);
  await scrollArticleEndTo(page, padBottom);
  await expect.poll(() => barWidth(page)).toBeGreaterThan(viewport - 2);
  const pageGoesOn = await page.evaluate(
    () => document.documentElement.scrollHeight - window.scrollY - window.innerHeight,
  );
  expect(pageGoesOn, "the footer must still be below, or this does not tell article end from page end").toBeGreaterThan(100);
});

test("an engine without scroll-driven animation draws no reading line", async ({ page }) => {
  // Every engine we run supports the feature, so the style sheet is served with
  // the condition of its @supports block made false: what such a browser reads.
  let turnedOff = 0;
  await page.route(/\.css(\?|$)/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/@supports\s*\(animation-timeline:\s*view\(\)\)/g, () => {
      turnedOff += 1;
      return "@supports (animation-timeline: not-a-value)";
    });
    await route.fulfill({ response, body });
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(ARTICLE);
  const line = page.getByTestId("reading-progress");
  await expect(line).toBeAttached();
  expect(turnedOff, "the @supports block was not found in the served CSS").toBeGreaterThan(0);
  await expect(line).toHaveCSS("display", "none");
});

test("reduced motion hides the reading line before and after scrolling", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(ARTICLE);
  const line = page.getByTestId("reading-progress");
  await expect(line).toBeAttached();
  await expect(line).toHaveCSS("display", "none");
  await scrollArticleEndTo(page, 50);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expect(line).toHaveCSS("display", "none");
});

test("selected text, the text cursor and native checkboxes take the brand green", async ({ page }) => {
  await page.goto(ARTICLE);
  const colours = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return {
      selection: getComputedStyle(document.body, "::selection").backgroundColor,
      caret: root.caretColor,
      accent: root.accentColor,
    };
  });
  expect(colours.caret).toBe("rgb(46, 104, 83)");
  expect(colours.accent).toBe("rgb(46, 104, 83)");
  expect(colours.selection).toMatch(/^rgba\(46, 104, 83, 0\.22\)$/);
});
