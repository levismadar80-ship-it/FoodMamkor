import { test, expect } from "./_cloudinary-stub";
import { pickProducer, detailPath, REQUIREMENTS } from "./_producer-fixture";

/**
 * MEH-4467 — a tap on a business photo while the page is still loading opens
 * the photo once the page works, instead of doing nothing.
 *
 * The photo is in the server HTML, so a visitor on a slow phone can tap it
 * seconds before React runs. page.route only holds the page's own scripts
 * back (fault injection of the subject); no API answer is replaced.
 */
const SCRIPTS_LATE_MS = 2000;

test("a tap on the photo before the scripts arrive opens it when they do", async ({ page }) => {
  const producer = await pickProducer(page.request, REQUIREMENTS.hasGalleryImage);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/_next\/static\/chunks\/[^/?]+\.js/, async (route) => {
    await held;
    await route.continue().catch(() => {}); // the page may be closing
  });

  await page.goto(detailPath(producer), { waitUntil: "commit" });
  const photo = page.locator('[aria-label^="הגדילו תמונה"]:visible').first();
  await expect(photo).toBeVisible({ timeout: 20_000 });
  // The premise: React does not run this button yet, so the tap has no handler.
  const ownedAtTap = await photo.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$")));
  expect(ownedAtTap, "the scripts were not held back, so this run proves nothing").toBe(false);
  await photo.click();
  setTimeout(release, SCRIPTS_LATE_MS);

  const dialog = page.locator('[role="dialog"][aria-label="תצוגת תמונה"]');
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(photo).toBeFocused();
});
