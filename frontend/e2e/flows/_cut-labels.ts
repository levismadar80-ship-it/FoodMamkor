/**
 * Module:   _cut-labels
 * Purpose:  Find words the CSS cut («…», a clamped line, or a hidden overflow)
 *           in the places where the words are the control: a button, a tab, a
 *           form label, a heading, a city name. A word broken over two lines
 *           is a cut too («worksh / ops», MEH-4467).
 * Why:      22/12/2026, MEH-4778: 22 city names were cut in the owner's
 *           delivery list on a phone, and «חיפוש בקבוצות» on /group-buys.
 *           _screen-checks.mjs saw such cuts, but only as a warning and only
 *           on a screen someone captured.
 * Contract: self-contained (no outer references): it runs through
 *           page.evaluate. Returns one line per cut; [] means clean.
 * Used by:  78-cut-labels-phone.spec.ts · 98-owner-dashboard-in-english.spec.ts
 */

/**
 * Words cut on purpose. Each entry says why; add one only when the cut words
 * can be read whole elsewhere on the way to acting on them.
 */
export const CUT_ON_PURPOSE: { selector: string; why: string }[] = [
  {
    selector: '[data-testid="producer-card"] h3',
    why: "DESIGN.md \"Cards\": a business name takes 2 lines at most, so the cards of a row line up; whole on its page",
  },
  {
    selector: '[data-testid="map-card"] h3',
    why: "MapProducerCard.jsx: three rows of fixed height, the business name on one; whole on its page",
  },
  {
    selector: '[data-testid="group-buy-card"] h2, [data-testid="rescue-row-name"]',
    why: "ui/OfferRow.jsx: a name in a list of offers takes 2 lines at most, as on a business card; whole on its page",
  },
  {
    selector: '[data-testid="recipe-card"] h3',
    why: "public/RecipeCard.jsx: a recipe's name takes 2 lines at most, as on a business card; whole on its page",
  },
  {
    selector: '[data-testid="my-orders-row"]',
    why: "MyOrdersRow.jsx: the name takes one line so the date and the status are never pushed away; whole on the order's page",
  },
  {
    selector: '[data-testid="producer-posts-row"] .line-clamp-1',
    why: "ProducerPosts.jsx: the closed row shows the first line of the newest update (Sapir 31/12/2026); a tap opens it whole under the row",
  },
  {
    selector: ".mehamakor-pin-label",
    why: "globals.css: a label beside a map pin is 9.5rem at most, or it would cover other pins; whole on the card a tap opens",
  },
];

export function cutLabels(allowed: string[]): { measured: number; cut: string[] } {
  const OWNERS =
    "button, [role=button], [role=tab], [role=option], [role=menuitem], label, legend, summary, h1, h2, h3, nav a, a[class*=rounded-full], [data-testid*=city]";
  const cut = new Set<string>();
  let measured = 0;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
    const own = Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent || "").trim());
    if (!own) continue;
    const owner = el.closest(OWNERS);
    if (!owner) continue;
    const r = el.getBoundingClientRect();
    // 1px boxes are screen-reader text; checkVisibility covers hidden parents.
    if (r.width <= 1 || r.height <= 1 || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    measured += 1;
    // A word is short enough for one line of a phone; past 16 letters it may wrap.
    const broken = Array.from(el.childNodes).flatMap((n) => {
      if (n.nodeType !== Node.TEXT_NODE) return [];
      return Array.from((n.textContent || "").matchAll(/\p{L}{2,16}(?!\p{L})/gu)).filter((word) => {
        const range = document.createRange();
        range.setStart(n, word.index);
        range.setEnd(n, word.index + word[0].length);
        const tops = Array.from(range.getClientRects()).filter((q) => q.width > 1).map((q) => q.top);
        return tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 8;
      });
    });
    // The box that cuts is the element or a parent up to the control itself.
    let clip = broken.length ? `the word "${broken[0][0]}" is broken over two lines` : "";
    for (let box: HTMLElement | null = clip ? null : el; box; box = box.parentElement) {
      const cs = getComputedStyle(box);
      const clamped = cs.webkitLineClamp !== "none" && box.scrollHeight > box.clientHeight + 1;
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const hidesX = cs.overflowX === "hidden" || cs.overflowX === "clip";
      const wide = hidesX && (box === el ? el.scrollWidth > el.clientWidth + 1 : text.left < b.left - 1 || text.right > b.right + 1);
      if (clamped || wide) {
        clip = clamped ? "clamped lines" : `${Math.round(text.width)}px of text in ${box.clientWidth}px`;
        break;
      }
      if (box === owner) break;
    }
    if (!clip || allowed.some((s) => el.closest(s))) continue;
    const id = (owner.getAttribute("data-testid") || owner.id || "").slice(0, 40);
    cut.add(`${owner.tagName.toLowerCase()}${id ? `[${id}]` : ""} "${(el.textContent || "").trim().slice(0, 40)}": ${clip}`);
  }
  return { measured, cut: Array.from(cut) };
}
