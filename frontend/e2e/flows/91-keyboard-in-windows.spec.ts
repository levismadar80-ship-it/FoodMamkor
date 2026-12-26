/**
 * Module:   91-keyboard-in-windows
 * Purpose:  A window opened from the keyboard takes the focus, keeps Tab inside
 *           and gives the focus back on Escape (WCAG 2.1.2, 2.4.3, MEH-4467).
 * Why here: What Tab can reach depends on CSS (`lg:hidden`), which jsdom does
 *           not apply: the unit tests of the filter window passed while on a
 *           desktop the keyboard could not get into it at all.
 * Does NOT: cover the windows with their own specs (lightbox, product sheet).
 * History:  MEH-4467 (creation).
 */
import { test, expect, type Locator, type Page } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";

const PRESSES = 30;

async function expectFocusStays(page: Page, trigger: Locator) {
  await hydrated(trigger, "the window's button");
  await trigger.focus();
  await page.keyboard.press("Enter");
  const inWindow = page.locator('[role="dialog"][aria-modal="true"] :focus');
  await expect(inWindow, "focus moved into the window").toHaveCount(1);
  for (let i = 0; i < PRESSES; i += 1) {
    await page.keyboard.press("Tab");
    await expect(inWindow, `Tab ${i + 1} stays in the window`).toHaveCount(1);
  }
  await page.keyboard.press("Escape");
  await expect(trigger, "focus is back on the button").toBeFocused();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
});

test.describe("on a wide screen", () => {
  test.use({ viewport: { width: 1280, height: 844 } });

  test("the filters of /producers", async ({ page }) => {
    await page.goto("/producers");
    await expectFocusStays(page, page.getByTestId("producers-filters-button").filter({ visible: true }));
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the account menu", async ({ page }) => {
    await page.goto("/");
    await expectFocusStays(page, page.getByRole("navigation").getByRole("button", { name: "חשבון" }).filter({ visible: true }));
  });
});
