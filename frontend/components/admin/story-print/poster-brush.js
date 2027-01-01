// @ts-check
/// <reference path="../../../types/browser-globals.d.ts" />
/**
 * Module:   poster-brush
 * Purpose:  The brush of the painted story posters (MEH-4467): blobs, lobes and
 *           strokes that look cut and painted by hand, in flat colours.
 * Does NOT: know what is painted (poster-food.js) or where (posters.js).
 * Related:  print-kit.js, the ink-by-ink print of the landscapes.
 */

import { TAU } from "./print-kit";

/** @typedef {import("./print-kit").Ctx} Ctx */
/** @typedef {import("./print-kit").Point} Point */
/** @typedef {import("./print-kit").Rng} Rng */
/** @typedef {"red"|"coral"|"orange"|"yellow"|"green"|"lime"|"pale"|"dark"|"cream"|"pink"|"hot"|"blue"|"purple"|"lilac"|"crust"|"crust2"|"crumb"|"hole"|"choc"|"white"|"amber"|"glass"} Paint */
/** @typedef {Record<Paint, string>} Paints */
/** @typedef {{ x: number, y: number, rx: number, ry: number, wobble?: number, n?: number, turn?: number }} Oval */
/** @typedef {ReturnType<typeof brushOn>} Brush */
/** One thing, drawn round 0,0 in a box of about ±110. @typedef {(b: Brush) => void} Food */

/** @type {Paints} */
export const PAINTS = {
  red: "#D8301F", coral: "#FA6450", orange: "#F7A128", yellow: "#FBC934", green: "#5C9C35", lime: "#CFE08B", pale: "#EDF0B8",
  dark: "#14572A", cream: "#FFF0CF", pink: "#F6A9B8", hot: "#E8447C", blue: "#2E5FC4", purple: "#5E2A63", lilac: "#A568A8",
  crust: "#C9722B", crust2: "#A3501C", crumb: "#FFDFA3", hole: "#EDB765", choc: "#5B2B1C", white: "#FFFAEE", amber: "#E88A12", glass: "#CFE3E6",
};

/** How dark each paint is in the one-ink stamp. @type {Paints & Record<Paint, any>} */
const DEPTH = /** @type {any} */ ({
  red: 0.78, coral: 0.35, orange: 0.5, yellow: 0.3, green: 0.62, lime: 0.3, pale: 0, dark: 1, cream: 0, pink: 0.28, hot: 0.85, blue: 0.9,
  purple: 0.95, lilac: 0.6, crust: 0.6, crust2: 1, crumb: 0.14, hole: 0.5, choc: 1, white: 0, amber: 0.55, glass: 0.16,
});

const STAMP_PAPER = [255, 248, 230];

/** The same paints as tones of one ink on cream paper. @param {string} ink #RRGGBB @returns {Paints} */
export function oneInk(ink) {
  const n = parseInt(ink.slice(1), 16);
  /** @param {any} depth */
  const tone = (depth) => {
    const parts = [16, 8, 0].map((bits, i) => Math.round(((n >> bits) & 255) * depth + STAMP_PAPER[i] * (1 - depth)));
    return `rgb(${parts.join(", ")})`;
  };
  return /** @type {Paints} */ (Object.fromEntries(Object.entries(DEPTH).map(([name, depth]) => [name, tone(depth)])));
}

/** A smooth closed shape through the points. @param {Point[]} p @returns {Path2D} */
export function smooth(p) {
  const q = new Path2D();
  const n = p.length;
  /** @param {number} i */
  const at = (i) => p[(i + n) % n];
  q.moveTo(...p[0]);
  for (let i = 0; i < n; i += 1) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    q.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]);
  }
  q.closePath();
  return q;
}

/** The outline of a stroke along a bend: thick in the middle, or (`lift`) from
 * thick to a point. @param {Point[]} pts start, bend, end @param {number} w @param {boolean} lift */
function strokeShape([a, b, c], w, lift) {
  /** @type {Point[]} */
  const left = [];
  /** @type {Point[]} */
  const right = [];
  /** @param {number} u @returns {Point} */
  const on = (u) => [(1 - u) ** 2 * a[0] + 2 * u * (1 - u) * b[0] + u * u * c[0], (1 - u) ** 2 * a[1] + 2 * u * (1 - u) * b[1] + u * u * c[1]];
  for (let i = 0; i <= 12; i += 1) {
    const u = i / 12;
    const [[x, y], [x1, y1], [x2, y2]] = [on(u), on(Math.max(0, u - 0.01)), on(Math.min(1, u + 0.01))];
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const k = w * (lift ? 1 - u * 0.92 : Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.88)) ** 0.7);
    const [nx, ny] = [((y2 - y1) / len) * k, ((x2 - x1) / len) * k];
    left.push([x - nx, y + ny]);
    right.unshift([x + nx, y - ny]);
  }
  return smooth([...left, ...right]);
}

/**
 * A brush on a canvas. `g` may be swapped, so a thing can be painted on a sheet
 * of its own first.
 * @param {Ctx} canvas @param {Rng} r @param {Paints} C
 */
export function brushOn(canvas, r, C) {
  const b = {
    g: canvas,
    r,
    C,
    /** @param {Path2D} path @param {string} color */
    fill(path, color) {
      b.g.fillStyle = color;
      b.g.fill(path);
    },
    /** @param {Point[]} pts @param {string} color */
    shape(pts, color) {
      b.fill(smooth(pts), color);
    },
    /** @param {Oval} oval @returns {Path2D} */
    oval({ x, y, rx, ry, wobble = 0.03, n = 12, turn = 0 }) {
      return smooth(
        Array.from({ length: n }, (_, i) => {
          const u = (i / n) * TAU;
          const k = 1 + (r() - 0.5) * 2 * wobble;
          const [X, Y] = [Math.cos(u) * rx * k, Math.sin(u) * ry * k];
          return /** @type {Point} */ ([x + X * Math.cos(turn) - Y * Math.sin(turn), y + X * Math.sin(turn) + Y * Math.cos(turn)]);
        }),
      );
    },
    /** @param {string} color @param {number} x @param {number} y @param {number} rx @param {number} [ry] @param {number} [turn] */
    dab(color, x, y, rx, ry = rx, turn = 0) {
      b.fill(b.oval({ x, y, rx, ry, turn, wobble: rx < 14 ? 0.1 : 0.025, n: rx < 14 ? 7 : 12 }), color);
    },
    /** A round shape with `n` soft lobes. @param {string} color @param {{ R: number, n: number, dip: number, squash?: number }} o */
    lobes(color, { R, n, dip, squash = 1 }) {
      b.shape(
        Array.from({ length: n * 4 }, (_, i) => {
          const u = (i / (n * 4)) * TAU;
          const k = R * (1 - dip * (0.5 + 0.5 * Math.cos(u * n))) * (1 + (r() - 0.5) * 0.03);
          return [Math.cos(u) * k, Math.sin(u) * k * squash];
        }),
        color,
      );
    },
    /** @param {string} color @param {Point[]} pts @param {number} w @param {boolean} [lift] */
    stroke(color, pts, w, lift = false) {
      b.fill(strokeShape(pts, w, lift), color);
    },
    /** @param {number} x @param {number} y @param {number} size @param {number} turn @param {() => void} draw */
    at(x, y, size, turn, draw) {
      b.g.save();
      b.g.translate(x, y);
      b.g.rotate(turn);
      b.g.scale(size, size);
      draw();
      b.g.restore();
    },
    /** The green star on a tomato or a strawberry. @param {number} x @param {number} y @param {number} s @param {string} [color] */
    calyx(x, y, s, color = C.dark) {
      for (let i = 0; i < 6; i += 1) {
        const u = (i / 6) * TAU + 0.3 + (r() - 0.5) * 0.4;
        const l = s * (0.8 + r() * 0.45);
        b.stroke(color, [[x, y], [x + Math.cos(u) * l * 0.6 + (r() - 0.5) * s * 0.3, y + Math.sin(u) * l * 0.45], [x + Math.cos(u) * l, y + Math.sin(u) * l * 0.7 + s * 0.12]], s * 0.17, true);
      }
      b.stroke(color, [[x, y + 2], [x + s * 0.06, y - s * 0.35], [x + s * 0.28, y - s * 0.62]], s * 0.12);
    },
    /** @param {number} x @param {number} y @param {number} l @param {number} turn */
    leaf(x, y, l, turn) {
      b.at(x, y, 1, turn, () => {
        b.shape([[0, 0], [l * 0.3, -l * 0.24], [l * 0.7, -l * 0.2], [l, 0], [l * 0.66, l * 0.18], [l * 0.28, l * 0.18]], C.dark);
        b.stroke(C.green, [[l * 0.06, 0], [l * 0.5, -l * 0.03], [l * 0.9, 0]], l * 0.018);
        for (const k of [0.3, 0.5, 0.7]) for (const d of [-1, 1]) b.stroke(C.green, [[l * k, 0], [l * (k + 0.06), d * l * 0.05], [l * (k + 0.12), d * l * 0.11]], l * 0.012);
      });
    },
  };
  return b;
}
