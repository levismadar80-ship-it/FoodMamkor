/**
 * Module:   89-dark-contrast
 * Purpose:  The control of the dark mode measure: text is readable in dark mode
 *           too, 4.5:1, or 3:1 for large text (WCAG 1.4.3, MEH-4467).
 * How:      every page is measured, at a phone's and at a computer's width, by
 *           94-every-page-big-text.spec.ts (_page-looks.ts), which turns the
 *           theme on in the page it has open. Here: faint text is found that
 *           way, and the page looks the same as one that opened dark.
 * Why:      flows/12-axe-a11y.spec.ts scans the light theme only, and
 *           ThemeColors.test.js checks the token pairs at full strength. A
 *           see-through text colour (`text-background/90`) on the dark green
 *           passed both and measured 3.97:1 on the page.
 * Does NOT: check the other axe rules (they do not change with the theme).
 * History:  MEH-4467 (creation; the pages moved to 94).
 */
import type { Page } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { darkContrast, pageLooks } from "./_page-looks";
import { settled } from "./_owner-sweep";

/** Every colour a visitor can see, element by element. */
const colours = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll("body *")]
      .filter((el) => el.checkVisibility())
      .map((el) => {
        const cs = getComputedStyle(el);
        return `${el.tagName} ${cs.color} ${cs.backgroundColor} ${cs.borderTopColor}`;
      }),
  );

test("control: text that is faint only in dark mode is found, and at which width", async ({ page }) => {
  await page.goto("/about");
  await settled(page);
  expect((await pageLooks(page))["dark-contrast"]).toEqual([]);
  await page.evaluate(() => {
    const css = document.createElement("style");
    css.textContent = `.planted { color: #000 } [data-theme="dark"] .planted { color: #777; background: #555 } @media (max-width: 1000px) { .planted-wide { display: none } }`;
    document.head.append(css);
    document.querySelector("main")!.insertAdjacentHTML("afterbegin", '<p class="planted">planted everywhere</p><p class="planted planted-wide">planted on a computer</p>');
  });
  const faint = (await pageLooks(page))["dark-contrast"].join("\n");
  expect(faint).toContain("planted everywhere");
  expect(faint).toMatch(/1280px: .*planted on a computer/);
  await expect(page.locator("html"), "the page is left in its own theme").not.toHaveAttribute("data-theme", "dark");
});

test("the cookie banner, which the walk of 94 hides, is read in dark", async ({ page }) => {
  await page.goto("/contact");
  await expect(page.getByTestId("cookie-banner")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await expect.poll(async () => (await darkContrast(page, '[data-testid="cookie-banner"]')).faint, { message: "text under 4.5:1 once the colours stand still" }).toEqual([]);
  expect((await darkContrast(page, '[data-testid="cookie-banner"]')).texts, "control: the banner has text to measure").toBeGreaterThan(1);
});

/** The assistant's button on a computer is the last thing to arrive, after the page itself is still. */
async function complete(page: Page) {
  await settled(page);
  if ((page.viewportSize()?.width ?? 0) >= 1024) await expect(page.getByTestId("chat-launcher")).toBeVisible();
}

for (const path of ["/", "/producers", "/contact"]) {
  test(`control: ${path} turned dark while open looks like ${path} opened dark`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(path);
    await complete(page);
    const light = await colours(page);
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    // Colours fade; read them once they stand still.
    let turned: string[] = [];
    await expect(async () => {
      const first = await colours(page);
      turned = await colours(page);
      expect(turned).not.toEqual(light);
      expect(first).toEqual(turned);
    }).toPass({ timeout: 5_000 });

    await page.addInitScript(() => localStorage.setItem("theme", "dark"));
    await page.reload();
    await complete(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect.poll(async () => new Set(await colours(page)), { timeout: 5_000 }).toEqual(new Set(turned));
  });
}
