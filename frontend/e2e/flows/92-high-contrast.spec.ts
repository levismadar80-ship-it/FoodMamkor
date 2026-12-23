/**
 * Module:   92-high-contrast
 * Purpose:  In Windows high contrast (forced colours) a keyboard user still sees
 *           where the focus is, and which chip or tab is chosen (WCAG 2.4.7,
 *           MEH-4467).
 * Why here: The site draws its focus ring with box-shadow, which that mode
 *           removes. axe and every other spec run without the mode.
 * Does NOT: check colours; in this mode they belong to the visitor.
 * History:  MEH-4467 (creation).
 */
import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";

test.use({ forcedColors: "active" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
});

for (const route of ["/", "/producers", "/contact", "/login"]) {
  test(`${route}: every stop of the Tab key is outlined`, async ({ page }) => {
    await page.goto(route);
    await hydrated(page.getByRole("contentinfo").getByRole("link").filter({ visible: true }).last(), "last footer link");
    const seen: ({ name: string; outlined: boolean } | null)[] = [];
    for (let i = 0; i < 25; i += 1) {
      await page.keyboard.press("Tab");
      seen.push(await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        const name = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40);
        return { name, outlined: style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) >= 2 };
      }));
    }
    const stops = seen.filter((stop) => stop !== null);
    const bare = stops.filter((stop) => !stop.outlined).map((stop) => stop.name);
    expect(stops.length, "controls visited").toBeGreaterThan(5);
    expect(bare, "focused controls with no outline").toEqual([]);
  });
}

test("/producers: the chosen category is marked", async ({ page }) => {
  await page.goto("/producers");
  const chosen = page.locator('[aria-pressed="true"]').filter({ visible: true }).first();
  await expect(chosen).toBeVisible();
  await expect(chosen).toHaveCSS("outline-style", "solid");
});
