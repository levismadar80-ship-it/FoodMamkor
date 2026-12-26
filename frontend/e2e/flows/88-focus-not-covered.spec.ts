/**
 * Module:   88-focus-not-covered
 * Purpose:  Walking back up a page with Shift+Tab, the focused control is never
 *           hidden behind the sticky header (WCAG 2.4.7 and 2.4.11, MEH-4467).
 * Why here: The browser scrolls a focused element only up to the edge of the
 *           window and does not know a header is painted over that edge. axe
 *           reads a page at rest and cannot see it; only pressing the keys can.
 *           Also: a link to a place on a page (`#faq`) lands below the header.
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

// The same edge for a link to a place on the page: the browser puts the target
// at the top of the window, under the header, unless the target keeps room.
// The questions on /about and the list on the home page had none.
for (const route of ["/", "/about", "/help", "/terms"]) {
  test(`${route}: every place a link can point to lands below the header`, async ({ page }) => {
    await page.goto(route);
    await hydrated(page.getByRole("contentinfo").getByRole("link").filter({ visible: true }).last(), "last footer link");
    const found = await page.evaluate(async () => {
      const pinnedOver = (target: Element, over: Element | null) => {
        for (let node = over; node; node = node.parentElement) {
          if (/fixed|sticky/.test(getComputedStyle(node).position)) return !node.contains(target);
        }
        return false;
      };
      const targets = Array.from(document.querySelectorAll("main :is(section, article, details, div, form, h1, h2, h3)[id]"))
        // An empty element is a mount point (home's filter panel, inside the sticky
        // search bar on a desktop), not a place a link leads to.
        .filter((el) => el.getBoundingClientRect().height > 0 && !el.closest("[role=dialog], .leaflet-container"));
      const under: string[] = [];
      for (const el of targets) {
        el.scrollIntoView({ block: "start", behavior: "instant" });
        await new Promise((done) => requestAnimationFrame(done));
        const box = el.getBoundingClientRect();
        const over = document.elementFromPoint(box.left + box.width / 2, Math.max(1, box.top + 2));
        if (box.top < 0 || pinnedOver(el, over)) under.push(`${el.id} (y ${Math.round(box.top)})`);
      }
      return { count: targets.length, under };
    });
    expect(found.count, "places with an id").toBeGreaterThan(0);
    expect(found.under, "places that land under a sticky bar").toEqual([]);
  });
}
