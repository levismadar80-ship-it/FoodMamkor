/**
 * Module:   _uneven-fields
 * Purpose:  Two boxes beside each other in one row of a form stand on one line
 *           and are one size.
 *           A label that wraps to a second line pushes its own box down and
 *           leaves the one next to it where it was (MEH-4467: «מקסימום
 *           משתתפים (לא חובה)» beside the price); a small select beside a field
 *           of the usual size ends higher than it (the category beside the name).
 * How:      unevenFields runs inside the page: page.evaluate(unevenFields).
 *           A row is the nearest grid or flex ancestor two boxes share.
 * Does NOT: judge a box beside a button, or boxes of different kinds of rows
 *           that only happen to overlap.
 * Related:  _page-looks.ts (measures it on every page)
 */
export function unevenFields(): { measured: number; uneven: string[] } {
  const SELECTOR = "input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]), select, textarea";
  const shown = Array.from(document.querySelectorAll<HTMLInputElement>(SELECTOR)).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 24 && r.height > 24 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  });
  const rowOf = (a: Element, b: Element): Element | null => {
    let up = a.parentElement;
    while (up && !up.contains(b)) up = up.parentElement;
    return up && /grid|flex/.test(getComputedStyle(up).display) ? up : null;
  };
  const name = (el: HTMLInputElement) => (el.labels?.[0]?.innerText || el.getAttribute("aria-label") || el.id || el.tagName).replace(/\s+/g, " ").trim();
  const uneven: string[] = [];
  for (let i = 0; i < shown.length; i++) {
    const a = shown[i].getBoundingClientRect();
    // Only the box that follows it in the page can be its neighbour in the row.
    const next = shown[i + 1];
    if (!next) break;
    const b = next.getBoundingClientRect();
    const beside = a.right <= b.left + 1 || b.right <= a.left + 1;
    const oneRow = Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
    if (!beside || !oneRow || !rowOf(shown[i], next)) continue;
    // A textarea is as tall as its text; two one-line boxes are one size.
    const tall = shown[i].tagName === "TEXTAREA" || next.tagName === "TEXTAREA";
    const [top, height] = [Math.abs(a.top - b.top), tall ? 0 : Math.abs(a.height - b.height)].map(Math.round);
    if (top > 4 || height > 2) uneven.push(`"${name(shown[i])}" and "${name(next)}": ${top}px apart, ${height}px taller`);
  }
  return { measured: shown.length, uneven };
}
