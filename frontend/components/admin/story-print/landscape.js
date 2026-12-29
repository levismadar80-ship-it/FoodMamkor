// @ts-check
/// <reference path="../../../types/browser-globals.d.ts" />
/**
 * Module:   landscape
 * Purpose:  What stands in the fields of the tagged story, by what the business
 *           sells (MEH-4467, Sapir 29/12): rows of lettuce, an orchard, hives,
 *           olive trees, goats, wheat for bread, cakes among strawberries, pots
 *           among pumpkins, pickle jars, hens, cows, lavender, vines; or a
 *           village with anemones for everything else.
 * Does NOT: draw the hills, the sun, the sign or the words
 *           (components/admin/tagged-story-draw.js), or print (print-kit.js).
 *           The pieces for the kitchens, animals and herbs are in pieces.js.
 */

import { PAPER, SHADED, berryBush, cake, lavender, pickleJar, pot, pumpkin, stamp, vine } from "./pieces";
import { W, blob, slab, carve, curve, cut, oneShape, leaf, nib, outline, print, tip, TAU } from "./print-kit";

/** @typedef {import("./print-kit").Ctx} Ctx */
/** @typedef {import("./print-kit").Ink} Ink */
/** @typedef {import("./print-kit").Point} Point */
/** @typedef {import("./print-kit").Rng} Rng */
/** @typedef {"dawn"|"noon"|"dusk"} Time */
/** @typedef {"crops"|"orchard"|"honey"|"olives"|"goats"|"wheat"|"cakes"|"kitchen"|"pickles"|"hens"|"pasture"|"lavender"|"vineyard"|"village"} Scene */
/** @typedef {Partial<Record<Ink, number>>} Tones */
/** One cut shape. `line`: only its outline, that wide. `over`: printed on top of
 * what is there, without clearing it. `within`: kept inside another shape.
 * @typedef {{ path: Path2D, ink: Tones, line?: number, over?: boolean, within?: Path2D }} Piece */
/** @typedef {{ mid: Piece[], near: Piece[], air: Piece[] }} Props */
/** @typedef {{ r: Rng, c: Record<string, Tones> }} Tools */

/** The tones of each colour, for the inks each time of day has.
 * @type {Record<Time, Record<string, Tones>>} */
const COLORS = {
  dawn: {
    lettuce: { yellow: 1, green: 0.62 }, purpleLight: { pink: 0.3, indigo: 0.08 }, purple: { pink: 0.75, indigo: 0.35 },
    leaf: { green: 1, yellow: 0.5 }, light: { yellow: 1, green: 0.32 }, silver: { green: 0.5, indigo: 0.3 },
    dark: { indigo: 0.95, green: 0.7 }, warm: { orange: 1, pink: 0.35 }, sunny: { yellow: 1 }, red: { pink: 1, orange: 0.9 },
    wood: { orange: 0.75, indigo: 0.35 }, pale: { pink: 0.3 }, grape: { pink: 0.75, indigo: 0.35 },
  },
  noon: {
    lettuce: { yellow: 1, green: 0.8 }, purpleLight: { indigo: 0.2, orange: 0.12 }, purple: { indigo: 0.55, orange: 0.3 },
    leaf: { green: 1, yellow: 0.4 }, light: { yellow: 0.9, green: 0.5 }, silver: { green: 0.6, blue: 0.35 },
    dark: { indigo: 0.95, green: 0.7 }, warm: { orange: 1 }, sunny: { yellow: 1 }, red: { orange: 1 },
    wood: { orange: 0.85, indigo: 0.4 }, pale: { yellow: 0.35 }, grape: { indigo: 0.6, blue: 0.3 },
  },
  dusk: {
    lettuce: { pink: 0.75, yellow: 0.3, violet: 0.25 }, purpleLight: { violet: 0.4, pink: 0.25 }, purple: { violet: 0.9, pink: 0.3 },
    leaf: { indigo: 0.75, violet: 0.4 }, light: { pink: 0.55, yellow: 0.35 }, silver: { violet: 0.55, indigo: 0.25 },
    dark: { indigo: 1, violet: 0.7 }, warm: { orange: 1, pink: 0.3 }, sunny: { yellow: 1 }, red: { orange: 1, pink: 0.8 },
    wood: { orange: 0.6, indigo: 0.55 }, pale: { pink: 0.35 }, grape: { pink: 1 },
  },
};
/** The first category that has a landscape decides. @type {[RegExp, Scene][]} */
const SCENE_BY_CATEGORY = [
  [/דבש/, "honey"],
  [/שמן|שמנים|זית/, "olives"],
  [/גבינ|חלב/, "goats"],
  [/ירק/, "crops"],
  [/פירות/, "orchard"],
  [/לחם|לחמים/, "wheat"],
  [/עוג|שוקולד/, "cakes"],
  [/בישול|מוכנים/, "kitchen"],
  [/כבוש/, "pickles"],
  [/ביצים/, "hens"],
  [/בשר/, "pasture"],
  [/יין|משקאות/, "vineyard"],
  [/מרפא|תבלינ|סבונ|קוסמטיקה|נרות/, "lavender"],
];

const ANIMALS = new Set(["goats", "hens", "pasture"]);

/** Vegan cheese is in the dairy category too, so a vegan business gets no animals.
 * @param {string[]} categories @param {boolean} [vegan] @returns {Scene} */
export function sceneFor(categories, vegan = false) {
  for (const name of categories) {
    const scene = SCENE_BY_CATEGORY.find(([words]) => words.test(name))?.[1];
    if (scene && !(vegan && ANIMALS.has(scene))) return scene;
  }
  return "village";
}

/** @param {number} x @param {number} y @param {number} s @param {Tools} t @param {boolean} purple @returns {Piece[]} */
function lettuce(x, y, s, { r, c }, purple) {
  const [outer, inner] = purple ? [c.purple, c.purpleLight] : [c.lettuce, c.light];
  /** @param {number} n @param {number} far @param {number} size @param {Tones} ink */
  const leaves = (n, far, size, ink) => {
    const start = r() * TAU;
    return Array.from({ length: n }, (_, i) => {
      const a = start + (i / n) * TAU;
      const path = blob(x + Math.cos(a) * s * far, y + Math.sin(a) * s * far * 0.61, s * size, s * size * 0.8, r, s * 0.05, 8);
      return s > 11 ? [{ path, ink }, { path, ink: c.dark, line: Math.max(1.4, s * 0.045) }] : [{ path, ink }];
    }).flat();
  };
  return [
    { path: blob(x, y + s * 0.4, s * 1.2, s * 0.36, r), ink: c.dark },
    ...leaves(8, 0.68, 0.44, outer),
    ...leaves(6, 0.36, 0.36, inner),
    { path: blob(x, y - s * 0.03, s * 0.26, s * 0.21, r, s * 0.03, 7), ink: outer },
  ];
}

/** @param {number} x @param {number} b the ground @param {number} w @param {Tools} t @returns {Piece[]} */
function hive(x, b, w, { r, c }) {
  const h = w * 0.42;
  const lid = new Path2D();
  lid.moveTo(x - w * 0.58, b - h * 2 - 1);
  lid.lineTo(x - w * 0.5, b - h * 2 - w * 0.13);
  lid.lineTo(x + w * 0.5, b - h * 2 - w * 0.13);
  lid.lineTo(x + w * 0.58, b - h * 2 - 1);
  lid.closePath();
  return [
    { path: blob(x, b + w * 0.16, w * 0.66, w * 0.07, r), ink: c.dark },
    { path: oneShape(slab(x - w * 0.4, b - 2, w * 0.09, w * 0.16), slab(x + w * 0.31, b - 2, w * 0.09, w * 0.16)), ink: c.dark },
    { path: slab(x - w / 2, b - h, w, h), ink: c.sunny },
    { path: slab(x - w * 0.485, b - h * 2, w * 0.97, h - 3), ink: PAPER },
    { path: slab(x + w * 0.24, b - h * 2, w * 0.25, h * 2), ink: SHADED, over: true },
    { path: lid, ink: c.warm },
    { path: oneShape(slab(x - w * 0.22, b - h * 0.24, w * 0.44, h * 0.13), slab(x - w * 0.1, b - h * 1.72, w * 0.2, h * 0.1)), ink: c.dark },
  ];
}

/** A bee and the way it came. `d`: 1 flies right, -1 left.
 * @param {number} x @param {number} y @param {number} s @param {Tools} t @param {1 | -1} d @returns {Piece[]} */
function bee(x, y, s, { r, c }, d) {
  const wings = oneShape(blob(x - s * 0.12 * d, y - s * 0.62, s * 0.3, s * 0.46, r, 1, 8), blob(x + s * 0.32 * d, y - s * 0.55, s * 0.24, s * 0.38, r, 1, 8));
  const body = blob(x, y, s * 0.78, s * 0.46, r, 1);
  const stripes = oneShape(...[-0.32, 0.02, 0.36].map((at) => slab(x + s * at - s * 0.07, y - s * 0.42, s * 0.15, s * 0.84)));
  const way = oneShape(...[1, 2, 3, 4].map((i) => blob(x - d * s * (0.7 + i * 0.75), y + s * (0.32 - (i - 2) ** 2 * 0.14), 3.4, 3.4, r, 0.4, 7)));
  return [
    { path: way, ink: c.dark },
    { path: wings, ink: PAPER },
    { path: wings, ink: c.dark, line: 2.5 },
    { path: body, ink: c.sunny },
    { path: stripes, ink: c.dark, within: body },
    { path: body, ink: c.dark, line: 3 },
    { path: blob(x + d * s * 0.72, y, s * 0.27, s * 0.27, r, 1, 7), ink: c.dark },
  ];
}

/** An anemone; from far away only its head. @param {number} x @param {number} y @param {number} s @param {Tools} t @param {Tones} ink @returns {Piece[]} */
function anemone(x, y, s, { r, c }, ink) {
  const petals = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * TAU + r();
    return blob(x + Math.cos(a) * s * 0.42, y + Math.sin(a) * s * 0.34, s * 0.36, s * 0.32, r, 1.5, 7);
  });
  /** @type {Piece[]} */
  const stem = [
    { path: nib([[x, y], [x + s * 0.12, y + s], [x - s * 0.05, y + s * 2.1]], () => s * 0.09), ink: c.dark },
    { path: nib([[x, y + s * 1.6], [x + s * 0.5, y + s * 1.2], [x + s * 0.8, y + s * 0.85]], leaf(s * 0.17)), ink: c.dark },
  ];
  return [
    ...(s > 14 ? stem : []),
    { path: oneShape(...petals), ink },
    { path: blob(x, y, s * 0.27, s * 0.23, r, 1, 7), ink: PAPER },
    { path: blob(x, y, s * 0.18, s * 0.15, r, 1, 7), ink: c.dark },
  ];
}

/** @param {number} x @param {number} y @param {number} s @param {Tools} t @returns {Piece[]} */
function sunflower(x, y, s, { r, c }) {
  const petals = Array.from({ length: 17 }, (_, i) => {
    const a = (i / 17) * TAU + r() * 0.12;
    const [dx, dy] = [Math.cos(a) * s * (0.92 + r() * 0.16), Math.sin(a) * s * (0.92 + r() * 0.16)];
    return nib([[x + dx * 0.3, y + dy * 0.3], [x + dx * 0.7, y + dy * 0.7], [x + dx, y + dy]], leaf(s * 0.13));
  });
  return [
    { path: nib([[x, y], [x + s * 0.15, y + s * 1.4], [x, y + s * 3]], () => s * 0.1), ink: c.dark },
    { path: nib([[x + s * 0.1, y + s * 1.7], [x + s * 0.7, y + s * 1.2], [x + s * 1.15, y + s * 1.25]], leaf(s * 0.28)), ink: c.leaf },
    { path: nib([[x + s * 0.1, y + s * 2.1], [x - s * 0.6, y + s * 1.7], [x - s * 1.1, y + s * 1.8]], leaf(s * 0.28)), ink: c.leaf },
    { path: blob(x, y, s * 0.72, s * 0.72, r, 2, 14), ink: c.warm },
    { path: oneShape(...petals), ink: c.sunny },
    { path: blob(x, y, s * 0.44, s * 0.44, r, 2, 10), ink: c.dark },
    { path: blob(x - s * 0.05, y - s * 0.06, s * 0.2, s * 0.2, r, 1, 8), ink: c.warm },
  ];
}

/** Where the fruit hangs: [right, up], in tree heights. */
const FRUIT_FAR = [[-0.25, 0.6], [-0.02, 0.78], [0.2, 0.62], [0.02, 0.52], [0.34, 0.72]];
const FRUIT_NEAR = [[-0.36, 0.56], [-0.2, 0.72], [-0.05, 0.58], [-0.02, 0.86], [0.12, 0.7], [0.22, 0.54], [0.3, 0.78], [0.42, 0.62], [-0.24, 0.9], [0.08, 0.48]];

/** An olive tree, or a fruit tree. @param {number} x @param {number} b the ground @param {number} h @param {Tools} t @param {boolean} fruit @returns {Piece[]} */
function tree(x, b, h, { r, c }, fruit) {
  const near = h > 150;
  /** @param {number[][]} at @param {number} flat @param {number} amp */
  const crown = (at, flat, amp) => oneShape(...at.map(([dx, up, k]) => blob(x + dx * h, b - up * h, k * h, k * h * flat, r, h * amp, 11)));
  const trunk = oneShape(
    nib([[x - h * 0.05, b], [x + h * 0.05, b - h * 0.18], [x - h * 0.03, b - h * 0.34], [x + h * 0.06, b - h * 0.55]], (u) => h * 0.065 * (1 - u * 0.45)),
    nib([[x + h * 0.02, b - h * 0.26], [x + h * 0.13, b - h * 0.42], [x + h * 0.2, b - h * 0.6]], (u) => h * 0.035 * (1 - u * 0.4)),
  );
  /** @type {Piece[]} */
  const bare = [
    { path: blob(x + h * 0.05, b + h * 0.02, h * 0.4, h * 0.055, r), ink: c.dark },
    { path: trunk, ink: c.wood },
    { path: crown([[-0.3, 0.6, 0.24], [-0.12, 0.8, 0.27], [0.14, 0.84, 0.25], [0.33, 0.63, 0.23], [0.02, 0.6, 0.28]], 0.78, 0.03), ink: fruit ? c.leaf : c.silver },
    { path: crown([[-0.3, 0.68, 0.15], [-0.08, 0.9, 0.16], [0.2, 0.9, 0.12]], 0.6, 0.025), ink: c.light },
  ];
  if (fruit) {
    const size = h * (near ? 0.045 : 0.055);
    const spots = near ? FRUIT_NEAR : FRUIT_FAR;
    const all = oneShape(...spots.map(([dx, up]) => blob(x + dx * h, b - up * h, size, size, r, 1, 8)));
    if (!near) return [...bare, { path: all, ink: c.warm }];
    const shine = oneShape(...spots.map(([dx, up]) => blob(x + dx * h - h * 0.013, b - up * h - h * 0.014, h * 0.012, h * 0.01, r, 0.4, 6)));
    return [...bare, { path: all, ink: c.warm }, { path: all, ink: c.dark, line: 2.2 }, { path: shine, ink: PAPER }];
  }
  if (!near) return bare;
  const small = Array.from({ length: 26 }, () => {
    const [a, d] = [r() * TAU, Math.sqrt(r())];
    const [lx, ly] = [x + Math.cos(a) * d * h * 0.44, b - h * 0.7 + Math.sin(a) * d * h * 0.24];
    return nib([[lx - h * 0.035, ly + h * 0.02], [lx, ly], [lx + h * 0.04, ly - h * 0.018]], leaf(h * 0.012));
  });
  const olives = Array.from({ length: 9 }, () => blob(x + (r() - 0.5) * h * 0.7, b - h * (0.52 + r() * 0.3), h * 0.022, h * 0.029, r, 0.6, 7));
  return [...bare, { path: oneShape(...small, ...olives), ink: c.dark }];
}

/** An ear of wheat that leans in the wind. @param {number} x @param {number} b the ground @param {number} h @param {Tools} t @returns {Piece[]} */
function wheat(x, b, h, { r, c }) {
  const lean = h * (0.1 + r() * 0.16);
  const [hx, hy] = [x + lean, b - h];
  /** @type {Path2D[]} */
  const grains = [];
  const hairs = [];
  for (let i = 0; i < 5; i += 1) {
    const [gx, gy] = [hx + lean * 0.09 * i, hy - h * 0.072 * i];
    for (const side of [-1, 1]) {
      grains.push(nib([[gx, gy], [gx + side * h * 0.066, gy - h * 0.045], [gx + side * h * 0.056 + lean * 0.12, gy - h * 0.13]], leaf(h * 0.042)));
      hairs.push(nib([[gx + side * h * 0.04, gy - h * 0.09], [gx + side * h * 0.075 + lean * 0.2, gy - h * 0.24]], () => Math.max(0.8, h * 0.005)));
    }
  }
  grains.push(nib([[hx + lean * 0.42, hy - h * 0.3], [hx + lean * 0.5, hy - h * 0.36], [hx + lean * 0.58, hy - h * 0.42]], leaf(h * 0.03)));
  const ear = oneShape(...grains);
  return [
    { path: nib([[x, b], [x + lean * 0.3, b - h * 0.5], [hx, hy], [hx + lean * 0.4, hy - h * 0.28]], () => h * 0.011), ink: c.wood },
    { path: nib([[x + lean * 0.2, b - h * 0.35], [x - h * 0.12, b - h * 0.55], [x - h * 0.2, b - h * 0.42]], leaf(h * 0.03)), ink: c.wood },
    { path: oneShape(...hairs), ink: c.wood },
    { path: ear, ink: c.sunny },
    { path: ear, ink: c.wood, line: Math.max(1.2, h * 0.009) },
  ];
}

/** The outline of a goat that looks right: [right, up], in goat sizes. @type {Point[]} */
const GOAT = [
  [-0.62, 0.74], [-0.5, 0.84], [-0.2, 0.8], [0.1, 0.78], [0.34, 0.86], [0.46, 1.06], [0.52, 1.2], [0.6, 1.27], [0.72, 1.25], [0.92, 1.06], [0.95, 0.98],
  [0.88, 0.93], [0.74, 0.98], [0.68, 0.92], [0.62, 0.72], [0.52, 0.52], [0.3, 0.42], [-0.05, 0.38], [-0.4, 0.42], [-0.6, 0.5], [-0.66, 0.62],
];

/** @param {number} x @param {number} b the ground @param {number} s @param {Tools} t @param {1 | -1} d where it looks @returns {Piece[]} */
function goat(x, b, s, { r, c }, d) {
  /** @param {Point[]} pts @returns {Point[]} */
  const at = (pts) => pts.map(([dx, up]) => [x + dx * s * d, b - up * s]);
  /** @param {number} from @param {number} knee */
  const leg = (from, knee) => nib(at([[from, 0.55], [from + knee, 0.28], [from + knee * 0.5, 0]]), (u) => s * (0.075 - 0.035 * u));
  const front = oneShape(leg(-0.52, -0.06), leg(0.44, 0.02));
  const body = cut(at(GOAT), r, s * 0.012, 4);
  const line = Math.max(2, s * 0.022);
  const horns = oneShape(nib(at([[0.6, 1.24], [0.52, 1.46], [0.34, 1.56]]), tip(s * 0.045)), nib(at([[0.66, 1.25], [0.62, 1.5], [0.46, 1.64]]), tip(s * 0.045)));
  const brown = oneShape(
    nib(at([[0.6, 1.17], [0.48, 1.12], [0.38, 1.02]]), leaf(s * 0.07)),
    nib(at([[0.8, 0.97], [0.8, 0.86], [0.76, 0.76]]), tip(s * 0.05)),
    blob(x - s * 0.22 * d, b - s * 0.66, s * 0.24, s * 0.13, r, s * 0.02),
  );
  return [
    { path: blob(x, b, s * 0.78, s * 0.07, r), ink: c.dark },
    { path: oneShape(leg(-0.36, -0.04), leg(0.3, 0.05), nib(at([[-0.6, 0.72], [-0.74, 0.86], [-0.72, 0.98]]), leaf(s * 0.075))), ink: c.wood },
    { path: front, ink: PAPER },
    { path: front, ink: c.dark, line },
    { path: body, ink: PAPER },
    { path: body, ink: c.dark, line },
    { path: brown, ink: c.wood },
    { path: oneShape(horns, blob(x + s * 0.73 * d, b - s * 1.12, s * 0.022, s * 0.028, r, 0.5, 7)), ink: c.dark },
  ];
}

/** @param {number} x @param {number} b the ground @param {number} s @param {Tools} t @param {{ roof: Tones, smoke?: boolean, lit: boolean }} o @returns {Piece[]} */
function house(x, b, s, { r, c }, { roof, smoke, lit }) {
  const top = new Path2D();
  top.moveTo(x - s * 0.1, b - s * 0.6);
  top.lineTo(x + s * 0.22, b - s);
  top.lineTo(x + s * 0.86, b - s);
  top.lineTo(x + s * 1.1, b - s * 0.6);
  top.closePath();
  const puffs = [[0.78, 1.34, 0.09], [0.86, 1.53, 0.12], [0.76, 1.77, 0.15], [0.94, 2.02, 0.18]];
  return [
    ...(smoke ? [{ path: oneShape(...puffs.map(([dx, up, k]) => blob(x + s * dx, b - s * up, s * k * 1.25, s * k, r, 2, 8))), ink: PAPER }] : []),
    { path: slab(x + s * 0.7, b - s * 1.18, s * 0.13, s * 0.32), ink: c.wood },
    { path: slab(x, b - s * 0.62, s, s * 0.62), ink: PAPER },
    { path: slab(x + s * 0.72, b - s * 0.62, s * 0.28, s * 0.62), ink: SHADED },
    { path: top, ink: roof },
    { path: oneShape(slab(x + s * 0.18, b - s * 0.44, s * 0.16, s * 0.2), slab(x + s * 0.62, b - s * 0.4, s * 0.18, s * 0.4)), ink: lit ? c.sunny : c.dark },
  ];
}

/** The i-th furrow, from the far edge of the field to below the frame.
 * @param {number} i @returns {Point[]} */
export function furrow(i) {
  const x = 620 + i * 190;
  return [[620 + i * 26, 1385 + Math.abs(i) * 2], [620 + i * 60, 1470], [x * 0.9 + 60, 1700], [x * 1.4 - 200, 2000]];
}

/** Spread over the field with no rows and no clumps, larger as they come near.
 * @param {number} count @param {Rng} r @param {(k: number) => number} depth how far down, 0…1
 * @returns {Point[]} */
function scatter(count, r, depth) {
  return Array.from({ length: count }, (_, k) => [((k * 0.618034) % 1) * 1190 - 55 + (r() - 0.5) * 45, 1405 + depth(k / count) * 475]);
}

const ROWS = [1412, 1436, 1466, 1504, 1552, 1612, 1684, 1768, 1864];

/** One plant after another between the furrows, larger as they come near.
 * @param {(x: number, y: number, s: number, k: number) => Piece[]} plant @param {number[]} [rows] @returns {Piece[]} */
function planted(plant, rows = ROWS) {
  const between = Array.from({ length: 28 }, (_, k) => curve(furrow(k - 13.5), false));
  return rows.flatMap((y) =>
    between.flatMap((line, k) => {
      const [x] = line.find((p) => p[1] >= y) || line[0];
      return x < -70 || x > W + 70 ? [] : plant(x, y, 4 + (y - 1395) * 0.122, k);
    }),
  );
}

/** Whether a plant would show from under what stands in the two corners.
 * @param {number} x @param {number} y */
const inCorner = (x, y) => y > 1590 && (x < 330 || x > 750);

/** Each scene but its house: on the far hill (mid), in the field, in the air.
 * @type {Record<Scene, (t: Tools, ground: (x: number) => number, lit: boolean) => Partial<Props>>} */
const SCENES = {
  crops(t, ground) {
    /** @type {Piece[]} */
    const mid = [];
    for (let j = 0; j < 4; j += 1) {
      for (let i = 0; i < 7; i += 1) {
        const x = 235 + i * 74 + j * 20;
        const [y, s] = [ground(x) + 36 + j * 19, 9 + j * 2.4];
        mid.push({ path: blob(x, y + s * 0.3, s * 1.4, s * 0.9, t.r, 2, 8), ink: t.c.dark });
        mid.push({ path: blob(x, y - s * 0.1, s * 1.2, s * 0.8, t.r, 2, 8), ink: (i + j) % 3 ? t.c.lettuce : t.c.purple });
      }
    }
    const near = planted((x, y, s, k) => lettuce(x, y, s, t, k % 3 === 0));
    return { mid, near };
  },
  orchard: (t, ground) => trees(t, ground, true),
  olives: (t, ground) => trees(t, ground, false),
  honey(t, ground) {
    const mid = [[270, 48, 46], [352, 70, 54], [448, 56, 50], [556, 74, 56], [652, 58, 48]].flatMap(([x, d, s]) => hive(x, ground(x) + d, s, t));
    const flowers = [[372, 1775, 50], [468, 1830, 62], [606, 1800, 54], [712, 1850, 60], [1040, 1800, 54], [30, 1760, 44]];
    return {
      mid,
      near: [
        ...scatter(46, t.r, (u) => u ** 1.3 * 0.5).flatMap(([x, y], k) => anemone(x, y, 5 + (y - 1400) * 0.035, t, k % 3 ? t.c.red : t.c.light)),
        ...hive(168, 1836, 206, t),
        ...hive(908, 1800, 176, t),
        ...flowers.flatMap(([x, y, s]) => sunflower(x, y, s, t)),
      ],
      air: [...bee(330, 1662, 27, t, 1), ...bee(790, 1684, 24, t, -1), ...bee(110, 925, 22, t, 1), ...bee(990, 900, 20, t, -1)],
    };
  },
  goats(t, ground) {
    /** @type {[number, number, number, 1 | -1][]} */
    const herd = [[290, 52, 44, 1], [395, 68, 48, -1], [520, 58, 44, 1], [640, 72, 46, -1]];
    return {
      mid: herd.flatMap(([x, d, s, look]) => goat(x, ground(x) + d, s, t, look)),
      near: [
        ...scatter(40, t.r, (u) => u).flatMap(([x, y]) => anemone(x, y, 4 + (y - 1400) * 0.02, t, t.c.light)),
        ...goat(170, 1862, 190, t, 1),
        ...goat(925, 1850, 172, t, -1),
      ],
    };
  },
  wheat(t, ground, lit) {
    // Back to front, with a little of the field left between the rows.
    const rows = [[1418, 34, 30], [1452, 44, 36], [1500, 62, 46], [1566, 86, 62], [1650, 118, 80], [1762, 158, 98], [1880, 214, 122], [2010, 262, 146], [2150, 306, 168]];
    const near = rows.flatMap(([y, h, gap], row) =>
      Array.from({ length: Math.ceil((W + 120) / gap) }, (_, i) =>
        wheat(-60 + i * gap + (row % 2) * gap * 0.5 + (t.r() - 0.5) * gap * 0.4, y + (t.r() - 0.5) * 16, h * (0.88 + t.r() * 0.24), t),
      ).flat(),
    );
    return { mid: SCENES.village(t, ground, lit).mid, near };
  },
  cakes: (t, ground, lit) => ({
    mid: SCENES.village(t, ground, lit).mid,
    near: [...planted((x, y, s) => (inCorner(x, y) ? [] : berryBush(x, y, s * 0.8, t))), ...cake(168, 1868, 250, t), ...cake(912, 1868, 250, t)],
  }),
  kitchen: (t, ground, lit) => ({
    mid: SCENES.village(t, ground, lit).mid,
    near: [...planted((x, y, s, k) => (k % 2 || inCorner(x, y) ? [] : pumpkin(x, y, s * 0.72, t))), ...pot(170, 1868, 250, t), ...pot(910, 1868, 250, t)],
  }),
  pickles: (t, ground, lit) => ({
    mid: SCENES.crops(t, ground, lit).mid,
    near: [...planted((x, y, s) => (inCorner(x, y) ? [] : lettuce(x, y, s, t, false))), ...pickleJar(158, 1872, 210, t), ...pickleJar(922, 1872, 210, t)],
  }),
  hens(t, ground) {
    /** @type {[number, number, number, 1 | -1][]} */
    const flock = [[280, 48, 46, 1], [382, 70, 52, -1], [505, 54, 46, 1], [625, 72, 50, -1]];
    /** @type {[number, number, number, 1 | -1][]} */
    const chicks = [[322, 1858, 62, 1], [402, 1812, 52, 1], [742, 1866, 62, -1], [668, 1818, 50, -1], [560, 1872, 56, 1]];
    return {
      mid: flock.flatMap(([x, d, s, look]) => stamp("rooster", x, ground(x) + d, s, t, look)),
      near: [
        ...scatter(40, t.r, (u) => u).flatMap(([x, y]) => anemone(x, y, 4 + (y - 1400) * 0.02, t, t.c.light)),
        ...stamp("rooster", 150, 1868, 262, t, 1),
        ...stamp("rooster", 930, 1868, 262, t, -1),
        ...chicks.flatMap(([x, y, s, look]) => stamp("babyChick", x, y, s, t, look)),
      ],
    };
  },
  pasture(t, ground) {
    /** @type {[number, number, number, 1 | -1][]} */
    const herd = [[285, 54, 50, 1], [400, 74, 56, -1], [530, 60, 50, 1], [650, 76, 54, -1]];
    return {
      mid: herd.flatMap(([x, d, s, look]) => stamp("cow", x, ground(x) + d, s, t, look)),
      near: [
        ...scatter(44, t.r, (u) => u).flatMap(([x, y], k) => anemone(x, y, 4 + (y - 1400) * 0.03, t, k % 3 ? t.c.light : t.c.sunny)),
        ...stamp("cow", 172, 1868, 262, t, 1),
        ...stamp("cow", 910, 1868, 262, t, -1),
      ],
    };
  },
  lavender: (t, ground, lit) => ({
    mid: SCENES.village(t, ground, lit).mid,
    near: planted((x, y, s) => lavender(x, y, s * 0.95, t), [...ROWS, 1960]),
  }),
  vineyard(t, ground, lit) {
    const back = [[60, 1470], [196, 1460], [332, 1455], [470, 1452], [610, 1452], [748, 1455], [884, 1460], [1022, 1470]];
    return {
      mid: SCENES.village(t, ground, lit).mid,
      near: [...back.flatMap(([x, b]) => vine(x, b, 92, t)), ...vine(158, 1885, 290, t), ...vine(925, 1885, 290, t)],
    };
  },
  village(t, ground, lit) {
    const homes = [[262, 74, 26], [352, 92, 50], [470, 70, 34], [566, 84, 56], [664, 66, 30]];
    return {
      mid: homes.flatMap(([x, s, d], i) => house(x, ground(x + s / 2) + d, s, t, { roof: i % 2 ? t.c.red : t.c.warm, smoke: i === 1, lit })),
      near: scatter(74, t.r, (u) => u ** 1.5).flatMap(([x, y]) => anemone(x, y, 5 + (y - 1395) * 0.092, t, t.r() > 0.15 ? t.c.red : t.c.light)),
    };
  },
};

/** @param {Tools} t @param {(x: number) => number} ground @param {boolean} fruit @returns {Partial<Props>} */
function trees(t, ground, fruit) {
  const mid = [[262, 40, 82], [345, 58, 92], [440, 46, 86], [530, 64, 96], [628, 50, 88], [706, 70, 92]];
  const near = [
    [60, 1462, 120], [196, 1450, 112], [330, 1446, 108], [470, 1444, 104], [610, 1444, 106], [748, 1446, 108], [884, 1452, 114], [1022, 1466, 124],
    [118, 1900, 320], [972, 1905, 330],
  ];
  return {
    mid: mid.flatMap(([x, d, h]) => tree(x, ground(x) + d, h, t, fruit)),
    near: near.flatMap(([x, b, h]) => tree(x, b, h, t, fruit)),
  };
}

const NO_SMOKE = new Set(["honey", "village", "wheat", "cakes", "kitchen", "lavender", "vineyard"]);

/** @param {Scene} scene @param {Time} time @param {Rng} r @param {(x: number) => number} ground the far hill's line @returns {Props} */
export function landscape(scene, time, r, ground) {
  const t = { r, c: COLORS[time] };
  const lit = time === "dusk";
  const { mid = [], near = [], air = [] } = SCENES[scene](t, ground, lit);
  // The nearest house: no smoke next to the hives or over the village's own.
  const home = house(770, ground(820) + 30, 104, t, { roof: t.c.red, smoke: !NO_SMOKE.has(scene), lit });
  return { mid: [...mid, ...home], near, air };
}

/** One ink's share of the pieces, on its plate. @param {Ctx} g @param {Ink} ink @param {Piece[]} pieces */
export function inkPieces(g, ink, pieces) {
  for (const { path, ink: tones, line, over, within } of pieces) {
    const tone = tones[ink];
    if (line) {
      if (tone) outline(g, path, line, tone);
      continue;
    }
    g.save();
    if (within) g.clip(within);
    if (!over) carve(g, path);
    if (tone) print(g, path, tone);
    g.restore();
  }
}
