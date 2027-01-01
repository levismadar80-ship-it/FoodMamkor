// @ts-check
/**
 * Module:   gouache
 * Purpose:  The story as a painted poster (MEH-4467): brushed panels, goods in
 *           thick paint with hard cobalt shadows, and a painted name.
 * Does NOT: draw the goods (poster-food.js) or load the letters
 *           (components/admin/tagged-story-draw.js).
 */

import { H, TAU, W } from "./print-kit";
import { PAINTS, brushOn } from "./poster-brush";
import { newSheet } from "./crate";
import { photoIn } from "./posters";
import { MID, SIGN_Y, inkLines, writeKicker, writeLines } from "./words";

/** @typedef {import("./print-kit").Ctx} Ctx */
/** @typedef {import("./print-kit").Rng} Rng */
/** @typedef {import("./poster-brush").Brush} Brush */
/** @typedef {{ x: number, y: number, w: number, h: number }} Box */
/** `turn`: which way the brush went. @typedef {{ color: string, turn: number, light?: string, dark: string }} Coat */

const COBALT = "#2140A8";
const LIGHT = "#FFFFFF";
const EDGE = "#FBF5EA";
const PANEL = "#F8EFE2";
const PANEL_DARK = "#C7AE93";
const FRAME_BOTTOM = 1420;

/** Bristles: many thin lines along one stroke.
 * @param {Ctx} g @param {Rng} r @param {{ x: number, y: number, long: number, wide: number, turn: number, color: string, alpha: number }} o */
function bristle(g, r, { x, y, long, wide, turn, color, alpha }) {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.strokeStyle = color;
  g.lineCap = "round";
  for (let i = 0; i < wide / 2.4; i += 1) {
    const v = ((i * 2.4) / wide - 0.5) * wide;
    g.globalAlpha = Math.min(1, alpha * (0.25 + r()));
    g.lineWidth = 1 + r() * 2.6;
    g.beginPath();
    g.moveTo(-long / 2 + r() * long * 0.16, v);
    g.quadraticCurveTo(0, v + Math.sin(v) * 3 + (r() - 0.5) * 5, long / 2 - r() * long * 0.22, v + (r() - 0.5) * 4);
    g.stroke();
  }
  g.restore();
}

/** A box with torn sides. @param {Rng} r @param {Box} box @param {number} tear */
function rough(r, { x, y, w, h }, tear) {
  const path = new Path2D();
  /** @param {number} n @param {(u: number) => [number, number]} on */
  const side = (n, on) => {
    for (let i = 0; i < n; i += 1) {
      const [px, py] = on(i / n);
      path.lineTo(px + (r() - 0.5) * tear, py + (r() - 0.5) * tear);
    }
  };
  side(26, (u) => [x + w * u, y]);
  side(40, (u) => [x + w, y + h * u]);
  side(26, (u) => [x + w - w * u, y + h]);
  side(40, (u) => [x, y + h - h * u]);
  path.closePath();
  return path;
}

/** A brushed panel. @param {Brush} b @param {Path2D} path @param {Box} box @param {Coat} coat */
function brushed(b, path, { x, y, w, h }, { color, turn, light = LIGHT, dark }) {
  const { g, r } = b;
  b.fill(path, color);
  g.save();
  g.clip(path);
  for (let i = 0; i < (w * h) / 9000; i += 1) {
    bristle(g, r, { x: x + r() * w, y: y + r() * h, long: 220 + r() * 300, wide: 40 + r() * 70, turn: turn + (r() - 0.5) * 0.22, color: r() > 0.4 ? light : dark, alpha: 0.075 });
  }
  g.restore();
}

/** One thing in thick paint, over its cobalt shadow.
 * @param {Brush} b @param {import("./poster-brush").Food} food @param {{ x: number, y: number, size: number, turn: number }} o */
function painted(b, food, { x, y, size, turn }) {
  const { g, r } = b;
  const half = Math.ceil(215 * size);
  const sheet = newSheet(half * 2, half * 2);
  b.g = sheet.g;
  b.at(half, half, size, turn, () => food(b));
  b.g = g;
  const shadow = newSheet(half * 2, half * 2);
  shadow.g.drawImage(sheet.canvas, 0, 0);
  shadow.g.globalCompositeOperation = "source-in";
  shadow.g.fillStyle = COBALT;
  shadow.g.fillRect(0, 0, half * 2, half * 2);
  g.drawImage(shadow.canvas, x - half + 30 * size, y - half + 24 * size);
  sheet.g.globalCompositeOperation = "source-atop";
  /** A stroke that follows the round. @param {number} far @param {number} u @param {[number, number]} span @param {[string, number]} paint */
  const round = (far, u, [long, wide], [color, alpha]) =>
    bristle(sheet.g, r, {
      x: half + Math.cos(u) * far * size, y: half + Math.sin(u) * far * size, long: long * size, wide: wide * size, turn: u + TAU / 4 + (r() - 0.5) * 0.18, color, alpha,
    });
  // Shade low on the right, body strokes, light high on the left.
  for (let i = 0; i < 16; i += 1) round(66 + r() * 42, -0.35 + r() * 1.75, [96, 22], ["#5A1030", 0.2]);
  for (let i = 0; i < 14; i += 1) round(20 + r() * 70, r() * TAU, [80, 20], [r() > 0.4 ? "#FFE2A8" : "#8A2A20", 0.13]);
  for (let i = 0; i < 4; i += 1) round(66 + r() * 16, 3.5 + r() * 0.9, [66, 13], ["#FFF8E8", 0.5]);
  g.drawImage(sheet.canvas, x - half, y - half);
}

/** The name, with the marks of the brush in it. @param {Ctx} g @param {Rng} r @param {import("./words").Line[]} name @param {string} ink */
function paintedName(g, r, name, ink) {
  const sheet = newSheet(W, 720);
  sheet.g.fillStyle = ink;
  writeLines(sheet.g, name);
  sheet.g.globalCompositeOperation = "source-atop";
  for (let i = 0; i < 70; i += 1) {
    bristle(sheet.g, r, { x: r() * W, y: 320 + r() * 300, long: 190, wide: 26, turn: (r() - 0.5) * 0.3, color: r() > 0.5 ? LIGHT : "#220000", alpha: 0.17 });
  }
  g.drawImage(sheet.canvas, 0, 0);
}

/** @type {import("./posters").Spot[]} */
const GOODS = [
  [2, 118, 1340, 1.3, -0.2], [3, 955, 1325, 1.35, 0.2], [4, 300, 1440, 1.05, -0.35], [6, 800, 1445, 1.2, 0.2], [0, 135, 1650, 1.45, -0.1], [1, 945, 1650, 1.4, 0.15],
  [5, 400, 1745, 1.15, 0.1], [0, 690, 1748, 1.3, 0.12],
];

/** @param {import("./posters").Canvas} o */
function paintedPoster({ g, r, photo, at, kind }) {
  const b = brushOn(g, r, PAINTS);
  const { ground, ink, stripe } = kind.theme.paint;
  g.fillStyle = EDGE;
  g.fillRect(0, 0, W, H);
  const page = { x: 22, y: 24, w: W - 44, h: H - 48 };
  const sheet = rough(r, page, 14);
  brushed(b, sheet, page, { color: ground, turn: 1.45, dark: "#8A3550" });
  // A striped cloth under the goods.
  const cloth = new Path2D(`M22 1290 L1058 1230 V${H - 24} H22 Z`);
  g.save();
  g.clip(sheet);
  g.clip(cloth);
  const under = { x: 0, y: 1200, w: W, h: 700 };
  brushed(b, cloth, under, { color: PANEL, turn: 0.1, dark: PANEL_DARK });
  for (let i = 0; i < 8; i += 1) {
    const band = { x: 20 + i * 146, y: 1200, w: 72, h: 700 };
    brushed(b, rough(r, band, 12), band, { color: stripe, turn: 1.52, light: "#FFE0C0", dark: "#5A1A10" });
  }
  g.restore();
  const top = at.meta.y + 76;
  const frame = { x: 116, y: top - 34, w: 848, h: FRAME_BOTTOM - top + 68 };
  brushed(b, rough(r, frame, 12), frame, { color: PANEL, turn: 1.5, dark: PANEL_DARK });
  const middle = (top + FRAME_BOTTOM) / 2;
  photoIn(g, rough(r, { x: 150, y: top, w: 780, h: FRAME_BOTTOM - top }, 9), photo, [MID, middle, 800, FRAME_BOTTOM - top + 20]);
  for (const [i, x, y, size, turn] of GOODS) painted(b, kind.goods[i], { x, y, size, turn });
  writeKicker(g, at, ink);
  paintedName(g, r, at.name, ink);
  inkLines(g, ink, [at.meta]);
  const tag = { x: MID - at.sign / 2, y: SIGN_Y - 58, w: at.sign, h: 116 };
  const paper = rough(r, tag, 9);
  g.save();
  g.translate(12, 12);
  b.fill(paper, COBALT);
  g.restore();
  brushed(b, paper, tag, { color: PANEL, turn: 0.05, dark: PANEL_DARK });
  inkLines(g, ink, [at.handle]);
}

/** @type {import("./posters").Poster} */
export const GOUACHE = {
  words: { kicker: 296, one: 190, two: 112, width: 860, metaWidth: 800, under: 74, weight: 400, face: `"Story Suez", "Story Rubik", sans-serif` },
  fonts: "suez",
  draw: paintedPoster,
};
