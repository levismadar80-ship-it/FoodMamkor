import { test, expect, type Page } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";

// MEH-4353 (replaces MEH-3927's light-only guard). Light is the default, even
// on a phone in dark mode, and the root keeps `only light` so Chrome's Auto
// Dark Theme does not invert the cream page. A visitor who chose dark, or
// automatic («system») on a dark device, gets the dark palette from the first
// frame: the choice is in localStorage, an inline <head> script copies it to
// <html data-theme> before paint, and the colours are CSS.

const LIGHT_BG = "rgb(245, 240, 232)"; // DESIGN.md colors.background
const DARK_BG = "rgb(26, 24, 21)"; // DESIGN.md colorsDark.background

async function readRoot(page: Page) {
  return page.evaluate(() => ({
    scheme: getComputedStyle(document.documentElement).colorScheme,
    bg: getComputedStyle(document.body).backgroundColor,
  }));
}

async function chooseTheme(page: Page, choice: string) {
  await page.addInitScript((c) => {
    try {
      window.localStorage.setItem("theme", c);
    } catch {}
  }, choice);
}

// Read right after DOMContentLoaded. No React code sets the theme; the head
// script and the CSS alone must produce these values.
const open = (page: Page) => page.goto("/", { waitUntil: "domcontentloaded" });

test.describe("device in dark mode", () => {
  test.use({ colorScheme: "dark" });

  test("no choice: stays light and opts out of forced dark", async ({ page }) => {
    await open(page);
    const root = await readRoot(page);
    // Chromium serialises it "light only", the spec's order is "only light".
    expect(root.scheme.split(/\s+/).sort()).toEqual(["light", "only"]);
    expect(root.bg).toBe(LIGHT_BG);
  });

  test("automatic: dark from the first frame", async ({ page }) => {
    await chooseTheme(page, "system");
    await open(page);
    const root = await readRoot(page);
    expect(root.scheme.split(/\s+/).sort()).toEqual(["dark", "light"]);
    expect(root.bg).toBe(DARK_BG);
  });
});

test.describe("device in light mode", () => {
  test.use({ colorScheme: "light" });

  test("automatic: light while the device is light", async ({ page }) => {
    await chooseTheme(page, "system");
    await open(page);
    const root = await readRoot(page);
    // The choice landed (the scheme says both), and the device keeps it light.
    expect(root.scheme.split(/\s+/).sort()).toEqual(["dark", "light"]);
    expect(root.bg).toBe(LIGHT_BG);
  });

  test("dark: dark from the first frame on a light device", async ({ page }) => {
    await chooseTheme(page, "dark");
    await open(page);
    const root = await readRoot(page);
    expect(root.scheme).toBe("dark");
    expect(root.bg).toBe(DARK_BG);
  });
});

// MEH-4358: the appearance picker lives in the account menus only (Sapir
// 06/12). On a phone it is the account sheet: one closed line «מראה: בהיר»
// that opens three cards. A pick repaints at once and survives a reload. The
// «closed» check reads the rendered box, because a display class on the cards
// can override their `hidden` attribute, which jsdom cannot see.
test.describe("account sheet appearance picker", () => {
  test.use({ colorScheme: "light", viewport: { width: 390, height: 844 } });

  test("closed is one line; a pick repaints and is kept on reload", async ({ page }) => {
    // The cookie banner sits over the bottom of the sheet (as in 44-text-scale).
    await page.addInitScript(() => window.localStorage.setItem("cookieConsent", "essential"));
    await page.goto("/about", { waitUntil: "domcontentloaded" });
    // A click on the server copy of the account button, before React owns it,
    // opens nothing (CI 06/12: no sheet for 20 s, the retry passed in 2.9 s).
    const account = page.getByRole("button", { name: /חשבון/ }).first();
    await hydrated(account, "account button");
    await account.click();
    const sheet = page.getByRole("dialog");
    const toggle = sheet.getByRole("button", { name: /מראה/ });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(sheet.getByRole("radiogroup")).toBeHidden();
    await toggle.click();
    await sheet.getByRole("radio", { name: "כהה" }).click();
    await expect.poll(() => readRoot(page).then((r) => r.bg)).toBe(DARK_BG);
    await page.reload({ waitUntil: "domcontentloaded" });
    expect((await readRoot(page)).bg).toBe(DARK_BG);
    // The closed row names the choice from the first frame (CSS on the
    // attribute): exactly one value shows, and it is «כהה».
    await hydrated(account, "account button after reload");
    await account.click();
    const values = page.getByRole("dialog").locator(".theme-current");
    await expect(values.filter({ visible: true })).toHaveText(["כהה"]);
    // The dark card's headline bar is drawn in the dark INK (cream), not the
    // dark fill of `text`, which would vanish on the dark page.
    const bar = page.locator('[data-theme-preview="dark"] .text-text').first();
    await expect.poll(() => bar.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(236, 230, 218)");
  });
});
