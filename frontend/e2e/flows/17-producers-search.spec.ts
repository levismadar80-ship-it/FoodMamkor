import { test, expect } from "./_cloudinary-stub";

// MEH-822: the /producers in-page free-text search (added in MEH-820). Smokes
// the three states of the search box: submit writes ?q= + shows the active
// search chip, clearing drops ?q= + the chip, and ?focus=1 autofocuses the
// input on load. Complements 02-search (hero → /producers) and
// 16-producers-browse (the directory listing); this file owns the in-page
// search box on /producers.
//
// No mocks (MEH-417): runs against the live preview. Assertions avoid
// requiring DB results — the search chip and ?q= are driven by search state,
// not by whether the term matches a producer.
//
// MEH-990: the chip's leading 🔍 glyph became a Phosphor MagnifyingGlass icon
// (aria-hidden, Emoji LOCK), so the old `getByRole("button", { name: /🔍.../ })`
// locator no longer matches. Locate the chip by its stable
// `data-testid="active-search-chip"` instead (e2e dir convention: prefer
// data-testid over Hebrew/glyph text).
test.describe("Producers search", () => {
  const TERM = "לחם";

  test("typing a term + Enter sets ?q= and shows the search chip", async ({ page }) => {
    await page.goto("/producers");
    const input = page.locator("#producers-search-input:visible").first();
    // MEH-967: #producers-search-input renders in both the desktop + mobile
    // responsive containers (ProducersClient — one hidden per viewport), so the
    // bare id matched 2 elements and flaked (MEH-924, dup accepted by design).
    // Scope to the visible variant + .first() — repo idiom for "two responsive
    // variants, one hidden" (cf. 05-map-navigation, 14-language-toggle).
    await expect(input).toBeVisible({ timeout: 15_000 });

    await input.fill(TERM);
    await input.press("Enter");

    await page.waitForURL(/[?&]q=/, { timeout: 20_000 });
    expect(new URL(page.url()).searchParams.get("q")).toBe(TERM);

    // Active-filter strip renders a removable search chip (MagnifyingGlass icon
    // + the term; × span + icon are aria-hidden). Locate by data-testid and
    // assert it carries the term text.
    const chip = page.getByTestId("active-search-chip");
    await expect(chip).toBeVisible({ timeout: 10_000 });
    await expect(chip).toContainText(TERM);
  });

  test("clearing the term + submit drops ?q= and the search chip", async ({ page }) => {
    await page.goto(`/producers?q=${encodeURIComponent(TERM)}`);
    const input = page.locator("#producers-search-input:visible").first();
    // MEH-967: scope to the visible #producers-search-input variant + .first()
    // (desktop/mobile dup, one hidden per viewport — MEH-924). Same as sibling tests.
    await expect(input).toBeVisible({ timeout: 15_000 });
    // Input seeds from ?q= on load (ProducersClient: searchInput ← searchQ).
    await expect(input).toHaveValue(TERM);

    await input.fill("");
    await input.press("Enter");

    await expect(input).toHaveValue("");
    await page.waitForURL((url) => !new URL(url).searchParams.has("q"), {
      timeout: 20_000,
    });
    await expect(page.getByTestId("active-search-chip")).toHaveCount(0);
    // Page resolves to the grid or a graceful empty state — never a crash.
    await expect(page.locator("main, [role='main']").first()).toBeVisible();
  });

  // MEH-3153 follow-up (15/12): an Enter on the emptied box BEFORE React
  // hydrates is the form's native GET (name="q"), which lands on «?q=». The
  // test above went red on WebKit when that happened (run 49476471742), since
  // nothing ever removed the empty param. This pins the end state directly,
  // without racing hydration: an empty ?q= is dropped once the page is live.
  test("an empty ?q= (a pre-hydration submit) is dropped from the URL", async ({ page }) => {
    await page.goto("/producers?q=");
    await expect(page.locator("#producers-search-input:visible").first()).toBeVisible({ timeout: 15_000 });
    await page.waitForURL((url) => !new URL(url).searchParams.has("q"), { timeout: 20_000 });
    // The router must hold the clean URL too, or its next history write puts
    // «?q=» back (a review finding: a replaceState carrying Next's own state
    // skips its URL update). A refresh makes the router write its URL.
    await page.evaluate(() => (window as unknown as { next: { router: { refresh: () => void } } }).next.router.refresh());
    await expect
      .poll(() => new URL(page.url()).search, { timeout: 5_000, intervals: [250, 500, 1_000] })
      .toBe("");
    await expect(page.getByTestId("active-search-chip")).toHaveCount(0);
  });

  // MEH-819: /search is gone and the one results page is /producers. The
  // vitest guard reads the rule out of next.config.js; this one asks the
  // running server, so a rule that is present but shadowed or malformed still
  // goes red here. maxRedirects: 0 keeps the 308 itself observable.
  test("/search?q= answers 308 to /producers?q= (MEH-819)", async ({ request }) => {
    for (const [from, to] of [
      ["/search?q=bread", "/producers?q=bread"],
      ["/he/search?q=bread", "/he/producers?q=bread"],
      ["/en/search?q=bread", "/en/producers?q=bread"],
    ]) {
      const res = await request.get(from, { maxRedirects: 0 });
      expect(res.status(), `${from} must 308`).toBe(308);
      expect(new URL(res.headers().location, "http://x").pathname + new URL(res.headers().location, "http://x").search, `${from} → ${to}`).toBe(to);
    }
  });

  test("/producers?focus=1 autofocuses the search input on load", async ({ page }) => {
    await page.goto("/producers?focus=1");
    const input = page.locator("#producers-search-input:visible").first();
    // MEH-967: #producers-search-input renders in both the desktop + mobile
    // responsive containers (ProducersClient — one hidden per viewport), so the
    // bare id matched 2 elements and flaked (MEH-924, dup accepted by design).
    // Scope to the visible variant + .first() — repo idiom for "two responsive
    // variants, one hidden" (cf. 05-map-navigation, 14-language-toggle).
    await expect(input).toBeVisible({ timeout: 15_000 });
    await expect(input).toBeFocused({ timeout: 10_000 });
  });
});
