/**
 * Module:   _axe-scan
 * Purpose:  The one way an accessibility scan runs (axe). A rule of axe that
 *           crashes on a page is not «no faults found»: axe files it under
 *           `incomplete` and goes on, so the scan of /map and of a group buy
 *           came back clean while no text on them had been measured
 *           (29/12/2026). Here such a crash is an error.
 * How:      Leaflet draws its tiles with `mix-blend-mode: plus-lighter`, which
 *           axe-core 4.14.1 does not know («blendFunctions[blendMode] is not a
 *           function»), and one such picture stops the color-contrast rule for
 *           the whole page. The tiles are photos with no text, so they are
 *           drawn plainly while the scan runs, and put back after it.
 * Used by:  flows/12-axe-a11y.spec.ts · flows/_page-looks.ts · _screen-checks.mjs
 * History:  MEH-4467 (creation).
 */
const PLAIN_TILES = "img.leaflet-tile { mix-blend-mode: normal !important; }";

/**
 * @param {import("@playwright/test").Page} page
 * @param {import("@axe-core/playwright").default} builder set up by the caller for this page
 */
export async function axeScan(page, builder) {
  const style = await page.addStyleTag({ content: PLAIN_TILES });
  const results = await builder.analyze();
  await style.evaluate((el) => el.remove());
  const crashed = results.incomplete.filter((rule) => "error" in rule);
  if (crashed.length > 0) {
    throw new Error(`axe did not finish, so nothing is known about: ${crashed.map((r) => `${r.id} (${r.error.message})`).join(" · ")}`);
  }
  return results;
}
