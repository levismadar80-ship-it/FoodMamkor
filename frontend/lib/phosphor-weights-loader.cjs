/**
 * Module:   phosphor-weights-loader
 * Purpose:  Build-time loader that drops the Phosphor icon weights the site
 *           never draws. Each icon module in @phosphor-icons/react carries all
 *           six weights (thin, light, regular, bold, fill, duotone) as one Map;
 *           the site draws three of them, so half of every icon's bytes was
 *           dead weight in the first load (MEH-4277).
 * Touches:  nothing at runtime: it rewrites node_modules/@phosphor-icons/react/
 *           dist/defs/*.es.js as Turbopack reads it (next.config.js
 *           turbopack.rules). The package on disk is unchanged.
 * Does NOT: decide which weights the site uses. That list is `keep` in
 *           next.config.js, and __tests__/PhosphorWeights.test.js fails when a
 *           component asks for a weight that is not on it.
 * History:  MEH-4277 (creation).
 */

/**
 * Split the top-level entries of `new Map([ ... ])` in a defs module.
 * The entries are `[ "<weight>", <element> ]`; the path data has no brackets
 * outside strings, and strings are skipped, so depth counting is exact.
 * @param {string} src
 * @returns {{ head: string, entries: Array<{ weight: string, text: string }>, tail: string } | null}
 */
function splitMap(src) {
  const open = src.indexOf("new Map([");
  if (open < 0) return null;
  const start = open + "new Map([".length;
  const entries = [];
  // What sits between entries: only commas, whitespace and PURE annotations.
  // Anything else (a spread, a comment with a quote in it) is a shape this
  // parser was not written for, and the module is left as it is.
  let between = "";
  let depth = 0;
  let entryStart = -1;
  let quote = "";
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (depth === 0 && quote === "" && c !== "[") between += c;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      quote = c;
    } else if (c === "[" || c === "(" || c === "{") {
      if (depth === 0 && c === "[") entryStart = i;
      depth++;
    } else if (c === "]" || c === ")" || c === "}") {
      if (depth === 0) {
        // the `]` that closes the Map's array
        between = between.slice(0, -1).replace(/\/\*\s*@__PURE__\s*\*\//g, "");
        if (!/^[\s,]*$/.test(between)) return null;
        return { head: src.slice(0, start), entries, tail: src.slice(i) };
      }
      depth--;
      if (depth === 0 && c === "]" && entryStart >= 0) {
        const text = src.slice(entryStart, i + 1);
        const m = /^\[\s*"([a-z]+)"/.exec(text);
        if (!m) return null;
        entries.push({ weight: m[1], text });
        entryStart = -1;
      }
    }
  }
  return null;
}

/**
 * @param {string} src a defs module
 * @param {string} iconName e.g. "Leaf"
 * @param {{ keep: string[], extra?: Record<string, string[]> }} options
 * @returns {string}
 */
function stripWeights(src, iconName, options) {
  const parts = splitMap(src);
  // An unexpected shape is left as it is: a bigger bundle, never a blank icon.
  // Phosphor 2.x ships all six weights in every module; any other count is a
  // new layout, so leave it whole.
  if (!parts || parts.entries.length !== 6) return src;
  const keep = new Set([...options.keep, ...((options.extra || {})[iconName] || [])]);
  const kept = parts.entries.filter((e) => keep.has(e.weight));
  if (kept.length === 0) return src;
  return `${parts.head}\n  ${kept.map((e) => e.text).join(",\n  ")}\n${parts.tail}`;
}

/** @this {{ getOptions(): any, resourcePath: string }} */
function loader(/** @type {string} */ source) {
  const name = (this.resourcePath.split(/[\\/]/).pop() || "").replace(/\.es\.js$/, "");
  return stripWeights(source, name, this.getOptions());
}

module.exports = loader;
module.exports.stripWeights = stripWeights;
