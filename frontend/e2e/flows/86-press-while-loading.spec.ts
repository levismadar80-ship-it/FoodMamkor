import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";

/**
 * MEH-4467 — a mouse press on home's place button that is held while the page
 * finishes loading still opens «איך מקבלים?».
 *
 * React swapped the button's words at that moment (until 28/12 the
 * saved-city offer had its own text while the page loaded). The browser sends no click when the pressed
 * element is gone, so the press did nothing: 0 of 4 opened on a slowed processor.
 * Playwright's click() is a mouse press too. A touch tap was not affected in
 * Chromium (6 of 6 worked without the fix, 23/12).
 *
 * page.route only holds the page's own scripts back, so the press always spans
 * the swap whatever the machine's speed; no API answer is replaced.
 */
test("a press that began while home was loading opens the place dialog", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/_next\/static\/chunks\/[^/?]+\.js/, async (route) => {
    await held;
    await route.continue().catch(() => {}); // the page may be closing
  });

  await page.goto("/", { waitUntil: "commit" });
  const entry = page.getByTestId("home-entry-location");
  const words = entry.getByText(/^(בחרו עיר|עיר)$/).filter({ visible: true });
  await expect(words).toBeVisible({ timeout: 20_000 });
  const box = (await words.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  release();
  await hydrated(entry, "home's place button");
  await page.mouse.up();

  await expect(page.getByRole("radiogroup", { name: "איך מקבלים?" })).toHaveCount(1);
});
