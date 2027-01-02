import { test, expect } from "./_cloudinary-stub";
import { stableCatalog } from "./_stable-catalog";
import { openSearch } from "./_open-search";
import { readList } from "./_list-read";

// The listing uses the same header search as the homepage. This suite
// checks the public route with no fixtures; no particular business is needed.
test.describe("Producers search", () => {
  const TERM = "לחם";

  test("typing a term + Enter sets ?q= and shows the search chip", async ({ page }) => {
    await page.goto("/producers");
    const sheet = await openSearch(page);
    const input = sheet.getByRole("combobox");
    await expect(input).toBeFocused({ timeout: 15_000 });
    await input.fill(TERM);
    await sheet.getByTestId("hero-search-submit").click();
    await expect(sheet).toHaveCount(0);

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
    const sheet = await openSearch(page);
    const input = sheet.getByRole("combobox");
    await expect(input).toHaveValue(TERM);
    await input.fill("");
    await input.press("Enter");
    await expect(sheet).toHaveCount(0);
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
    // The page is live once its search control is: the top-bar search (the
    // in-page form is not rendered while it is connected, MEH-3080).
    await expect(
      page.locator(':is([data-testid="header-search"],[data-testid="header-search-mobile"]):visible').first(),
    ).toBeVisible({ timeout: 15_000 });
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
    const input = page.getByTestId("header-search-sheet").getByRole("combobox");
    await expect(input).toBeVisible({ timeout: 15_000 });
    await expect(input).toBeFocused({ timeout: 10_000 });
  });
});

test.describe("Producers search — a failed hydration (MEH-4710)", () => {
  // The test makes hydration fail on purpose; the load guard would report
  // exactly that React error, so it is off here and on everywhere else.
  test.use({ loadGuard: "off" });
  const TERM = "לחם";

  // MEH-4710: «typing a term + Enter sets ?q=» went red on WebKit core (PR #6748, job
  // 154072395534): 20 s with no ?q=. A hydration error makes React throw the
  // server HTML of /producers away and render it again; the box she typed into
  // is replaced by an empty one, and Enter searched for nothing. Reproduced
  // with one changed text in the page HTML (5 of 16 WebKit loads). This pins
  // it without racing: the scripts are held until the text is in, and the
  // HTML is changed so hydration must fail.
  test("text typed before a failed hydration still searches", async ({ page }) => {
    const INJECTED = "תווית-שונה";
    await page.route(
      (url) => /\/producers$/.test(url.pathname),
      async (route) => {
        if (route.request().resourceType() !== "document") return route.fallback();
        const response = await route.fetch();
        const html = await response.text();
        // The search box's own label, in the markup (the RSC payload keeps the real
        // one): server HTML and client render now differ.
        const changed = html.replace(/(<label[^>]*for="producers-search-input"[^>]*>)([^<]+)/, `$1${INJECTED}`);
        expect(changed, "the label was found and changed").not.toBe(html);
        await route.fulfill({ response, body: changed });
      },
    );
    // Every script waits until she has typed: hydration cannot start first.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/_next/static/chunks/**", async (route) => {
      if (route.request().resourceType() === "script") await gate;
      await route.fallback();
    });
    await page.goto("/producers", { waitUntil: "commit" });
    // The plain form shows only once the page has loaded and the app is still
    // not running 4 s later (lib/reveal-gate-inline.js, data-app-coming, 26/12):
    // a slow script draws nothing that would leave again. The held scripts hold
    // the real `load`, so the test sends it: the gate then gives up as it does
    // in the field when hydration is late, and the form is there to type in.
    await expect(page.locator("#producers-search-input").first()).toBeAttached({ timeout: 15_000 });
    await page.evaluate(() => window.dispatchEvent(new Event("load")));
    const input = page.locator("#producers-search-input:visible").first();
    await expect(input).toBeVisible({ timeout: 15_000 });
    const hydratedBeforeTyping = await input.evaluate((el) =>
      Object.keys(el).some((k) => k.startsWith("__reactProps$")),
    );
    expect(hydratedBeforeTyping, "the text must land before React hydrates the box").toBe(false);
    await input.fill(TERM);
    release();

    // Control: React rendered the page again (the injected text is gone).
    await expect(page.locator('label[for="producers-search-input"]').filter({ hasText: INJECTED })).toHaveCount(0, { timeout: 15_000 });
    await page.locator("#producers-search-input:visible").first().press("Enter");
    await page.waitForURL(/[?&]q=/, { timeout: 10_000 });
    expect(new URL(page.url()).searchParams.get("q")).toBe(TERM);
  });
});

// MEH-4467 (survey of 23/12): on /en a business picked from the search results
// opened its Hebrew page, and so did the full results page, because the search
// box used a router that does not know the page's language.
test.describe("Search on the English site stays in English", () => {
  test("a business picked from the results opens under /en", async ({ page, request }) => {
    const rows = stableCatalog<{ slug?: string | null; name: string }>(await (await readList(request, "/api/producers?limit=20")).json());
    // Its name is part of no other name, so the first matching row is this one.
    const business = rows.find((r) => r.slug && !rows.some((o) => o !== r && o.name.includes(r.name)));
    expect(business, "control: a business with an address of its own").toBeTruthy();
    await page.goto("/en/producers");
    const sheet = await openSearch(page);
    await sheet.getByRole("combobox").fill(business!.name);
    // The first row, «Search for “…”», holds the typed name too.
    await sheet.getByRole("option").filter({ hasText: business!.name, hasNot: page.getByTestId("hero-search-query") }).first().click();
    await page.waitForURL((url) => decodeURI(url.pathname) === `/en/${business!.slug}`);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("the full results page opens under /en", async ({ page }) => {
    await page.goto("/en/about");
    const sheet = await openSearch(page);
    await sheet.getByRole("combobox").fill("לחם");
    await sheet.getByRole("combobox").press("Enter");
    await page.waitForURL((url) => url.searchParams.get("q") === "לחם");
    expect(new URL(page.url()).pathname).toBe("/en/producers");
  });
});
