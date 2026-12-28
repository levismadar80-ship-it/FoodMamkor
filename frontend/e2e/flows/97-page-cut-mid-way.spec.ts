import type { Page } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { cutPages } from "./_cut-pages";
import { hydrated } from "./_hydrated";

/**
 * A page whose download is cut mid-way: the error screen asks for it again by
 * itself, once, and when the network returns; «נסו שוב» does the same (MEH-4467).
 *
 * WHY. 25/12, an iPhone lost its network while a business page was on its way
 * (Sentry, «TypeError: Load failed»). Next draws the page while it downloads,
 * so a cut after the first bytes reaches app/[locale]/error.js. The button
 * called `reset`, which draws the same broken data again and sends nothing, so
 * the visitor stayed on the error screen with the network back.
 */

// Errors on purpose: React logs the injected «Load failed» with console.error.
test.use({ loadGuard: "off" });

/** Open a business from the list while every page download is cut. */
async function openCutPage(page: Page) {
  const net = await cutPages(page);
  await page.goto("/producers", { waitUntil: "load" });
  // A click with no pointer on the way: hovering a card fetches ahead (spec 84).
  const photo = page.getByTestId("producer-card").first().getByTestId("producer-card-media");
  await hydrated(photo, "the first card"); // before it, the link loads a whole document
  await photo.dispatchEvent("click");
  // Not the button: it has no words while the screen's own try is on its way.
  const screen = page.getByRole("heading", { name: "משהו השתבש" });
  await expect(screen, "the cut page reached the error screen").toBeVisible({ timeout: 15_000 });
  const path = new URL(page.url()).pathname;
  const cuts = async () => (await net.seen()).broken.filter((p) => p === path).length;
  expect(await cuts(), "control: this page's own download was cut, once").toBe(1);
  // A second cut can take the layout with it (measured 26/12 on a business with
  // orders): app/global-error.js then loads the whole document, and the counts
  // kept in the page start over. So a document is counted here, outside it.
  const documents: string[] = [];
  page.on("request", (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) documents.push(new URL(r.url()).pathname);
  });
  const opened = async () => {
    await expect(page.locator("#section-images").filter({ visible: true })).toHaveCount(1, { timeout: 15_000 });
    await expect(screen).toHaveCount(0);
    expect([...(await net.seen()).whole, ...documents], "the server was asked for the page").toContain(path);
  };
  const again = page.getByRole("button", { name: "נסו שוב", exact: true });
  return { net, screen, again, cuts, opened };
}

test("a short drop: the page comes back with nobody pressing", async ({ page }) => {
  const { net, screen, opened } = await openCutPage(page);
  await net.restore();
  await expect(screen).toHaveCount(0, { timeout: 15_000 });
  await opened();
});

test("a longer drop: one try of its own, then «נסו שוב» opens the page", async ({ page }) => {
  const { net, again, cuts, opened } = await openCutPage(page);
  await expect.poll(cuts, { message: "the screen tried by itself" }).toBe(2);
  await expect(again).toBeEnabled();
  // Longer than its wait: a second try of its own would show here.
  await expect(async () => expect(await cuts()).toBeGreaterThan(2)).not.toPass({ timeout: 3000 });
  await net.restore();
  await again.click();
  await opened();
});

test("the network returns: the page comes back with nobody pressing", async ({ page }) => {
  const { net, again, cuts, opened } = await openCutPage(page);
  await expect.poll(cuts, { message: "the screen tried by itself" }).toBe(2);
  await expect(again).toBeEnabled();
  await net.restore();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await opened();
});
