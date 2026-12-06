import { test, expect, type Page } from "./_cloudinary-stub";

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
