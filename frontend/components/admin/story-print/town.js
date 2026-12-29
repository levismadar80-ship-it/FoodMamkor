// @ts-check
/// <reference path="../../../types/browser-globals.d.ts" />
/**
 * Module:   town
 * Purpose:  The tagged story of a business that does not grow its food
 *           (MEH-4467, Sapir 29/12: the fields do not suit everyone). In place
 *           of the fields a laid table, and behind it a street of shops, the
 *           homes of a neighbourhood, or market stalls.
 * Does NOT: decide which business gets it (landscape.js sceneFor), or draw the
 *           sky, the photo, the sign or the words (../tagged-story-draw.js).
 */

import { PAPER, SHADED, bottle, cake, groundShadow, house, pickleJar, pot, pumpkin, stamp } from "./pieces";
import { W, H, blob, curve, nib, oneShape, slab } from "./print-kit";

/** @typedef {import("./landscape").Piece} Piece */
/** @typedef {import("./landscape").Tones} Tones */
/** @typedef {import("./landscape").Tools} Tools */
/** @typedef {import("./print-kit").Point} Point */
/** @typedef {"bread"|"cakes"|"kitchen"|"pickles"|"drinks"|"care"|"market"} TownScene */
/** One thing on the table: where it stands and how big.
 * @typedef {(x: number, b: number, s: number, t: Tools) => Piece[]} Thing */
/** @typedef {{ behind: (t: Tools, lit: boolean) => Piece[], cloth: (t: Tools) => Piece[], big: [Thing, Thing], small: Thing[] }} Table */

/** The table's far edge; the buildings stand behind it. */
export const TABLE_Y = 1396;
const FLOOR = TABLE_Y + 12;

/* ── what is behind the table ── */

/** An awning: stripes, each ending in a round flap. @param {number} x @param {number} y @param {number} w @param {number} h @param {Tones} ink @param {Tools} t @returns {Piece[]} */
function awning(x, y, w, h, ink, { r, c }) {
  const n = Math.max(4, Math.round(w / 26));
  const stripe = w / n;
  const flaps = Array.from({ length: n }, (_, i) => oneShape(slab(x + i * stripe, y, stripe, h), blob(x + (i + 0.5) * stripe, y + h, stripe / 2, stripe * 0.42, r, 0.4, 10)));
  return [
    ...flaps.map((path, i) => ({ path, ink: i % 2 ? PAPER : ink })),
    { path: slab(x, y - 3, w, 6), ink: c.dark },
  ];
}

/** @param {number} x @param {number} w @param {number} h @param {Tones} wall @param {Tones} stripes @param {Tools} t @param {boolean} lit @returns {Piece[]} */
function shop(x, w, h, wall, stripes, t, lit) {
  const { c } = t;
  // Shops of different heights: the taller the house, the higher its awning.
  const [top, front] = [FLOOR - h, FLOOR - 84 - h * 0.13];
  const glass = lit ? c.sunny : SHADED;
  const windows = [0.16, 0.6].map((at) => slab(x + w * at, top + 24, w * 0.22, h - 186));
  return [
    { path: slab(x, top, w, h), ink: wall },
    { path: slab(x - 5, top - 9, w + 10, 12), ink: c.dark },
    ...(h > 185 ? [{ path: oneShape(...windows), ink: glass }, { path: oneShape(...windows), ink: c.dark, line: 3 }] : []),
    { path: slab(x + w * 0.08, front + 24, w * 0.52, FLOOR - front - 44), ink: glass },
    { path: slab(x + w * 0.08, front + 24, w * 0.52, FLOOR - front - 44), ink: c.dark, line: 3 },
    { path: slab(x + w * 0.69, front + 24, w * 0.22, FLOOR - front), ink: c.wood },
    ...awning(x - 6, front - 14, w + 12, 34, stripes, t),
  ];
}

/** @param {Tools} t @param {boolean} lit @returns {Piece[]} */
function street(t, lit) {
  const { c } = t;
  /** @type {[number, number, number, Tones, Tones][]} */
  const shops = [
    [-30, 176, 330, c.crumb, c.red], [146, 150, 246, PAPER, c.leaf], [296, 164, 184, c.pale, c.warm], [460, 158, 144, PAPER, c.red],
    [618, 160, 176, c.crumb, c.leaf], [778, 150, 238, c.pale, c.red], [928, 190, 318, PAPER, c.warm],
  ];
  return shops.flatMap(([x, w, h, wall, stripes]) => shop(x, w, h, wall, stripes, t, lit));
}

/** A flat roof with a water heater, arched windows and a balcony with plants.
 * @param {number} x @param {number} w @param {number} h @param {Tones} wall @param {Tools} t @param {boolean} lit @returns {Piece[]} */
function flat(x, w, h, wall, { r, c }, lit) {
  const top = FLOOR - h;
  const windows = oneShape(
    ...[0.16, 0.6].flatMap((at) => [slab(x + w * at, top + 36, w * 0.24, 34), blob(x + w * (at + 0.12), top + 36, w * 0.12, w * 0.12, r, 0.4, 10)]),
  );
  const rail = Array.from({ length: 9 }, (_, i) => slab(x + w * 0.1 + i * w * 0.098, top + 92, 3, 24));
  return [
    { path: slab(x + w * 0.56, top - 30, w * 0.26, 16), ink: PAPER },
    { path: slab(x + w * 0.56, top - 30, w * 0.26, 16), ink: c.dark, line: 3 },
    { path: oneShape(slab(x + w * 0.6, top - 14, 4, 16), slab(x + w * 0.76, top - 14, 4, 16)), ink: c.dark },
    { path: slab(x, top, w, h), ink: wall },
    { path: slab(x - 4, top - 5, w + 8, 9), ink: c.dark },
    { path: windows, ink: lit ? c.sunny : c.dark },
    { path: oneShape(...[0.18, 0.4, 0.62, 0.82].map((at) => blob(x + w * at, top + 90, w * 0.1, 11, r, 2, 8))), ink: c.leaf },
    { path: oneShape(...rail, slab(x + w * 0.08, top + 90, w * 0.84, 4), slab(x + w * 0.05, top + 114, w * 0.9, 7)), ink: c.dark },
  ];
}

/** @param {Tools} t @param {boolean} lit @returns {Piece[]} */
function homes(t, lit) {
  const { c } = t;
  return [
    ...flat(-20, 168, 300, PAPER, t, lit),
    ...flat(938, 170, 290, c.crumb, t, lit),
    ...flat(152, 150, 214, c.pale, t, lit),
    ...flat(782, 152, 224, PAPER, t, lit),
    ...house(312, FLOOR, 150, t, { roof: c.red, smoke: false, lit }),
    ...house(470, FLOOR, 128, t, { roof: c.warm, smoke: false, lit }),
    ...house(616, FLOOR, 146, t, { roof: c.red, smoke: false, lit }),
  ];
}

/** Stalls: a striped roof on poles over crates of fruit and vegetables.
 * @param {Tools} t @returns {Piece[]} */
function stalls(t) {
  const { r, c } = t;
  /** @type {[number, number, number, Tones][]} */
  const all = [[-40, 250, 232, c.red], [222, 214, 178, c.leaf], [446, 206, 158, c.warm], [662, 206, 178, c.red], [880, 246, 224, c.leaf]];
  const goods = [c.red, c.light, c.warm, c.purple, c.sunny];
  return all.flatMap(([x, w, h, roof], n) => {
    const top = FLOOR - h;
    const crates = [0, 1, 2].map((i) => x + 16 + (i * (w - 32)) / 3);
    const cw = (w - 32) / 3 - 6;
    return [
      { path: slab(x + 8, top + 20, w - 16, h), ink: SHADED },
      { path: oneShape(slab(x + 6, top, 8, h), slab(x + w - 14, top, 8, h)), ink: c.wood },
      ...crates.flatMap((cx, i) => [
        { path: oneShape(...[0.2, 0.5, 0.8].map((at) => blob(cx + cw * at, FLOOR - 54, cw * 0.19, 13, r, 1, 8))), ink: goods[(i + n) % goods.length] },
        { path: slab(cx, FLOOR - 50, cw, 60), ink: c.crust },
        { path: slab(cx, FLOOR - 50, cw, 60), ink: c.dark, line: 2.5 },
      ]),
      ...awning(x - 8, top, w + 16, 52, roof, t),
    ];
  });
}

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

/** @type {Record<TownScene, Table>} */
const TABLES = {
  bread: {
    behind: street, cloth: boards,
    big: [thing("bread", 0.95), (x, b, s, t) => [...[-0.2, 0.02, 0.22].flatMap((at) => stamp("baguetteBread", x + at * s, b - s * 0.3, s * 0.8, t)), ...thing("basket")(x, b, s, t)]],
    small: [thing("croissant"), thing("bread", 0.9), thing("croissant")],
  },
  cakes: {
    behind: street, cloth: ({ c }) => checks(c.pale, c.red),
    big: [cake, cake],
    small: [thing("cupcake"), thing("strawberry", 0.7), thing("cupcake")],
  },
  kitchen: {
    behind: homes, cloth: ({ c }) => checks(c.crumb, c.warm),
    big: [pot, pot],
    small: [thing("tomato", 0.8), (x, b, s, t) => pumpkin(x, b - s * 0.3, s * 0.48, t), thing("bellPepper", 0.85)],
  },
  pickles: {
    behind: stalls, cloth: boards,
    big: [(x, b, s, t) => pickleJar(x, b, s * 0.86, t), (x, b, s, t) => pickleJar(x, b, s * 0.86, t)],
    small: [(x, b, s, t) => pickleJar(x, b, s * 0.8, t), thing("bellPepper", 0.85), thing("tomato", 0.8)],
  },
  drinks: {
    behind: homes, cloth: boards,
    big: [bottle, bottle],
    small: [thing("wineGlass"), thing("grapes", 0.9), thing("lemon", 0.75)],
  },
  care: {
    behind: street, cloth: ({ c }) => checks(c.purpleLight, c.purple),
    big: [thing("candle"), thing("lotionBottle")],
    small: [thing("soap", 0.8), thing("candle", 0.9), thing("pottedPlant")],
  },
  market: {
    behind: stalls, cloth: ({ c }) => checks(c.light, c.leaf),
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

/** @param {TownScene} scene @param {Tools} t @param {boolean} lit @returns {{ mid: Piece[], near: Piece[] }} */
export function town(scene, t, lit) {
  const { behind, cloth, big, small } = TABLES[scene];
  return {
    mid: behind(t, lit),
    near: [
      ...cloth(t),
      { path: slab(-10, TABLE_Y - 4, W + 20, 9), ink: t.c.dark },
      ...PLACES.flatMap(([x, b, s], i) => small[i % small.length](x, b, s, t)),
      ...big[0](168, 1868, 250, t),
      ...big[1](912, 1868, 250, t),
    ],
  };
}

/** @param {string} scene @returns {scene is TownScene} */
export const isTown = (scene) => scene in TABLES;

/** Whether the table is bare wood, with no cloth. @param {TownScene} scene */
export const onBoards = (scene) => TABLES[scene].cloth === boards;
