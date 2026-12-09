import { test, expect, type Page } from "../_cloudinary-stub";
import he from "../../../messages/he.json";
import en from "../../../messages/en.json";

/**
 * Spec:     manual/mcp-docs
 * Purpose:  The public MCP docs page (/mcp, MEH-2109) renders the server URL
 *           and one line per documented tool, in both languages. The tool
 *           count is DERIVED from the copy's `item_<tool>` keys, and
 *           tests/test_meh2109_mcp_docs_page.py holds those keys equal to the
 *           live server's tools/list — together: rendered = copy = server.
 * Touches:  a static page only. No API, no auth.
 * Related:  app/[locale]/mcp/page.js, manual/legal.spec.ts (same shell).
 * History:  MEH-2109 (creation, 03/12/2026).
 */

const MCP_URL = "https://mehamakor.co.il/api/mcp";
// Same reason as legal.spec.ts: a page-transition copy can exist outside
// #main-content, so every locator is scoped to the live tree.
const scope = (page: Page) => page.locator("#main-content");

for (const [locale, copy] of [["he", he.mcp_docs], ["en", en.mcp_docs]] as const) {
  test(`/${locale}/mcp shows the URL and every documented tool`, async ({ page }) => {
    await page.goto(`/${locale}/mcp`);
    const main = scope(page);
    await expect(main.getByTestId("mcp-docs-page")).toBeVisible({ timeout: 15_000 });
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(copy.heading);
    await expect(main.getByTestId("mcp-url")).toHaveText(MCP_URL);
    const documented = Object.keys(copy.sections.tools).filter((k) => k.startsWith("item_"));
    expect(documented.length).toBeGreaterThan(0);
    await expect(main.getByTestId("mcp-tools").locator("li")).toHaveCount(documented.length);
    // A renamed tool on the page (or in the copy) is caught by name, not only by count.
    const shown = await main.getByTestId("mcp-tools").locator("code").allTextContents();
    expect(shown.sort()).toEqual(documented.map((k) => k.slice("item_".length)).sort());
  });
}

// MEH-2109: the signed-in servers. Each section shows its own address, and the
// business list renders every item the copy has (a dropped key goes red).
for (const [locale, copy] of [["he", he.mcp_docs], ["en", en.mcp_docs]] as const) {
  test(`/${locale}/mcp shows the customer and business sections`, async ({ page }) => {
    await page.goto(`/${locale}/mcp`);
    const main = scope(page);
    await expect(main.getByTestId("mcp-docs-page")).toBeVisible({ timeout: 15_000 });
    await expect(main.getByTestId("mcp-customers")).toContainText(copy.sections.customers.body);
    await expect(main.getByTestId("mcp-customer-url")).toHaveText(`${MCP_URL}/customer`);
    await expect(main.getByTestId("mcp-owner-url")).toHaveText(`${MCP_URL}/owner`);
    const items = Object.keys(copy.sections.business).filter((k) => k.startsWith("item_"));
    await expect(main.getByTestId("mcp-business").locator("li")).toHaveCount(items.length);
    await expect(main.locator("#customers")).toBeAttached();
    await expect(main.locator("#business")).toBeAttached();
  });
}
