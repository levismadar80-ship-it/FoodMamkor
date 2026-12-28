import { test, expect } from "./_cloudinary-stub";
import type { Page } from "./_cloudinary-stub";

const TOGGLE = '[data-testid="language-toggle"]';

// MEH-3392: resolves once a VISIBLE toggle carries React's props expando with
// an onClick, i.e. a click on it will run onToggle. Throws a named error, so a
// hydration that never happens is not read back as a slow navigation.
async function waitForToggleHydrated(page: Page): Promise<void> {
  try {
    await page.waitForFunction(
      (sel) =>
        Array.from(document.querySelectorAll(sel)).some((el) => {
          if (!(el instanceof HTMLElement) || el.offsetParent === null) return false;
          const key = Object.keys(el).find((k) => k.startsWith("__reactProps"));
          const props = key ? (el as unknown as Record<string, { onClick?: unknown }>)[key] : null;
          return typeof props?.onClick === "function";
        }),
      TOGGLE,
      { timeout: 15_000 },
    );
  } catch (err) {
    throw new Error(
      "waitForToggleHydrated: no visible React-owned language toggle with an onClick " +
        "within 15 s, so a click would be swallowed (MEH-3392). " +
        `Cause: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * MEH-475 LanguageToggle — a Globe button that flips HE ⇄ EN while preserving
 * the pathname.
 *
 * This header comment was wrong in TWO ways before MEH-1698. Both corrected:
 *
 * 1. It was INVERTED, on both halves. It said the toggle "lives in the desktop
 *    header" and "is absent on the mobile project". From 21/06 (MEH-896,
 *    b7919b39) until MEH-1698 the truth was the exact opposite: the desktop
 *    header had NO toggle at all — Header.jsx:394-395 was a bare comment — and
 *    mobile was the ONLY surface carrying one, in the AccountSheet row
 *    (AccountSheet.jsx:191, variant="bare").
 * 2. "skip gracefully there" implied this suite cannot assert per viewport. It
 *    can, for free: playwright.config.ts:94-105 defines BOTH a desktop project
 *    (1440x900) and a mobile one (Pixel 5), and e2e.yml:158 runs
 *    `npx playwright test` with no --project filter, so both execute on every
 *    PR. There was never anything to skip around.
 *
 * The invariant these tests lock (MEH-4315, Sapir 04/12 — the switch left
 * the desktop pill):
 *   desktop (>=768px) → NOT in the header pill. A signed-in reader has it as a
 *                       row of the avatar menu (vitest: NavRegistryParity,
 *                       AccountMenuIcons); a signed-out visitor — this spec's
 *                       browser — has the footer link (FooterLoginLink.test).
 *   mobile  (<768px)  → not in the pill either; the mobile surface is the
 *                       AccountSheet row reached from BottomNav.
 * MEH-1698 still holds: desktop is never without a switch. The first test
 * fails if the footer link is gone too.
 *
 * WHY THERE IS NO `count()===0` SKIP ANY MORE — the load-bearing part.
 * The previous version opened with `if ((await toggle.count()) === 0)
 * test.skip(...)`. It consulted the very thing it existed to assert, so the
 * control going missing DISABLED the test rather than failing it. Even with
 * the `test.fixme` lifted it could not have caught MEH-896; that is why the
 * regression sat for five weeks in every environment.
 *
 * `test.skip(testInfo.project.name !== "…")` below is NOT that shape. It
 * branches on a static project identity fixed by playwright.config.ts, which
 * no product regression can alter. Same construction as the repo's existing
 * per-project VRT shots (e2e/visual/parity.spec.ts:522). The distinction is
 * the whole lesson: never gate a guard on its own subject.
 */
test.describe("Language toggle", () => {
  test("desktop: the switch is in the footer for a signed-out visitor, not the pill", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "asserts the >=768px layout");

    await page.goto("/");
    await page.waitForLoadState("domcontentloaded");

    // MEH-4315: the pill no longer carries it…
    await expect(page.locator("header").locator(`${TOGGLE}:visible`)).toHaveCount(0);
    // …and a signed-out desktop visitor still has exactly one switch, in the
    // footer (MEH-1698: never a desktop with no switch).
    const inFooter = page.locator("footer").locator(`${TOGGLE}:visible`);
    await expect(inFooter).toHaveCount(1);
    await expect(inFooter.first()).toHaveAttribute("data-current-locale", "he");
    await expect(inFooter.first()).toBeEnabled();
  });

  test("mobile pill does not mount the toggle", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "asserts the <768px pill");

    await page.goto("/");
    await page.waitForLoadState("domcontentloaded");

    // The `hidden md:inline-flex` gate: present in the DOM, never visible.
    // Asserting VISIBLE-count 0 (not DOM-count 0) is deliberate — the element
    // ships in the markup on both viewports and only CSS decides.
    await expect(page.locator("header").locator(`${TOGGLE}:visible`)).toHaveCount(0);

    // …and the mobile surface that does own it is still reachable. Without
    // this line the test above would also pass if the toggle vanished from
    // mobile entirely, which is the failure mode one viewport up.
    await expect(page.locator("nav button[aria-label]").last()).toBeVisible();
  });

  // UN-QUARANTINED (MEH-817, drain 26 — 04/09). The race this test was parked
  // on no longer exists BY CONSTRUCTION: it needed the middleware to resolve
  // the unprefixed default-locale path ("/") from the NEXT_LOCALE cookie, so
  // that router.replace's cookie write could race the RSC fetch. MEH-1045
  // (#1527, 2026-07-09) set `localeDetection: false` in i18n/routing.js —
  // three weeks AFTER the 17/06 diagnosis — and with detection off the
  // middleware reads neither the cookie nor Accept-Language: "/" is `he`,
  // always, and "/en" is `en`, always. There is nothing left to race.
  //
  // What this test now guards is the deterministic contract: HE → EN adds
  // the /en prefix and useLocale() follows; EN → HE drops it and useLocale()
  // follows. If it ever goes red under --fail-on-flaky-tests, the first
  // question is whether localeDetection was turned back on (i18n/routing.js,
  // `localeDetection: false` since MEH-1045) — not whether to re-quarantine.
  //
  // The OTHER half of MEH-817 — bare `next/link` hrefs dropping /en — is a
  // different, deterministic defect (63 importers on 04/09) and is not what
  // this test covers.
  test("flips he → en and back, preserving the path", async ({ page }, testInfo) => {
    // Static project-identity gate (the sanctioned form — testing.md). On
    // desktop a signed-out visitor's switch is the footer link (MEH-4315);
    // the mobile pill test above owns <768px.
    test.skip(testInfo.project.name !== "desktop", "the desktop footer switch; the mobile pill test covers <768px");

    await page.goto("/");
    await page.waitForLoadState("domcontentloaded");

    const toggle = page.locator(`${TOGGLE}:visible`).first();
    await expect(toggle).toBeVisible({ timeout: 15_000 });
    await expect(toggle).toHaveAttribute("data-current-locale", "he");

    // MEH-3392: both lines above are already true in the server HTML, before
    // React hydrates, so a click there lands on a button with no handler and
    // nothing navigates (22 s fail, 3 s pass on retry, run 44228348599; the
    // cause is a hypothesis). Wait until React owns the visible toggle: a
    // `__reactProps$` key with an onClick (`_settled-field.ts`, MEH-2323,
    // reads the sibling `__reactFiber$` key), with an explicit bound.
    await waitForToggleHydrated(page);

    // HE → EN: `as-needed` prefix adds the /en segment.
    await toggle.click();
    await page.waitForURL(/\/en(\/|$|\?)/, { timeout: 20_000 });
    const enToggle = page.locator(`${TOGGLE}:visible`).first();
    await expect(enToggle).toHaveAttribute("data-current-locale", "en");

    // EN → HE: the /en prefix is dropped (default locale). The wait returns at
    // once when the /en toggle is already React-owned (a client navigation),
    // and covers the case where /en arrived as a full load with its own gap.
    await waitForToggleHydrated(page);
    await enToggle.click();
    await page.waitForURL((url) => !/\/en(\/|$)/.test(url.pathname), { timeout: 20_000 });
    await expect(page.locator(`${TOGGLE}:visible`).first()).toHaveAttribute(
      "data-current-locale",
      "he",
    );
  });
});
