// @ts-check
/**
 * Module:   home-filter-gate-inline
 * Purpose:  MEH-3887 — a home URL that carries a filter (?city=, ?category=,
 *           a chip) must not paint the server's default feed and then swap it.
 *           The home page is prerendered without the query, so its HTML holds
 *           every business. The browser fetched the filtered list after
 *           hydration and replaced the grid: 8 cards became 2, and everything
 *           under the grid jumped up into view. Measured on a reload of
 *           /?city=חיפה scrolled to 900: CLS 0.116, every time; on CI a scroll
 *           to the day chip before the list landed: 0.39–0.42.
 *
 *           This <body> script, at the top of the home page, sets
 *           html[data-home-filtered] before the grid is parsed. app/globals.css
 *           then hides the default grid and every section after it, and shows
 *           a one-screen skeleton in its place. lib/use-home-filter-gate.js removes
 *           the flag in the commit that renders the filtered list, so the list
 *           and the sections under it arrive as new boxes, and a new box is
 *           not a layout shift. Nothing on screen moves.
 *
 *           Failsafe: when the app never runs (a chunk that fails, a crash
 *           before hydration), the flag is dropped after the same timeout as
 *           the reveal gate and the server's list shows, as before.
 * Does NOT: decide what counts as a filter by itself. The parameter lists come
 *           from the same taxonomy readHomeUrl reads (lib/use-home-page.js),
 *           and HomeFilterGate.test.jsx holds the two equal URL by URL.
 * Related:  lib/reveal-gate-inline.js (same shape, same failsafe),
 *           components/RevealReady.jsx (sets window.__revealReady).
 *
 * CSP: script-src already allows 'unsafe-inline' (next.config.js).
 */
import { CHIPS_CONFIG } from "@/lib/producer-filters";
import { homeParamFor } from "@/lib/filter-taxonomy";
import { REVEAL_GATE_TIMEOUT_MS } from "@/lib/reveal-gate-inline";
import { SERVICE_CHIP_KEYS } from "@/lib/map-chips";

export const HOME_FILTER_GATE_ATTR = "data-home-filtered";
/**
 * MEH-3080: set with the gate when the URL carries a filter the applied-filter
 * row shows as a tag (a category, or a chip that is not one of the promoted
 * service chips, HomeProducersGrid.jsx). That row is added after hydration,
 * above the skeleton; app/globals.css holds its height from the first paint,
 * so the skeleton under it does not move when the tags land.
 */
export const HOME_FILTER_TAGS_ATTR = "data-home-filter-tags";

/** Params that filter the feed with any non-empty value. */
const VALUE_PARAMS = ["category", "city"];
/** Chip params: they filter only as `=1` (readHomeUrl's own test). */
const FLAG_PARAMS = CHIPS_CONFIG.map((chip) => homeParamFor(chip.key));
/** The subset that shows as a tag in the applied-filter row (not promoted). */
const TAG_FLAG_PARAMS = CHIPS_CONFIG.filter((chip) => !SERVICE_CHIP_KEYS.includes(chip.key)).map((chip) =>
  homeParamFor(chip.key),
);

/** Characters that could end the <script> tag or a JS string line, as escapes. */
const SCRIPT_UNSAFE = new Map([
  ["<", String.raw`\u003C`],
  [">", String.raw`\u003E`],
  ["/", String.raw`\u002F`],
  ["\u2028", String.raw`\u2028`],
  ["\u2029", String.raw`\u2029`],
]);

/**
 * JSON for a value written into an inline <script>. The lists are constants
 * from the taxonomy (identifiers, no visitor input), but a key someone adds
 * later must not be able to close the tag either (CodeQL
 * js/bad-code-sanitization on #5882).
 * @param {unknown} value
 */
export function scriptJson(value) {
  return JSON.stringify(value).replaceAll(/[<>/\u2028\u2029]/g, (ch) => SCRIPT_UNSAFE.get(ch) ?? ch);
}

export const HOME_FILTER_GATE_SCRIPT = `(function(){try{var p=new URLSearchParams(window.location.search),v=${scriptJson(VALUE_PARAMS)},o=${scriptJson(FLAG_PARAMS)},g=${scriptJson(TAG_FLAG_PARAMS)},f=false,t=!!p.get("category"),i;for(i=0;i<v.length;i++)if(p.get(v[i]))f=true;for(i=0;i<o.length;i++)if(p.get(o[i])==="1")f=true;for(i=0;i<g.length;i++)if(p.get(g[i])==="1")t=true;if(!f)return;var d=document.documentElement;d.setAttribute("${HOME_FILTER_GATE_ATTR}","");if(t)d.setAttribute("${HOME_FILTER_TAGS_ATTR}","");setTimeout(function(){if(!window.__revealReady){d.removeAttribute("${HOME_FILTER_GATE_ATTR}");d.removeAttribute("${HOME_FILTER_TAGS_ATTR}")}},${REVEAL_GATE_TIMEOUT_MS})}catch(e){}})();`;

/** Called by the home hook once the filtered list is on screen (or it gave up). */
export function releaseHomeFilterGate() {
  if (typeof document === "undefined") return;
  document.documentElement.removeAttribute(HOME_FILTER_GATE_ATTR);
  document.documentElement.removeAttribute(HOME_FILTER_TAGS_ATTR);
}
