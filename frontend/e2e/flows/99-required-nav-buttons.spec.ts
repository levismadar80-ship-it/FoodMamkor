import type { Locator, Page } from "@playwright/test";
import { NAV_ITEMS, REQUIRED_NAV } from "../../lib/nav-registry";
import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";

/**
 * Sapir 31/12/2026: «גלו» and «מפה» had left the desktop header and nobody
 * noticed. Every button in REQUIRED_NAV (lib/nav-registry.js) must be seen,
 * not covered, and lead to the right place, on a phone, a tablet and a
 * computer, before and after scrolling, signed in or not.
 *
 * The list is read from the code, so a button added to it is checked here with
 * no edit (a link needs nothing; a control that is not a link needs a row in
 * CONTROLS, and the test fails until it has one). NavCrossShellGuard.test.jsx
 * holds the same list without a browser, where covered or off-screen can't be seen.
 */
const WIDTHS = [390, 768, 1024, 1440] as const;
const SEARCH = ["home-search-entry", "home-search-entry-desktop", "header-search-mobile", "header-search"];

const CONTROLS: Record<string, { find: (page: Page) => Locator; opens: (page: Page) => Promise<void> }> = {
  search: {
    find: (page) => page.locator(SEARCH.map((id) => `[data-testid="${id}"]`).join(", ")),
    opens: async (page) => { await expect(page.getByTestId("header-search-sheet")).toBeVisible(); },
  },
  account: {
    find: (page) => page.locator('[data-testid="header-login-link"], header button[aria-haspopup="menu"], [data-testid="bottom-nav"] button[aria-haspopup="dialog"]'),
    opens: async (page) => {
      await expect(async () => {
        const open = await page.locator('[aria-haspopup][aria-expanded="true"]').count();
        expect(open > 0 || new URL(page.url()).pathname === "/login", "the account menu opened, or the sign-in page").toBe(true);
      }).toPass({ timeout: 15_000 });
    },
  },
};

function button(page: Page, id: string) {
  const item = NAV_ITEMS.find((i) => i.id === id) as { href?: string } | undefined;
  const control = CONTROLS[id];
  expect(control || item?.href, `«${id}» is no link: say in CONTROLS how it is found`).toBeTruthy();
  const href = item?.href;
  return {
    // The logo also leads home; it is not the «גלו» button.
    at: (control ? control.find(page) : page.locator(`header nav a[href="${href}"]:not(:has([data-testid^="header-logo-"])), [data-testid="bottom-nav"] a[href="${href}"]`)).filter({ visible: true }),
    opens: control ? () => control.opens(page) : () => expect(page).toHaveURL((url) => url.pathname === href),
  };
}

/** On the screen, and a press in its middle reaches it and nothing over it. */
async function pressable(target: Locator) {
  return target.first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
    const hit = document.elementFromPoint(x, y);
    return x > 0 && x < innerWidth && y > 0 && y < innerHeight && !!hit && (el.contains(hit) || hit.contains(el));
  }).catch(() => false);
}

async function signIn(page: Page) {
  await page.addInitScript(() => localStorage.setItem("token", "required-nav-test"));
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { id: "00000000-0000-4000-8000-0000000000aa", email: "reader@example.com", name: "רותי כהן", role: "user", email_verified: true } }));
  await page.route("**/api/users/me/**", (route) => route.fulfill({ json: route.request().url().endsWith("/any") ? { any: false } : [] }));
}

test.describe("the buttons every visitor has", () => {
  test.beforeEach(async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- it sets its own widths, so one project is enough
    test.skip(!!info.project.use.isMobile, "sets its own widths; the desktop project runs it");
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  });

  for (const width of WIDTHS) {
    for (const signedIn of [false, true]) {
      test(`@${width}, signed ${signedIn ? "in" : "out"}: seen and clear, before and after scrolling`, async ({ page }) => {
        // eslint-disable-next-line playwright/no-conditional-in-test -- `signedIn` is this test's parameter, not page state
        if (signedIn) await signIn(page);
        await page.setViewportSize({ width, height: 844 });
        for (const route of ["/", "/producers"]) {
          await page.goto(route);
          await hydrated(button(page, "search").at.first(), "the search");
          for (const y of [0, 150, 1200]) {
            await page.evaluate((top) => scrollTo({ top, behavior: "instant" }), y);
            await expect.poll(async () => {
              const missing: string[] = [];
              for (const id of REQUIRED_NAV) {
                const { at } = button(page, id);
                if (!(await at.count()) || !(await pressable(at))) missing.push(id);
              }
              return missing;
            }, { message: `${route} @${width}, scrolled ${y}: buttons that are missing or covered` }).toEqual([]);
          }
        }
      });
    }

    test(`@${width}: each leads where it says`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height: 844 });
      for (const id of REQUIRED_NAV) {
        await page.goto("/producers");
        const { at, opens } = button(page, id);
        await hydrated(at.first(), id);
        await at.first().click();
        await opens();
      }
    });
  }
});
