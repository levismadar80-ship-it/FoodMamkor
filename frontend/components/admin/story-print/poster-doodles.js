// @ts-check
/**
 * Module:   poster-doodles
 * Purpose:  The pen that draws the sketchbook story (MEH-4467), and what it
 *           draws: the goods of every kind of business, as quick line drawings
 *           with a loose patch of colour. Our own drawings.
 * Does NOT: choose what a business gets (poster-kinds.js) or lay out the page
 *           (sketch.js).
 * Related:  poster-food.js, the same goods painted flat.
 */

import { TAU } from "./print-kit";
import { smooth } from "./poster-brush";

/** @typedef {import("./print-kit").Ctx} Ctx */
/** @typedef {import("./print-kit").Point} Point */
/** @typedef {import("./print-kit").Rng} Rng */
/** @typedef {ReturnType<typeof penOn>} Pen */
/** @typedef {(p: Pen) => void} Doodle */

/** r red, b blue, p pink, o ochre, g green, c coral, v violet. */
export const PENS = { r: "#C9252B", b: "#2C5BC9", p: "#EE86A9", o: "#E39A2A", g: "#3F7A3C", c: "#EA7553", v: "#7A4A9E" };
export const SKETCH_PAPER = "#F6EFE2";

/** A smooth path through the points, a dot every 3 px. @param {Point[]} pts @param {boolean} closed */
function along(pts, closed) {
  const n = pts.length;
  /** @type {Point[]} */
  const out = [];
  /** @param {number} i */
  const at = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  for (let i = 0; i < (closed ? n : n - 1); i += 1) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const steps = Math.max(6, Math.floor(Math.hypot(c[0] - b[0], c[1] - b[1]) / 3));
    for (let k = 0; k < steps; k += 1) {
      const t = k / steps;
      /** @param {0 | 1} j */
      const mix = (j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
      out.push([mix(0), mix(1)]);
    }
  }
  return closed ? [...out, ...out.slice(0, 5)] : [...out, pts[n - 1]];
}

/** @param {Ctx} g @param {Rng} r */
export function penOn(g, r) {
  const p = {
    g,
    r,
    /** One pen line: a wobble, more and less pressure, a dry patch now and then.
     * @param {Point[]} pts @param {string} color @param {number} [w] @param {boolean} [closed] */
    pen(pts, color, w = 7, closed = false) {
      const q = along(pts, closed);
      const [f1, f2] = [r() * 9, r() * 9];
      g.strokeStyle = color;
      g.lineCap = "round";
      for (let i = 1; i < q.length; i += 1) {
        const end = Math.min(1, i / 5, (q.length - i) / 5);
        const [x, y] = [Math.sin(i * 0.17 + f2) * 1.1, Math.cos(i * 0.13 + f1) * 1.1];
        g.lineWidth = Math.max(1.6, w * (0.55 + 0.45 * end) * (1 + 0.22 * Math.sin(i * 0.21 + f1)));
        g.globalAlpha = r() > 0.965 ? 0.55 : 0.96;
        g.beginPath();
        g.moveTo(q[i - 1][0] + x, q[i - 1][1] + y);
        g.lineTo(q[i][0] + x, q[i][1] + y);
        g.stroke();
      }
      g.globalAlpha = 1;
    },
    /** A ring drawn a little past its start. @param {number} x @param {number} y @param {number} a @param {number} b @param {number} [turn] @returns {Point[]} */
    ring(x, y, a, b, turn = 0) {
      return Array.from({ length: 11 }, (_, i) => {
        const u = (i / 10) * (TAU + 0.12) - 1.4;
        const [X, Y] = [Math.cos(u) * a * (1 + (r() - 0.5) * 0.05), Math.sin(u) * b * (1 + (r() - 0.5) * 0.05)];
        return [x + X * Math.cos(turn) - Y * Math.sin(turn), y + X * Math.sin(turn) + Y * Math.cos(turn)];
      });
    },
    /** A loose patch of colour that does not quite meet its line. @param {Point[]} pts @param {string} color @param {number} [alpha] */
    wash(pts, color, alpha = 0.9) {
      g.globalAlpha = alpha;
      g.fillStyle = color;
      g.fill(smooth(pts));
      g.globalAlpha = 1;
    },
    /** @param {number} x @param {number} y @param {number} z @param {string} color */
    dot(x, y, z, color) {
      p.wash(p.ring(x, y, z, z * 0.88), color, 1);
    },
  };
  return p;
}

const { r: RED, b: BLUE, p: PINK, o: OCHRE, g: GREEN, c: CORAL, v: VIOLET } = PENS;

/** @param {Pen} p @param {string} color @param {Point[]} pts @param {Point[]} [patch] */
const shape = (p, color, pts, patch) => {
  if (patch) p.wash(patch, color, 0.85);
  p.pen(pts, color, 8, true);
};

/** A tall bottle. @param {Pen} p @param {string} glass @param {string} cork */
function penBottle(p, glass, cork) {
  shape(p, glass, [[-16, -104], [16, -104], [18, -52], [44, -22], [46, 40], [42, 112], [-42, 112], [-46, 40], [-44, -22], [-18, -52]], [[-32, -10], [30, -12], [34, 40], [30, 98], [-30, 98], [-34, 36]]);
  p.pen([[-15, -124], [15, -124], [14, -108], [-14, -108]], cork, 7, true);
  p.wash([[-24, 26], [24, 24], [24, 72], [-24, 72]], SKETCH_PAPER, 1);
}

/** @satisfies {Record<string, Doodle>} */
export const DOODLES = {
  tomatoes(p) {
    p.pen([[8, -120], [0, -60], [6, 0], [-6, 64], [2, 120]], GREEN, 8);
    for (const [x, y] of [[-46, -64], [50, -36], [-50, 14], [48, 48], [-34, 92]]) {
      p.wash(p.ring(x + 3, y + 3, 29, 27), RED);
      p.pen(p.ring(x, y, 31, 29), RED, 6);
      p.pen([[x * 0.18, y - 18], [x * 0.6, y - 26], [x, y - 26]], GREEN, 5);
      for (const d of [-15, 0, 14]) p.pen([[x, y - 24], [x + d, y - 10]], GREEN, 5);
    }
  },
  chili(p) {
    p.wash([[-6, -60], [-34, -20], [-32, 34], [4, 84], [-10, 20], [8, -46]], RED);
    p.pen([[-6, -78], [-44, -40], [-50, 30], [-16, 96], [52, 122], [6, 70], [4, 0], [26, -50], [20, -76]], RED, 8, true);
    p.pen([[6, -80], [4, -108], [22, -128]], GREEN, 10);
    p.pen([[-22, -74], [4, -88], [32, -74]], GREEN, 7);
  },
  lemon(p) {
    p.pen([[-92, 8], [-70, -6], [-46, -52], [10, -66], [60, -36], [74, -4], [96, 2], [78, 18], [52, 54], [-6, 66], [-54, 42], [-74, 18]], OCHRE, 8, true);
    for (let i = 0; i < 9; i += 1) p.dot(-40 + p.r() * 86, -34 + p.r() * 70, 3, OCHRE);
    p.pen([[-30, -34], [-4, -46], [20, -44]], OCHRE, 5);
  },
  citrus(p) {
    p.pen(p.ring(0, 0, 76, 74), CORAL, 8);
    p.pen(p.ring(0, 0, 60, 58), CORAL, 5);
    for (let i = 0; i < 8; i += 1) {
      const u = (i / 8) * TAU;
      p.pen([[Math.cos(u) * 8, Math.sin(u) * 8], [Math.cos(u) * 54, Math.sin(u) * 52]], CORAL, 5);
    }
  },
  carrot(p) {
    p.pen([[-34, -50], [34, -50], [22, 30], [0, 118], [-20, 30]], CORAL, 8, true);
    for (const [y, a] of [[-20, -26], [14, 14], [46, -14], [70, 6]]) p.pen([[a, y], [a * 0.2, y + 4]], CORAL, 6);
    for (const d of [-34, -10, 14, 36]) p.pen([[d * 0.2, -52], [d * 0.7, -90], [d * 1.3, -128]], GREEN, 8);
  },
  eggplant(p) {
    shape(p, BLUE, [[-24, -66], [26, -64], [52, -6], [66, 56], [28, 112], [-36, 108], [-64, 48], [-46, -14]], [[-10, -54], [30, -48], [58, 30], [30, 100], [-34, 96], [-54, 30]]);
    p.pen([[-40, -48], [-12, -62], [0, -40], [14, -62], [42, -46]], GREEN, 9);
    p.pen([[2, -66], [4, -94], [22, -112]], GREEN, 11);
  },
  peas(p) {
    p.pen([[-112, 20], [-50, -34], [40, -36], [112, 8], [46, 40], [-44, 46]], GREEN, 8, true);
    for (let i = 0; i < 5; i += 1) p.pen(p.ring(-58 + i * 29, i === 2 ? -2 : 2, 14, 14), GREEN, 6);
    p.pen([[112, 8], [134, -10]], GREEN, 8);
  },
  onion(p) {
    shape(p, VIOLET, [[0, -84], [18, -58], [68, -18], [70, 40], [30, 82], [-30, 82], [-70, 40], [-68, -18], [-18, -58]]);
    for (const x of [-34, 0, 34]) p.pen([[x * 0.2, -56], [x * 1.1, 10], [x * 0.6, 72]], VIOLET, 5);
    for (const x of [-14, 0, 14]) p.pen([[x, 84], [x * 1.6, 102]], OCHRE, 5);
  },
  garlic(p) {
    p.pen([[-10, -116], [-8, -70], [-66, -10], [-68, 44], [-34, 74], [34, 74], [68, 44], [66, -10], [10, -70], [12, -112]], OCHRE, 8);
    for (const x of [-26, 26]) p.pen([[x * 0.2, -54], [x, 0], [x * 0.7, 66]], PINK, 6);
  },
  cucumber(p) {
    p.wash(p.ring(0, 0, 58, 56), GREEN, 0.3);
    p.pen(p.ring(0, 0, 76, 74), GREEN, 10);
    for (let i = 0; i < 9; i += 1) p.pen(p.ring(Math.cos((i / 9) * TAU) * 32, Math.sin((i / 9) * TAU) * 32, 7, 4, (i / 9) * TAU), GREEN, 4);
  },
  apple(p) {
    shape(p, RED, [[0, -42], [40, -64], [80, -30], [74, 32], [30, 84], [0, 74], [-30, 84], [-74, 32], [-80, -30], [-40, -64]], [[-50, -40], [0, -26], [52, -42], [62, 20], [22, 68], [-40, 62], [-64, 6]]);
    p.pen([[0, -40], [4, -72], [16, -94]], GREEN, 8);
    p.pen([[6, -70], [34, -98], [66, -84], [40, -64]], GREEN, 6, true);
  },
  pomegranate(p) {
    shape(p, RED, [[-18, -92], [-6, -78], [6, -94], [18, -76], [26, -58], [78, -14], [72, 48], [0, 84], [-72, 48], [-78, -14], [-22, -58]]);
    for (const [x, y] of [[-34, -8], [-8, -18], [20, -14], [40, 8], [-42, 20], [-14, 10], [12, 16], [-22, 42], [8, 46], [34, 36]]) p.dot(x, y, 9, RED);
  },
  cherries(p) {
    for (const [x, y] of [[-36, 58], [44, 68]]) {
      p.dot(x, y, 30, RED);
      p.pen(p.ring(x, y, 34, 32), RED, 6);
    }
    p.pen([[-34, 28], [-16, -40], [22, -96]], GREEN);
    p.pen([[44, 38], [42, -30], [22, -96]], GREEN);
    p.wash([[22, -96], [54, -122], [92, -104], [60, -84]], GREEN);
  },
  berry(p) {
    p.wash([[0, 84], [-44, 38], [-58, -20], [0, -40], [58, -20], [42, 40]], RED, 0.95);
    p.pen([[0, 96], [-50, 46], [-70, -18], [-40, -48], [0, -40], [42, -48], [70, -16], [48, 48]], RED, 7, true);
    for (const [x, y] of [[-28, -8], [4, -14], [32, -4], [-14, 22], [18, 26], [0, 56]]) p.dot(x, y, 4, SKETCH_PAPER);
    for (const d of [-44, -20, 6, 30, 50]) p.pen([[2, -52], [d * 0.6, -60], [d, -36]], GREEN);
    p.pen([[2, -52], [8, -84]], GREEN);
  },
  grapes(p) {
    for (const [x, y] of [[-44, -32], [0, -38], [44, -30], [-24, 4], [22, 6], [0, 42], [2, 78]]) {
      p.dot(x + 2, y + 2, 17, VIOLET);
      p.pen(p.ring(x, y, 21, 20), VIOLET, 5);
    }
    p.pen([[0, -58], [-4, -90], [-20, -112]], OCHRE, 8);
    p.wash([[0, -74], [30, -108], [70, -96], [48, -66]], GREEN);
  },
  loaf(p) {
    p.pen([[-112, 40], [-118, -4], [-70, -52], [10, -64], [84, -46], [118, 0], [108, 44], [0, 54]], OCHRE, 8, true);
    for (const x of [-60, -16, 28, 70]) p.wash([[x - 14, -30], [x + 4, -44], [x + 18, 14], [x + 2, 22]], OCHRE);
  },
  toast(p) {
    p.pen([[-54, 78], [-62, 8], [-86, -20], [-72, -66], [-20, -80], [34, -80], [80, -62], [84, -16], [62, 8], [58, 78], [0, 84]], CORAL, 8, true);
    p.pen([[-40, 62], [-46, 2], [-66, -22], [-54, -54], [0, -64], [58, -52], [62, -20], [46, 2], [44, 62]], CORAL, 5, true);
    for (let i = 0; i < 9; i += 1) p.dot(-30 + p.r() * 60, -40 + p.r() * 84, 3.6, CORAL);
  },
  croissant(p) {
    p.pen([[-116, 54], [-104, -10], [-54, -58], [14, -68], [74, -40], [112, 16], [108, 62], [76, 38], [30, 14], [-22, 16], [-66, 38], [-90, 66]], OCHRE, 8, true);
    for (const [a, b, c, d] of [[-84, -34, -64, 36], [-40, -62, -26, 16], [14, -68, 16, 12], [62, -46, 48, 20]]) p.pen([[a, b], [(a + c) / 2 + 10, (b + d) / 2], [c, d]], OCHRE, 6);
  },
  pretzel(p) {
    p.pen([[-14, 64], [50, 20], [84, -22], [56, -66], [12, -42], [0, -12], [-12, -42], [-56, -66], [-84, -22], [-50, 20], [14, 64]], RED, 17);
    for (const [x, y] of [[-70, -36], [-46, -62], [50, -62], [74, -34], [-30, 36], [34, 34], [0, 52]]) p.dot(x, y, 3.6, SKETCH_PAPER);
  },
  wheat(p) {
    p.pen([[0, 140], [8, 30], [0, -70]], OCHRE, 6);
    for (let i = 0; i < 6; i += 1) {
      for (const d of [-1, 1]) p.wash([[0, 34 - i * 26], [d * 12, 8 - i * 26], [d * 30, -6 - i * 26], [d * 26, 22 - i * 26]], OCHRE);
    }
    p.pen([[0, -84], [2, -122]], OCHRE, 6);
  },
  pin(p) {
    shape(p, PINK, [[-78, -20], [78, -20], [78, 20], [-78, 20]], [[-66, -8], [60, -10], [62, 8], [-60, 10]]);
    for (const d of [-1, 1]) p.pen([[d * 80, -8], [d * 122, -9], [d * 126, 8], [d * 80, 9]], PINK, 8);
  },
  cup(p) {
    p.pen([[-62, -40], [-54, 30], [-24, 58], [26, 58], [54, 30], [62, -40]], BLUE, 8);
    p.wash(p.ring(0, -38, 48, 10), CORAL, 0.95);
    p.pen(p.ring(0, -40, 62, 17), BLUE, 6);
    p.pen([[62, -22], [98, -18], [92, 24], [52, 26]], BLUE, 8);
    p.pen(p.ring(0, 70, 92, 14), BLUE, 6);
    for (const x of [-20, 10]) p.pen([[x, -68], [x + 12, -86], [x - 4, -104], [x + 8, -122]], PINK, 6);
  },
  jam(p) {
    shape(p, RED, [[-50, -50], [-60, 20], [-48, 84], [48, 84], [60, 20], [50, -50]], [[-40, -16], [42, -20], [48, 20], [38, 70], [-38, 72], [-50, 20]]);
    p.pen([[-54, -56], [-48, -88], [48, -88], [54, -56]], BLUE, 8, true);
    p.wash(p.ring(0, 26, 30, 22), SKETCH_PAPER, 1);
  },
  cupcake(p) {
    p.pen([[-58, 8], [-42, 90], [42, 90], [58, 8]], BLUE, 8, true);
    for (const x of [-30, -8, 14, 34]) p.pen([[x * 1.2, 12], [x * 0.9, 84]], BLUE, 5);
    shape(p, PINK, [[-74, 4], [-66, -34], [-34, -42], [-34, -74], [0, -92], [34, -72], [34, -42], [66, -34], [74, 4], [0, 16]], [[-60, -2], [-40, -46], [-20, -80], [10, -90], [40, -50], [62, -4]]);
    p.dot(2, -108, 16, RED);
    p.pen([[4, -124], [18, -146]], GREEN, 6);
  },
  donut(p) {
    p.wash(p.ring(0, 0, 76, 72), PINK, 0.85);
    p.pen(p.ring(0, 0, 88, 84), CORAL, 8);
    p.wash(p.ring(0, 0, 28, 26), SKETCH_PAPER, 1);
    p.pen(p.ring(0, 0, 28, 26), CORAL);
    for (let i = 0; i < 13; i += 1) {
      const [x, y] = [Math.cos((i / 13) * TAU) * (46 + p.r() * 18), Math.sin((i / 13) * TAU) * (46 + p.r() * 18)];
      p.pen([[x, y], [x + 8, y + (i % 2 ? 6 : -6)]], [BLUE, RED, OCHRE, GREEN][i % 4]);
    }
  },
  cake(p) {
    p.wash([[-84, -12], [54, -52], [84, -18]], PINK, 0.85);
    p.pen([[-96, -20], [60, -64], [98, -14], [-96, 0]], BLUE, 8, true);
    p.pen([[-96, 0], [-94, 70], [98, 58], [98, -14]], BLUE, 8);
    p.pen([[-94, 34], [98, 22]], PINK, 14);
    p.dot(28, -74, 17, RED);
    p.pen([[28, -90], [36, -112]], GREEN, 5);
  },
  whisk(p) {
    p.pen([[0, 130], [2, 20]], OCHRE, 14);
    for (const d of [-46, -24, 0, 24, 46]) p.pen([[0, 20], [d, -30], [d * 1.1, -90], [0, -126]], BLUE, 5);
  },
  cookie(p) {
    p.pen(p.ring(0, 0, 66, 64), OCHRE, 8);
    for (const [x, y] of [[-28, -22], [14, -32], [34, 4], [-6, 8], [-36, 20], [14, 36]]) p.dot(x, y, 8 + p.r() * 4, CORAL);
  },
  heart: (p) => p.pen([[0, 44], [-46, 2], [-44, -34], [-14, -40], [0, -14], [16, -40], [46, -32], [46, 4]], RED, 8, true),
  honey(p) {
    shape(p, OCHRE, [[-44, -52], [-64, -20], [-66, 50], [-48, 84], [48, 84], [66, 50], [64, -20], [44, -52]], [[-46, -16], [48, -20], [54, 46], [40, 72], [-40, 72], [-54, 44]]);
    p.pen([[-50, -58], [-46, -86], [46, -86], [50, -58]], RED, 8, true);
    p.wash(p.ring(0, 28, 32, 28), SKETCH_PAPER, 1);
    p.pen([[0, 10], [16, 19], [16, 37], [0, 46], [-16, 37], [-16, 19], [0, 10]], OCHRE, 4);
  },
  comb(p) {
    for (const [x, y] of [[-34, -58], [34, -58], [-68, 0], [0, 0], [68, 0], [-34, 58], [34, 58]]) {
      if (y || x < 0) p.dot(x, y, 25, OCHRE);
      const six = Array.from({ length: 7 }, (_, i) => /** @type {Point} */ ([x + Math.sin((i / 6) * TAU) * 36, y + Math.cos((i / 6) * TAU) * 36]));
      for (let i = 0; i < 6; i += 1) p.pen([six[i], six[i + 1]], CORAL, 6);
    }
  },
  bee(p) {
    for (const [x, turn] of [[-14, -0.5], [28, 0.45]]) p.pen(p.ring(x, -48, 22, 38, turn), BLUE, 6);
    p.wash(p.ring(4, 8, 60, 38), OCHRE);
    p.pen(p.ring(4, 8, 70, 46), OCHRE, 8);
    for (const x of [-22, 6, 34]) p.pen([[x, -32], [x + 8, 8], [x, 48]], VIOLET, 10);
    p.pen([[-60, -18], [-78, -42], [-94, -44]], VIOLET, 5);
    p.dot(-50, 0, 5, VIOLET);
  },
  dipper(p) {
    p.pen([[0, 34], [2, 130]], CORAL, 12);
    for (const [y, w] of [[-82, 26], [-56, 42], [-30, 48], [-4, 40], [20, 24]]) p.pen(p.ring(0, y, w, 12), CORAL, 7);
    p.pen([[-30, 40], [-34, 70], [-30, 96]], OCHRE, 9);
  },
  oil: (p) => penBottle(p, GREEN, CORAL),
  wine: (p) => penBottle(p, VIOLET, RED),
  olives(p) {
    for (const [x, y] of [[-36, 18], [36, 34]]) {
      p.wash(p.ring(x + 3, y + 3, 26, 34, 0.2), GREEN, 0.6);
      p.pen(p.ring(x, y, 30, 39, 0.2), GREEN);
      p.dot(x + 4, y - 18, 7, RED);
    }
    p.pen([[-34, -20], [0, -66], [34, -6]], GREEN, 6);
    p.wash([[0, -66], [30, -100], [78, -96], [44, -70]], GREEN);
  },
  glass(p) {
    p.wash([[-38, -74], [0, -66], [38, -76], [32, -42], [0, -24], [-32, -42]], RED, 0.75);
    p.pen([[-44, -110], [-38, -40], [0, -14], [38, -40], [44, -110], [0, -118]], BLUE, 7, true);
    p.pen([[0, -14], [2, 60], [0, 96]], BLUE);
    p.pen(p.ring(0, 102, 42, 10), BLUE, 6);
  },
  beer(p) {
    p.wash([[-44, -20], [42, -22], [40, 74], [-42, 74]], OCHRE);
    p.pen([[-56, -44], [-52, 86], [52, 86], [56, -44]], BLUE, 8);
    p.pen([[56, -20], [94, -14], [92, 50], [54, 54]], BLUE, 8);
    p.pen([[-60, -40], [-64, -70], [-34, -82], [-8, -92], [22, -84], [56, -78], [62, -44], [30, -34], [0, -44], [-30, -34]], BLUE, 7, true);
  },
  cheese(p) {
    shape(p, OCHRE, [[-104, 18], [56, -64], [102, -24], [102, 60], [-102, 70]], [[-88, 34], [90, -6], [90, 48], [-90, 58]]);
    p.pen([[-104, 18], [102, -24]], OCHRE, 6);
    for (const [x, y, k] of [[-52, 40, 9], [-2, 26, 13], [48, 34, 8], [74, 6, 8]]) p.dot(x, y, k, SKETCH_PAPER);
  },
  wheel(p) {
    p.pen(p.ring(0, -20, 92, 46), CORAL, 8);
    p.pen([[-92, -16], [-90, 30], [0, 70], [90, 30], [92, -16]], CORAL, 8);
    p.pen([[0, -20], [66, 12], [62, 50]], CORAL, 6);
    p.pen([[0, -20], [-20, 24], [-20, 66]], CORAL, 6);
    for (const [x, y] of [[-46, -34], [-10, -48], [34, -40], [-60, -8]]) p.dot(x, y, 5, GREEN);
  },
  milk(p) {
    p.pen([[-24, -92], [-24, -54], [-50, -22], [-52, 92], [52, 92], [50, -22], [24, -54], [24, -92]], BLUE, 8);
    p.pen([[-30, -112], [30, -112], [28, -92], [-28, -92]], RED, 7, true);
    p.wash([[-38, 10], [0, 2], [38, 12], [40, 80], [-40, 80]], BLUE, 0.22);
    p.pen([[-46, 10], [-14, 2], [16, 14], [46, 6]], BLUE, 6);
  },
  egg(p) {
    p.wash([[4, -60], [44, 4], [40, 48], [4, 66], [-32, 44], [-34, 0]], OCHRE, 0.45);
    p.pen([[0, -80], [44, -34], [60, 26], [34, 72], [-34, 72], [-60, 26], [-44, -34]], CORAL, 8, true);
  },
  fried(p) {
    p.pen([[-92, 0], [-62, -56], [-10, -52], [36, -78], [84, -40], [76, 12], [94, 48], [36, 74], [-20, 62], [-74, 60]], BLUE, 8, true);
    p.dot(4, 0, 30, OCHRE);
    p.pen(p.ring(4, 0, 34, 32), CORAL, 6);
  },
  steak(p) {
    shape(p, RED, [[-84, -34], [-20, -70], [58, -60], [94, -6], [66, 38], [20, 48], [-20, 80], [-76, 62], [-94, 14]], [[-66, -22], [-10, -52], [52, -44], [74, -4], [46, 26], [-30, 60], [-72, 36]]);
    p.pen([[-46, 0], [-10, -16], [24, -4]], SKETCH_PAPER, 7);
    p.pen([[-34, 34], [2, 20], [38, 10]], SKETCH_PAPER, 6);
  },
  sausage(p) {
    shape(p, RED, [[-94, -26], [-60, -40], [0, -10], [60, -34], [94, -18], [92, 14], [50, 26], [0, 36], [-56, 18], [-92, 4]], [[-76, -20], [0, 6], [72, -14], [44, 12], [0, 22], [-54, 2]]);
    for (const x of [-44, 0, 44]) p.pen([[x - 8, 14], [x + 6, -8]], SKETCH_PAPER, 5);
  },
  pot(p) {
    shape(p, RED, [[-80, -22], [80, -22], [74, 50], [44, 76], [-44, 76], [-74, 50]], [[-64, -8], [64, -8], [58, 44], [30, 62], [-34, 62], [-60, 42]]);
    p.pen([[-88, -26], [-50, -50], [0, -56], [50, -50], [88, -26]], BLUE, 8);
    p.dot(0, -68, 9, BLUE);
    for (const d of [-1, 1]) p.pen([[d * 80, 0], [d * 106, 2], [d * 104, 24], [d * 76, 24]], BLUE, 8);
    for (const x of [-30, 6]) p.pen([[x, -88], [x + 14, -104], [x, -122]], PINK, 6);
  },
  plate(p) {
    p.pen(p.ring(0, 0, 92, 88), BLUE, 8);
    p.pen(p.ring(0, 0, 66, 62), BLUE, 5);
    p.dot(-22, -12, 18, RED);
    p.dot(20, -20, 14, OCHRE);
    p.wash([[-16, 26], [20, 6], [40, 20], [8, 40]], GREEN);
  },
  spoon(p) {
    p.pen(p.ring(0, -78, 30, 40), OCHRE, 9);
    p.pen([[0, -38], [3, 40], [0, 124]], OCHRE, 13);
  },
  pickles(p) {
    for (const x of [-26, 4, 34]) p.wash([[x - 12, -20], [x + 2, -34], [x + 12, -16], [x + 12, 54], [x, 68], [x - 12, 52]], GREEN);
    p.pen([[-54, -54], [-64, -24], [-62, 80], [62, 80], [64, -24], [54, -54]], BLUE, 8, true);
    p.pen([[-56, -60], [-52, -88], [52, -88], [56, -60]], CORAL, 8, true);
  },
  cabbage(p) {
    p.pen([[-84, 10], [-70, -52], [-14, -82], [46, -68], [84, -14], [70, 48], [14, 80], [-52, 64]], GREEN, 8, true);
    for (const pts of /** @type {Point[][]} */ ([[[0, 74], [-6, 10], [4, -70]], [[-4, 30], [-40, 4], [-70, -8]], [[0, 14], [34, -8], [66, -14]], [[2, -20], [-20, -44], [-40, -58]]])) p.pen(pts, GREEN, 5);
    p.wash([[-60, 20], [-44, 44], [-20, 58], [-22, 24]], GREEN, 0.4);
  },
  lavender(p) {
    for (const [x, d] of [[-30, -0.3], [2, 0], [34, 0.32]]) {
      p.pen([[x * 0.3, 130], [x * 0.7, 40], [x, -20]], GREEN, 6);
      for (let i = 0; i < 6; i += 1) for (const s of [-1, 1]) p.dot(x + d * i * 13 + s * 8, 2 - i * 19, 8, VIOLET);
    }
  },
  flower(p) {
    for (let i = 0; i < 8; i += 1) {
      const u = (i / 8) * TAU;
      p.pen(p.ring(Math.cos(u) * 50, Math.sin(u) * 50, 27, 15, u), PINK, 6);
    }
    p.dot(0, 0, 21, OCHRE);
  },
  sprig(p) {
    p.pen([[-6, 126], [8, 20], [0, -112]], GREEN);
    for (let i = 0; i < 6; i += 1) for (const d of [-1, 1]) p.wash([[2, 92 - i * 34], [d * 24, 68 - i * 34], [d * 52, 58 - i * 34], [d * 34, 86 - i * 34]], GREEN);
  },
  soap(p) {
    shape(p, GREEN, [[-86, -16], [0, -34], [86, -16], [90, 34], [0, 58], [-90, 34]], [[-70, -4], [0, -18], [70, -4], [72, 26], [0, 42], [-72, 26]]);
    for (const [x, y, k] of [[-62, -58, 15], [-28, -80, 10], [54, -62, 20], [84, -88, 9]]) p.pen(p.ring(x, y, k, k), BLUE, 5);
  },
  candle(p) {
    shape(p, PINK, [[-44, -14], [44, -14], [42, 88], [-42, 88]], [[-32, 6], [32, 4], [30, 76], [-30, 76]]);
    p.pen([[0, -14], [2, -40]], VIOLET, 5);
    p.wash([[0, -106], [18, -66], [0, -42], [-18, -66]], OCHRE);
    p.pen([[0, -112], [22, -64], [0, -38], [-22, -64]], CORAL, 6, true);
  },
  drops(p) {
    shape(p, CORAL, [[-42, -22], [42, -22], [46, 88], [-46, 88]], [[-30, 30], [32, 26], [34, 76], [-34, 76]]);
    p.pen([[-20, -62], [20, -62], [20, -26], [-20, -26]], VIOLET, 7, true);
    p.pen([[-11, -106], [11, -106], [15, -64], [-15, -64]], PINK, 7, true);
  },
};
/** @typedef {keyof typeof DOODLES} DoodleName */
