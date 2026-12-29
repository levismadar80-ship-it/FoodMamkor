// @ts-check
/**
 * Module:   sketch
 * Purpose:  The story as a sketchbook page (MEH-4467): pen doodles of the goods,
 *           a hand-written name, and the photo inside two pen lines.
 * Does NOT: draw the doodles (poster-doodles.js) or load the hand-written letters
 *           (components/admin/tagged-story-draw.js).
 */

import { H, W } from "./print-kit";
import { smooth } from "./poster-brush";
import { DOODLES, PENS, SKETCH_PAPER, penOn } from "./poster-doodles";
import { photoIn } from "./posters";
import { MID, inkLines, writeKicker } from "./words";

/** @typedef {import("./print-kit").Point} Point */
/** @typedef {import("./poster-doodles").DoodleName} DoodleName */

const FACE = `"Story Hand", "Story Rubik", sans-serif`;
const TAG = "#FBD9E2";
const PHOTO_BOTTOM = 1436;

/** x, y, size, turn. The first four stand over the words, the last four under the
 * handle, and the rest beside the photo. @type {[number, number, number, number][]} */
const SPOTS = [
  [120, 120, 0.8, -0.2], [390, 104, 0.72, 0.1], [660, 110, 0.78, -0.15], [945, 130, 0.8, 0.25],
  [88, 470, 0.74, 0.2], [992, 470, 0.74, -0.2], [88, 800, 0.85, -0.12], [992, 790, 0.85, 0.15],
  [88, 1130, 0.85, 0.2], [992, 1120, 0.85, -0.18], [88, 1440, 0.85, -0.1], [992, 1440, 0.8, 0.2],
  [170, 1745, 1, 0.15], [425, 1740, 0.95, -0.2], [675, 1750, 0.95, 0.12], [915, 1745, 1, -0.15],
];
/** Which of the doodles stands where. */
const ORDER = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 3, 5, 0, 6, 2];
const NEAR = 480;
/** The doodle of every spot. A short list comes round again, so one that a
 * neighbour already has gives its place to the next. @param {DoodleName[]} doodles */
export function doodlesOnPage(doodles) {
  /** @type {DoodleName[]} */
  const page = [];
  SPOTS.forEach(([x, y], i) => {
    const near = page.filter((_, k) => Math.hypot(x - SPOTS[k][0], y - SPOTS[k][1]) < NEAR);
    const inTurn = doodles.map((_, k) => doodles[(ORDER[i] + k) % doodles.length]);
    page.push(inTurn.find((name) => !near.includes(name)) || inTurn[0]);
  });
  return page;
}
/** How wide the wide ones are: beside the photo there is room for 138. */
const WIDTHS = /** @type {Partial<Record<DoodleName, number>>} */ ({
  loaf: 240, croissant: 236, cheese: 212, pot: 216, lemon: 192, cake: 200, cup: 190, donut: 180, pretzel: 190, toast: 170, wheel: 190, steak: 192,
  sausage: 192, plate: 188, fried: 190, soap: 184, bee: 172, comb: 210, beer: 160, cabbage: 172, apple: 166, flower: 160, pomegranate: 160,
});
/** The long ones stand on their end there. */
const UPRIGHT = /** @type {Partial<Record<DoodleName, number>>} */ ({ peas: 1.2, pin: 1.25 });

/** @param {number} i @param {DoodleName} name @returns {[number, number]} size and turn */
function fitSpot(i, name) {
  const [x, , size, turn] = SPOTS[i];
  if (i < 4 || i > 11) return [size, turn];
  const upright = UPRIGHT[name];
  if (upright) return [0.66, x < MID ? upright : -upright];
  return [Math.min(size, 138 / (WIDTHS[name] || 138)), turn];
}

/** A rounded box, by hand. @param {number} y @param {number} a half its width @param {number} b half its height @returns {Point[]} */
const penBox = (y, a, b) => [
  [MID - a, y - b * 0.5], [MID - a * 0.99, y - b * 0.9], [MID - a * 0.86, y - b], [MID, y - b * 1.004], [MID + a * 0.86, y - b], [MID + a, y - b * 0.9],
  [MID + a * 1.004, y], [MID + a, y + b * 0.9], [MID + a * 0.86, y + b], [MID, y + b * 0.996], [MID - a * 0.86, y + b], [MID - a, y + b * 0.9],
];

/** @param {import("./posters").Canvas} o */
function sketchPage({ g, r, photo, at, kind }) {
  const p = penOn(g, r);
  g.fillStyle = SKETCH_PAPER;
  g.fillRect(0, 0, W, H);
  doodlesOnPage(kind.doodles).forEach((name, i) => {
    const [x, y] = SPOTS[i];
    const [size, turn] = fitSpot(i, name);
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.scale(size, size);
    DOODLES[name](p);
    g.restore();
  });
  writeKicker(g, at, PENS.b);
  // The name leans, with a quick line under it.
  const last = at.name[at.name.length - 1];
  g.save();
  g.translate(MID, last.y);
  g.rotate(-0.025);
  g.translate(-MID, -last.y);
  inkLines(g, PENS.r, at.name);
  const half = g.measureText(last.text).width / 2;
  p.pen([[-0.72, 0.32], [-0.2, 0.25], [0.3, 0.31], [0.76, 0.24]].map(([x, y]) => [MID + half * x, last.y + last.size * y]), PENS.p, 11);
  g.restore();
  inkLines(g, PENS.g, [at.meta]);
  const top = at.meta.y + 52;
  const [middle, tall] = [(top + PHOTO_BOTTOM) / 2, PHOTO_BOTTOM - top];
  photoIn(g, smooth(penBox(middle, 340, tall / 2)), photo, [MID, middle, 700, tall + 20]);
  p.pen(penBox(middle, 344, tall / 2 + 4), PENS.b, 9, true);
  p.pen(penBox(middle, 357, tall / 2 + 15), PENS.b, 5, true);
  const w = at.sign / 2;
  /** @type {Point[]} */
  const tag = [[MID - w, 1486], [MID, 1478], [MID + w, 1484], [MID + w + 10, 1536], [MID + w, 1590], [MID, 1596], [MID - w, 1590], [MID - w - 10, 1536]];
  p.wash(tag, TAG, 1);
  p.pen(tag, PENS.r, 7, true);
  inkLines(g, PENS.r, [at.handle]);
}

/** @type {import("./posters").Poster} */
export const SKETCH = {
  words: { kicker: 296, one: 190, two: 112, width: 690, metaWidth: 740, under: 66, lean: 0.3, weight: 800, face: FACE, small: FACE },
  fonts: "hand",
  draw: sketchPage,
};
