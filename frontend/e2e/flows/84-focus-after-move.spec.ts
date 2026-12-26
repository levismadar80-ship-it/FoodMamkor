/**
 * Module:   84-focus-after-move
 * Purpose:  After a link brings another page, the keyboard starts at the new
 *           page's content (lib/focus-new-page.js, MEH-4467).
 * Why here: Next keeps the page she left mounted and hidden, and the browser
 *           takes the focus off its links only after the commit. Without a real
 *           browser the pressed card still looks focused and nothing moves.
 * Does NOT: hold the cases that stay put (Back, a field, a dialog, tabs):
 *           __tests__/FocusNewPage.test.jsx.
 * History:  MEH-4467 (creation).
 */
import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";

const path = (url: string) => new URL(url).pathname;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/producers");
});

test("a card opened from the keyboard: focus moves to the business page", async ({ page }) => {
  const card = page.getByRole("main").getByRole("article").getByRole("link").filter({ visible: true }).first();
  await hydrated(card, "business card link");
  await card.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => path(page.url())).not.toBe("/producers");
  await expect(page.getByRole("main")).toBeFocused();
});

test("the logo in the header: focus moves to the page's content, which stays at its top", async ({ page }) => {
  const logo = page.getByRole("banner").getByRole("link").filter({ visible: true }).first();
  await hydrated(logo, "header logo");
  await logo.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => path(page.url())).toBe("/");
  await expect(page.getByRole("main")).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
