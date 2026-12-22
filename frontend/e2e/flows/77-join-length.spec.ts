import { test, expect } from "./_cloudinary-stub";

/**
 * /join stays short on a phone (Sapir 22/12: «האם זה ארוך מידי העמוד למה
 * אף בדיקה לא בדקה את זה»).
 *
 * WHAT IT CATCHES. On 21–22/12 three blocks reached /join, each in its own
 * PR, and the page grew from 6.9 to 9.4 phone screens (7,950px at 390×844,
 * footer included; 8.3 screens to the end of the closing band).
 * Every PR was reviewed alone, the Visual review reads defects and not
 * length, so nothing saw the sum. This spec is that sum: the page, signed
 * out, at 390×844, must stay within BUDGET_SCREENS screens.
 *
 * WHY 8. After the 22/12 cut the content ends at about 6.9 screens; 8 leaves
 * room for a sentence, not for another section. A new section on /join
 * means taking one out, or raising this number in the same PR, where the
 * reviewer sees it. NN/g: about 74% of viewing time is spent in the first
 * two screens (nngroup.com/articles/scrolling-and-attention).
 *
 * NOT COVERED: the desktop length (shorter, two columns), other landing pages.
 */

const VIEWPORT = { width: 390, height: 844 };
const BUDGET_SCREENS = 8;

test.use({ viewport: VIEWPORT, hasTouch: true, isMobile: true });

test("/join on a phone is at most 8 screens long", async ({ page }) => {
  await page.goto("/he/join");
  await expect(page.getByTestId("join-closing")).toBeVisible();
  // Measured to the bottom of the closing band: the footer is the same on
  // every page, and the budget is for /join's own content.
  const height = await page.getByTestId("join-closing").evaluate((el) => Math.round(el.getBoundingClientRect().bottom + window.scrollY));
  const screens = height / VIEWPORT.height;
  expect(
    screens,
    `/join is ${screens.toFixed(1)} phone screens (${height}px); the budget is ${BUDGET_SCREENS}. Take a section out, or raise BUDGET_SCREENS in this PR and say why.`,
  ).toBeLessThanOrEqual(BUDGET_SCREENS);
});
