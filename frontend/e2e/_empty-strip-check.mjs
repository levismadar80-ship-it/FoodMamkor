// @ts-check
/**
 * Module:   e2e/_empty-strip-check
 * Purpose:  Find an empty strip of the page's colour between two full-width
 *           bands of one colour.
 * Touches:  nothing; measures the page it is given.
 * Does NOT: judge any other gap: bands of different colours, or a strip with
 *           something drawn in it.
 * Related:  e2e/_screen-checks.mjs (screenChecks calls it),
 *           flows/80-small-targets-phone.spec.ts (fails on it),
 *           flows/00-screen-checks-selftest.spec.ts.
 * History:  MEH-2441 (Sapir 29/12: the cream strip on the home page).
 */

/**
 * An empty strip of the page's colour between two full-width bands of one
 * colour (Sapir 29/12: 48px of cream between the two green bands of the home
 * page, left when the section that stood there moved up).
 *
 * Skipped: anything drawn inside the strip (text, a photo, a control), bands
 * that touch, a strip taller than 160px, sticky and fixed bars.
 * @param {import("@playwright/test").Page} page
 */
export async function emptyStripChecks(page) {
  return page.evaluate(() => {
    const MAX_STRIP = 160;
    const MIN_BAND = 40;
    const style = (el) => getComputedStyle(el);
    const visible = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const clear = (c) => c === "transparent" || /, 0\)$/.test(c);
    const pageColour = [document.body, document.documentElement].map((el) => style(el).backgroundColor).find((c) => !clear(c));
    const all = Array.from(document.querySelectorAll("body *")).filter(visible);
    const painted = all
      .filter((el) => !/fixed|sticky/.test(style(el).position))
      .map((el) => ({ el, r: el.getBoundingClientRect(), colour: style(el).backgroundColor }))
      .filter(({ r, colour }) => r.width >= innerWidth * 0.95 && r.height >= MIN_BAND && !clear(colour) && colour !== pageColour);
    const bands = painted
      .filter((a) => !painted.some((b) => b !== a && b.el.contains(a.el)))
      .sort((a, b) => a.r.top - b.r.top);
    const draws = (el) =>
      el.matches("img,svg,video,canvas,iframe,input,button")
      || [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const name = ({ el }) => el.dataset.testid || (el.textContent || "").trim().slice(0, 30);
    const out = [];
    bands.slice(1).forEach((below, i) => {
      const above = bands[i];
      const strip = below.r.top - above.r.bottom;
      if (above.colour !== below.colour || strip < 1 || strip > MAX_STRIP) return;
      const filled = all.some((el) => {
        const r = el.getBoundingClientRect();
        return r.height > 1 && r.top >= above.r.bottom - 1 && r.bottom <= below.r.top + 1 && draws(el);
      });
      if (!filled) out.push({ severity: "WARN", checkName: "Empty strip between two bands of one colour", detail: `${Math.round(strip)}px between "${name(above)}" and "${name(below)}", at y=${Math.round(above.r.bottom + scrollY)}` });
    });
    return { out, metrics: { bands: bands.length } };
  });
}
