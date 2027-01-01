// @ts-check
/**
 * Module:   e2e/_kind-looks-check
 * Purpose:  One kind of thing looks one way on every page. Reads how each
 *           button, icon button, field and heading is drawn and fails on a look
 *           that is not in KIND_LOOKS below, so a page that builds its own
 *           48px button with other letters fails by itself, with no second page
 *           open beside it to compare with.
 * Touches:  nothing; measures the page it is given, at a phone's width.
 * Does NOT: judge words, places or spaces, a pressed or chosen control, a label
 *           that wraps (its height is its text's), the map's own controls,
 *           dark mode, or whether two looks in the list should be one.
 * Related:  flows/_page-looks.ts (every page fails on it) · components/ui/
 *           button-look.js, Input.jsx, Select.jsx (who draws them) ·
 *           scripts/qa/repeated-looks.mjs (the same question asked of the code)
 * History:  MEH-4821 (Sapir 01/01/2027: find what differs without her eyes).
 *           The outside tools tried that day compare pages with each other and
 *           need five of a kind; a list needs one.
 */

/**
 * Every look there is: kind, height, corner, ground, edge, letters' colour,
 * size, weight. «*» takes any value. A new row needs a reason beside it; the
 * usual answer to a failure is the shared part, not a row.
 * @type {string[]}
 */
export const KIND_LOOKS = [];

/**
 * @param {import("@playwright/test").Page} page
 * @param {string[]} [allowed]
 */
export async function kindLookChecks(page, allowed = KIND_LOOKS) {
  const read = await page.evaluate(() => {
    const TALLEST = 64;
    const SHORTEST = 24;
    const NOT_OURS = ".maplibregl-control-container, .leaflet-control-container, iframe, [data-testid='cookie-banner']";
    const IN_USE = "[aria-pressed='true'], [aria-selected='true'], [aria-current], [aria-checked='true'], [aria-expanded='true'], :disabled, [aria-disabled='true'], :focus";
    const clear = (/** @type {string} */ c) => /, 0\)$/.test(c);
    const hex = (/** @type {string} */ c) => {
      const n = c.match(/[\d.]+/g)?.map(Number) ?? [];
      if (n.length < 3) return c;
      return `#${n.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}${n[3] === undefined || n[3] === 1 ? "" : `/${n[3]}`}`;
    };
    const lines = (/** @type {Element} */ el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top / 8))).size;
    };
    /** @type {{ look: string; name: string }[]} */
    const out = [];
    for (const el of document.querySelectorAll("button, a, input, select, h1, h2")) {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      if (el.closest(NOT_OURS) || el.matches(IN_USE)) continue;
      const c = getComputedStyle(el);
      const words = (el.textContent ?? "").trim();
      const name = /** @type {HTMLElement} */ (el).dataset.testid || words.slice(0, 30) || el.getAttribute("aria-label") || el.getAttribute("name") || "";
      const letters = [hex(c.color), c.fontSize, c.fontWeight];
      if (/^H\d$/.test(el.tagName)) {
        out.push({ look: [el.tagName.toLowerCase(), ...letters].join(" "), name });
        continue;
      }
      const ground = clear(c.backgroundColor) ? "-" : hex(c.backgroundColor);
      const edge = parseFloat(c.borderTopWidth) && !clear(c.borderTopColor) ? hex(c.borderTopColor) : "-";
      const field = el.matches("select, input:not([type=hidden], [type=checkbox], [type=radio], [type=file], [type=range], [type=submit], [type=button])");
      if (!field && (el.tagName === "INPUT" || (ground === "-" && edge === "-") || r.height > TALLEST || r.height < SHORTEST)) continue;
      if (!field && words && lines(el) > 1) continue;
      const corner = parseFloat(c.borderTopLeftRadius) >= r.height / 2 - 1 ? "round" : `${Math.round(parseFloat(c.borderTopLeftRadius))}px`;
      out.push({ look: [field ? "field" : words ? "button" : "icon", Math.round(r.height), corner, ground, edge, ...(words || field ? letters : [])].join(" "), name });
    }
    return out;
  });
  const rules = allowed.map((row) => row.split(" "));
  const known = (/** @type {string} */ look) => {
    const parts = look.split(" ");
    return rules.some((rule) => rule.length === parts.length && rule.every((v, i) => v === "*" || v === parts[i]));
  };
  /** @type {Map<string, string>} */
  const strange = new Map();
  for (const { look, name } of read) if (!known(look) && !strange.has(look)) strange.set(look, name);
  return {
    out: [...strange].map(([look, name]) => ({ severity: "WARN", checkName: "A look no other page has", detail: `"${name}" is drawn as: ${look}. Use the shared part (components/ui), or add the row to KIND_LOOKS with its reason` })),
    metrics: { read: read.length },
  };
}
