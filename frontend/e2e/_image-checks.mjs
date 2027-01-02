// @ts-check
/**
 * Module:   e2e/_image-checks
 * Purpose:  Find the images of a page that did not load or have no alt.
 * Touches:  nothing; measures the page it is given.
 * Does NOT: judge how a photo looks, its size or its crop.
 * Related:  e2e/_screen-checks.mjs (re-exports it; screenChecks calls it),
 *           flows/_window-check.ts.
 * History:  MEH-4467 (moved out of _screen-checks.mjs, which was full).
 */

/**
 * Images that were asked for and did not load, and images with no alt.
 * @param {import("@playwright/test").Page} page
 */
export async function imageChecks(page) {
  return page.evaluate(() => {
    const broken = [];
    const noAlt = [];
    document.querySelectorAll("img").forEach((img) => {
      const src = (img.currentSrc || img.getAttribute("src") || "").slice(0, 80);
      if (img.complete && img.naturalWidth === 0 && src) broken.push(src);
      if (!img.hasAttribute("alt")) noAlt.push(src || "(no src)");
    });
    return { broken, noAlt };
  });
}
