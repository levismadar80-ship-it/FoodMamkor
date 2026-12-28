import { expect, test, type Page } from "@playwright/test";
import { BUSINESSES, NOW } from "./card-pairs";

/**
 * MEH-4467 (Sapir 28/12): the business card in every pair of its options, on a
 * phone, a tablet and a computer. No pictures to compare: it measures that no
 * words lie on other words, nothing leaves the card, no fact is cut
 * and no «·» is left at the end of a line.
 *
 * Mocks: allowed under e2e/visual/** (e2e/CLAUDE.md), the subject is layout.
 */

const PIXEL =
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#9a7b4f"/></svg>';
// These may end in «…»: the business page shows them whole.
const MAY_BE_CUT = ["card-identity", "card-description", "card-title"];
// The list card is one size (Sapir 28/12), so there each of these is one line.
const ONE_LINE = ["card-place", "location-line", "card-category-short", "card-fulfillment", "offer-chip"]
  .map((id) => `[data-testid=producer-card] [data-testid=${id}]`)
  .join(",");

async function mockBusinesses(page: Page) {
  // Last registered wins, so the catch-all goes first.
  await page.route("**/api/**", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/search*", (route) => route.fulfill({ json: { products: [] } }));
  await page.route("**/api/producers*", (route) =>
    route.fulfill({ json: BUSINESSES, headers: { "x-total-count": String(BUSINESSES.length) } }),
  );
  await page.route(/res\.cloudinary\.com/, (route) => route.fulfill({ contentType: "image/svg+xml", body: PIXEL }));
}

/** Runs in the page. One line per fault, with the options of that card. */
function faults({ selector, mayBeCut, oneLine }: { selector: string; mayBeCut: string[]; oneLine: string }) {
  type Piece = { box: DOMRect; el: Element; text: string };
  const found: string[] = [];
  const shown = (el: Element) => {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return box.width > 1 && box.height > 1 && style.visibility !== "hidden" && style.opacity !== "0";
  };
  const meet = (a: DOMRect, b: DOMRect, x: number, y: number) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > x && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > y;

  // A distance with no room beside the town is left out whole, under its line.
  const leftOut = (el: Element) => {
    const distance = el.closest("[data-card-distance]");
    return Boolean(distance && distance.getBoundingClientRect().top >= distance.parentElement!.getBoundingClientRect().bottom - 1);
  };

  for (const card of document.querySelectorAll(selector)) {
    if (!shown(card)) continue;
    const name = card.querySelector("a[href]")?.getAttribute("href")?.split("?")[0] ?? "?";
    const edge = card.getBoundingClientRect();
    const pieces: Piece[] = [];
    let lastDot: DOMRect | null = null;
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const el = node.parentElement as Element;
      const text = node.data.trim();
      if (!text || !shown(el) || el.closest(".sr-only,[hidden]") || leftOut(el)) continue;
      let cut = false;
      for (let up: Element | null = el; up && up !== card; up = up.parentElement) {
        const clips = /hidden|clip/.test(getComputedStyle(up).overflow);
        if (clips && (up.scrollWidth > up.clientWidth + 1 || up.scrollHeight > up.clientHeight + 4)) cut = true;
      }
      if (el.closest("[data-testid=offer-chip]")) {
        const tall = el.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(el).lineHeight);
        if (tall > 2.5) found.push(`${name}: offer takes more than two lines: ${text}`);
      }
      if (cut) {
        const part = el.closest("[data-testid]")?.getAttribute("data-testid") ?? "";
        // An offer gets two lines before its «…»; one cut line hid what you get.
        const lines = el.clientHeight / Number.parseFloat(getComputedStyle(el).lineHeight);
        const wholeEnough = (part === "offer-chip" && lines > 1.5) || Boolean(el.closest(oneLine));
        if (!wholeEnough && !mayBeCut.includes(part) && !el.closest("h3")) found.push(`${name}: cut in ${part}: ${text}`);
        continue;
      }
      const range = document.createRange();
      for (let i = 0; i < node.data.length; i++) {
        if (!node.data[i].trim()) continue;
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const box = range.getBoundingClientRect();
        if (lastDot && box.top > lastDot.bottom - 2) found.push(`${name}: «·» ends a line, before: ${text}`);
        lastDot = node.data[i] === "·" ? box : null;
      }
      range.selectNodeContents(node);
      for (const box of range.getClientRects()) {
        if (box.width < 2) continue;
        if (box.left < edge.left - 1 || box.right > edge.right + 1 || box.bottom > edge.bottom + 1)
          found.push(`${name}: outside the card: ${text}`);
        pieces.push({ box, el, text });
      }
    }
    pieces.forEach((a, i) => {
      for (const b of pieces.slice(i + 1)) {
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        if (meet(a.box, b.box, 3, 6)) found.push(`${name}: «${a.text}» on «${b.text}»`);
      }
    });
    const buttons = [...card.querySelectorAll("button")].filter(shown);
    buttons.forEach((a, i) => {
      for (const b of buttons.slice(i + 1))
        if (meet(a.getBoundingClientRect(), b.getBoundingClientRect(), 2, 2))
          found.push(`${name}: one button on another: ${a.ariaLabel ?? a.textContent}`);
    });
  }
  return [...new Set(found)];
}

const SCREENS = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];
const PLACES = [
  { name: "list", url: `/producers?q=${encodeURIComponent("לחם")}`, card: "[data-testid=producer-card]" },
  { name: "map", url: "/map", card: "[data-testid=map-card]" },
];

for (const viewport of SCREENS) {
  for (const place of PLACES) {
    test.describe(`${place.name} at ${viewport.width}px`, () => {
      test.use({ viewport });

      test("the card holds every pair of its options", async ({ page }) => {
        await page.clock.setFixedTime(NOW);
        // With a place, each card shows its distance beside the town.
        await page.addInitScript(() => {
          localStorage.setItem("cookieConsent", "essential");
          localStorage.setItem("user_location", JSON.stringify({ lat: 32.8, lng: 35 }));
        });
        await mockBusinesses(page);
        await page.goto(place.url);
        // The map renders its list twice (phone sheet, side column); one shows.
        const cards = page.locator(place.card).filter({ visible: true });
        await expect(cards).toHaveCount(BUSINESSES.length, { timeout: 15_000 });
        await page.evaluate(() => document.fonts.ready);
        expect(await page.evaluate(faults, { selector: place.card, mayBeCut: MAY_BE_CUT, oneLine: ONE_LINE })).toEqual([]);
      });
    });
  }
}
