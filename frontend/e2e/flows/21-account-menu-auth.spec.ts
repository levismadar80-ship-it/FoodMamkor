import { test, expect } from "./_cloudinary-stub";
import path from "node:path";
import { notProvisioned } from "./_every-page";

/**
 * MEH-1241 proof-of-value — the QA that was blocked on MEH-1226 + MEH-1228.
 * Drives the authenticated producer + consumer sessions provisioned by
 * e2e/global-setup.ts (test.use({ storageState })) to verify the shipped
 * account-menu behavior against a real logged-in user:
 *   - producer desktop UserMenu: order (dashboard → profile → settings),
 *     profile → the PUBLIC /producer/[id] (a UUID, not /producer/undefined),
 *     settings → plain /settings.
 *   - consumer desktop UserMenu: favorites, settings, language (MEH-4315),
 *     logout; no profile row.
 *   - producer mobile AccountSheet (375px): first row = dashboard → /producer/dashboard.
 *
 * Runs wherever global-setup logs the demo roles in, localhost included. Until
 * 29/12/2026 it skipped on localhost, which is every E2E job's address, so it
 * never ran.
 *
 * Selectors intentionally assert the Hebrew menu copy (account.menu.*) because
 * MEH-1226/1228 are about that exact copy + href contract, not a data-testid.
 */
const AUTH_DIR = path.join(__dirname, "..", ".auth");
const producerAuth = path.join(AUTH_DIR, "producer.json");
const consumerAuth = path.join(AUTH_DIR, "consumer.json");

/** Skips only where global-setup had no password to log this role in with. */
const noLogin = { producer: notProvisioned("producer"), consumer: notProvisioned("consumer") };

// The visible account trigger — Header UserMenu on desktop (hidden md:block),
// BottomNav account tab on mobile (md:hidden). Both are named
// "תפריט של {name}"; the role engine sees only the one shown at this viewport.
const accountTrigger = "role=button[name=/^תפריט של /]";

/**
 * MEH-4503: the whole panel is on the screen. toBeVisible() passes for a panel
 * that hangs past the left edge, which is how the menu shipped cut off at 1280
 * (its box started at x = -186).
 */
/**
 * The «ההזמנות שלי» row shows only for someone with an order (MEH-3698,
 * `GET /users/me/orders/any`). Other specs place orders for the shared demo
 * accounts on staging, so whether the row is there changed from run to run
 * and moved every row under it (1 of 5 runs, 15/12: «ההזמנות שלי» where
 * «הגדרות» was expected). That row is not what these tests check, so its gate
 * read is answered «none» (a stub of an incidental read, e2e/CLAUDE.md).
 */
async function withoutOrdersRow(page: import("@playwright/test").Page) {
  await page.route("**/api/users/me/orders/any", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ any: false }) }),
  );
}

async function expectPanelOnScreen(page: import("@playwright/test").Page) {
  const box = await page.getByTestId("user-menu-panel").boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect(box, "the account menu panel has a box").not.toBeNull();
  expect(box!.x, "panel starts on the screen").toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, "panel ends on the screen").toBeLessThanOrEqual(width);
}

test.describe("producer account menu — desktop (MEH-1226)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- no password for this role on this run (a fork)
  test.skip(noLogin.producer !== null, noLogin.producer ?? "");
  test.use({ storageState: producerAuth, viewport: { width: 1280, height: 900 } });

  test("dashboard leads; profile → public /producer/[id]; settings → /settings", async ({ page }, testInfo) => {
    // Header UserMenu is the desktop trigger (hidden md:block). Run once, on the
    // desktop project — the mobile project would force 1280px onto Pixel 5, a
    // semantically-misplaced duplicate (mirrors specs 19/20).
    test.skip(testInfo.project.name !== "desktop", "desktop UserMenu — desktop-project-only");
    await withoutOrdersRow(page);
    await page.goto("/");
    await page.locator(accountTrigger).click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await expectPanelOnScreen(page);

    // MEH-1310: favorites row now sits between profile and settings for every
    // logged-in role → producer order is dashboard → profile → מועדפים → הגדרות.
    const items = menu.getByRole("menuitem");
    await expect(items.nth(0)).toHaveText(/^מעבר לניהול העסק/); // the count of waiting orders may follow
    await expect(items.nth(1)).toHaveText("צפייה בחנות שלכם");
    await expect(items.nth(2)).toHaveText("מועדפים");
    await expect(items.nth(3)).toHaveText("הגדרות");

    await expect(menu.getByRole("menuitem", { name: "מעבר לניהול העסק" })).toHaveAttribute(
      "href",
      "/producer/dashboard",
    );
    // Public business page — a real producer UUID, never /producer/undefined.
    await expect(menu.getByRole("menuitem", { name: "צפייה בחנות שלכם" })).toHaveAttribute(
      "href",
      /^\/producer\/[0-9a-f-]{36}$/,
    );
    // MEH-1310: favorites links to /favorites (shared with the mobile AccountSheet).
    await expect(menu.getByRole("menuitem", { name: "מועדפים" })).toHaveAttribute(
      "href",
      "/favorites",
    );
    await expect(menu.getByRole("menuitem", { name: "הגדרות" })).toHaveAttribute(
      "href",
      "/settings",
    );
  });
});

test.describe("consumer account menu — desktop (MEH-1226)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- no password for this role on this run (a fork)
  test.skip(noLogin.consumer !== null, noLogin.consumer ?? "");
  test.use({ storageState: consumerAuth, viewport: { width: 1280, height: 900 } });

  test("favorites → settings → logout; no profile / dashboard row", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "desktop UserMenu — desktop-project-only");
    await withoutOrdersRow(page);
    await page.goto("/");
    await page.locator(accountTrigger).click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await expectPanelOnScreen(page);

    await expect(menu.getByText("צפייה בחנות שלכם")).toHaveCount(0);
    await expect(menu.getByText("ניהול העסק")).toHaveCount(0);
    // MEH-1310: consumers now have a favorites row → /favorites (was orphaned
    // on desktop pre-1310; the mobile AccountSheet always had it).
    await expect(menu.getByRole("menuitem", { name: "מועדפים" })).toHaveAttribute(
      "href",
      "/favorites",
    );
    await expect(menu.getByRole("menuitem", { name: "הגדרות" })).toHaveAttribute(
      "href",
      "/settings",
    );
    // Order: favorites sits above settings.
    const items = menu.getByRole("menuitem");
    await expect(items.nth(0)).toHaveText("מועדפים");
    await expect(items.nth(1)).toHaveText("הגדרות");
    // Exactly four menuitems: favorites (link) + settings (link) + the language
    // row (MEH-4315, moved from the pill) + logout (button).
    await expect(menu.getByRole("menuitem")).toHaveCount(4);
  });
});

test.describe("producer AccountSheet — mobile 375px (MEH-1228)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- no password for this role on this run (a fork)
  test.skip(noLogin.producer !== null, noLogin.producer ?? "");
  test.use({ storageState: producerAuth, viewport: { width: 375, height: 812 } });

  test("first sheet row = מעבר לניהול העסק → /producer/dashboard", async ({ page }, testInfo) => {
    // AccountSheet's trigger is the BottomNav account tab (md:hidden). Run once,
    // on the mobile project (Pixel 5) — the desktop project would force 375px
    // onto a non-touch Desktop Chrome, a semantically-misplaced duplicate.
    test.skip(testInfo.project.name !== "mobile", "mobile AccountSheet — mobile-project-only");
    await page.goto("/");
    await page.locator(accountTrigger).click();
    // Scope by aria-label: CookieBanner is ALSO role="dialog" (aria-label
    // "הסכמה לעוגיות", z-[1100]) so a bare getByRole("dialog") is strict-mode
    // ambiguous. The AccountSheet is aria-label "חשבון" (nav.account).
    const sheet = page.getByRole("dialog", { name: "חשבון" });
    await expect(sheet).toBeVisible();

    await expect(sheet.getByRole("link", { name: "מעבר לניהול העסק" })).toHaveAttribute(
      "href",
      "/producer/dashboard",
    );
    // First row of the sheet (above favorites).
    // The count of waiting orders follows the words: other specs order from this demo owner.
    await expect(sheet.getByRole("link").first()).toHaveText(/^מעבר לניהול העסק/);
    // MEH-1310 regression guard: the mobile sheet's favorites row is UNTOUCHED
    // by the desktop-only Header change — it must still link /favorites.
    await expect(sheet.getByRole("link", { name: "מועדפים" })).toHaveAttribute(
      "href",
      "/favorites",
    );
  });
});
