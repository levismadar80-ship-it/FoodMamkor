/**
 * Module:   90-hebrew-on-the-english-site
 * Purpose:  On /en, the texts a business wrote in Hebrew are marked lang="he",
 *           so a screen reader reads them with a Hebrew voice (WCAG 3.1.2,
 *           MEH-4467).
 * Why here: axe checks that a `lang` value is valid, not that a foreign text
 *           has one. Only the rendered page shows which texts are left bare.
 * Does NOT: ask for a mark on names of people, businesses and places inside our
 *           own English sentences (the rule exempts proper names).
 * History:  MEH-4467 (creation).
 */
import { test, expect } from "./_cloudinary-stub";

for (const [route, marker] of [
  ["/en/producers", '[data-testid="producer-card"]'],
  ["/en/events", "main h3"],
] as const) {
  test(`${route}: descriptions in Hebrew carry lang="he"`, async ({ page }) => {
    await page.goto(route);
    await expect(page.locator(marker).filter({ visible: true }).first()).toBeVisible();
    const texts = await page.locator("main p").evaluateAll((nodes) =>
      nodes
        // A sentence: four Hebrew words or more, and not a «name · city» line.
        .filter((node) => !node.textContent?.includes("·") && (node.textContent?.match(/[\u05d0-\u05ea]{2,}/g) ?? []).length >= 4)
        .map((node) => ({ text: node.textContent?.slice(0, 40), lang: node.closest("[lang]")?.getAttribute("lang") })),
    );
    expect(texts.length, "Hebrew sentences on the page").toBeGreaterThan(0);
    expect(texts.filter(({ lang }) => lang !== "he")).toEqual([]);
  });
}
