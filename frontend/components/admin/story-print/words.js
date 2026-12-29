// @ts-check
/// <reference path="../../../types/browser-globals.d.ts" />
/**
 * Module:   words
 * Purpose:  The words of the tagged story (MEH-4467): the size at which each
 *           line fits, a long name in two lines, and where every line stands on
 *           a poster (posterWords).
 * Does NOT: draw the picture (tagged-story-draw.js, posters.js, crate.js,
 *           sketch.js, gouache.js).
 * Related:  components/StoryCardCanvas.jsx (fitName, the mark).
 */

import { drawMark, fitName } from "@/components/StoryCardCanvas";
import SHARED from "@/lib/server-constants.json";
import { H, W } from "./print-kit";

/** @typedef {import("./print-kit").Ctx} Ctx */
/** @typedef {import("./print-kit").Point} Point */
/** @typedef {{ photoUrl: string, name: string, city?: string|null, categories?: string[], vegan?: boolean, handle: string, kicker: string }} Story */
/** @typedef {{ text: string, x: number, y: number, size: number, weight: number, face?: string }} Line */
/** @typedef {{ kicker: Line, name: Line[], meta: Line, handle: Line, mark: { x: number, y: number }, sign: number }} Layout */
/** What a poster asks of its words. `one`, `two`: the largest name in one line
 * and in two. `under`: from the name to the line below it, with `lean` times the
 * name's size. `place`: where a name stands when it is not under the kicker.
 * @typedef {{ kicker: number, one: number, two: number, width: number, metaWidth: number, under: number, lean?: number, face?: string, weight?: number,
 *   small?: string, place?: (size: number, count: number) => number[], metaY?: number, handleWidth?: number }} Spec */

export const FACE = `"Story Rubik", sans-serif`;
export const MID = W / 2;
// The handle's middle: the point the server tags (user_tags).
export const SIGN_Y = SHARED.story_tag.y * H;
const TEXT_WIDTH = 930;

// public/logo.svg, the mark for a light ground; drawMark's own colours are for
// a dark one. [rotation°, opacity, petal, seed, seed opacity]
/** @type {[number, number, string, string, number][]} */
export const LOGO_PETALS = [
  [36, 0.94, "#2E6853", "#7BAA90", 0.5],
  [108, 0.94, "#C8632E", "#EAA378", 0.5],
  [180, 0.94, "#C99846", "#E8C788", 0.5],
  [252, 0.94, "#D9C8B0", "#1F4A3A", 0.2],
  [324, 0.94, "#5A8F73", "#A3C7B3", 0.5],
];

/** @param {Ctx} ctx @param {string} text @param {{ weight: number, size: number, face?: string }} o */
export function widthOf(ctx, text, { weight, size, face = FACE }) {
  ctx.font = `${weight} ${size}px ${face}`;
  return ctx.measureText(text).width;
}

/** The largest size, between the two, at which every line fits; or null.
 * @param {Ctx} ctx @param {string[]} lines @param {{ weight: number, max: number, min: number, width?: number, face?: string }} o */
function sizeFor(ctx, lines, { weight, max, min, width = TEXT_WIDTH, face }) {
  for (let size = max; size >= min; size -= 2) {
    if (lines.every((line) => widthOf(ctx, line, { weight, size, face }) <= width)) return size;
  }
  return null;
}

/** The name in two even lines. A dash, or brackets round the end, is the first
 * place to break, and then it is dropped: the new line does its work.
 * @param {Ctx} ctx @param {string} name @returns {string[]} */
function twoLines(ctx, name) {
  const words = name.split(/\s+/);
  let best = [name];
  let least = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const [first, last] = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    const lines = [first.replace(/ [—–-]$/, ""), last.replace(/^[—–-] /, "").replace(/^\(([^()]*)\)$/, "$1")];
    const natural = lines[0] !== first || lines[1] !== last;
    const wide = Math.max(...lines.map((line) => widthOf(ctx, line, { weight: 800, size: 100 }))) * (natural ? 0.6 : 1);
    if (wide < least) [best, least] = [lines, wide];
  }
  return best;
}

/** The name in one line while it is still large there, or in two.
 * @param {Ctx} ctx @param {string} name
 * @param {{ one: number, two: number, width?: number, weight?: number, face?: string }} o
 * @returns {{ size: number, lines: string[] }} */
export function nameLines(ctx, name, { one, two, width = TEXT_WIDTH, weight = 800, face = FACE }) {
  const single = sizeFor(ctx, [name], { weight, face, width, max: one, min: Math.min(98, two) });
  if (single) return { size: single, lines: [name] };
  const lines = twoLines(ctx, name);
  const size = sizeFor(ctx, lines, { weight, face, width, max: two, min: 52 });
  return size ? { size, lines } : fitName(ctx, name, width, { max: 52, min: 44, face: `${weight} {size}px ${face}` });
}

/** City · categories in one line; what does not fit is left out whole.
 * @param {Ctx} ctx @param {Story} story @param {{ width?: number, face?: string, weight?: number }} [o] */
export function placeAndFood(ctx, { city, categories = [] }, { width, face, weight = 600 } = {}) {
  for (const count of [2, 1, 0]) {
    const text = [city, ...categories.slice(0, count)].filter(Boolean).join(" · ");
    const size = sizeFor(ctx, [text], { weight, width, face, max: 45, min: 38 });
    if (size) return { text, size };
  }
  return { text: "", size: 45 };
}

/** The @handle, whole at any length. U+2066…U+2069: the @ stays at its left on
 * an RTL canvas.
 * @param {Ctx} ctx @param {Story} story @param {{ weight: number, max: number, width: number, face?: string }} o
 * @returns {{ handle: Line, sign: number }} */
export function handleOnSign(ctx, story, { weight, max, width, face }) {
  const tag = `@${story.handle}`;
  const size = sizeFor(ctx, [tag], { weight, max, min: 30, width, face }) || 30;
  return {
    handle: { text: `\u2066${tag}\u2069`, x: MID, y: SIGN_Y + size * 0.34, size, weight, face },
    sign: widthOf(ctx, tag, { weight, size, face }) + 110,
  };
}

/** Where every word of a poster goes. @param {Ctx} ctx @param {Story} story @param {Spec} spec @returns {Layout} */
export function posterWords(ctx, story, spec) {
  const { kicker, width, face = FACE, weight = 900, small, place, under, lean = 0 } = spec;
  const kickerWidth = widthOf(ctx, story.kicker, { weight: 600, size: 42 });
  const { size, lines } = nameLines(ctx, story.name, { ...spec, width, weight, face });
  const rows = place ? place(size, lines.length) : lines.map((_, i) => kicker + 38 + size * (0.8 + i * 1.04));
  const name = lines.map((text, i) => ({ text, x: MID, y: rows[i], size, weight, face }));
  const metaWeight = small ? weight : 600;
  const meta = placeAndFood(ctx, story, { width: spec.metaWidth, face: small, weight: metaWeight });
  return {
    kicker: { text: story.kicker, x: MID - 38, y: kicker, size: 42, weight: 600 },
    mark: { x: MID + kickerWidth / 2 + 33, y: kicker - 17 },
    name,
    meta: { ...meta, x: MID, y: spec.metaY || rows[lines.length - 1] + under + size * lean, weight: metaWeight, face: small },
    ...handleOnSign(ctx, story, { weight: small ? weight : 700, max: 58, width: spec.handleWidth || 800, face: small }),
  };
}

/** U+2068…U+2069: a line in Latin letters keeps its own direction, so «Joe's Co.»
 * does not start with its full stop. @param {string} text */
export const isolated = (text) => `\u2068${text}\u2069`;

/** @param {Ctx} g @param {Line[]} lines @param {Point} [off] */
export function writeLines(g, lines, [dx, dy] = [0, 0]) {
  g.textAlign = "center";
  g.direction = "rtl";
  g.globalAlpha = 1;
  for (const { text, x, y, size, weight, face = FACE } of lines) {
    g.font = `${weight} ${size}px ${face}`;
    g.fillText(isolated(text), x + dx, y + dy);
  }
}

/** Lines in one colour. @param {Ctx} g @param {string} color @param {Line[]} lines */
export function inkLines(g, color, lines) {
  g.fillStyle = color;
  writeLines(g, lines);
}

/** The line over the name, with our mark beside it.
 * @param {Ctx} g @param {Layout} at @param {string} color @param {boolean} [onDark] */
export function writeKicker(g, at, color, onDark = false) {
  inkLines(g, color, [at.kicker]);
  drawMark(g, at.mark.x, at.mark.y, 110, onDark ? undefined : LOGO_PETALS);
}
