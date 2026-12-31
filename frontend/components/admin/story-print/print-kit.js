// @ts-check
/**
 * Module:   print-kit
 * Purpose:  A riso print on a canvas: each ink is a separate plate, screened
 *           into dots at its own angle, a little out of register, multiplied
 *           over paper. With it, the shapes a hand would cut (MEH-4467).
 * Does NOT: know what is drawn (landscape.js, components/admin/tagged-story-draw.js).
 * Origin:   the print engine and craft kit of riso-windowseat
 *           (https://github.com/sevenevesai/riso-windowseat), MIT, © 2026
 *           sevenevesai; the licence is beside this file. Cut down to what the
 *           story uses. Changed here: the size, a finer screen with a little
 *           noise so a slow gradient does not band, and full ink stays solid
 *           so small letters are not broken into dots.
 */

/** @typedef {CanvasRenderingContext2D} Ctx */
/** @typedef {[number, number]} Point */
/** @typedef {() => number} Rng */
/** @typedef {"blue"|"pink"|"yellow"|"green"|"orange"|"violet"|"indigo"} Ink */

import { clamp } from "@/lib/panel-position";

export const W = 1080;
export const H = 1920;
export const TAU = Math.PI * 2;
const PITCH = 4.6; // px between dots
const PAPER = "#F2EDE3";

/** The printing inks: colour, screen angle as a rational tangent (any other
 * angle leaves a seam where the tile repeats), and how far the plate misses.
 * @type {Record<Ink, { hex: string, angle: Point, miss: Point }>} */
const INKS = {
  blue: { hex: "#0078BF", angle: [4, 1], miss: [1.5, -1] },
  pink: { hex: "#FF48B0", angle: [1, 4], miss: [-2.5, 2] },
  yellow: { hex: "#FFE800", angle: [1, 0], miss: [2, 1.5] },
  green: { hex: "#00A95C", angle: [1, 1], miss: [-1.5, -1.5] },
  orange: { hex: "#FF6C2F", angle: [2, 1], miss: [1, 2] },
  violet: { hex: "#765BA7", angle: [1, 2], miss: [-2, -1] },
  indigo: { hex: "#2E3192", angle: [1, 1], miss: [0, 0] },
};

/** The same key gives the same numbers, so a story redrawn is the same story.
 * @param {string} key @returns {Rng} */
export function rngFor(key) {
  let a = 2166136261;
  for (let i = 0; i < key.length; i += 1) a = Math.imul(a ^ key.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {number} [w] @param {number} [h] @returns {{ canvas: HTMLCanvasElement, g: Ctx }} */
function printSheet(w = W, h = H) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("no 2D canvas");
  return { canvas, g };
}

/* ── the screen ── */

/** @typedef {{ side: number, limit: Float32Array }} Screen */

/** @param {Point[]} dots @param {number} x @param {number} y squared distance to the nearest */
const toNearest = (dots, x, y) => dots.reduce((near, [px, py]) => Math.min(near, (x - px) ** 2 + (y - py) ** 2), Infinity);

/** The dot tile of one ink: how much coverage each pixel needs to take ink.
 * @param {Point} angle @returns {Screen} */
function buildScreen([a, b]) {
  const n = a * a + b * b;
  const side = Math.max(2, Math.round(PITCH * Math.sqrt(n)));
  const pitch = side / Math.sqrt(n);
  const u = pitch / Math.sqrt(n);
  /** @type {Point[]} */
  const dots = [];
  for (let m = -n; m <= n; m += 1) {
    for (let k = -n; k <= n; k += 1) {
      const x = (((m * u * a - k * u * b) % side) + side) % side;
      const y = (((m * u * b + k * u * a) % side) + side) % side;
      for (const dx of [-side, 0, side]) for (const dy of [-side, 0, side]) dots.push([x + dx, y + dy]);
    }
  }
  const limit = new Float32Array(side * side);
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      limit[y * side + x] = clamp(0, (Math.PI * toNearest(dots, x + 0.5, y + 0.5)) / (pitch * pitch), 1);
    }
  }
  return { side, limit };
}

/** Turns a plate's coverage (its alpha) into hard dots, in place.
 * @param {Ctx} g @param {Ink} ink */
function screenPlate(g, ink) {
  const { side, limit } = buildScreen(INKS[ink].angle);
  const noise = rngFor(`dither:${ink}`);
  const { width, height } = g.canvas;
  const image = g.getImageData(0, 0, width, height);
  const px = image.data;
  for (let y = 0; y < height; y += 1) {
    const row = (y % side) * side;
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4 + 3;
      const cover = px[i] / 255;
      if (cover === 0) continue;
      const shift = cover > 0.03 && cover < 0.97 ? (noise() - 0.5) * 0.12 : 0;
      px[i] = cover > 0.985 || cover + shift > limit[row + (x % side)] ? 255 : 0;
    }
  }
  g.putImageData(image, 0, 0);
}

/** Specks with no ink: an even solid looks like a laser print.
 * @param {Ctx} g @param {Rng} rng */
function starve(g, rng) {
  g.save();
  g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < W * 1.6; i += 1) {
    g.globalAlpha = 0.2 + rng() * 0.55;
    g.beginPath();
    g.arc(rng() * W, rng() * H, 0.5 + rng() * 2, 0, TAU);
    g.fill();
  }
  g.restore();
}

/** Draws one plate in black (alpha = tone) and prints it over `onto`. The
 * letters go on after the specks, which would break them.
 * @param {Ctx} onto @param {Ink} ink @param {string} key @param {{ draw: (g: Ctx) => void, letters: (g: Ctx) => void }} plate */
export function printPlate(onto, ink, key, { draw, letters }) {
  const { canvas, g } = printSheet();
  g.fillStyle = "#000";
  g.strokeStyle = "#000";
  g.lineCap = "round";
  g.lineJoin = "round";
  draw(g);
  starve(g, rngFor(`${key}${ink}`));
  letters(g);
  screenPlate(g, ink);
  g.globalCompositeOperation = "source-in";
  g.globalAlpha = 1;
  g.fillStyle = INKS[ink].hex;
  g.fillRect(0, 0, W, H);
  onto.save();
  onto.globalCompositeOperation = "multiply";
  onto.drawImage(canvas, ...INKS[ink].miss);
  onto.restore();
}

/** Cream stock with soft clouds, fibres and flecks. @returns {HTMLCanvasElement} */
export function paperSheet() {
  const { canvas, g } = printSheet();
  const rng = rngFor("paper");
  g.fillStyle = PAPER;
  g.fillRect(0, 0, W, H);
  g.imageSmoothingQuality = "high";
  for (const [res, most] of [[30, 0.1], [72, 0.075], [165, 0.05]]) {
    const cloud = printSheet(res, res);
    const image = cloud.g.createImageData(res, res);
    for (let i = 0; i < res * res; i += 1) image.data.set([180, 166, 140, rng() ** 1.8 * 255 * most], i * 4);
    cloud.g.putImageData(image, 0, 0);
    g.drawImage(cloud.canvas, 0, 0, W, H);
  }
  g.strokeStyle = "#8a7f6a";
  for (let i = 0; i < 420; i += 1) {
    const [x, y, len, turn] = [rng() * W, rng() * H, 5 + rng() * 22, rng() * Math.PI];
    g.globalAlpha = 0.008 + rng() * 0.016;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(turn) * len, y + Math.sin(turn) * len);
    g.stroke();
  }
  for (let i = 0; i < 2200; i += 1) {
    g.globalAlpha = 0.012 + rng() * 0.03;
    g.fillStyle = rng() < 0.55 ? "#7d7362" : "#ffffff";
    g.beginPath();
    g.arc(rng() * W, rng() * H, 0.4 + rng(), 0, TAU);
    g.fill();
  }
  return canvas;
}

/* ── shapes ── */

/** A smooth line through the points. @param {Point[]} pts @param {boolean} closed @param {number} [per] @returns {Point[]} */
export function curve(pts, closed, per = 10) {
  const n = pts.length;
  /** @param {number} i */
  const at = (i) => pts[closed ? (i + n) % n : clamp(0, i, n - 1)];
  /** @type {Point[]} */
  const out = [];
  for (let i = 0; i < (closed ? n : n - 1); i += 1) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < per; k += 1) {
      const u = k / per;
      /** @param {0 | 1} d */
      const mix = (d) =>
        0.5 *
        (2 * p1[d] +
          (p2[d] - p0[d]) * u +
          (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * u ** 2 +
          (3 * p1[d] - p0[d] - 3 * p2[d] + p3[d]) * u ** 3);
      out.push([mix(0), mix(1)]);
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

/** A slow waver round a turn. @param {Rng} rng @param {number} parts @returns {(turn: number) => number} */
function waver(rng, parts) {
  const waves = Array.from({ length: parts }, (_, i) => [2 + i, rng() * 2 - 1, rng() * TAU]);
  return (turn) => waves.reduce((sum, [k, a, p]) => sum + a * Math.sin(k * turn + p), 0) / parts;
}

/** The direction of a line at its i-th point, one unit long. @param {Point} a @param {Point} b @returns {Point} */
function heading(a, b) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
}

/** @param {Point[]} pts @returns {Path2D} */
function closedPath(pts) {
  const p = new Path2D();
  pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
  p.closePath();
  return p;
}

/** A closed shape cut by hand: smooth through the points, its edge off by up
 * to about `amp` px. @param {Point[]} pts @param {Rng} rng @param {number} [amp] @param {number} [per] */
export function cut(pts, rng, amp = 3, per = 10) {
  const line = curve(pts, true, per);
  const n = line.length;
  const [slow, fast] = [waver(rng, 4), waver(rng, 9)];
  return closedPath(
    line.map(([x, y], i) => {
      const [tx, ty] = heading(line[(i - 1 + n) % n], line[(i + 1) % n]);
      const turn = (i / n) * TAU;
      const off = (slow(turn) + fast(turn * 3) * 0.3) * amp;
      return [x + ty * off, y - tx * off];
    }),
  );
}

/** A round shape cut by hand.
 * @param {number} x @param {number} y @param {number} rx @param {number} ry @param {Rng} rng @param {number} [amp] @param {number} [n] */
export function blob(x, y, rx, ry, rng, amp = 2, n = 9) {
  /** @type {Point[]} */
  const pts = Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * TAU) * rx, y + Math.sin((i / n) * TAU) * ry]);
  return cut(pts, rng, amp);
}

/** A stroke whose width changes along it; `half` gives half the width at 0…1.
 * @param {Point[]} pts @param {(u: number) => number} half */
export function nib(pts, half) {
  const line = curve(pts, false);
  const n = line.length;
  /** @type {Point[]} */
  const left = [];
  /** @type {Point[]} */
  const right = [];
  line.forEach(([x, y], i) => {
    const [tx, ty] = heading(line[Math.max(0, i - 1)], line[Math.min(n - 1, i + 1)]);
    const w = Math.max(0.01, half(i / (n - 1)));
    left.push([x - ty * w, y + tx * w]);
    right.unshift([x + ty * w, y - tx * w]);
  });
  return closedPath([...left, ...right]);
}

/** Widths for nib(): full and lifting to a point; and a leaf. @param {number} w */
export const tip = (w) => (/** @type {number} */ u) => w * (1 - u * u);
/** @param {number} w */
export const leaf = (w) => (/** @type {number} */ u) => w * Math.sin(Math.PI * u ** 0.55) ** 1.15;

/** @param {...Path2D} paths */
export function oneShape(...paths) {
  const all = new Path2D();
  paths.forEach((p) => all.addPath(p));
  return all;
}

/** @param {number} x @param {number} y @param {number} w @param {number} h */
export function slab(x, y, w, h) {
  const p = new Path2D();
  p.rect(x, y, w, h);
  return p;
}

/** A hill line: x → y. @param {number} y @param {{ amp: number, freq: number, tilt?: number }} o @param {Rng} rng */
export function hillLine(y, { amp, freq, tilt = 0 }, rng) {
  const wave = waver(rng, 5);
  return (/** @type {number} */ x) => {
    const u = (x + 60) / (W + 120);
    return y + wave(u * freq) * amp + tilt * (u - 0.5) * W;
  };
}

/** The ground under a hill line. @param {(x: number) => number} line */
export function hill(line) {
  /** @type {Point[]} */
  const top = [];
  for (let x = -60; x <= W + 60; x += 10) top.push([x, line(x)]);
  return closedPath([[-60, H + 60], ...top, [W + 60, H + 60]]);
}

/* ── putting ink on a plate ── */

/** @param {Ctx} g @param {Path2D} path @param {number} [tone] */
export function print(g, path, tone = 1) {
  g.globalAlpha = clamp(0, tone, 1);
  g.fill(path);
}

/** Takes the ink off, so the shape can own its colour. @param {Ctx} g @param {Path2D} path */
export function carve(g, path) {
  g.save();
  g.globalAlpha = 1;
  g.globalCompositeOperation = "destination-out";
  g.fill(path);
  g.restore();
}

/** @param {Ctx} g @param {Path2D} path @param {number} width @param {number} [tone] */
export function outline(g, path, width, tone = 1) {
  g.globalAlpha = tone;
  g.lineWidth = width;
  g.stroke(path);
}

/** A tone that changes from y0 to y1: the screen turns it into growing dots.
 * @param {Ctx} g @param {Path2D | null} path @param {number} y0 @param {number} y1 @param {Point[]} stops [at, tone] */
export function shade(g, path, y0, y1, stops) {
  g.save();
  if (path) g.clip(path);
  const ramp = g.createLinearGradient(0, y0, 0, y1);
  stops.forEach(([at, tone]) => ramp.addColorStop(at, `rgba(0,0,0,${clamp(0, tone, 1)})`));
  g.globalAlpha = 1;
  g.fillStyle = ramp;
  g.fillRect(0, 0, W, H);
  g.restore();
}

/** Thin near-upright lines scratched out of a shape. @param {Ctx} g @param {Path2D} path @param {Rng} rng */
export function scratch(g, path, rng) {
  g.save();
  g.clip(path);
  g.globalCompositeOperation = "destination-out";
  g.globalAlpha = 0.8;
  for (let x = -400; x < W + 400; x += 9) {
    g.lineWidth = 2 * (0.72 + rng() * 0.5);
    g.beginPath();
    for (let y = 700; y <= 1500; y += 100) g.lineTo(x + (y - 1100) * 0.225 + (rng() - 0.5) * 2.4, y);
    g.stroke();
  }
  g.restore();
}
