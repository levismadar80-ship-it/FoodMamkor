/**
 * Module:   _cut-labels
 * Purpose:  Find words the CSS cut («…», a clamped line, or a hidden overflow)
 *           in the places where the words are the control: a button, a tab, a
 *           form label, a heading, a city name.
 * Why:      22/12/2026, MEH-4778: 22 city names were cut in the owner's
 *           delivery list on a phone, and «חיפוש בקבוצות» on /group-buys.
 *           _screen-checks.mjs saw such cuts, but only as a warning and only
 *           on a screen someone captured.
 * Contract: self-contained (no outer references): it runs through
 *           page.evaluate. Returns one line per cut; [] means clean.
 * Used by:  78-cut-labels-phone.spec.ts
 */

/**
 * Words cut on purpose. Each entry says why; add one only when the cut words
 * can be read whole elsewhere on the way to acting on them.
 */
export const CUT_ON_PURPOSE: { selector: string; why: string }[] = [
  {
    selector: '[data-testid="producer-card"] h3',
    why: "DESIGN.md «Cards»: a business name takes 2 lines at most, so the cards of a row line up; whole on its page",
  },
  {
    selector: '[data-testid="map-card"] h3',
    why: "MapProducerCard.jsx: three rows of fixed height, the business name on one; whole on its page",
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
    // The box that cuts is the element or a parent up to the control itself.
    let clip = "";
    for (let box: HTMLElement | null = el; box; box = box.parentElement) {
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
    cut.add(`${owner.tagName.toLowerCase()}${id ? `[${id}]` : ""} «${(el.textContent || "").trim().slice(0, 40)}»: ${clip}`);
  }
  return { measured, cut: Array.from(cut) };
}
