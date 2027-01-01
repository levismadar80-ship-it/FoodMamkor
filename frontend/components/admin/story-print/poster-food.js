// @ts-check
/**
 * Module:   poster-food
 * Purpose:  What businesses sell, painted flat for the story posters
 *           (MEH-4467): each in a box of about ±110 round 0,0. Our own drawings.
 * Does NOT: choose what a business gets (poster-kinds.js) or place it (posters.js).
 * Related:  poster-brush.js (the brush and the paints), poster-doodles.js (the
 *           same goods as pen drawings).
 */

import { TAU } from "./print-kit";

/** @typedef {import("./poster-brush").Food} Food */
/** @typedef {import("./poster-brush").Brush} Brush */
/** @typedef {import("./poster-brush").Paint} Paint */
/** @typedef {import("./print-kit").Point} Point */

/** @param {number} n @param {(turn: number, i: number) => void} draw */
const around = (n, draw) => Array.from({ length: n }, (_, i) => draw((i / n) * TAU, i));

/* ── vegetables ── */

/** @type {(paint?: Paint) => Food} */
export const tomato = (paint = "red") => (b) => {
  b.shape([[0, -78], [45, -90], [92, -52], [100, 5], [78, 62], [25, 86], [-30, 86], [-82, 58], [-101, 2], [-90, -55], [-44, -90]], b.C[paint]);
  b.dab(b.C.cream, -62, -22, 9, 22, 0.35);
  b.dab(b.C.cream, -56, 18, 7, 8);
  b.dab(b.C.cream, 52, -46, 17, 10, 0.5);
  b.calyx(0, -72, 62);
};

/** @type {Food} */
export const heirloom = (b) => {
  b.lobes(b.C.orange, { R: 112, n: 9, dip: 0.13, squash: 0.86 });
  for (const u of [-2.5, -1.9, -0.9, -0.35, 0.5, 1.2, 2, 2.7]) {
    b.stroke(b.C.cream, [[Math.cos(u) * 46, Math.sin(u) * 38], [Math.cos(u) * 62, Math.sin(u) * 50], [Math.cos(u) * 84, Math.sin(u) * 68]], 6 + b.r() * 4);
  }
  b.calyx(0, -4, 50);
};

/** @type {Food} */
export const cutTomato = (b) => {
  b.lobes(b.C.red, { R: 112, n: 8, dip: 0.08, squash: 0.95 });
  b.lobes(b.C.coral, { R: 102, n: 8, dip: 0.08, squash: 0.95 });
  around(8, (u) => b.at(0, 0, 1, u + 0.2, () => {
    b.shape([[30, -5], [58, -20], [84, -16], [88, 4], [76, 20], [52, 13]], b.C.red);
    for (const [x, y] of [[56, -7], [70, -7], [79, 3], [66, 8]]) b.dab(b.C.yellow, x, y, 5, 2.6, 0.3);
  }));
};

/** @type {(paint?: Paint) => Food} */
export const pepper = (paint = "green") => (b) => {
  b.shape([[-20, -86], [30, -90], [78, -76], [92, -20], [76, 50], [48, 98], [12, 86], [-22, 102], [-62, 84], [-90, 20], [-88, -50], [-60, -84]], b.C[paint]);
  b.dab(b.C.cream, -58, -14, 9, 34, 0.12);
  b.dab(b.C.cream, -48, 42, 6, 10, 0.2);
  b.dab(b.C.cream, 46, -30, 8, 24, -0.15);
  b.stroke(b.C.dark, [[2, -80], [4, -110], [30, -128]], 15);
  b.dab(b.C.dark, 2, -80, 34, 12);
};

/** @type {Food} */
export const eggplant = (b) => {
  b.shape([[-20, -118], [22, -118], [48, -60], [76, 10], [78, 78], [30, 122], [-34, 120], [-78, 74], [-72, 6], [-46, -62]], b.C.purple);
  b.dab(b.C.cream, -42, 20, 9, 46, 0.12);
  b.dab(b.C.cream, -34, 84, 7, 10, 0.4);
  b.shape([[-30, -118], [0, -134], [34, -118], [50, -62], [22, -84], [4, -52], [-14, -84], [-46, -58]], b.C.dark);
  b.stroke(b.C.dark, [[0, -124], [4, -150], [26, -168]], 12);
};

/** @type {Food} */
export const cucumber = (b) => {
  b.dab(b.C.dark, 0, 0, 100, 97);
  b.dab(b.C.lime, 0, 0, 88, 85);
  b.lobes(b.C.pale, { R: 62, n: 3, dip: 0.22 });
  around(15, (u) => b.dab(b.C.green, Math.cos(u) * 40, Math.sin(u) * 40, 9, 3.6, u));
};

/** @type {Food} */
export const carrot = (b) => {
  for (const d of [-40, -14, 14, 42]) b.stroke(b.C.dark, [[d * 0.2, -62], [d * 0.7, -100], [d * 1.4, -134]], 13);
  b.shape([[-40, -66], [0, -76], [40, -66], [34, 0], [16, 70], [0, 132], [-16, 70], [-34, 0]], b.C.orange);
  for (const [x, y, w] of [[-34, -30, 26], [12, -4, 20], [-24, 30, 20], [2, 62, 12]]) b.stroke(b.C.crust2, [[x, y], [x + w / 2, y + 4], [x + w, y + 2]], 3);
  b.dab(b.C.cream, -18, -40, 6, 14, 0.1);
};

/** @type {Food} */
export const chili = (b) => {
  b.shape([[-30, -84], [16, -86], [30, -40], [26, 20], [60, 78], [104, 104], [40, 112], [-14, 76], [-40, 10], [-46, -48]], b.C.red);
  b.stroke(b.C.cream, [[-26, -44], [-24, 10], [8, 58]], 6);
  b.shape([[-38, -80], [-8, -100], [24, -82], [14, -66], [-8, -74], [-26, -62]], b.C.dark);
  b.stroke(b.C.dark, [[-8, -92], [-12, -118], [8, -138]], 9);
};

/** @type {Food} */
export const garlic = (b) => {
  b.stroke(b.C.crumb, [[0, -60], [2, -100], [12, -130]], 15);
  b.shape([[0, -76], [26, -46], [82, -4], [88, 52], [44, 88], [0, 80], [-44, 88], [-88, 52], [-82, -4], [-26, -46]], b.C.white);
  for (const x of [-46, -16, 16, 46]) b.stroke(b.C.lilac, [[x * 0.2, -56], [x * 1.3, 0], [x * 0.8, 72]], 3.4);
  for (const x of [-20, -8, 6, 18]) b.stroke(b.C.crust, [[x * 0.5, 80], [x, 90], [x * 1.2, 100]], 2.4);
};

/** @type {Food} */
export const onion = (b) => {
  b.dab(b.C.purple, 0, 0, 100, 96);
  for (const [k, paint] of /** @type {[number, Paint][]} */ ([[0.88, "white"], [0.72, "lilac"], [0.64, "white"], [0.48, "lilac"], [0.4, "white"], [0.24, "lilac"], [0.16, "white"]])) b.dab(b.C[paint], 0, 0, 100 * k, 96 * k);
};

/* ── fruit ── */

/** @type {(paint?: Paint) => Food} */
export const citrus = (paint = "yellow") => (b) => {
  b.dab(b.C[paint], 0, 0, 100, 98);
  b.dab(b.C.white, 0, 0, 88, 86);
  around(9, (u) => b.at(0, 0, 1, u, () => {
    b.shape([[12, 0], [44, -23], [76, -22], [81, 0], [76, 22], [44, 23]], b.C[paint]);
    b.stroke(b.C.cream, [[34, -4], [50, -10], [68, -10]], 3);
  }));
};

/** @type {(paint?: Paint) => Food} */
export const apple = (paint = "red") => (b) => {
  b.shape([[0, -62], [44, -84], [92, -52], [98, 6], [70, 70], [30, 96], [0, 86], [-30, 96], [-70, 70], [-98, 6], [-92, -52], [-44, -84]], b.C[paint]);
  b.dab(b.C.cream, -62, -16, 10, 28, 0.25);
  b.dab(b.C.cream, -54, 26, 6, 8);
  b.dab(b.C.dark, 0, -62, 24, 9);
  b.stroke(b.C.crust2, [[0, -58], [2, -92], [14, -118]], 8);
  b.leaf(8, -92, 70, -0.35);
};

/** @type {Food} */
export const pomegranate = (b) => {
  b.shape([[-24, -112], [-10, -94], [0, -116], [12, -94], [28, -110], [24, -76], [78, -48], [98, 10], [70, 74], [0, 98], [-70, 74], [-98, 10], [-78, -48], [-24, -76]], b.C.red);
  b.shape([[-60, -30], [0, -50], [60, -30], [72, 14], [48, 60], [0, 74], [-48, 60], [-72, 14]], b.C.crumb);
  for (const [x, y] of [[-40, -18], [-14, -28], [16, -26], [42, -14], [-52, 8], [-26, 2], [0, -4], [26, 4], [52, 12], [-40, 34], [-12, 26], [14, 28], [38, 36], [-18, 54], [8, 54]]) {
    b.dab(b.C.hot, x, y, 12, 14, b.r() * 2);
    b.dab(b.C.cream, x - 3, y - 4, 2.6, 4);
  }
};

/** @type {Food} */
export const cherry = (b) => {
  b.stroke(b.C.dark, [[-46, 20], [-30, -70], [30, -120]], 5);
  b.stroke(b.C.dark, [[50, 30], [50, -60], [30, -120]], 5);
  b.leaf(30, -116, 86, 0.35);
  b.dab(b.C.red, -48, 48, 48, 46);
  b.dab(b.C.hot, 52, 58, 48, 46);
  b.dab(b.C.cream, -64, 32, 6, 13, 0.5);
  b.dab(b.C.cream, 36, 42, 6, 13, 0.5);
};

/** @type {(k: number) => Point[]} */
const berryLine = (k) => /** @type {Point[]} */ ([[0, 104], [-46, 66], [-82, 4], [-78, -52], [-34, -76], [0, -64], [36, -76], [80, -50], [82, 6], [46, 68]].map(([x, y]) => [x * k, y * k]));

/** @type {Food} */
export const strawberry = (b) => {
  b.shape(berryLine(1), b.C.red);
  for (const [x, y] of [[-46, -34], [-10, -38], [30, -34], [-58, 0], [-24, 2], [12, 0], [50, 0], [-38, 36], [-4, 38], [30, 36], [-14, 68], [14, 68]]) b.dab(b.C.yellow, x, y, 4, 7);
  b.calyx(0, -66, 66, b.C.green);
};

/** @type {Food} */
export const cutBerry = (b) => {
  for (const [k, paint] of /** @type {[number, Paint][]} */ ([[1, "red"], [0.84, "coral"], [0.5, "cream"], [0.3, "coral"]])) b.shape(berryLine(k), b.C[paint]);
  b.calyx(0, -66, 60, b.C.green);
};

/** @type {Food} */
export const grapes = (b) => {
  b.leaf(4, -92, 96, -0.3);
  b.stroke(b.C.crust2, [[0, -60], [-4, -100], [-22, -126]], 8);
  for (const [x, y] of [[-62, -48], [-20, -56], [24, -54], [64, -42], [-44, -10], [0, -14], [44, -8], [-24, 28], [22, 30], [0, 68], [2, 104]]) {
    b.dab(b.C[b.r() > 0.35 ? "purple" : "lilac"], x, y, 27, 26);
    b.dab(b.C.cream, x - 9, y - 8, 4, 8, 0.5);
  }
};

/* ── bread ── */

/** @type {Food} */
export const loaf = (b) => {
  b.dab(b.C.crust, 0, 0, 132, 100);
  b.shape([[-104, -40], [-50, -82], [30, -88], [96, -50], [60, -60], [0, -66], [-60, -54]], b.C.orange);
  for (const x of [-74, -24, 26, 76]) {
    b.at(x, -6, 1, 0.32, () => {
      b.shape([[-15, -60], [4, -68], [18, -8], [10, 58], [-6, 56], [-20, 0]], b.C.crumb);
      b.stroke(b.C.crust2, [[-7, -50], [-10, 0], [-2, 48]], 4);
    });
  }
  for (let i = 0; i < 26; i += 1) b.dab(b.C.cream, (b.r() - 0.5) * 200, 30 + b.r() * 52, 3, 2.4);
};

/** @type {(k: number) => Point[]} */
const sliceLine = (k) => /** @type {Point[]} */ ([[-60, 104], [-70, 10], [-104, -26], [-92, -80], [-30, -102], [36, -102], [96, -78], [104, -24], [70, 10], [62, 104]].map(([x, y]) => [x * k, y * k]));

/** @type {Food} */
export const slice = (b) => {
  b.shape(sliceLine(1), b.C.crust2);
  b.shape(sliceLine(0.89), b.C.crumb);
  for (let i = 0; i < 22; i += 1) b.dab(b.C.hole, (b.r() - 0.5) * 110, -70 + b.r() * 150, 3 + b.r() * 8, 2 + b.r() * 5, b.r());
};

/** @type {Food} */
export const croissant = (b) => {
  const parts = [[-112, 44, 30, 44, 0.9], [-82, -4, 42, 58, 0.62], [-36, -38, 50, 70, 0.25], [22, -42, 52, 72, -0.15], [74, -12, 44, 62, -0.58], [110, 38, 30, 46, -0.95]];
  parts.forEach(([x, y, w, h, turn], i) => {
    b.dab(i % 2 ? b.C.orange : b.C.crust, x, y, w, h, turn);
    b.stroke(i % 2 ? b.C.crumb : b.C.orange, [[x - w * 0.35, y - h * 0.6], [x - w * 0.55, y], [x - w * 0.2, y + h * 0.55]], 6);
    b.stroke(b.C.crust2, [[x + w * 0.3, y - h * 0.55], [x + w * 0.5, y], [x + w * 0.2, y + h * 0.5]], 4);
  });
};

/** @type {Food} */
export const baguette = (b) => {
  b.shape([[-190, 10], [-150, -34], [0, -44], [150, -34], [190, 8], [150, 38], [0, 46], [-150, 40]], b.C.crust);
  for (const x of [-126, -66, -6, 54, 114]) b.at(x, -2, 1, 0.75, () => b.shape([[-10, -38], [6, -42], [16, 0], [8, 38], [-6, 38], [-14, 0]], b.C.crumb));
};

/** @type {Food} */
export const pretzel = (b) => {
  const { g } = b;
  g.lineCap = "round";
  g.lineJoin = "round";
  const knot = new Path2D("M-20 70 C 60 30 100 -20 70 -66 C 44 -98 6 -74 0 -40 C -6 -74 -44 -98 -70 -66 C -100 -20 -60 30 20 70");
  /** @type {[Path2D, number, Paint][]} */
  const lines = [[knot, 40, "crust2"], [knot, 27, "crust"], [new Path2D("M-88 -30 C -92 -70 -50 -90 -22 -66"), 6, "orange"]];
  for (const [path, width, paint] of lines) {
    g.lineWidth = width;
    g.strokeStyle = b.C[paint];
    g.stroke(path);
  }
  for (const [x, y] of [[-78, -10], [-66, -72], [-30, -74], [40, -80], [78, -50], [74, -2], [40, 42], [-36, 40], [-8, 58], [18, -68]]) b.dab(b.C.white, x, y, 5, 4);
};

/** @type {Food} */
export const wheat = (b) => {
  b.stroke(b.C.orange, [[0, 130], [6, 30], [0, -60]], 5);
  for (let i = 0; i < 6; i += 1) {
    for (const d of [-1, 1]) b.at(d * 8, 30 - i * 24, 1, -Math.PI / 2 + d * 0.55, () => b.shape([[0, 0], [18, -11], [42, 0], [18, 11]], i % 2 ? b.C.yellow : b.C.orange));
  }
};

/* ── sweets ── */

/** @param {Brush} b @param {number} x @param {number} y */
const sprinkle = (b, x, y) => b.dab([b.C.blue, b.C.yellow, b.C.green, b.C.white][Math.floor(b.r() * 4)], x, y, 9, 3.4, b.r() * 3);

/** @type {Food} */
export const cupcake = (b) => {
  b.shape([[-76, 14], [76, 14], [56, 108], [-56, 108]], b.C.hot);
  for (const x of [-46, -16, 14, 44]) b.stroke(b.C.pink, [[x * 1.25, 18], [x * 1.1, 60], [x * 0.9, 104]], 6);
  for (const [y, w, h] of [[6, 96, 34], [-34, 74, 34], [-70, 48, 30], [-100, 22, 20]]) b.dab(b.C.white, 0, y, w, h);
  for (const [y, w] of [[2, 70], [-38, 52]]) b.stroke(b.C.pink, [[-w, y + 8], [0, y + 30], [w, y + 4]], 4);
  b.dab(b.C.red, 6, -126, 20);
  b.dab(b.C.cream, -1, -132, 4, 6, 0.4);
  for (let i = 0; i < 14; i += 1) sprinkle(b, (b.r() - 0.5) * 130, -60 + b.r() * 70);
};

/** @type {(paint?: Paint) => Food} */
export const donut = (paint = "pink") => (b) => {
  b.dab(b.C.crust, 0, 6, 104, 98);
  b.lobes(b.C[paint], { R: 98, n: 9, dip: 0.07, squash: 0.94 });
  b.dab(b.C.crust2, 0, 2, 34, 30);
  b.dab(b.C.cream, 0, 8, 31, 25);
  around(24, (u) => {
    const k = 50 + b.r() * 32;
    sprinkle(b, Math.cos(u) * k, Math.sin(u) * k * 0.94);
  });
};

/** @type {Food} */
export const cakeSlice = (b) => {
  b.shape([[-110, -30], [-40, -76], [104, -52], [106, 66], [-104, 88]], b.C.choc);
  b.fill(new Path2D("M-108 -8 L106 -22 L106 4 L-107 22 Z M-107 40 L106 24 L106 44 L-105 62 Z"), b.C.pink);
  b.shape([[-114, -30], [-44, -82], [106, -58], [108, -30], [60, -22], [44, 4], [26, -18], [-10, -14], [-26, 14], [-44, -12], [-86, -6], [-100, 16]], b.C.pink);
  b.at(20, -92, 0.5, 0.1, () => strawberry(b));
};

/** @type {Food} */
export const cookie = (b) => {
  b.dab(b.C.crust, 0, 0, 98, 96);
  b.dab(b.C.orange, -4, -5, 86, 83);
  for (const [x, y] of [[-40, -40], [18, -50], [52, -8], [-8, 0], [-54, 18], [22, 42], [-22, 56], [60, 38]]) b.dab(b.C.choc, x, y, 12 + b.r() * 5, 11, b.r());
};

/* ── jars and bottles ── */

/** A jar with a lid. @param {Brush} b @param {string} inside @param {string} lid */
function glassJar(b, inside, lid) {
  b.shape([[-62, -70], [0, -74], [62, -70], [84, -40], [86, 40], [74, 104], [0, 110], [-74, 104], [-86, 40], [-84, -40]], b.C.glass);
  b.shape([[-70, -44], [0, -50], [70, -44], [76, 40], [66, 96], [0, 100], [-66, 96], [-76, 40]], inside);
  b.shape([[-68, -104], [0, -108], [68, -104], [72, -76], [0, -70], [-72, -76]], lid);
  for (const x of [-44, -16, 14, 42]) b.stroke(b.C.cream, [[x, -100], [x + 1, -88], [x, -78]], 2.6);
}

/** @param {number} R @returns {Point[]} */
const sixSides = (R) => Array.from({ length: 6 }, (_, i) => [Math.cos((i / 6) * TAU + TAU / 12) * R, Math.sin((i / 6) * TAU + TAU / 12) * R]);

/** @param {Brush} b @param {number} x @param {number} y @param {number} R @param {string} color */
function cell(b, x, y, R, color) {
  const path = new Path2D();
  sixSides(R).forEach(([px, py], i) => (i ? path.lineTo(x + px, y + py) : path.moveTo(x + px, y + py)));
  path.closePath();
  b.fill(path, color);
}

/** @type {Food} */
export const honeyJar = (b) => {
  glassJar(b, b.C.amber, b.C.red);
  b.dab(b.C.cream, 0, 30, 46, 42);
  cell(b, 0, 30, 24, b.C.orange);
  cell(b, 0, 30, 13, b.C.yellow);
  b.stroke(b.C.crumb, [[-58, -30], [-64, 20], [-56, 74]], 6);
};

/** @type {Food} */
export const honeycomb = (b) => {
  for (const [x, y] of [[-66, -58], [0, -58], [66, -58], [-99, 0], [-33, 0], [33, 0], [99, 0], [-66, 58], [0, 58], [66, 58]]) {
    cell(b, x, y, 40, b.C.crust);
    cell(b, x, y, 32, b.r() > 0.4 ? b.C.amber : b.C.yellow);
    b.dab(b.C.crumb, x - 10, y - 10, 5, 9, 0.6);
  }
  b.stroke(b.C.amber, [[34, 90], [36, 118], [30, 138]], 10);
};

/** @type {Food} */
export const dipper = (b) => {
  b.stroke(b.C.crust, [[0, 0], [2, 70], [0, 150]], 9);
  for (const [y, w] of [[-92, 32], [-66, 50], [-40, 58], [-14, 52], [10, 34]]) b.dab(b.C.crust2, 0, y, w, 14);
  b.shape([[-46, -96], [0, -118], [44, -92], [56, -40], [38, -52], [30, 20], [16, -34], [-6, 52], [-22, -30], [-44, 6], [-58, -46]], b.C.amber);
  b.stroke(b.C.crumb, [[-34, -84], [-40, -60], [-36, -38]], 6);
};

/** @type {Food} */
export const honeyBee = (b) => {
  for (const [x, turn] of [[-22, -0.5], [26, 0.4]]) b.dab(b.C.glass, x, -50, 28, 46, turn);
  b.dab(b.C.yellow, 0, 6, 82, 52);
  for (const x of [-22, 14, 48]) b.stroke(b.C.choc, [[x, -40], [x + 10, 6], [x, 52]], 11);
  b.dab(b.C.choc, -72, 4, 27, 29);
  b.dab(b.C.white, -80, -4, 6, 7);
  for (const d of [-1, 1]) b.stroke(b.C.choc, [[-80, -18], [-92, -44], [-96 + d * 16, -60]], 3.4);
};

/** A tall bottle. @param {Brush} b @param {string} glass @param {string} cap */
function tallBottle(b, glass, cap) {
  b.shape([[-20, -150], [20, -150], [22, -84], [54, -46], [58, 20], [54, 136], [0, 142], [-54, 136], [-58, 20], [-54, -46], [-22, -84]], glass);
  b.shape([[-24, -170], [24, -170], [24, -128], [0, -124], [-24, -128]], cap);
  b.stroke(b.C.cream, [[-40, -30], [-45, 0], [-42, 30]], 5);
}

/** @type {Food} */
export const oilBottle = (b) => {
  tallBottle(b, b.C.dark, b.C.crust);
  b.shape([[-52, 18], [0, 14], [52, 18], [52, 104], [0, 108], [-52, 104]], b.C.cream);
  b.dab(b.C.green, -8, 62, 17, 24, 0.4);
  b.leaf(4, 42, 42, -0.5);
};

/** @type {Food} */
export const wineBottle = (b) => {
  tallBottle(b, b.C.purple, b.C.red);
  b.shape([[-52, 18], [0, 14], [52, 18], [52, 104], [0, 108], [-52, 104]], b.C.cream);
  for (const [x, y] of [[-14, 46], [6, 44], [-4, 62], [14, 60], [5, 78]]) b.dab(b.C.purple, x, y, 11);
};

/** @type {Food} */
export const wineGlass = (b) => {
  b.stroke(b.C.glass, [[0, 0], [2, 60], [0, 118]], 9);
  b.dab(b.C.glass, 0, 122, 54, 12);
  b.shape([[-62, -122], [0, -116], [62, -122], [70, -50], [44, 6], [0, 24], [-44, 6], [-70, -50]], b.C.glass);
  b.shape([[-66, -66], [0, -60], [66, -66], [60, -26], [38, 2], [0, 14], [-38, 2], [-60, -26]], b.C.hot);
  b.dab(b.C.cream, -40, -84, 6, 24, 0.1);
};

/** @type {Food} */
export const beer = (b) => {
  b.g.lineWidth = 20;
  b.g.strokeStyle = b.C.glass;
  b.g.stroke(new Path2D("M60 -30 C 122 -40 122 62 58 54"));
  b.shape([[-70, -60], [70, -60], [64, 104], [0, 112], [-64, 104]], b.C.glass);
  b.shape([[-58, -40], [58, -40], [54, 94], [0, 100], [-54, 94]], b.C.orange);
  for (const x of [-30, 0, 30]) b.stroke(b.C.yellow, [[x, -14], [x, 30], [x, 78]], 8);
  for (const [x, y, k] of [[-52, -64, 28], [-16, -80, 34], [26, -76, 33], [58, -62, 25], [4, -58, 30]]) b.dab(b.C.white, x, y, k);
};

/** @type {Food} */
export const jarOfPickles = (b) => {
  glassJar(b, b.C.lime, b.C.orange);
  for (const [x, turn] of [[-42, 0.06], [-2, -0.08], [40, 0.05]]) {
    b.dab(b.C.green, x, 28, 20, 62, turn);
    for (const y of [-6, 22, 50]) b.dab(b.C.dark, x + (y % 3) * 4, y, 3.4);
  }
  b.stroke(b.C.dark, [[-60, 80], [0, 92], [60, 78]], 3);
};

/** @type {Food} */
export const beetJar = (b) => {
  glassJar(b, b.C.hot, b.C.blue);
  for (const [x, y] of [[-40, -10], [4, -20], [44, -4], [-26, 34], [22, 28], [-46, 70], [0, 72], [46, 66]]) {
    b.dab(b.C.purple, x, y, 21, 18, b.r());
    b.dab(b.C.pink, x, y, 9, 7);
  }
};

/** @type {Food} */
export const cabbage = (b) => {
  b.lobes(b.C.green, { R: 112, n: 7, dip: 0.12 });
  b.lobes(b.C.lime, { R: 90, n: 6, dip: 0.16 });
  b.lobes(b.C.pale, { R: 62, n: 5, dip: 0.2 });
  around(9, (u) => b.stroke(b.C.white, [[Math.cos(u) * 18, Math.sin(u) * 18], [Math.cos(u + 0.2) * 56, Math.sin(u + 0.2) * 56], [Math.cos(u) * 94, Math.sin(u) * 94]], 3.6));
  b.dab(b.C.lime, 0, 0, 20);
};

/* ── olives ── */

/** @type {(paint?: Paint) => Food} */
export const olive = (paint = "green") => (b) => {
  b.leaf(14, -70, 104, -0.35);
  b.leaf(4, -70, 90, -2.7);
  b.stroke(b.C.dark, [[0, -30], [4, -70], [20, -112]], 6);
  b.dab(b.C[paint], 0, 34, 62, 80, 0.12);
  b.dab(b.C.cream, -28, 8, 8, 24, 0.25);
  b.dab(b.C.red, 8, 98, 13, 10);
};

/* ── milk, eggs, meat ── */

/** @type {Food} */
export const cheeseWedge = (b) => {
  b.shape([[-116, 10], [60, -84], [112, -40], [112, -20], [-108, 26]], b.C.crumb);
  b.fill(new Path2D("M-116 14 L112 -34 L112 66 L-112 92 Z"), b.C.yellow);
  for (const [x, y, k] of [[-70, 52, 15], [-14, 30, 20], [36, 48, 12], [78, 6, 17], [82, 44, 9], [-36, 70, 8]]) b.dab(b.C.amber, x, y, k, k * 0.82);
};

/** @type {Food} */
export const cheeseRound = (b) => {
  b.dab(b.C.hole, 0, 26, 116, 74);
  b.dab(b.C.white, 0, -6, 116, 72);
  b.fill(new Path2D("M0 -6 L104 26 L62 58 Z"), b.C.hole);
  b.fill(new Path2D("M0 -6 L104 26 L104 56 L62 92 L62 56 Z"), b.C.crumb);
  for (const [x, y] of [[-60, -20], [-24, -44], [34, -46], [-40, 18], [-78, 6]]) b.dab(b.C.green, x, y, 7, 3, b.r() * 3);
};

/** @type {Food} */
export const milkBottle = (b) => {
  b.shape([[-28, -116], [28, -116], [30, -70], [60, -34], [62, 110], [0, 116], [-62, 110], [-60, -34], [-30, -70]], b.C.glass);
  b.shape([[-25, -84], [25, -84], [50, -26], [52, 102], [0, 106], [-52, 102], [-50, -26]], b.C.white);
  b.shape([[-36, -138], [36, -138], [34, -108], [0, -104], [-34, -108]], b.C.blue);
  b.shape([[-52, 20], [0, 16], [52, 20], [52, 62], [0, 66], [-52, 62]], b.C.blue);
};

/** @type {(paint?: Paint) => Food} */
export const egg = (paint = "crust") => (b) => {
  b.shape([[0, -106], [46, -74], [78, -6], [74, 58], [36, 96], [0, 102], [-36, 96], [-74, 58], [-78, -6], [-46, -74]], b.C[paint]);
  b.dab(b.C.cream, -36, -30, 11, 30, 0.35);
  for (let i = 0; i < 12; i += 1) b.dab(b.C.hole, (b.r() - 0.4) * 90, (b.r() - 0.3) * 120, 2.6);
};

/** @type {Food} */
export const friedEgg = (b) => {
  b.lobes(b.C.hole, { R: 118, n: 5, dip: 0.2, squash: 0.92 });
  b.lobes(b.C.white, { R: 110, n: 5, dip: 0.2, squash: 0.92 });
  b.dab(b.C.orange, 4, 2, 44);
  b.dab(b.C.yellow, 2, -2, 37, 35);
  b.dab(b.C.cream, -12, -16, 8, 12, 0.6);
};

/** @type {Food} */
export const steak = (b) => {
  b.shape([[-96, -40], [-30, -88], [56, -80], [108, -20], [90, 44], [30, 60], [-10, 98], [-72, 84], [-108, 24]], b.C.crumb);
  b.shape([[-82, -34], [-26, -72], [50, -66], [92, -16], [76, 32], [22, 44], [-16, 80], [-64, 70], [-92, 20]], b.C.red);
  for (const [x, y, w] of [[-52, -20, 44], [0, -40, 50], [-46, 26, 40], [22, 2, 44]]) b.stroke(b.C.pink, [[x, y], [x + w / 2, y - 12], [x + w, y + 4]], 5);
  b.dab(b.C.white, -34, 6, 17, 13);
};

/** @type {Food} */
export const sausage = (b) => {
  for (const [y, turn] of [[-36, -0.1], [38, 0.08]]) {
    b.at(0, y, 1, turn, () => {
      b.shape([[-112, 0], [-86, -30], [0, -22], [86, -30], [112, 0], [84, 28], [0, 38], [-86, 28]], b.C.crust2);
      b.stroke(b.C.orange, [[-80, -12], [0, -8], [80, -14]], 6);
      for (const x of [-60, -20, 20, 60]) b.stroke(b.C.choc, [[x - 10, 18], [x, 4], [x + 8, -12]], 4);
      for (const x of [-120, 120]) b.dab(b.C.choc, x, 0, 11, 8);
    });
  }
};

/* ── cooked food ── */

/** @type {Food} */
export const soupPot = (b) => {
  for (const x of [-116, 116]) b.dab(b.C.dark, x, -8, 26, 14);
  b.shape([[-104, -34], [104, -34], [98, 62], [70, 98], [0, 104], [-70, 98], [-98, 62]], b.C.red);
  b.dab(b.C.dark, 0, -34, 106, 24);
  b.dab(b.C.orange, 0, -34, 92, 17);
  for (const [x, y, paint] of /** @type {[number, number, Paint][]} */ ([[-48, -38, "green"], [-14, -28, "yellow"], [22, -40, "red"], [54, -32, "green"]])) b.dab(b.C[paint], x, y, 15, 9);
  b.stroke(b.C.cream, [[-76, 0], [-78, 34], [-60, 70]], 7);
  for (const x of [-34, 6, 44]) b.stroke(b.C.cream, [[x, -72], [x + 22, -92], [x + 4, -122]], 6);
};

/** @type {Food} */
export const plate = (b) => {
  b.dab(b.C.blue, 0, 0, 112, 108);
  b.dab(b.C.white, 0, 0, 100, 96);
  around(16, (u) => b.dab(b.C.blue, Math.cos(u) * 86, Math.sin(u) * 82, 6));
  b.dab(b.C.glass, 0, 0, 68, 65);
  b.dab(b.C.orange, -22, -14, 28, 24);
  b.dab(b.C.red, 22, -20, 21);
  b.dab(b.C.crumb, 14, 22, 34, 22, 0.3);
  for (const [x, y, turn] of [[-34, 18, 2.4], [-10, 36, 1.8], [2, -34, -1.2]]) b.leaf(x, y, 40, turn);
};

/* ── herbs and care ── */

/** A stem with narrow leaves. @type {Food} */
export const sprig = (b) => {
  b.stroke(b.C.dark, [[-10, 126], [12, 20], [0, -110]], 6);
  for (let i = 0; i < 9; i += 1) {
    for (const d of [-1, 1]) b.stroke(i % 2 ? b.C.green : b.C.dark, [[2, 96 - i * 24], [d * 26, 80 - i * 24], [d * (58 - i * 3), 52 - i * 24]], 8);
  }
};

/** @type {Food} */
export const lavenderStems = (b) => {
  for (const [x, turn] of [[-40, -0.22], [0, 0.02], [42, 0.26]]) {
    b.at(x, 0, 1, turn, () => {
      b.stroke(b.C.dark, [[0, 140], [4, 60], [0, -20]], 4.4);
      for (let i = 0; i < 7; i += 1) for (const d of [-1, 1]) b.dab(b.C[(i + d) % 2 ? "lilac" : "purple"], d * (12 - i), 0 - i * 18, 11, 9, d * 0.5);
      b.dab(b.C.lilac, 0, -128, 8, 11);
    });
  }
};

/** @type {(paint?: Paint) => Food} */
export const daisy = (paint = "white") => (b) => {
  around(11, (u) => b.at(0, 0, 1, u, () => b.shape([[16, 0], [52, -19], [98, -13], [104, 5], [92, 17], [50, 16]], b.C[paint])));
  b.dab(b.C.orange, 0, 0, 34);
  b.dab(b.C.yellow, -3, -3, 26);
  for (let i = 0; i < 12; i += 1) b.dab(b.C.crust, (b.r() - 0.5) * 34, (b.r() - 0.5) * 34, 2.6);
};

/** @type {Food} */
export const soap = (b) => {
  b.shape([[-104, -34], [0, -52], [104, -34], [112, 24], [84, 66], [0, 74], [-84, 66], [-112, 24]], b.C.green);
  b.shape([[-98, -40], [0, -58], [98, -40], [104, 6], [78, 38], [0, 46], [-78, 38], [-104, 6]], b.C.lime);
  b.leaf(-44, 2, 88, -0.12);
  for (const [x, y, k] of [[-86, -72, 19], [-52, -92, 12], [84, -70, 24], [112, -40, 11], [56, -96, 13]]) {
    b.dab(b.C.glass, x, y, k);
    b.dab(b.C.white, x - k * 0.3, y - k * 0.3, k * 0.28);
  }
};

/** @type {Food} */
export const candle = (b) => {
  b.shape([[-66, -20], [66, -20], [62, 100], [0, 108], [-62, 100]], b.C.pink);
  b.dab(b.C.cream, 0, -20, 66, 16);
  b.shape([[-62, 22], [0, 28], [62, 22], [60, 66], [0, 72], [-60, 66]], b.C.white);
  b.leaf(-24, 48, 50, -0.1);
  b.stroke(b.C.choc, [[0, -18], [2, -32], [0, -46]], 4);
  b.shape([[0, -122], [22, -84], [20, -54], [0, -42], [-20, -54], [-20, -82]], b.C.orange);
  b.shape([[0, -96], [11, -74], [9, -56], [0, -50], [-9, -56], [-10, -74]], b.C.yellow);
};

/** @type {Food} */
export const dropper = (b) => {
  b.shape([[-54, -30], [0, -40], [54, -30], [58, 104], [0, 112], [-58, 104]], b.C.crust2);
  b.shape([[-26, -84], [26, -84], [28, -32], [0, -28], [-28, -32]], b.C.choc);
  b.shape([[-15, -136], [15, -136], [20, -88], [0, -84], [-20, -88]], b.C.pink);
  b.shape([[-50, 6], [0, 2], [50, 6], [51, 78], [0, 82], [-51, 78]], b.C.cream);
  b.leaf(-30, 48, 62, -0.3);
  b.stroke(b.C.orange, [[-44, -22], [-47, -10], [-46, 0]], 4);
};

/** One large leaf, growing up. @type {Food} */
export const bigLeaf = (b) => b.leaf(0, 90, 170, -Math.PI / 2);
