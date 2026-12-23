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
        return { name, outlined: style.outlineStyle !== "none" && style.outlineWidth === "3px" };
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
  await expect(chosen).toHaveCSS("outline-width", "2px");
});

test("a current link and a photo picker show when they are focused", async ({ page }) => {
  await page.goto("/contact");
  // React replaces nodes added before it takes over the page.
  await hydrated(page.getByRole("contentinfo").getByRole("link").filter({ visible: true }).last(), "last footer link");
  // Which screens hold these depends on width and login; the stylesheet is what is under test.
  await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<a href="/" aria-current="page" data-testid="current">here</a>'
      + '<label data-testid="picker">photo<input type="file" class="sr-only"></label>',
    );
  });
  const current = page.getByTestId("current");
  await expect(current).toHaveCSS("outline-width", "2px");
  await current.focus();
  await expect(current).toHaveCSS("outline-width", "3px");
  const picker = page.getByTestId("picker");
  await picker.locator("input").focus();
  // The style, not the width: Chromium reports 3px also when there is no outline.
  await expect(picker).toHaveCSS("outline-style", "solid");
});
