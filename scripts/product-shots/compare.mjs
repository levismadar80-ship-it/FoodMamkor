/**
 * Module:   product-shots/compare
 * Purpose:  Did a picture really change? Both pictures are shrunk four times
 *           first, so compression and letter smoothing average out, while one
 *           changed word still leaves a cluster of different points.
 */
import { sharp } from "./lib.mjs";

const SHRINK = 4;
const POINT = 28; // of 255, on one color channel of a shrunk point
const POINTS = 6; // this many different points is a change

/** @returns {Promise<string|false>} what differs, or false */
export async function differs(before, after) {
  const [a, b] = await Promise.all([before, after].map((x) => sharp(x).metadata()));
  if (a.width !== b.width || Math.abs(a.height - b.height) > 2) return `size ${a.width}×${a.height} → ${b.width}×${b.height}`;
  const size = { width: Math.round(a.width / SHRINK), height: Math.round(a.height / SHRINK), fit: "fill" };
  const [x, y] = await Promise.all([before, after].map((p) => sharp(p).removeAlpha().resize(size).raw().toBuffer()));
  let points = 0;
  for (let i = 0; i < x.length; i += 3) {
    if (Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > POINT) points++;
  }
  return points >= POINTS ? `${((points * 300) / x.length).toFixed(2)}% of the picture` : false;
}
