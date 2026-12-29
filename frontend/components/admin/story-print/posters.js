// @ts-check
/**
 * Module:   posters
 * Purpose:  The story posters (MEH-4467), after the designs Sapir chose on
 *           29/12/2026: stripes with a paper label, food that fills the page and
 *           a postage stamp here; the crate label, the sketchbook and the painted
 *           poster in files of their own.
 * Does NOT: load the photo or the letters, or choose the design
 *           (components/admin/tagged-story-draw.js).
 * Related:  poster-kinds.js (what each business gets), words.js (the words).
 */

import { drawCover } from "@/components/StoryCardCanvas";
import { H, TAU, W } from "./print-kit";
import { PAINTS, brushOn, oneInk, smooth } from "./poster-brush";
import { MID, inkLines, writeKicker } from "./words";

/** @typedef {import("./print-kit").Ctx} Ctx */
/** @typedef {import("./print-kit").Point} Point */
/** @typedef {import("./print-kit").Rng} Rng */
/** @typedef {import("./poster-brush").Brush} Brush */
/** @typedef {import("./poster-kinds").Kind} Kind */
/** @typedef {import("./words").Layout} Layout */
/** @typedef {{ g: Ctx, r: Rng, photo: any, at: Layout, kind: Kind }} Canvas */
/** @typedef {{ words: import("./words").Spec, fonts?: "hand" | "suez", draw: (o: Canvas) => void }} Poster */
/** Which of the seven goods (or the edge, -1), x, y, size, turn. @typedef {[number, number, number, number, number]} Spot */

/** @param {Ctx} g @param {Path2D} shape @param {any} photo @param {[number, number, number, number]} box centre and size */
export function photoIn(g, shape, photo, [x, y, w, h]) {
  g.save();
  g.clip(shape);
  drawCover(g, photo, x - w / 2, y - h / 2, w, h);
  g.restore();
}

/** The goods, back to front. @param {Brush} b @param {Kind} kind @param {Spot[]} spots */
function lay(b, kind, spots) {
  for (const [i, x, y, size, turn] of spots) b.at(x, y, size, turn, () => (i < 0 ? kind.edge : kind.goods[i])(b));
}

/** The painted label under the @handle. @param {number} width @returns {Path2D} */
export const tagShape = (width) =>
  smooth([[MID - width / 2, 1480], [MID, 1474], [MID + width / 2, 1480], [MID + width / 2 + 12, 1536], [MID + width / 2, 1594], [MID, 1599], [MID - width / 2, 1594], [MID - width / 2 - 12, 1536]]);

/** @param {Brush} b @param {Layout} at @param {string} ground @param {string} letters */
function writeHandle(b, at, ground, letters) {
  b.fill(tagShape(at.sign), ground);
  inkLines(b.g, letters, [at.handle]);
}

/* ── stripes and a paper label ── */

/** @type {Spot[]} */
const HEAP = [
  [-1, 70, 1130, 1.6, -0.35], [-1, 1010, 1120, 1.6, 0.35],
  [2, 100, 1360, 1.5, -0.15], [3, 990, 1350, 1.5, 0.12], [1, 325, 1455, 1.3, -0.08], [4, 775, 1450, 1.3, 0.2], [6, 548, 1440, 0.95, 0.12],
  [0, 82, 1640, 1.55, -0.16], [5, 1005, 1640, 1.5, 0.05],
  [3, 225, 1862, 1.45, 0.25], [6, 475, 1852, 1.2, 0.12], [0, 725, 1850, 1.5, 0.12], [2, 975, 1852, 1.4, 0.1],
];

/** @param {Canvas} o */
function stripes({ g, r, photo, at, kind }) {
  const b = brushOn(g, r, PAINTS);
  const { theme } = kind;
  g.fillStyle = PAINTS.cream;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 9; i += 1) {
    const x = i * 127 - 4;
    const ys = Array.from({ length: 18 }, (_, k) => k * 120 - 60);
    b.shape([...ys.map((y) => /** @type {Point} */ ([x + (r() - 0.5) * 9, y])), ...ys.reverse().map((y) => /** @type {Point} */ ([x + 64 + (r() - 0.5) * 9, y]))], theme.stripe);
  }
  lay(b, kind, [[1, 34, 66, 1.3, 0.2], [0, 1046, 74, 1.3, 0.3]]);
  // A hand-cut paper label.
  const label = new Path2D();
  const [x0, y0, w, h] = [96, 196, W - 192, 1190];
  const sides = [[x0, y0, w, 0], [x0 + w, y0, 0, h], [x0 + w, y0 + h, -w, 0], [x0, y0 + h, 0, -h]];
  sides.flatMap(([x, y, dx, dy]) => Array.from({ length: 9 }, (_, i) => [x + (dx * i) / 9, y + (dy * i) / 9])).forEach(([x, y], i) => {
    const [px, py] = [x + (r() - 0.5) * 6, y + (r() - 0.5) * 6];
    if (i) label.lineTo(px, py);
    else label.moveTo(px, py);
  });
  label.closePath();
  b.fill(label, PAINTS.white);
  /** @param {number} more */
  const oval = (more) => b.oval({ x: MID, y: 1005, rx: 345 + more, ry: 378 + more, wobble: 0.006, n: 20 });
  b.fill(oval(33), theme.ring);
  b.fill(oval(19), PAINTS.white);
  photoIn(g, oval(0), photo, [MID, 1005, 712, 778]);
  writeKicker(g, at, theme.ink);
  inkLines(g, theme.ink, [...at.name, at.meta]);
  lay(b, kind, HEAP);
  writeHandle(b, at, theme.ink, PAINTS.white);
}

/* ── food that fills the page; the photo is one of the pieces ── */

/** The frame round the photo, `k` of 4 large. @param {Brush} b @param {Kind["frame"]} frame @param {number} k @returns {Path2D} */
function frameShape(b, frame, k) {
  const [x, y] = [MID, 1045];
  /** @param {Point[]} pts @param {number} sx @param {number} sy @returns {Point[]} */
  const at = (pts, sx, sy) => pts.map(([px, py]) => [x + px * k * sx, y + py * k * sy]);
  if (frame === "tomato") return smooth(at([[0, -78], [45, -90], [92, -52], [100, 5], [78, 62], [25, 86], [-30, 86], [-82, 58], [-101, 2], [-90, -55], [-44, -90]], 1, 1.1));
  if (frame === "slice") return smooth(at([[-84, 100], [-86, 20], [-104, -26], [-92, -80], [-30, -102], [36, -102], [96, -78], [104, -24], [86, 20], [84, 100]], 1.1, 0.99));
  if (frame === "comb") {
    const path = new Path2D();
    at([[0, -108], [94, -54], [94, 54], [0, 108], [-94, 54], [-94, -54]], 1, 0.95).forEach(([px, py], i) => (i ? path.lineTo(px, py) : path.moveTo(px, py)));
    path.closePath();
    return path;
  }
  return b.oval({ x, y, rx: k * 98, ry: k * 98, wobble: 0.008, n: 16 });
}

/** @type {Spot[]} */
const PAGE = [
  [2, 60, 850, 2, -0.3], [3, 1020, 840, 2, 0.25], [1, 50, 1180, 2, 0.15], [0, 1040, 1190, 2.1, -0.12], [4, 90, 1500, 1.9, 0.3], [6, 1000, 1520, 1.95, -0.2],
  [3, 330, 1580, 1.8, 0.25], [2, 740, 1580, 1.8, -0.15], [0, 150, 1850, 2.05, 0.1], [1, 560, 1850, 2.05, 0.2], [5, 930, 1865, 1.9, -0.1],
];

/** @param {Canvas} o */
function foodPage({ g, r, photo, at, kind }) {
  const b = brushOn(g, r, PAINTS);
  const { theme, frame } = kind;
  g.fillStyle = theme.page;
  g.fillRect(0, 0, W, H);
  lay(b, kind, PAGE);
  b.fill(frameShape(b, frame, 4), { tomato: PAINTS.red, slice: PAINTS.crust2, comb: PAINTS.amber, round: theme.ring }[frame]);
  b.fill(frameShape(b, frame, 3.78), PAINTS.cream);
  photoIn(g, frameShape(b, frame, 3.6), photo, [MID, 1045, 790, 790]);
  if (frame === "tomato") b.calyx(MID, 740, 170);
  writeKicker(g, at, theme.ink);
  inkLines(g, theme.ink, [...at.name, at.meta]);
  writeHandle(b, at, theme.ink, PAINTS.cream);
}

/* ── a postage stamp in one ink ── */

/** @type {Spot[]} */
const ON_STAMP = [[2, 205, 1405, 1.4, -0.2], [3, 875, 1400, 1.4, 0.2], [1, 160, 1630, 1.4, 0.1], [4, 930, 1620, 1.35, 0.2], [0, 390, 1660, 1.5, -0.1], [6, 690, 1665, 1.45, 0.15]];

/** @param {Canvas} o */
function postageStamp({ g, r, photo, at, kind }) {
  const { ink } = kind.theme;
  const b = brushOn(g, r, oneInk(ink));
  const paper = b.C.cream;
  g.fillStyle = ink;
  g.fillRect(0, 0, W, H);
  g.fillStyle = paper;
  g.fillRect(56, 150, W - 112, 1620);
  const holes = new Path2D();
  /** @param {number} x @param {number} y */
  const hole = (x, y) => {
    holes.moveTo(x + 17, y);
    holes.arc(x, y, 17, 0, TAU);
  };
  for (let i = 0; i <= 20; i += 1) for (const y of [150, 1770]) hole(56 + (i * (W - 112)) / 20, y);
  for (let i = 0; i <= 34; i += 1) for (const x of [56, W - 56]) hole(x, 150 + (i * 1620) / 34);
  b.fill(holes, ink);
  const border = new Path2D();
  border.rect(112, 206, W - 224, 1508);
  writeKicker(g, at, ink);
  inkLines(g, ink, [...at.name, at.meta]);
  g.save();
  g.clip(border);
  const rays = new Path2D();
  for (let i = 0; i < 72; i += 1) {
    const [a, c] = [(i / 72) * TAU, (i / 72) * TAU + TAU / 144];
    [[a, 0], [a, 52], [c, 52], [c, 0]].forEach(([u, more], k) => {
      const [x, y] = [MID + Math.cos(u) * (336 + more), 1025 + Math.sin(u) * (376 + more)];
      if (k) rays.lineTo(x, y);
      else rays.moveTo(x, y);
    });
    rays.closePath();
  }
  b.fill(rays, ink);
  photoIn(g, b.oval({ x: MID, y: 1025, rx: 320, ry: 360, wobble: 0.004, n: 20 }), photo, [MID, 1025, 710, 790]);
  lay(b, kind, ON_STAMP);
  g.restore();
  g.strokeStyle = ink;
  g.lineWidth = 5;
  g.stroke(border);
  writeHandle(b, at, ink, paper);
}

/** @type {Poster[]} */
export const FLAT_POSTERS = [
  { words: { kicker: 296, one: 140, two: 78, width: 800, metaWidth: 780, under: 66 }, draw: stripes },
  { words: { kicker: 296, one: 160, two: 98, width: 930, metaWidth: 900, under: 68 }, draw: foodPage },
  { words: { kicker: 300, one: 140, two: 84, width: 760, metaWidth: 740, under: 66, handleWidth: 660 }, draw: postageStamp },
];
