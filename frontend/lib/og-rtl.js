// @ts-check
/**
 * Module:   og-rtl
 * Purpose:  Hebrew text for next/og (Satori), which has no bidi: it lays every
 *           string out LTR, so «מאפייה» comes out «הייפאמ». We hand it each
 *           word already in visual order and let a row-reverse flex line place
 *           the words in RTL order — wrapping still works, because Satori
 *           wraps whole flex items.
 * Does NOT: implement the Unicode bidi algorithm. Inside a word, a run of
 *           Latin letters or digits keeps its own order («1948», «Bio»); that
 *           covers business names and cities. Mixed-direction sentences are
 *           not this file's job.
 * Related:  app/og/business/[file]/route.js (the only caller).
 * History:  MEH-3329 (creation; spike 16/11 — plain Hebrew renders reversed).
 *           MEH-4075 (a run of Latin words drew in reverse word order).
 */

const RTL_CHAR = /[֐-׿]/;
const LTR_RUN = /([A-Za-z0-9][A-Za-z0-9.,'"&-]*)/;
const LTR_ONLY = /^[A-Za-z0-9][A-Za-z0-9.,'"&-]*$/;
// Paired punctuation is mirrored in an RTL run (Unicode Bidi_Mirrored): once
// the run is reversed, «(בדיקה)» would otherwise draw as «)בדיקה(».
const MIRROR = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<", "«": "»", "»": "«" };
const mirror = (ch) => MIRROR[ch] || ch;

/**
 * One word in the order Satori must draw it (LTR).
 * @param {string} word
 * @returns {string}
 */
export function visualWord(word) {
  if (!RTL_CHAR.test(word)) return word;
  return word
    .split(LTR_RUN)
    .map((part) => (LTR_ONLY.test(part) ? part : [...part].reverse().map(mirror).join("")))
    .reverse()
    .join("");
}

/**
 * The words of a line, in reading order, each already visual.
 * @param {string} text
 * @returns {string[]}
 */
export function visualWords(text) {
  return String(text || "")
    .split(/\s+/)
    .filter(Boolean)
    .map(visualWord);
}

const LTR_CHAR = /[A-Za-z0-9]/;

/**
 * MEH-4075: the line is row-reverse, so each item lands to the LEFT of the one
 * before it. Right for Hebrew words, wrong for a run of Latin words:
 * «Shira's Cakes» drew as «Cakes Shira's». So a run of two or more Latin words
 * becomes ONE item, an array in reading order, drawn by a left-to-right line
 * of its own. One item and not reversed words, so a run that wraps breaks in
 * reading order («ORTALIS Sweet / Boutique», not «Sweet Boutique / ORTALIS»).
 * A run starts and ends on a word with a Latin letter or digit and no Hebrew;
 * a word with neither («&», «–») inside it belongs to it, and at its edge stays
 * with the RTL line. Word-level only, not the Unicode bidi algorithm.
 * @param {string} text
 * @returns {(string | string[])[]} each word visual; a Latin run as an array
 */
export function lineSegments(text) {
  const words = visualWords(text);
  const kind = words.map((w) => (RTL_CHAR.test(w) ? "R" : LTR_CHAR.test(w) ? "L" : "N"));
  /** @type {(string | string[])[]} */
  const out = [];
  let i = 0;
  while (i < words.length) {
    let end = i; // last L of the run that starts at i
    if (kind[i] === "L") {
      for (let j = i + 1; j < words.length && kind[j] !== "R"; j += 1) if (kind[j] === "L") end = j;
    }
    out.push(end > i ? words.slice(i, end + 1) : words[i]);
    i = end + 1;
  }
  return out;
}

// Half the word gap on each side: in a row-reverse line, a one-sided margin
// lands on the wrong side of the first word of every wrapped line.
const WORD_GAP = { margin: "0 0.12em" };

/**
 * A Satori element: words in RTL order on a wrapping flex line.
 * @param {string} text
 * @param {Record<string, unknown>} [style]
 */
export function rtlLine(text, style = {}) {
  return {
    type: "div",
    props: {
      style: { display: "flex", flexDirection: "row-reverse", flexWrap: "wrap", ...style },
      children: lineSegments(text).map((seg, i) =>
        Array.isArray(seg)
          ? {
              // MEH-4075: a Latin run, left to right; its wrapped lines keep
              // to the right edge, as the RTL line around it does.
              type: "div",
              key: String(i),
              props: {
                style: { display: "flex", flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end" },
                children: seg.map((word, idx) => ({ type: "span", key: String(idx), props: { style: WORD_GAP, children: word } })),
              },
            }
          : { type: "span", key: String(i), props: { style: WORD_GAP, children: seg } },
      ),
    },
  };
}
