// @ts-check
/**
 * Module:   e2e/_window-place-check
 * Purpose:  Where things stand inside one open window: the X on the title's
 *           line, the title over the words it opens, a link under a full-width
 *           button in its middle. One list, WINDOW_PLACE_RULES; a check of
 *           another kind of thing in a window (a field, a text link) is one
 *           more entry in it, with a faulty page in 103-every-window.spec.ts.
 * Does NOT: open the window (_window-check.ts does) or measure a page
 *           (_lone-button-check.mjs, _page-looks.ts).
 * Related:  components/ui/WindowHead.jsx (draws the top this way) ·
 *           flows/_window-check.ts (runs it on every window, at night) ·
 *           flows/103-every-window.spec.ts (one faulty page for each rule).
 * History:  MEH-4821 (Sapir 1/1/2027: «is there a check of where things stand»).
 */

/**
 * Each `find` runs in the page with the window's element and returns one line for each fault.
 * It must stand alone: nothing of this file reaches the page.
 * @type {{ name: string, find: (box: HTMLElement) => string[] }[]}
 */
export const WINDOW_PLACE_RULES = [
  {
    name: "the X is not on the title's line",
    find: (box) => {
      const title = document.getElementById(box.getAttribute("aria-labelledby") ?? "") ?? box.querySelector("h1,h2,h3");
      const x = [...box.querySelectorAll("button")].find((b) => b.checkVisibility({ visibilityProperty: true }) && b.querySelector("svg") && !b.innerText.trim() && /^(סגירה|סגרו|סגירת|close)/i.test(b.ariaLabel ?? ""));
      if (!title || !x || !title.checkVisibility()) return [];
      const words = document.createRange();
      words.selectNodeContents(title);
      const line = [...words.getClientRects()].find((r) => r.width > 2);
      const drawn = x.querySelector("svg")?.getBoundingClientRect();
      if (!line || !drawn) return [];
      const off = Math.round(drawn.top + drawn.height / 2 - line.top - line.height / 2);
      return Math.abs(off) > 5 ? [`${Math.abs(off)}px ${off < 0 ? "above" : "below"} it`] : [];
    },
  },
  {
    name: "the title does not start where the words under it start",
    find: (box) => {
      const title = document.getElementById(box.getAttribute("aria-labelledby") ?? "") ?? box.querySelector("h1,h2,h3");
      const edges = (/** @type {Element} */ el) => {
        const words = document.createRange();
        words.selectNodeContents(el);
        const lines = [...words.getClientRects()].filter((r) => r.width > 2);
        if (!lines.length) return null;
        return { left: Math.min(...lines.map((r) => r.left)), right: Math.max(...lines.map((r) => r.right)), bottom: Math.max(...lines.map((r) => r.bottom)), top: Math.min(...lines.map((r) => r.top)) };
      };
      const head = title && edges(title);
      if (!title || !head) return [];
      const under = [...box.querySelectorAll("p")].find((p) => p.checkVisibility() && !p.closest(".sr-only") && (edges(p)?.top ?? 0) >= head.bottom - 2);
      const text = under && edges(under);
      // More than a few lines below, it is not the title's text any more.
      if (!under || !text || text.top - head.bottom > 32) return [];
      const middle = getComputedStyle(title).textAlign === "center";
      if (middle !== (getComputedStyle(under).textAlign === "center")) return [`one is in the middle and the other at the side`];
      const off = middle ? (head.left + head.right - text.left - text.right) / 2 : getComputedStyle(box).direction === "rtl" ? text.right - head.right : head.left - text.left;
      return Math.abs(off) > 3 ? [`${Math.round(Math.abs(off))}px apart`] : [];
    },
  },
  {
    name: "a link under a full-width button is not in its middle",
    find: (box) => {
      const seen = [...box.querySelectorAll("a[href],button")].filter((el) => el.checkVisibility({ visibilityProperty: true }) && /** @type {HTMLElement} */ (el).innerText.trim());
      const painted = (/** @type {Element} */ el) => !/, 0\)$|^transparent$/.test(getComputedStyle(el).backgroundColor);
      const found = [];
      for (const button of seen.filter(painted)) {
        const b = button.getBoundingClientRect();
        const parent = /** @type {Element} */ (button.parentElement);
        const { paddingLeft, paddingRight } = getComputedStyle(parent);
        const room = parent.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
        if (b.width < room - 8 || b.width < 200) continue;
        const link = seen.find((el) => {
          const r = el.getBoundingClientRect();
          return !painted(el) && r.top >= b.bottom - 1 && r.top - b.bottom < 32 && getComputedStyle(el).borderTopWidth === "0px";
        });
        if (!link) continue;
        const words = document.createRange();
        words.selectNodeContents(link);
        const w = words.getBoundingClientRect();
        // Beside other words it is part of a sentence, not a second action.
        const alone = ![...box.querySelectorAll("p,span,a,button")].some((o) => !o.contains(link) && !link.contains(o) && o.checkVisibility() && o.textContent?.trim() && o.getBoundingClientRect().top < w.bottom - 4 && o.getBoundingClientRect().bottom > w.top + 4);
        const off = Math.round(Math.abs(w.left + w.right - b.left - b.right) / 2);
        if (alone && off > 6) found.push(`"${/** @type {HTMLElement} */ (link).innerText.trim().slice(0, 40)}" ${off}px off`);
      }
      return found;
    },
  },
];

/**
 * @param {import("@playwright/test").Locator} box the open window
 * @returns {Promise<string[]>} one line for each fault
 */
export async function windowPlaceChecks(box) {
  const found = [];
  for (const { name, find } of WINDOW_PLACE_RULES) for (const line of await box.evaluate(find)) found.push(`${name}: ${line}`);
  return found;
}
