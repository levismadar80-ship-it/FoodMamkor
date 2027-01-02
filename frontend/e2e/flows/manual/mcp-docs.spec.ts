import { test, expect, type Page } from "../_cloudinary-stub";
import { hydrated } from "../_hydrated";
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
 * Related:  app/[locale]/mcp/page.js, manual/legal.spec.ts .
 * History:  MEH-2109 (creation, 03/12/2026); Refs MEH-2827 (23/12/2026:
 *           one goal and one assistant at a time, lists in closed rows).
 */

const MCP_URL = "https://mehamakor.co.il/api/mcp";
// Same reason as legal.spec.ts: a page-transition copy can exist outside
// #main-content, so every locator is scoped to the live tree.
const scope = (page: Page) => page.locator("#main-content");

// The footer's link to a goal. On a phone it sits in a closed group, opened
// first; the click at the end runs at every width.
async function fromFooter(page: Page, hash: string) {
  const link = page.locator(`footer[data-site-footer] a[href$="/mcp${hash}"]`).first();
  if (!(await link.isVisible())) {
    const groupId = await link.evaluate((el) => el.closest('[id^="footer-group"]')?.id);
    const group = page.locator(`button[aria-controls="${groupId}"]`);
    // A tap before hydration is dropped and the group stays shut (27/12, WebKit).
    await hydrated(group, "the footer group");
    await group.click();
  }
  await link.click();
}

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

// MEH-2109: the signed-in servers. Each goal shows its own address, and the
// business list renders every item the copy has (a dropped key goes red).
for (const [locale, copy] of [["he", he.mcp_docs], ["en", en.mcp_docs]] as const) {
  test(`/${locale}/mcp shows the customer and business goals, opened by their anchors`, async ({ page }) => {
    // The footer links here: /mcp#customers opens «order», /mcp#business «run a business».
    await page.goto(`/${locale}/mcp#customers`);
    const main = scope(page);
    await expect(main.getByTestId("mcp-customers")).toBeVisible({ timeout: 15_000 });
    await expect(main.getByTestId("mcp-business")).toBeHidden();
    await expect(main.getByTestId("mcp-url")).toBeHidden();
    await expect(main.getByTestId("mcp-customers")).toContainText(copy.sections.customers.body);
    await expect(main.getByTestId("mcp-customer-url")).toHaveText(`${MCP_URL}/customer`);
    await expect(main.getByTestId("mcp-customer-url")).toBeVisible();
    await expect(main.getByTestId("mcp-owner-url")).toBeHidden();
    // A real click, on a phone after opening the footer's closed group.
    await fromFooter(page, "#business");
    await expect(main.getByTestId("mcp-business")).toBeVisible();
    await expect(main.getByTestId("mcp-owner-url")).toBeVisible();
    await expect(main.getByTestId("mcp-owner-url")).toHaveText(`${MCP_URL}/owner`);
    const items = Object.keys(copy.sections.business).filter((k) => k.startsWith("item_"));
    await expect(main.getByTestId("mcp-business").locator("li")).toHaveCount(items.length);
    await expect(main.locator("#customers")).toBeAttached();
    await expect(main.locator("#business")).toBeAttached();
    // Sapir 11/12: «שאלות ותקלות» opens the contact page, not a mailto.
    await expect(main.getByTestId("mcp-contact-link")).toHaveAttribute(
      "href",
      locale === "he" ? "/contact" : "/en/contact",
    );
  });
}

// MEH-2827: a visit from another page starts from its own address, also when
// Next still keeps the earlier visit's /mcp (cacheComponents).
test("/he/mcp opened from the footer of another page shows its goal, and a later visit starts over", async ({ page }) => {
  const main = scope(page);
  await page.goto("/he/contact");
  await fromFooter(page, "#customers");
  await expect(main.getByTestId("mcp-customers")).toBeVisible({ timeout: 15_000 });
  await expect(main.getByTestId("mcp-url")).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(/\/contact$/);
  await fromFooter(page, "#business");
  await expect(main.getByTestId("mcp-business")).toBeVisible({ timeout: 15_000 });
  await expect(main.getByTestId("mcp-customers")).toBeHidden();
});

// Sapir 11/12: at 390 px the owner address wrapped as «…/owne» / «r». Every
// line of a wrapped address must start at the beginning or at a "/".
test("/he/mcp wraps the server addresses only before a /", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/he/mcp");
  const main = scope(page);
  await expect(main.getByTestId("mcp-docs-page")).toBeVisible({ timeout: 15_000 });
  for (const [goal, id] of [["search", "mcp-url"], ["order", "mcp-customer-url"], ["manage", "mcp-owner-url"]]) {
    await main.getByTestId(`mcp-tab-${goal}`).click();
    const box = main.getByTestId(id);
    await expect(box).toBeVisible();
    // The characters that begin a line: a character whose top is below the
    // one before it. Read from the layout, so it fails on a real mid-word cut.
    const starts = await box.evaluate((el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const out: string[] = [];
      let lastTop = -Infinity;
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.textContent ?? "";
        for (let i = 0; i < text.length; i += 1) {
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + 1);
          const top = r.getBoundingClientRect().top;
          if (top > lastTop + 2) out.push(text[i]);
          lastTop = Math.max(lastTop, top);
        }
      }
      return out;
    });
    // The owner address is the longest; at 390 it must wrap, or this test
    // checks nothing (MEH-2109 review).
    expect(starts.length, id).toBeGreaterThan(id === "mcp-owner-url" ? 1 : 0);
    expect(starts[0], id).toBe("h");
    for (const ch of starts.slice(1)) expect(ch, id).toBe("/");
  }
});

// Refs MEH-2827: the steps change with the assistant, and the numbers count
// only what shows.
test("/he/mcp: picking an assistant swaps the steps, and «other» is for search only", async ({ page }) => {
  await page.goto("/he/mcp");
  const main = scope(page);
  const steps = main.getByTestId("mcp-steps").locator(":scope > li:visible");
  await expect(main.getByTestId("mcp-open-claude")).toBeVisible({ timeout: 15_000 });
  // Claude's button fills the address in: one step, and the address under it.
  await expect(steps).toHaveCount(1);
  await expect(main.getByTestId("mcp-fallback").getByTestId("mcp-url")).toBeVisible();
  await main.getByRole("radio", { name: "ChatGPT" }).click();
  await expect(main.getByTestId("mcp-open-claude")).toBeHidden();
  await expect(main.getByTestId("mcp-open-chatgpt")).toBeVisible();
  await expect(steps).toHaveCount(3);
  await main.getByRole("radio", { name: he.mcp_docs.other_app }).click();
  await expect(main.getByTestId("mcp-install-cursor")).toBeVisible();
  await main.getByTestId("mcp-tab-order").click();
  await expect(main.getByRole("radio", { name: he.mcp_docs.other_app })).toHaveCount(0);
  await expect(main.getByTestId("mcp-open-claude")).toBeVisible();
  await expect(steps).toHaveCount(2);
});

// The page is the public documentation URL of the assistants' directories:
// every address and every step shows without JavaScript too.
test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("/he/mcp shows every goal, address and assistant", async ({ page }) => {
    await page.goto("/he/mcp");
    const main = page.getByTestId("mcp-docs-page");
    for (const id of ["mcp-examples", "mcp-customers", "mcp-business", "mcp-url", "mcp-customer-url", "mcp-owner-url", "mcp-open-claude", "mcp-open-chatgpt", "mcp-install"]) {
      await expect(main.getByTestId(id), id).toBeVisible();
    }
  });
});

// Without this the page arrived with «search» open and jumped once the script
// ran (CLS 0.162 on a phone). The bundles are blocked: only the inline script
// and its CSS (lib/mcp-goal-inline.js) answer.
test("/he/mcp#business opens its goal before the script runs", async ({ page }) => {
  await page.route(/\/_next\/static\/.*\.js/, (route) => route.abort());
  await page.goto("/he/mcp#business");
  const main = scope(page);
  await expect(main.getByTestId("mcp-business")).toBeVisible();
  await expect(main.getByTestId("mcp-owner-url")).toBeVisible();
  await expect(main.getByTestId("mcp-examples")).toBeHidden();
  await expect(main.getByTestId("mcp-url")).toBeHidden();
});
