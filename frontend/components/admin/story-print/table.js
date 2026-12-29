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
/** @typedef {{ cloth: (t: Tools) => Piece[], back: [Thing, Thing], front: [Thing, Thing, Thing] }} Table */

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

/** @param {number} k how light @param {Tones} ink @returns {Tones} */
const soft = (k, ink) => Object.fromEntries(Object.entries(ink).map(([name, tone]) => [name, tone * k]));

/** @type {Thing} A basket with three baguettes standing in it. */
const breadBasket = (x, b, s, t) => [...[-0.2, 0.02, 0.22].flatMap((at) => stamp("baguetteBread", x + at * s, b - s * 0.3, s * 0.8, t)), ...thing("basket")(x, b, s, t)];
/** @type {Thing} */
const jar = (x, b, s, t) => pickleJar(x, b, s * 0.8, t);
/** @type {Thing} */
const bigPumpkin = (x, b, s, t) => pumpkin(x, b - s * 0.3, s * 0.5, t);
/** At sunset there is no green ink. In the fields that is the hour; food has to
 * look like food, so here green is made of yellow and indigo.
 * @param {Tools} t @returns {Tools} */
const withGreens = (t) => (t.c.leaf.green ? t : { ...t, c: { ...t.c, leaf: { yellow: 1, indigo: 0.5 }, light: { yellow: 1, indigo: 0.2 }, lettuce: { yellow: 1, indigo: 0.3 } } });

/** The cloth is pale, so that the food on it is what one sees.
 * @type {Record<TableScene, Table>} */
const TABLES = {
  bread: { cloth: boards, back: [breadBasket, thing("bread", 0.8)], front: [thing("bread", 0.95), thing("croissant"), thing("croissant", 0.9)] },
  cakes: { cloth: ({ c }) => checks(soft(0.5, c.pale), soft(0.42, c.red)), back: [cake, thing("cupcake", 0.8)], front: [thing("cupcake", 0.85), thing("strawberry"), cake] },
  kitchen: { cloth: ({ c }) => checks(soft(0.6, c.crumb), soft(0.4, c.warm)), back: [pot, bigPumpkin], front: [thing("lemon"), thing("tomato"), thing("pottedPlant", 0.95)] },
  pickles: { cloth: boards, back: [jar, thing("pottedPlant", 0.8)], front: [thing("tomato", 0.85), thing("lemon"), jar] },
  drinks: { cloth: boards, back: [bottle, bottle], front: [thing("grapes", 0.9), thing("lemon"), thing("wineGlass")] },
  care: { cloth: ({ c }) => checks(soft(0.4, c.purpleLight), soft(0.4, c.purple)), back: [thing("pottedPlant", 0.9), thing("lotionBottle", 0.9)], front: [thing("candle", 0.8), thing("soap"), thing("candle")] },
  market: { cloth: ({ c }) => checks(soft(0.4, c.light), soft(0.4, c.leaf)), back: [thing("basket", 0.9), thing("pottedPlant", 0.9)], front: [thing("bread", 0.85), thing("lemon"), thing("tomato", 0.9)] },
};

/** Where they stand: [x, feet, size]. Two tall ones behind the sign, up against
 * the sky on both sides of the sun; three in front, no two sides alike. */
const BACK = [[164, 1552, 296], [938, 1534, 296]];
const FRONT = [[236, 1858, 230], [452, 1884, 150], [836, 1866, 262]];

/** @param {TableScene} scene @param {Tools} tools @returns {{ mid: Piece[], near: Piece[] }} */
export function laidTable(scene, tools) {
  const t = withGreens(tools);
  const { cloth, back, front } = TABLES[scene];
  return {
    mid: [],
    near: [
      ...cloth(t),
      { path: slab(-10, TABLE_Y - 4, W + 20, 9), ink: t.c.dark },
      ...BACK.flatMap(([x, b, s], i) => back[i](x, b, s, t)),
      ...FRONT.flatMap(([x, b, s], i) => front[i](x, b, s, t)),
    ],
  };
}

/** @param {string} scene @returns {scene is TableScene} */
export const isTable = (scene) => scene in TABLES;

/** Whether the table is bare wood, with no cloth. @param {TableScene} scene */
export const onBoards = (scene) => TABLES[scene].cloth === boards;
