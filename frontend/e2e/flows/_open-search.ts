import { expect } from "@playwright/test";

/** Opens the header search and returns its sheet (specs 17 and 80). */
export async function openSearch(page: import("@playwright/test").Page) {
  // A tap before hydration is dropped and the sheet never opens (WebKit core
  // 15/12, #6576: «header-search-sheet» not found for 15 s, green on retry).
  await page.waitForFunction(() => (window as unknown as { __revealReady?: boolean }).__revealReady === true);
  await expect(page.locator(':is([data-testid="header-search"],[data-testid="header-search-mobile"]):visible')).toBeInViewport();
  await page.locator(':is([data-testid="header-search"],[data-testid="header-search-mobile"]):visible').click();
  await expect(page.getByTestId("producers-search-form")).toHaveCount(0);
  return page.getByTestId("header-search-sheet");
}
