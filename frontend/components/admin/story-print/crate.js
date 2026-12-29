// @ts-check
/**
 * Module:   crate
 * Purpose:  The story as a fruit-crate label of the 1920s (MEH-4467, Sapir asked
 *           for one): airbrushed goods, rays, a name that swells to its sides on
 *           a thick shade, and the photo in a gold ring.
 * Does NOT: draw the goods (poster-food.js) or place the words (words.js).
 */

import { H, TAU, W } from "./print-kit";
import { PAINTS, brushOn } from "./poster-brush";
import { photoIn, tagShape } from "./posters";
import { isolated, FACE, MID, inkLines, writeKicker, writeLines } from "./words";

/** @typedef {import("./print-kit").Ctx} Ctx */
/** @typedef {import("./poster-brush").Brush} Brush */
/** @typedef {import("./posters").Canvas} Canvas */

const GOLD = "#E9B949";
const RED_FOLD = "#8A1B1B";
const EDGE = "#1A0D10";
const DISC_Y = 1010;
const RIBBON_Y = 650;
// The name stands in the middle of this band.
const NAME_Y = 458;
const NARROWEST = 0.92;

/** The unbent name: its height, and the line of each row on its sheet. @param {number} size @param {number} count */
const nameSheet = (size, count) => ({
  height: size * (1.15 + 1.12 * (count - 1)) + 40,
  rows: Array.from({ length: count }, (_, i) => 20 + size * (0.9 + 1.12 * i)),
});

/** Where the rows stand on the story, at its middle. @param {number} size @param {number} count */
function nameRows(size, count) {
  const { height, rows } = nameSheet(size, count);
  return rows.map((y) => NAME_Y + (y - height / 2) * NARROWEST);
}

/** @param {number} w @param {number} h @returns {{ canvas: HTMLCanvasElement, g: Ctx }} */
export function newSheet(w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w);
  canvas.height = Math.ceil(h);
  return { canvas, g: /** @type {Ctx} */ (canvas.getContext("2d")) };
}

/** @param {CanvasGradient} fade @param {[number, string][]} stops */
function stops(fade, stops) {
  for (const [at, color] of stops) fade.addColorStop(at, color);
  return fade;
}

/** The sky, the rays and the dark top the name stands on. @param {Ctx} g @param {Canvas["kind"]["theme"]["crate"]} colors */
function sky(g, { deep, sky: [near, mid, far] }) {
  g.fillStyle = stops(g.createRadialGradient(MID, DISC_Y, 200, MID, DISC_Y, 1000), [[0, near], [0.45, mid], [1, far]]);
  g.fillRect(0, 0, W, H);
  g.fillStyle = stops(g.createRadialGradient(MID, DISC_Y, 300, MID, DISC_Y, 1050), [[0, "rgba(255, 246, 210, 0.75)"], [1, "rgba(255, 240, 190, 0)"]]);
  for (let i = 0; i < 28; i += 1) {
    const a = (i / 28) * TAU;
    g.beginPath();
    g.moveTo(MID, DISC_Y);
    for (const u of [a, a + TAU / 56]) g.lineTo(MID + Math.cos(u) * 1400, DISC_Y + Math.sin(u) * 1400);
    g.fill();
  }
  g.fillStyle = stops(g.createLinearGradient(0, 190, 0, 830), [[0, deep], [0.62, deep], [1, `${deep}00`]]);
  g.fillRect(0, 190, W, 640);
}

/** @param {Ctx} g @param {any} photo @param {string} deep */
function goldRing(g, photo, deep) {
  /** @param {number} radius */
  const disc = (radius) => {
    const path = new Path2D();
    path.arc(MID, DISC_Y, radius, 0, TAU);
    return path;
  };
  g.save();
  g.shadowColor = "rgba(20, 8, 0, 0.45)";
  g.shadowBlur = 40;
  g.shadowOffsetY = 16;
  g.fillStyle = stops(g.createLinearGradient(MID - 380, DISC_Y - 380, MID + 380, DISC_Y + 380), [[0, "#FFF1B8"], [0.5, GOLD], [1, "#A8701C"]]);
  g.fill(disc(368));
  g.restore();
  g.fillStyle = deep;
  g.fill(disc(345));
  photoIn(g, disc(336), photo, [MID, DISC_Y, 676, 676]);
}

/** One thing, airbrushed: lit from the upper left, with a soft shadow.
 * @param {Brush} b @param {import("./poster-brush").Food} food @param {{ x: number, y: number, size: number, turn: number }} o */
function airbrush(b, food, { x, y, size, turn }) {
  const { g } = b;
  const half = Math.ceil(220 * size);
  const sheet = newSheet(half * 2, half * 2);
  b.g = sheet.g;
  b.at(half, half, size, turn, () => food(b));
  b.g = g;
  sheet.g.globalCompositeOperation = "source-atop";
  sheet.g.fillStyle = stops(sheet.g.createRadialGradient(half - 38 * size, half - 46 * size, 4 * size, half, half, 132 * size), [
    [0, "rgba(255, 250, 215, 0.55)"], [0.35, "rgba(255, 240, 190, 0.12)"], [0.62, "rgba(90, 20, 0, 0.08)"], [1, "rgba(45, 5, 15, 0.6)"],
  ]);
  sheet.g.fillRect(0, 0, half * 2, half * 2);
  g.save();
  g.shadowColor = "rgba(25, 5, 0, 0.5)";
  g.shadowBlur = 26;
  g.shadowOffsetX = 8;
  g.shadowOffsetY = 14;
  g.drawImage(sheet.canvas, x - half, y - half);
  g.restore();
}

/** The name on a thick shade, taller at its sides. @param {Ctx} g @param {Canvas["at"]} at @param {{ name: string, side: string }} colors */
function swellingName(g, { name }, colors) {
  const { size } = name[0];
  const { height, rows } = nameSheet(size, name.length);
  g.font = `${name[0].weight} ${size}px ${name[0].face}`;
  const width = Math.max(...name.map(({ text }) => g.measureText(text).width)) + 80;
  /** @param {string} color @param {number} [edge] */
  const layer = (color, edge = 0) => {
    const sheet = newSheet(width, height);
    const lines = name.map((line, i) => ({ ...line, x: sheet.canvas.width / 2, y: rows[i] }));
    sheet.g.fillStyle = color;
    writeLines(sheet.g, lines);
    if (edge) {
      sheet.g.lineJoin = "round";
      sheet.g.lineWidth = edge;
      sheet.g.strokeStyle = color;
      for (const line of lines) sheet.g.strokeText(isolated(line.text), line.x, line.y);
    }
    return sheet;
  };
  /** @param {HTMLCanvasElement} canvas @param {number} dx @param {number} dy */
  const bend = (canvas, dx, dy) => {
    const half = canvas.width / 2;
    for (let i = 0; i < canvas.width; i += 1) {
      const u = (i - half) / half;
      const tall = height * (NARROWEST + 0.2 * u * u);
      g.drawImage(canvas, i, 0, 1, canvas.height, MID - half + i + dx, NAME_Y - tall / 2 + dy + u * u * 14, 1.6, tall);
    }
  };
  const [edge, shade, face] = [layer(EDGE, 22), layer(colors.side, 16), layer(PAINTS.white)];
  for (let i = 22; i >= 0; i -= 1) bend((i > 19 ? edge : shade).canvas, -i * 0.7, i);
  face.g.globalCompositeOperation = "source-in";
  rows.forEach((y, i) => {
    const top = y - size * 0.95;
    // The last line's colour goes on under its descenders (ק, g).
    const tall = i === rows.length - 1 ? height - top : size * 1.12;
    face.g.save();
    face.g.beginPath();
    face.g.rect(0, top, width, tall);
    face.g.clip();
    face.g.fillStyle = stops(face.g.createLinearGradient(0, top + size * 0.2, 0, y + size * 0.05), [[0, "#FFFBE3"], [0.5, colors.name], [1, "#EE9A2E"]]);
    face.g.fillRect(0, top, width, tall);
    face.g.restore();
  });
  bend(face.canvas, 0, 0);
}

/** @param {Brush} b @param {Canvas["at"]} at @param {string} color */
function ribbon(b, { meta }, color) {
  b.g.font = `${meta.weight} ${meta.size}px ${FACE}`;
  const half = b.g.measureText(meta.text).width / 2 + 46;
  if (!meta.text) return;
  const [x0, x1, y] = [MID - half, MID + half, RIBBON_Y];
  b.fill(new Path2D(`M${x0 - 54} ${y - 18} h90 v76 h-90 l26 -38 Z M${x1 + 54} ${y - 18} h-90 v76 h90 l-26 -38 Z`), RED_FOLD);
  b.fill(new Path2D(`M${x0} ${y - 40} H${x1} V${y + 38} H${x0} Z`), color);
  inkLines(b.g, PAINTS.white, [meta]);
}

/** @type {import("./posters").Spot[]} */
const GOODS = [
  [2, 120, 1335, 1.45, -0.2], [3, 965, 1330, 1.45, 0.2], [4, 250, 1455, 1.2, -0.3], [6, 830, 1455, 1.3, 0.2], [1, 95, 1595, 1.5, 0.1], [0, 1000, 1605, 1.5, -0.1],
  [0, 330, 1690, 1.5, -0.12], [5, 790, 1700, 1.35, 0.15], [1, 560, 1715, 1.3, 0.2],
];

/** @param {Canvas} o */
function crateLabel({ g, r, photo, at, kind }) {
  const b = brushOn(g, r, PAINTS);
  const colors = kind.theme.crate;
  g.fillStyle = colors.deep;
  g.fillRect(0, 0, W, H);
  const label = new Path2D();
  label.rect(48, 190, W - 96, 1560);
  g.save();
  g.clip(label);
  sky(g, colors);
  goldRing(g, photo, colors.deep);
  for (const [i, x, y, size, turn] of GOODS) airbrush(b, kind.goods[i], { x, y, size, turn });
  g.restore();
  const inner = new Path2D();
  inner.rect(66, 208, W - 132, 1524);
  g.strokeStyle = GOLD;
  g.lineJoin = "round";
  for (const [path, width] of /** @type {[Path2D, number][]} */ ([[label, 10], [inner, 3]])) {
    g.lineWidth = width;
    g.stroke(path);
  }
  swellingName(g, at, colors);
  writeKicker(g, at, PAINTS.white, true);
  ribbon(b, at, colors.side);
  g.save();
  g.shadowColor = "rgba(20, 5, 0, 0.5)";
  g.shadowBlur = 20;
  g.shadowOffsetY = 8;
  b.fill(tagShape(at.sign), colors.deep);
  g.restore();
  inkLines(g, PAINTS.white, [at.handle]);
}

/** @type {import("./posters").Poster} */
export const CRATE = {
  words: { kicker: 296, one: 210, two: 100, width: 800, metaWidth: 690, under: 0, place: nameRows, metaY: RIBBON_Y + 14 },
  draw: crateLabel,
};
