// @ts-check
/// <reference path="../../../types/browser-globals.d.ts" />
/**
 * Module:   pieces
 * Purpose:  The things that stand in the tagged story, in the fields or on the
 *           table (MEH-4467, Sapir 29/12: more variety): a cake stand, a pot, a
 *           jar, a bottle, animals, lavender, a house.
 * Does NOT: decide which business gets which, or where they stand (landscape.js, table.js).
 */

import { FLUENT } from "./fluent-shapes";
import { blob, cut, leaf, nib, oneShape, slab } from "./print-kit";

/** @typedef {import("./landscape").Piece} Piece */
/** @typedef {import("./landscape").Tones} Tones */
/** @typedef {import("./landscape").Tools} Tools */
/** @typedef {import("./print-kit").Point} Point */

/** Paper: the shape is cleared and takes no ink. @type {Tones} */
export const PAPER = {};
export const SHADED = { indigo: 0.24 };

/** A shape and its dark outline. @param {Path2D} path @param {Tones} ink @param {Tools} t @param {number} line @returns {Piece[]} */
const lined = (path, ink, { c }, line) => [{ path, ink }, { path, ink: c.dark, line }];

/** One of Fluent's shapes, `s` high, its feet on `b`. `d`: 1 looks right, -1 left.
 * @param {keyof typeof FLUENT} name @param {number} x @param {number} b @param {number} s @param {Tools} t @param {1 | -1} [d] @returns {Piece[]} */
export function stamp(name, x, b, s, t, d = 1) {
  const k = s / 28;
  /** @type {Record<string, Tones>} */
  const tones = { ...t.c, paper: PAPER, shaded: SHADED };
  return FLUENT[name].flatMap((layer) => {
    const path = new Path2D();
    path.addPath(new Path2D(layer.d), { a: -d * k, b: 0, c: 0, d: k, e: x + 16 * d * k, f: b - 30 * k });
    const ink = tones[layer.tone];
    return layer.line && s > 30 ? lined(path, ink, t, Math.max(1.4, s * 0.014)) : [{ path, ink }];
  });
}

/** The shadow under what stands somewhere. @param {number} x @param {number} b @param {number} w @param {Tools} t @returns {Piece} */
export const groundShadow = (x, b, w, { r, c }) => ({ path: blob(x, b, w, w * 0.12, r), ink: c.dark });

/** A cake of two layers on a stand, strawberries on top. `s`: its width.
 * @param {number} x @param {number} b @param {number} s @param {Tools} t @returns {Piece[]} */
export function cake(x, b, s, t) {
  const { r, c } = t;
  const line = Math.max(2, s * 0.012);
  const top = b - s * 0.88;
  /** The icing: straight above, running down in drops. @type {Point[]} */
  const icing = [[x - s * 0.37, top], [x + s * 0.37, top]];
  for (let i = 0; i <= 10; i += 1) icing.push([x + s * (0.38 - i * 0.076), top + s * (i % 2 ? 0.21 : 0.1 + r() * 0.03)]);
  return [
    groundShadow(x, b, s * 0.34, t),
    ...lined(oneShape(nib([[x, b - s * 0.32], [x, b - s * 0.16], [x, b]], (u) => s * (0.035 + u * u * 0.16))), c.warm, t, line),
    ...lined(blob(x, b - s * 0.33, s * 0.54, s * 0.055, r, 1, 14), PAPER, t, line),
    ...lined(slab(x - s * 0.36, top + s * 0.04, s * 0.72, s * 0.5), c.wood, t, line),
    { path: slab(x - s * 0.36, b - s * 0.6, s * 0.72, s * 0.07), ink: PAPER },
    { path: slab(x + s * 0.2, top + s * 0.04, s * 0.16, s * 0.5), ink: SHADED, over: true },
    ...lined(cut(icing, r, 1, 6), c.pale, t, line),
    ...[-0.24, 0, 0.24].flatMap((at) => stamp("strawberry", x + at * s, top + s * 0.05, s * 0.25, t)),
  ];
}

/** A pot on a wooden trivet. `s`: its width. @param {number} x @param {number} b @param {number} s @param {Tools} t @returns {Piece[]} */
export function pot(x, b, s, t) {
  const { r, c } = t;
  const line = Math.max(2, s * 0.012);
  const rim = b - s * 0.6;
  /** @type {Point[]} */
  const body = [[x - s * 0.4, rim], [x + s * 0.4, rim], [x + s * 0.41, rim + s * 0.3], [x + s * 0.3, rim + s * 0.52], [x - s * 0.3, rim + s * 0.52], [x - s * 0.41, rim + s * 0.3]];
  /** @param {number} at */
  const steam = (at) => nib([[x + s * at, rim - s * 0.2], [x + s * (at + 0.07), rim - s * 0.32], [x + s * (at - 0.04), rim - s * 0.44], [x + s * (at + 0.04), rim - s * 0.58]], leaf(s * 0.028));
  return [
    groundShadow(x, b, s * 0.52, t),
    ...lined(slab(x - s * 0.36, b - s * 0.08, s * 0.72, s * 0.07), c.wood, t, line),
    ...[-0.45, 0.45].flatMap((at) => lined(blob(x + s * at, rim + s * 0.16, s * 0.08, s * 0.05, r, 1, 8), c.dark, t, line)),
    ...lined(cut(body, r, 1.5, 7), c.red, t, line),
    { path: nib([[x - s * 0.31, rim + s * 0.09], [x - s * 0.32, rim + s * 0.24], [x - s * 0.25, rim + s * 0.4]], leaf(s * 0.03)), ink: PAPER },
    ...lined(blob(x, rim - s * 0.03, s * 0.44, s * 0.075, r, 1, 12), c.warm, t, line),
    ...lined(blob(x, rim - s * 0.12, s * 0.07, s * 0.05, r, 1, 8), c.sunny, t, line),
    { path: oneShape(steam(-0.2), steam(0.03), steam(0.25)), ink: PAPER },
  ];
}

/** A jar of pickles with a cloth on its lid. `s`: its width. @param {number} x @param {number} b @param {number} s @param {Tools} t @returns {Piece[]} */
export function pickleJar(x, b, s, t) {
  const { r, c } = t;
  const line = Math.max(2, s * 0.013);
  const h = s * 1.12;
  /** @type {Point[]} */
  const glass = [[x - s * 0.3, b - h], [x + s * 0.3, b - h], [x + s * 0.44, b - h * 0.84], [x + s * 0.45, b - h * 0.1], [x + s * 0.38, b], [x - s * 0.38, b], [x - s * 0.45, b - h * 0.1], [x - s * 0.44, b - h * 0.84]];
  const jar = cut(glass, r, 1, 6);
  const cucumbers = [[-0.28, 0.02], [-0.09, -0.03], [0.1, 0.02], [0.29, -0.02]].map(([at, lean]) =>
    nib([[x + s * at, b - h * 0.08], [x + s * (at + lean), b - h * 0.42], [x + s * at, b - h * 0.76]], (u) => s * 0.085 * Math.sin(Math.PI * (0.1 + u * 0.8)) ** 0.4),
  );
  const warts = Array.from({ length: 22 }, (_, i) => blob(x + s * (-0.31 + (i % 4) * 0.195 + r() * 0.05), b - h * (0.16 + (i / 22) * 0.52), s * 0.012, s * 0.012, r, 0.3, 6));
  /** @type {Point[]} */
  const cloth = [[x - s * 0.33, b - h * 1.1], [x + s * 0.33, b - h * 1.1], [x + s * 0.42, b - h * 0.9], [x + s * 0.2, b - h * 0.94], [x, b - h * 0.89], [x - s * 0.2, b - h * 0.94], [x - s * 0.42, b - h * 0.9]];
  const lid = cut(cloth, r, 1, 5);
  const checks = oneShape(...[-0.3, -0.15, 0, 0.15, 0.3].map((at) => slab(x + s * at - s * 0.03, b - h * 1.12, s * 0.06, h * 0.3)));
  return [
    groundShadow(x, b, s * 0.56, t),
    { path: jar, ink: c.pale },
    ...cucumbers.flatMap((path) => lined(path, c.leaf, t, line * 0.8)),
    { path: oneShape(...warts), ink: c.dark },
    { path: nib([[x - s * 0.36, b - h * 0.76], [x - s * 0.38, b - h * 0.5], [x - s * 0.36, b - h * 0.24]], leaf(s * 0.028)), ink: PAPER },
    { path: jar, ink: c.dark, line },
    { path: lid, ink: PAPER },
    { path: checks, ink: c.red, within: lid },
    { path: lid, ink: c.dark, line },
  ];
}

/** @param {number} x @param {number} y @param {number} s @param {Tools} t @returns {Piece[]} */
export function pumpkin(x, y, s, t) {
  const { r, c } = t;
  const line = Math.max(1.2, s * 0.05);
  const ribs = [-0.62, 0.62, -0.3, 0.3, 0].map((at) => blob(x + at * s, y, s * 0.42, s * 0.62, r, s * 0.03, 10));
  return [
    { path: blob(x, y + s * 0.55, s * 1.2, s * 0.24, r), ink: c.dark },
    ...(s > 13 ? ribs.flatMap((path) => lined(path, c.warm, t, line)) : [{ path: oneShape(...ribs), ink: c.warm }]),
    { path: nib([[x, y - s * 0.5], [x + s * 0.06, y - s * 0.75], [x + s * 0.24, y - s * 0.9]], () => s * 0.09), ink: c.dark },
    { path: nib([[x + s * 0.1, y - s * 0.6], [x + s * 0.6, y - s * 0.85], [x + s * 1.05, y - s * 0.55]], leaf(s * 0.24)), ink: c.leaf },
  ];
}

/** A lavender bush: a fan of stems with flowers at their ends. @param {number} x @param {number} y @param {number} s @param {Tools} t @returns {Piece[]} */
export function lavender(x, y, s, { r, c }) {
  const stems = Array.from({ length: s > 20 ? 11 : 7 }, (_, i, all = s > 20 ? 10 : 6) => {
    const a = (i / all - 0.5) * 2;
    const [tx, ty] = [x + a * s * 1.05, y - s * (1.75 - a * a * 0.55) * (0.9 + r() * 0.2)];
    return { from: [x + a * s * 0.3, y], mid: [x + a * s * 0.75, (y + ty) / 2], to: [tx, ty], a };
  });
  /** @param {(typeof stems)[number]} st @param {number} u @returns {Point} */
  const along = ({ mid, to }, u) => [mid[0] + (to[0] - mid[0]) * u, mid[1] + (to[1] - mid[1]) * u];
  return [
    { path: blob(x, y, s * 0.95, s * 0.2, r), ink: c.dark },
    { path: oneShape(...stems.map((st) => nib([/** @type {Point} */ (st.from), /** @type {Point} */ (st.mid), /** @type {Point} */ (st.to)], () => Math.max(0.9, s * 0.03)))), ink: c.leaf },
    ...stems.map((st, i) => ({
      path: oneShape(...[0.1, 0.35, 0.6, 0.85, 1.1].map((u, n) => blob(...along(st, u), s * (0.14 - n * 0.018), s * 0.12, r, s * 0.015, 7))),
      ink: i % 3 ? c.purple : c.purpleLight,
    })),
  ];
}

/** A bottle with a cork and a label. `s`: its height. @param {number} x @param {number} b @param {number} s @param {Tools} t @returns {Piece[]} */
export function bottle(x, b, s, t) {
  const { r, c } = t;
  const line = Math.max(2, s * 0.012);
  /** @type {Point[]} */
  const glass = [[x - s * 0.07, b - s * 1.02], [x + s * 0.07, b - s * 1.02], [x + s * 0.075, b - s * 0.78], [x + s * 0.17, b - s * 0.62], [x + s * 0.18, b - s * 0.06], [x + s * 0.15, b], [x - s * 0.15, b], [x - s * 0.18, b - s * 0.06], [x - s * 0.17, b - s * 0.62], [x - s * 0.075, b - s * 0.78]];
  const label = slab(x - s * 0.175, b - s * 0.46, s * 0.35, s * 0.27);
  return [
    groundShadow(x, b, s * 0.3, t),
    ...lined(slab(x - s * 0.05, b - s * 1.1, s * 0.1, s * 0.1), c.crust, t, line),
    ...lined(cut(glass, r, 0.8, 5), c.leaf, t, line),
    { path: nib([[x - s * 0.11, b - s * 0.6], [x - s * 0.13, b - s * 0.34], [x - s * 0.12, b - s * 0.08]], leaf(s * 0.02)), ink: PAPER },
    ...lined(label, PAPER, t, line),
    { path: oneShape(...[[-0.05, 0.36], [0.05, 0.36], [0, 0.29]].map(([dx, up]) => blob(x + dx * s, b - up * s, s * 0.045, s * 0.045, r, 0.4, 8))), ink: c.grape },
  ];
}

/** @param {number} x @param {number} b the ground @param {number} s @param {Tools} t @param {{ roof: Tones, smoke?: boolean, lit: boolean }} o @returns {Piece[]} */
export function house(x, b, s, { r, c }, { roof, smoke, lit }) {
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
