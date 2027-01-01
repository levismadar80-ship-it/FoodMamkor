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
 *           A remembered «קרוב אליי» (lib/home-near-me.js) is a filter too:
 *           the bare URL then loads the near list after hydration, and the
 *           default cards were swapped for it with the chip row arriving above
 *           them (CLS 0.100–0.119 in 3 of 10 phone loads, probe #8102, 27/12).
 *           The script reads the same two keys rememberedNearMe() reads, and
 *           reserves the chip row as for ?city=.
 *
 *           Failsafe: when the app never runs (a chunk that fails, a crash
 *           before hydration), the flag is dropped after the same timeout as
 *           the reveal gate and the server's list shows, as before.
 * Does NOT: decide what counts as a filter by itself. The parameter lists come
 *           from the same taxonomy readHomeUrl reads (lib/use-home-page.js),
 *           and HomeFilterGate.test.jsx holds the two equal URL by URL,
 *           and the remembered «קרוב אליי» equal to rememberedNearMe().
 * Related:  lib/reveal-gate-inline.js (same shape, same failsafe),
 *           components/RevealReady.jsx (sets window.__revealReady).
 *
 * CSP: script-src already allows 'unsafe-inline' (next.config.js).
 */
import { CHIPS_CONFIG } from "@/lib/producer-filters";
import { homeParamFor } from "@/lib/filter-taxonomy";
import { REVEAL_GATE_TIMEOUT_MS } from "@/lib/reveal-gate-inline";
// Copies of the keys in lib/home-near-me.js and lib/user-location.js: this
// module is read by the home page's server component, and those two import
// React hooks, which a server component cannot load. HomeFilterGate.test.jsx
// holds them equal.
export const GATE_NEAR_ME_KEY = "mehamakor_home_near_me";
export const GATE_NEAR_ME_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const GATE_USER_LOCATION_KEY = "user_location";

export const HOME_FILTER_GATE_ATTR = "data-home-filtered";
export const HOME_FILTER_READY_ATTR = "data-home-filter-ready";

/** Params that filter the feed with any non-empty value. */
const VALUE_PARAMS = ["category", "city"];
/** Chip params: accepted spellings match the shared URL reader. */
const FLAG_PARAMS = [...new Set(CHIPS_CONFIG.flatMap(({ key }) => [key, homeParamFor(key)]))];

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

export const HOME_FILTER_GATE_SCRIPT = `(function(){try{var p=new URLSearchParams(window.location.search),v=${scriptJson(VALUE_PARAMS)},o=${scriptJson(FLAG_PARAMS)},f=false,i;for(i=0;i<v.length;i++)if(p.get(v[i]))f=true;for(i=0;i<o.length;i++)if(p.get(o[i])==="1"||p.get(o[i])==="true")f=true;var n=false;if(!f){try{var s=window.localStorage,t=Number(s.getItem(${scriptJson(GATE_NEAR_ME_KEY)})),r=JSON.parse(s.getItem(${scriptJson(GATE_USER_LOCATION_KEY)})||"null");n=isFinite(t)&&t>0&&Date.now()-t<=${GATE_NEAR_ME_MAX_AGE_MS}&&!!r&&typeof r.lat==="number"&&typeof r.lng==="number"}catch(e){/*storage refused or garbled: not near me*/}}if(!f&&!n)return;var d=document.documentElement;d.setAttribute("${HOME_FILTER_GATE_ATTR}","");if(p.get("city")||n)d.setAttribute("data-home-city-filtered","");setTimeout(function(){if(!window.__revealReady){d.removeAttribute("${HOME_FILTER_GATE_ATTR}");d.removeAttribute("data-home-city-filtered")}},${REVEAL_GATE_TIMEOUT_MS})}catch(e){/*the gate failed: no gate, the list shows as it loads*/}})();`;

/** Called by the home hook once the filtered list is on screen (or it gave up). */
export function releaseHomeFilterGate({ reserveResults = false } = {}) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (reserveResults && root.hasAttribute(HOME_FILTER_GATE_ATTR)) {
    root.setAttribute(HOME_FILTER_READY_ATTR, "");
  } else {
    root.removeAttribute(HOME_FILTER_READY_ATTR);
  }
  root.removeAttribute("data-home-city-filtered");
  root.removeAttribute(HOME_FILTER_GATE_ATTR);
}
