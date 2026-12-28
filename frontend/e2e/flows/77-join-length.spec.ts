import { test, expect } from "./_cloudinary-stub";

/**
 * The join pages stay short on a phone (Sapir 22/12: «האם זה ארוך מידי העמוד למה
 * אף בדיקה לא בדקה את זה»).
 *
 * WHAT IT CATCHES. On 21–22/12 three blocks reached /join, each in its own
 * PR, and the page grew from 6.9 to 9.4 phone screens (7,950px at 390×844,
 * footer included; 8.3 screens to the end of the closing band).
 * Every PR was reviewed alone, the Visual review reads defects and not
 * length, so nothing saw the sum. This spec is that sum: each page, signed
 * out, at 390×844, must stay within its BUDGET_SCREENS.
 *
 * WHY THESE NUMBERS. After the 23/12 cut (MEH-4024) the content ends at 5.0
 * screens on /join, 3.6 on /join/tools and 4.9 on /join/pricing; each budget
 * leaves room for a few sentences, not for another section. A new section
 * means taking one out, or raising the number in the same PR, where the
 * reviewer sees it. NN/g: about 74% of viewing time is spent in the first
 * two screens (nngroup.com/articles/scrolling-and-attention).
 * 25/12: /join 5.5 → 5.75. No section was added: the video went from 240px to
 * the column's width, because its text could not be read (148px longer).
 *
 * NOT COVERED: the desktop length (shorter, two columns), other landing pages.
 */

const VIEWPORT = { width: 390, height: 844 };
const BUDGET_SCREENS = { "/join": 5.75, "/join/tools": 4.25, "/join/pricing": 5.5 };

test.use({ viewport: VIEWPORT, hasTouch: true, isMobile: true });

// 23/12 (MEH-4024): Sapir chose shorter pages from a mockup, for all three.
// `end` is the last thing on the page above the footer.
const PAGES = [
  { path: "/join", end: "join-closing" },
  { path: "/join/tools", end: "join-tools-back" },
  { path: "/join/pricing", end: "pricing-closing" },
] as const;

for (const { path, end } of PAGES) {
  const budget = BUDGET_SCREENS[path];

  test(`${path} on a phone is at most ${budget} screens long`, async ({ page }) => {
    await page.goto(`/he${path}`);
    const last = page.getByTestId(end);
    await expect(last).toBeVisible();
    // Measured to the last block, not the footer: the footer is the same on
    // every page, and the budget is for the page's own content.
    const height = await last.evaluate((el) => Math.round(el.getBoundingClientRect().bottom + window.scrollY));
    const screens = height / VIEWPORT.height;
    expect(
      screens,
      `${path} is ${screens.toFixed(1)} phone screens (${height}px); the budget is ${budget}. Take a section out, close detail behind a tap, or raise BUDGET_SCREENS in this PR and say why.`,
    ).toBeLessThanOrEqual(budget);
  });
}
