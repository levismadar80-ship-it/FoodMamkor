// @ts-check
/**
 * Module:   _line-checks
 * Purpose:  Two faults of a line that nothing else measures (MEH-4821, Sapir
 *           31/12/2026, «יש עוד מקומות שכדאי לתקן»):
 *           1. a « · » that a line break left alone at the start or the end of
 *              its row («· חיפה»);
 *           2. a line of a card that only says its title again.
 * Does NOT: find a price alone on its row (most prices stand so on purpose);
 *           a line that says the title in other words; a dot typed as a bullet;
 *           a title drawn as a picture (the name plate of a recipe with no
 *           photo, public/RecipeCard.jsx, aria-hidden).
 * Related:  _screen-checks.mjs (screenChecks calls it), components/ui/DotFacts.jsx
 *           (the fix for 1), lib/distinct-text.js (the fix for 2),
 *           flows/00-screen-checks-selftest.spec.ts, flows/68-repeated-copy.spec.ts.
 */

/** @param {import("@playwright/test").Page} page */
export async function lineChecks(page) {
  return page.evaluate(() => {
    const CARD = 'article,li,[role="listitem"],[data-testid$="-row"],[data-testid*="card"]';
    const main = document.querySelector("main") || document.body;
    /** @type {{ severity: string, checkName: string, detail: string }[]} */
    const out = [];
    const seen = (/** @type {Element} */ el) =>
      !el.closest("script,style,noscript,option,svg,[inert],.sr-only") && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const say = (/** @type {string} */ checkName, /** @type {string} */ detail) => {
      if (!out.some((f) => f.detail === detail)) out.push({ severity: "WARN", checkName, detail });
    };
    const words = (/** @type {Element} */ el) => (el.textContent || "").replace(/\s+/g, " ").trim();
    const rectsOf = (/** @type {Node} */ node, /** @type {number} */ from, /** @type {number} */ to) => {
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, to);
      return [...range.getClientRects()].filter((r) => r.width >= 1);
    };
    // The box whose rows the dot belongs to: past inline parts, parts taken
    // out of the flow, and the items of a row that wraps.
    const lineBox = (/** @type {Element | null} */ start) => {
      let el = start;
      while (el && el !== main) {
        const s = getComputedStyle(el);
        const p = el.parentElement && getComputedStyle(el.parentElement);
        const item = p && /flex/.test(p.display) && p.flexWrap === "wrap";
        if (!s.display.startsWith("inline") && s.display !== "contents" && s.position !== "absolute" && !item) break;
        el = el.parentElement;
      }
      return el;
    };
    const cut = (/** @type {Element} */ el, /** @type {DOMRect} */ r) => {
      for (let e = /** @type {Element | null} */ (el); e && e !== document.body; e = e.parentElement) {
        const box = e.getBoundingClientRect();
        if (getComputedStyle(e).overflowX !== "visible" && (r.left >= box.right - 1 || r.right <= box.left + 1)) return true;
      }
      return false;
    };
    const textNodes = (/** @type {Element} */ root) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(/** @type {Text} */ (walker.currentNode));
      return nodes;
    };

    let dots = 0;
    for (const node of textNodes(main)) {
      const parent = node.parentElement;
      if (!node.data.includes("·") || !parent || !seen(parent)) continue;
      for (let i = node.data.indexOf("·"); i !== -1; i = node.data.indexOf("·", i + 1)) {
        const dot = rectsOf(node, i, i + 1)[0];
        const box = lineBox(parent);
        if (!dot || !box || cut(parent, dot)) continue;
        // «· חלה» at the start of a typed line is a bullet, not a separator.
        if (/\n[^\S\n]*$/.test(node.data.slice(0, i)) && getComputedStyle(parent).whiteSpace.startsWith("pre")) continue;
        const rtl = getComputedStyle(box).direction === "rtl";
        const sides = { before: false, after: false, said: false };
        for (const other of textNodes(box)) {
          if (!other.parentElement || !seen(other.parentElement)) continue;
          const spans = other === node ? [[0, i], [i + 1, node.data.length]] : [[0, other.data.length]];
          for (const [from, to] of spans) {
            if (!other.data.slice(from, to).trim()) continue;
            const earlier = other === node ? to <= i : Boolean(node.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_PRECEDING);
            if (earlier) sides.said = true;
            for (const r of rectsOf(other, from, to)) {
              if (Math.min(r.bottom, dot.bottom) - Math.max(r.top, dot.top) < 4 || r.width < 5) continue;
              const middle = (r.left + r.right) / 2;
              if (rtl ? middle > dot.right : middle < dot.left) sides.before = true;
              if (rtl ? middle < dot.left : middle > dot.right) sides.after = true;
            }
          }
        }
        if (!sides.said) continue;
        dots += 1;
        if (!sides.before || !sides.after) say("Lone dot at the edge of a row", `${sides.before ? "ends" : "starts"} a row: "${words(box).slice(0, 80)}"`);
      }
    }

    const key = (/** @type {string} */ text) => text.replace(/[\s.,!?:;"'׳״«»()–-]+/g, "");
    let titles = 0;
    main.querySelectorAll("h2,h3,h4").forEach((title) => {
      const card = title.closest(CARD);
      const own = key(words(title));
      if (!card || !own || !seen(title)) return;
      titles += 1;
      card.querySelectorAll("p,span,div").forEach((el) => {
        const { width, height } = el.getBoundingClientRect();
        if (el.closest('[aria-hidden="true"]') || el.contains(title) || title.contains(el) || el.closest(CARD) !== card || width <= 2 || height <= 2) return;
        if (key(words(el)) === own && seen(el)) say("Line repeats the title above it", `"${words(title).slice(0, 80)}"`);
      });
    });
    return { out, metrics: { dots, titles } };
  });
}
