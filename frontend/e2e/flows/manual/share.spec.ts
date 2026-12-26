import { test, expect, type Page } from "../_cloudinary-stub";
import { hydrated } from "../_hydrated";
import type { BrowserContext } from "@playwright/test";

/**
 * Spec:     manual/share
 * Purpose:  docs/MANUAL_TESTING.md § `MEH-1160 — דף /share "ספרו עלינו"`,
 *           converted under MEH-1249 stage 2 (chunk 1 — one page per PR).
 *           Every test carries `// MT:MEH-1160:<n>` — the matrix row it
 *           discharges (docs/qa/manual-testing-matrix.md, all six rows
 *           CONVERT-PW, destructive = no).
 * Touches:  a static SSG route only — no API writes, no auth. Clipboard
 *           permissions are granted where an item asserts what was copied;
 *           `navigator.share` is stubbed (addInitScript) in both directions
 *           for item 4, because the OS share sheet is device-only.
 * Locators: `getByTestId` only (docs/E2E-LOCATORS.md). Since MEH-2827 PR 5
 *           /share 308s to /recommend#share. Since MEH-4467 the section
 *           is ONE text link, `share-native` (ShareSiteActions layout="line"):
 *           the phone's own share sheet, or a copied link without one. The
 *           email action (row 5) is in vitest, ShareSiteActions.test.jsx.
 *           There is no WhatsApp-only action any more (Sapir 08/11).
 * Copy:     the site URL is not imported: NEXT_PUBLIC_SITE_URL is baked in at
 *           build time and differs per target, so it is READ OFF THE PAGE (its
 *           canonical link).
 * Does NOT: assert the h1 / intro / "no donation element" half of item 1 or
 *           the toast half of items 3-4 — neither the heading nor the toast
 *           message carries a testid, and this run adds none (MEH-1249
 *           ground rule: zero app edits). Recorded as residuals in
 *           docs/qa/conversion-progress.md, not silently dropped.
 *           Item 6 (footer link → /recommend#share) is not here: it is COVERED at
 *           component level by frontend/__tests__/FooterNavGroups.test.jsx:61
 *           (href list of the discover group includes "/recommend#share"), and the
 *           footer nav link carries no testid for a PW-level assertion.
 * Related:  frontend/e2e/flows/04-whatsapp-click.spec.ts (wa.me href
 *           pattern), frontend/__tests__/ShareClientEmailFallback.test.jsx
 *           (the silent-mailto fallback, vitest), docs/qa/conversion-page-map.md.
 * History:  MEH-1249 chunk 1 (creation, 04/09) · MEH-2827 PR 5 (/share →
 *           /recommend#share; one «שתפו» replaces WhatsApp + «עוד דרכים לשתף»).
 */

const FIRST_PAINT = { timeout: 15_000 };

// MEH-1792 (re-measured 2026-09-04 on this spec): during the app's page-transition
// window a second copy of the page tree exists briefly OUTSIDE `#main-content`,
// so a page-wide `getByTestId` can resolve to TWO elements and fail strict mode
// ("resolved to 2 elements … unexpected value hidden") — seen on the mobile
// project in both a red-control run and a green run. Scoping every locator to
// the `#main-content` landmark (layout.js) names the live tree only. Same fix
// as e2e/flows/27-delivery-day-discoverability.spec.ts:73.
const scope = (page: Page) => page.locator("#main-content");

/** The site URL the page itself advertises: its canonical link, without the path. */
async function advertisedSiteUrl(page: Page): Promise<string> {
  const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
  expect(canonical, "/recommend must carry a canonical link").toMatch(/\/recommend$/);
  return canonical!.replace(/\/recommend$/, "");
}

async function readClipboard(page: Page): Promise<string> {
  return page.evaluate(() => navigator.clipboard.readText().catch(() => "<clipboard read failed>"));
}

/**
 * MEH-3153: Chromium grants clipboard permissions; WebKit has no such
 * permission in Playwright (newPage/grantPermissions throw "Unknown
 * permission: clipboard-write"). There an in-memory clipboard stands in, so
 * the assertion still checks what the APP wrote, on the Safari engine too.
 */
async function enableClipboard(page: Page, context: BrowserContext, browserName: string): Promise<void> {
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    return;
  }
  await page.addInitScript(() => {
    let text = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (t: string) => { text = String(t); },
        readText: async () => text,
      },
    });
  });
}

test.describe("manual › /share → /recommend#share (MEH-1160 · MEH-2827)", () => {
  // MT:MEH-1160:1 — the old /share link still works and lands on the share section, one text link (Refs MEH-4467).
  test("/share redirects to /recommend#share with exactly one share action", async ({ page }) => {
    await page.goto("/share");
    await expect(page).toHaveURL(/\/recommend#share$/, FIRST_PAINT);
    await expect(scope(page).getByTestId("recommend-share")).toBeVisible(FIRST_PAINT);
    // toHaveCount(1) and not just visible: a duplicated action must fail here.
    await expect(scope(page).getByTestId("share-native")).toHaveCount(1);
    await expect(scope(page).getByTestId("share-native")).toBeVisible();
    await expect(scope(page).getByTestId("share-copy")).toHaveCount(0);
    await expect(scope(page).getByTestId("share-email")).toHaveCount(0);
    // Sapir 08/11: no WhatsApp-only share button anywhere.
    await expect(scope(page).getByTestId("share-whatsapp")).toHaveCount(0);
    await expect(scope(page).locator('[data-testid="recommend-share"] a[href*="wa.me"]')).toHaveCount(0);
  });

  // MT:MEH-1160:4 — «שתפו» with a native share sheet: the payload handed to navigator.share.
  test("«שתפו» hands title + url (no text) to navigator.share when it exists", async ({ page }) => {
    await page.addInitScript(() => {
      const calls: unknown[] = [];
      (window as unknown as { __shareCalls: unknown[] }).__shareCalls = calls;
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: (data: unknown) => {
          calls.push(data);
          return Promise.resolve();
        },
      });
    });
    await page.goto("/recommend#share");
    await expect(scope(page).getByTestId("share-native")).toBeVisible(FIRST_PAINT);
    const siteUrl = await advertisedSiteUrl(page);
    await hydrated(scope(page).getByTestId("share-native"), "the share-native button");
    await scope(page).getByTestId("share-native").click();
    const calls = () =>
      page.evaluate(() => (window as unknown as { __shareCalls: unknown[] }).__shareCalls);
    await expect.poll(async () => (await calls()).length).toBe(1);
    const [payload] = (await calls()) as Array<{ title?: string; text?: string; url?: string }>;
    expect(payload.url).toBe(siteUrl);
    // MEH-2827 PR 6: the URL travels only as `url` (iOS link card, not text).
    expect(payload.text).toBeUndefined();
    expect(typeof payload.title).toBe("string");
    expect(payload.title?.length ?? 0).toBeGreaterThan(0);
  });

  // MT:MEH-1160:3 · MT:MEH-1160:4 — «שתפו» without native share (desktop): falls back to copying the link.
  test("«שתפו» falls back to copying the site URL when navigator.share is absent", async ({
    page,
    context,
    browserName,
  }) => {
    await enableClipboard(page, context, browserName);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
    });
    await page.goto("/recommend#share");
    await expect(scope(page).getByTestId("share-native")).toBeVisible(FIRST_PAINT);
    const siteUrl = await advertisedSiteUrl(page);
    await hydrated(scope(page).getByTestId("share-native"), "the share-native button");
    await scope(page).getByTestId("share-native").click();
    await expect.poll(() => readClipboard(page)).toBe(siteUrl);
  });
});
