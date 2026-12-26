/**
 * Module:   88-focus-not-covered
 * Purpose:  Walking back up a page with Shift+Tab, the focused control is never
 *           hidden behind the sticky header (WCAG 2.4.7 and 2.4.11, MEH-4467).
 * Why here: The browser scrolls a focused element only up to the edge of the
 *           window and does not know a header is painted over that edge. axe
 *           reads a page at rest and cannot see it; only pressing the keys can.
 * Does NOT: check that a focus ring is drawn, or the order of the controls.
 * History:  MEH-4467 (creation).
 */
import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";

const PRESSES = 40;
const ROUTES = ["/", "/producers", "/about", "/terms", "/recommend"];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
});

for (const route of ROUTES) {
  test(`${route}: Shift+Tab never lands under the header`, async ({ page }) => {
    await page.goto(route);
    const last = page.getByRole("contentinfo").getByRole("link").filter({ visible: true }).last();
    await hydrated(last, "last footer link");
    await last.focus();
    const stops: ({ name: string; hidden: boolean } | null)[] = [];
    for (let i = 0; i < PRESSES; i += 1) {
      await page.keyboard.press("Shift+Tab");
      stops.push(await page.evaluate(async () => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const pinned = (el: Element | null) => {
          for (let node = el; node; node = node.parentElement) {
            if (/fixed|sticky/.test(getComputedStyle(node).position)) return true;
          }
          return false;
        };
        const el = document.activeElement;
        // The header's own controls are not under anything.
        if (!el || el === document.body || pinned(el)) return null;
        const box = el.getBoundingClientRect();
        const over = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        const name = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40);
        const hidden = box.top < 0 || (!!over && !el.contains(over) && !over.contains(el) && pinned(over));
        return { name: `${name} (y ${Math.round(box.top)})`, hidden };
      }));
    }
    const inPage = stops.filter((stop) => stop !== null);
    const covered = inPage.filter((stop) => stop.hidden).map((stop) => stop.name);
    // Without this a walk that never left the header would pass.
    expect(inPage.length, "controls visited in the page").toBeGreaterThan(10);
    expect(covered, "focused controls hidden behind a sticky bar").toEqual([]);
  });
}

// A form that moves to its first empty field does it with focus(), not a key.
// Safari scrolls a text field by its text cursor and ignores the margin.
test("/recommend: sending with no business name shows that field", async ({ page }) => {
  await page.goto("/recommend");
  const send = page.getByTestId("recommend-form").locator('button[type="submit"]');
  await hydrated(send, "send button");
  await send.click();
  const name = page.locator("#recommend-name");
  await expect(name).toBeFocused();
  await expect.poll(() => name.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + 2));
  }), { message: "the top of the field is not under the header" }).toBe(true);
});

// The other side of the same margin: a bar that is stuck to the top is already
// in view, so focusing a link in it must not scroll the page behind it.
for (const route of ["/", "/producers", "/about"]) {
  test(`${route}: focusing a link in a sticky bar does not move the page`, async ({ page }) => {
    await page.goto(route);
    await hydrated(page.getByRole("contentinfo").getByRole("link").filter({ visible: true }).last(), "last footer link");
    const moved = await page.evaluate(async () => {
      const settle = () => new Promise((done) => setTimeout(done, 150));
      const down = async () => { window.scrollTo({ top: 900, behavior: "instant" }); await settle(); };
      await down();
      const stuck = Array.from(document.querySelectorAll<HTMLElement>("a[href],button,input")).filter((el) => {
        const box = el.getBoundingClientRect();
        if (!box.width || box.top < 0 || box.bottom > 200 || box.left < 0 || box.right > window.innerWidth) return false;
        for (let node: Element | null = el; node; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (style.position === "sticky" && style.bottom === "auto") return true;
        }
        return false;
      });
      const jumps: string[] = [];
      for (const el of stuck) {
        await down();
        const before = window.scrollY;
        el.focus();
        await settle();
        if (Math.abs(window.scrollY - before) > 2) jumps.push(`${(el.getAttribute("aria-label") || el.textContent || "").trim()} ${before} -> ${window.scrollY}`);
        el.blur();
      }
      return { count: stuck.length, jumps };
    });
    expect(moved.count, "links in a sticky bar").toBeGreaterThan(0);
    expect(moved.jumps).toEqual([]);
  });
}
