import type { Locator, Page } from "@playwright/test";
import { NAV_ITEMS, REQUIRED_NAV } from "../../lib/nav-registry";
import en from "../../messages/en.json";
import he from "../../messages/he.json";
import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";
import { scaleText } from "./_text-scale";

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

function button(page: Page, id: string, locale = "") {
  const item = NAV_ITEMS.find((i) => i.id === id) as { href?: string } | undefined;
  const control = CONTROLS[id];
  expect(control || item?.href, `«${id}» is no link: say in CONTROLS how it is found`).toBeTruthy();
  const href = locale + (item?.href ?? "");
  return {
    // The logo also leads home; it is not the «גלו» button.
    at: (control ? control.find(page) : page.locator(`header nav a[href="${href}"]:not(:has([data-testid^="header-logo-"])), [data-testid="bottom-nav"] a[href="${href}"]`)).filter({ visible: true }),
    opens: control ? () => control.opens(page) : () => expect(page).toHaveURL((url) => url.pathname === href),
  };
}

const ASSISTANT = new RegExp(`^(${he.chat.launcher_word}|${en.chat.launcher_word})$`);

/** On the screen, and a press in its middle reaches it and nothing over it. */
async function pressable(target: Locator) {
  if (!(await target.count())) return false;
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

  // 02/01/2027: the search box lay over the end of «הזדמנויות» and «מפה», and the
  // check below was green, because it asks about the middle of each button only.
  // The supply answer is the server's, so «הזדמנויות» is measured where it joined.
  for (const width of [768, 1024, 1279, 1280, 1440]) {
    test(`@${width}: the page links end before the search starts, in both languages`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      for (const route of ["/", "/producers", "/map", "/en", "/en/producers"]) {
        await page.goto(route);
        const row = page.getByTestId("header-page-links");
        await expect(row).toBeVisible();
        // On home the search docks into the bar on scroll.
        await page.evaluate(() => scrollTo({ top: 900, behavior: "instant" }));
        await expect.poll(() => row.evaluate((el, ids) => {
          const boxes = [...document.querySelectorAll(ids.map((id) => `[data-testid="${id}"]`).join(", "))]
            .filter((search) => search.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
            .map((search) => (search.closest("[data-mobile-discovery-cluster]") ?? search).getBoundingClientRect())
            .filter((box) => box.width > 0 && box.top < 73);
          const links = [...el.querySelectorAll("a")].map((link) => link.getBoundingClientRect()).filter((box) => box.width > 0);
          const covered = links.some((link) => boxes.some((box) => link.left < box.right && box.left < link.right));
          return { searches: boxes.length, links: links.length > 1, covered };
        }, SEARCH), { message: `${route} @${width}: the search box over the page links` }).toEqual({ searches: 1, links: true, covered: false });
      }
    });
  }

  for (const width of WIDTHS) {
    for (const signedIn of [false, true]) {
      test(`@${width}, signed ${signedIn ? "in" : "out"}: seen and clear, before and after scrolling`, async ({ page }) => {
        // eslint-disable-next-line playwright/no-conditional-in-test -- `signedIn` is this test's parameter, not page state
        if (signedIn) await signIn(page);
        await page.setViewportSize({ width, height: 844 });
        for (const route of ["/", "/producers"]) {
          await page.goto(route);
          await hydrated(button(page, "search").at.first(), "the search");
          for (const y of [0, 150, 1200, 1e6]) {
            await page.evaluate((top) => scrollTo({ top, behavior: "instant" }), y);
            await expect.poll(async () => {
              const missing: string[] = [];
              for (const id of REQUIRED_NAV) {
                const { at } = button(page, id);
                if (!(await at.count()) || !(await pressable(at))) missing.push(id);
              }
              // And once (Sapir 31/12 on a phone, 02/01 on a computer: «מפה» was
              // there twice). By its word, so a copy with another address counts too.
              for (const word of [he.nav.discover, he.nav.map]) {
                const links = await page.locator("a:not(footer a)").filter({ hasText: new RegExp(`^\\s*${word}\\s*$`) }).all();
                const seen = await Promise.all(links.map((link) => pressable(link)));
                if (seen.filter(Boolean).length > 1) missing.push(`${word} twice`);
              }
              if (!(await pressable(page.getByRole("button", { name: ASSISTANT }).filter({ visible: true })))) missing.push("assistant");
              return missing;
            }, { message: `${route} @${width}, scrolled ${y}: buttons that are missing or covered` }).toEqual([]);
          }
        }
      });
    }

    test(`@${width}: nothing covers the open account menu on the home page`, async ({ page }) => {
      await signIn(page);
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/");
      const account = CONTROLS.account.find(page).filter({ visible: true }).first();
      await hydrated(account, "the account button");
      await account.click();
      const panel = page.locator('[data-testid="user-menu-panel"], [role="dialog"]').filter({ visible: true }).first();
      await expect(panel).toBeVisible();
      // The whole panel, not the middle of each row: the search covered only a strip of it.
      await expect.poll(() => panel.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const covered = new Set<string>();
        for (let x = r.left + 16; x < r.right - 16; x += 16)
          for (let y = r.top + 16; y < Math.min(r.bottom, innerHeight) - 16; y += 8) {
            const hit = document.elementFromPoint(x, y);
            if (hit && !el.contains(hit)) covered.add(hit.closest("[data-testid]")?.getAttribute("data-testid") ?? hit.tagName);
          }
        return [...covered];
      }), { message: `@${width}: what covers the open account menu` }).toEqual([]);
    });

    test(`@${width}: each leads where it says`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height: 844 });
      for (const id of REQUIRED_NAV) {
        await page.goto("/producers");
        const { at, opens } = button(page, id);
        await hydrated(at.first(), id);
        await expect(at.first(), `«${id}»`).toBeVisible();
        await at.first().click();
        await opens();
      }
    });
  }
});

test.describe("the same buttons in the other states", () => {
  // The text grows on a loaded page, so the page moves by design (as in spec 94).
  test.use({ loadGuard: "errors" });

  test.beforeEach(async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- it sets its own widths, so one project is enough
    test.skip(!!info.project.use.isMobile, "sets its own widths; the desktop project runs it");
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  });

  for (const width of WIDTHS) {
    // The states a picture of the usual page never shows (31/12: «Sign in» broke
    // into two lines in English on a tablet, and nobody had looked there).
    for (const [state, locale] of [["English", "/en"], ["dark", ""], ["text at 200%", ""]] as const) {
      test(`@${width}, ${state}: the buttons fit on one line and nothing covers them`, async ({ page }) => {
        // eslint-disable-next-line playwright/no-conditional-in-test -- `state` is this test's parameter, not page state
        if (state === "dark") await page.addInitScript(() => localStorage.setItem("theme", "dark"));
        await page.setViewportSize({ width, height: 844 });
        await page.goto(locale || "/");
        // eslint-disable-next-line playwright/no-conditional-in-test -- as above
        if (state === "text at 200%") await page.addStyleTag({ content: "html{font-size:200%!important}" });
        await hydrated(button(page, "search").at.first(), "the search");
        const header = page.locator("header a, header button").filter({ visible: true });
        const assistant = page.getByRole("button", { name: ASSISTANT }).filter({ visible: true });
        await expect.poll(async () => {
          const wrong: string[] = [];
          for (const id of ["search", "cart", "account"]) if (!(await pressable(button(page, id, locale).at))) wrong.push(id);
          if (!(await pressable(assistant))) wrong.push("assistant");
          for (const el of await header.all()) {
            const lines = await el.evaluate((node) => {
              const range = document.createRange();
              range.selectNodeContents(node);
              const tops = [...range.getClientRects()].filter((r) => r.width > 1).map((r) => r.top);
              return node.textContent?.trim() && node.childElementCount === 0 ? new Set(tops.map(Math.round)).size : 1;
            }).catch(() => 1);
            if (lines > 1) wrong.push(`two lines: ${await el.textContent()}`);
          }
          return wrong;
        }, { message: `@${width}, ${state}` }).toEqual([]);
      });
    }
  }
});
