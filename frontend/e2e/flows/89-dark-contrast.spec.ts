/**
 * Module:   89-dark-contrast
 * Purpose:  Text on the public pages is readable in dark mode too: 4.5:1, or
 *           3:1 for large text (WCAG 1.4.3, MEH-4467).
 * Why here: flows/12-axe-a11y.spec.ts scans the light theme only, and
 *           ThemeColors.test.js checks the token pairs at full strength. A
 *           see-through text colour (`text-background/90`) on the dark green
 *           passed both and measured 3.97:1 on the page.
 * Does NOT: check the other axe rules (they do not change with the theme) or
 *           screens behind a sign-in.
 * History:  MEH-4467 (creation).
 */
import AxeBuilder from "@axe-core/playwright";
import { sweepPages } from "../sweep-pages";
import { test, expect } from "./_cloudinary-stub";

const ROUTES = sweepPages("dark-contrast");

for (const route of ROUTES) {
  test(`${route}: text contrast in dark mode`, async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("cookieConsent", "essential");
      localStorage.setItem("theme", "dark");
    });
    const answer = await page.goto(route);
    // The «page not found» screen has a title and dark text too, and passed here as /join/for.
    expect(answer?.status(), `control: ${route} answered`).toBe(200);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    // A light page would pass this test and say nothing.
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const { violations, passes } = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
    expect(passes.flatMap((rule) => rule.nodes).length, "texts measured").toBeGreaterThan(5);
    expect(
      violations.flatMap((rule) => rule.nodes.map((node) => `${node.any[0]?.data?.contrastRatio} ${node.html.slice(0, 120)}`)),
    ).toEqual([]);
  });
}
