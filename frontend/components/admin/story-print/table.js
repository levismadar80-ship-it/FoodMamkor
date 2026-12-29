// @ts-check
/// <reference path="../../../types/browser-globals.d.ts" />
/**
 * Module:   table
 * Purpose:  The tagged story of a business that does not grow its food
 *           (MEH-4467, Sapir 29/12: the fields do not suit everyone). In place
 *           of the fields a laid table, with the sun coming up behind it.
 *           Nothing else stands there: Sapir turned the buildings down.
 * Does NOT: decide which business gets it (landscape.js sceneFor), or draw the
 *           sky, the photo, the sign or the words (../tagged-story-draw.js).
 */

import { bottle, cake, groundShadow, pickleJar, pot, pumpkin, stamp } from "./pieces";
import { W, H, curve, nib, oneShape, slab } from "./print-kit";

/** @typedef {import("./landscape").Piece} Piece */
/** @typedef {import("./landscape").Tones} Tones */
/** @typedef {import("./landscape").Tools} Tools */
/** @typedef {import("./print-kit").Point} Point */
/** @typedef {"bread"|"cakes"|"kitchen"|"pickles"|"drinks"|"care"|"market"} TableScene */
/** One thing on the table: where it stands and how big.
 * @typedef {(x: number, b: number, s: number, t: Tools) => Piece[]} Thing */
/** @typedef {{ cloth: (t: Tools) => Piece[], big: [Thing, Thing], small: Thing[] }} Table */

/** The table's far edge. */
export const TABLE_Y = 1396;

/* ── the table ── */

/** The i-th line that runs from the far edge to the viewer. @param {number} i @returns {Point[]} */
const away = (i) => [[W / 2 + i * 62, TABLE_Y], [W / 2 + i * 101, 1650], [W / 2 + i * 150, H + 20]];
/** How far down the k-th line across the table is: closer together far away. @param {number} k */
const across = (k) => TABLE_Y + 24 * k + 2.6 * k * k;

/** The strip between two lines that run away. @param {number} i @returns {Path2D} */
function strip(i) {
  const [left, right] = [curve(away(i), false), curve(away(i + 1), false).reverse()];
  const path = new Path2D();
  [...left, ...right].forEach(([x, y], n) => (n ? path.lineTo(x, y) : path.moveTo(x, y)));
  path.closePath();
  return path;
}

/** A checked cloth: stripes one way over stripes the other way. @param {Tones} ink @param {Tones} cross @returns {Piece[]} */
function checks(ink, cross) {
  const down = oneShape(...[-10, -8, -6, -4, -2, 0, 2, 4, 6, 8].map(strip));
  const bands = [0, 2, 4, 6, 8, 10].map((k) => slab(0, across(k), W, across(k + 1) - across(k)));
  return [{ path: down, ink }, ...bands.flatMap((path) => [{ path, ink, over: true }, { path: down, ink: cross, within: path }])];
}

/** Long boards with their grain. @param {Tools} t @returns {Piece[]} */
function boards({ r, c }) {
  const seams = [-9, -7, -5, -3, -1, 1, 3, 5, 7, 9].map((i) => nib(away(i), (u) => 1.6 + u * 3));
  const grain = Array.from({ length: 34 }, () => {
    const i = (r() - 0.5) * 17;
    const from = r() * 0.8;
    const line = curve(away(i), false).slice(Math.floor(from * 20), Math.floor(from * 20) + 5);
    return line.length > 2 ? nib(line, () => 1.5) : slab(0, 0, 0, 0);
  });
  return [{ path: oneShape(...grain), ink: c.wood }, { path: oneShape(...seams), ink: c.dark }];
}

/* ── what is on it ── */

/** @param {Parameters<typeof stamp>[0]} name @param {number} [k] its size next to the others @returns {Thing} */
const thing = (name, k = 1) => (x, b, s, t) => [groundShadow(x, b, s * k * 0.42, t), ...stamp(name, x, b, s * k, t)];

/** @type {Record<TableScene, Table>} */
const TABLES = {
  bread: {
    cloth: boards,
    big: [thing("bread", 0.95), (x, b, s, t) => [...[-0.2, 0.02, 0.22].flatMap((at) => stamp("baguetteBread", x + at * s, b - s * 0.3, s * 0.8, t)), ...thing("basket")(x, b, s, t)]],
    small: [thing("croissant"), thing("bread", 0.9), thing("croissant")],
  },
  cakes: {
    cloth: ({ c }) => checks(c.pale, c.red),
    big: [cake, cake],
    small: [thing("cupcake"), thing("strawberry", 0.7), thing("cupcake")],
  },
  kitchen: {
    cloth: ({ c }) => checks(c.crumb, c.warm),
    big: [pot, pot],
    small: [thing("tomato", 0.8), (x, b, s, t) => pumpkin(x, b - s * 0.3, s * 0.48, t), thing("bellPepper", 0.85)],
  },
  pickles: {
    cloth: boards,
    big: [(x, b, s, t) => pickleJar(x, b, s * 0.86, t), (x, b, s, t) => pickleJar(x, b, s * 0.86, t)],
    small: [(x, b, s, t) => pickleJar(x, b, s * 0.8, t), thing("bellPepper", 0.85), thing("tomato", 0.8)],
  },
  drinks: {
    cloth: boards,
    big: [bottle, bottle],
    small: [thing("wineGlass"), thing("grapes", 0.9), thing("lemon", 0.75)],
  },
  care: {
    cloth: ({ c }) => checks(c.purpleLight, c.purple),
    big: [thing("candle"), thing("lotionBottle")],
    small: [thing("soap", 0.8), thing("candle", 0.9), thing("pottedPlant")],
  },
  market: {
    cloth: ({ c }) => checks(c.light, c.leaf),
    big: [thing("basket"), thing("pottedPlant")],
    small: [thing("lemon", 0.8), thing("pottedPlant"), thing("lemon", 0.8)],
  },
};

/** Where the small things stand: [x, feet, size]. The sign is between them. */
const PLACES = [
  [70, 1486, 74], [182, 1472, 70], [898, 1472, 70], [1010, 1486, 74],
  [60, 1590, 100], [1022, 1590, 100],
  [402, 1866, 122], [540, 1884, 126], [680, 1866, 122],
];

/** @param {TableScene} scene @param {Tools} t @returns {{ mid: Piece[], near: Piece[] }} */
export function laidTable(scene, t) {
  const { cloth, big, small } = TABLES[scene];
  return {
    mid: [],
    near: [
      ...cloth(t),
      { path: slab(-10, TABLE_Y - 4, W + 20, 9), ink: t.c.dark },
      ...PLACES.flatMap(([x, b, s], i) => small[i % small.length](x, b, s, t)),
      ...big[0](168, 1868, 250, t),
      ...big[1](912, 1868, 250, t),
    ],
  };
}

/** @param {string} scene @returns {scene is TableScene} */
export const isTable = (scene) => scene in TABLES;

/** Whether the table is bare wood, with no cloth. @param {TableScene} scene */
export const onBoards = (scene) => TABLES[scene].cloth === boards;
