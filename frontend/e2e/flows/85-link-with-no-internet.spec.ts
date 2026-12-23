/**
 * Module:   85-link-with-no-internet
 * Purpose:  A link tapped with no internet leaves the reader on her page, with
 *           what she typed and a message, and the same link works once the
 *           connection is back (lib/hold-offline-moves.js, MEH-4467).
 * Why here: whether the browser lets the page hold a move, and whether the
 *           router still works after one, only a real browser can say.
 * Does NOT: cover a weak connection (the browser says it is online), or the
 *           moves left to the browser (__tests__/OfflineNotice.test.jsx).
 * History:  MEH-4467 (creation).
 */
import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";
import he from "../../messages/he.json";

// Off: the guard fails a test on any console error, and with no internet the
// router reports each failed page request there, which is this test's subject.
test.use({ loadGuard: "off" });

const TYPED = "בדיקה";
const path = (url: string) => new URL(url).pathname;

test("a link with no internet keeps the page and the form, and works when it is back", async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/contact");
  // eslint-disable-next-line playwright/no-skipped-test -- gated on a browser API, which the product cannot move
  test.skip(!(await page.evaluate(() => "navigation" in window)), "no Navigation API: the browser's own page, as before");
  const logo = page.getByRole("banner").getByRole("link").filter({ visible: true }).first();
  await hydrated(logo, "header logo");
  const field = page.getByRole("main").getByRole("textbox").filter({ visible: true }).first();
  await field.fill(TYPED);

  await context.setOffline(true);
  await logo.click();
  const message = page.getByText(he.error.mapper.offline);
  await expect(message).toBeVisible();
  expect(path(page.url())).toBe("/contact");
  await expect(field).toHaveValue(TYPED);

  // The second tap is answered too.
  await expect(message).toBeHidden({ timeout: 10_000 });
  await logo.click();
  await expect(message).toBeVisible();

  await context.setOffline(false);
  await logo.click();
  await expect.poll(() => path(page.url())).toBe("/");
  await expect(field).toBeHidden();
});
