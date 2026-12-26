import { test, expect } from "./_cloudinary-stub";
import { cutPages } from "./_cut-pages";
import { hydrated } from "./_hydrated";

/**
 * A page whose download is cut mid-way: «נסו שוב» on the error screen asks for
 * it again and opens it (MEH-4467).
 *
 * WHY. 25/12, an iPhone lost its network while a business page was on its way
 * (Sentry, «TypeError: Load failed»). Next draws the page while it downloads,
 * so a cut after the first bytes reaches app/[locale]/error.js. The button
 * called `reset`, which draws the same broken data again and sends nothing, so
 * the visitor stayed on the error screen with the network back.
 */

// Errors on purpose: React logs the injected «Load failed» with console.error.
test.use({ loadGuard: "off" });

test("«נסו שוב» opens the page once the network is back", async ({ page }) => {
  const net = await cutPages(page);
  await page.goto("/producers", { waitUntil: "load" });
  // A click with no pointer on the way: hovering a card fetches ahead (spec 84).
  const photo = page.getByTestId("producer-card").first().getByTestId("producer-card-media");
  await hydrated(photo, "the first card"); // before it, the link loads a whole document
  await photo.dispatchEvent("click");

  const again = page.getByRole("button", { name: "נסו שוב", exact: true });
  await expect(again, "the cut page reached the error screen").toBeVisible({ timeout: 15_000 });
  const path = new URL(page.url()).pathname;
  expect((await net.seen()).broken, "control: this page's own download was cut").toContain(path);

  await net.restore();
  await again.click();

  await expect(page.locator("#section-images").filter({ visible: true })).toHaveCount(1, { timeout: 15_000 });
  await expect(again).toHaveCount(0);
  expect((await net.seen()).whole, "the button asked the server for the page").toContain(path);
});
