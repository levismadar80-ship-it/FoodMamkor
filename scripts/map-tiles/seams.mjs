/**
 * Module:   map-tiles/seams
 * Purpose:  Measure whether a name is cut where two drawings meet: compare the
 *           two pictures of the same ground along the line where they are cut.
 * Touches:  reads the uncut drawings render.mjs keeps with --shots.
 * History:  MEH-953 (creation).
 *
 * node seams.mjs --work <dir> --shots <dir>
 *
 * Prints, per pair of neighbours, how many pixels differ in the band around
 * the cut, and the same count with one picture moved by 40px. The second
 * number has to be large, or the first one proves nothing.
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { META } from "./coverage.mjs";

const arg = (name) => process.argv[process.argv.indexOf(`--${name}`) + 1];
const sharp = createRequire(path.join(path.resolve(arg("work")), "deps", "x.js"))("sharp");
const SHOTS = arg("shots");
const EDGE = 512; // render.mjs EDGE at 2x
const TILES = META * 1024;
const BAND = 16;

const names = new Set(fs.readdirSync(SHOTS).filter((f) => f.endsWith(".png")));
const strip = (name, left, top, width, height) =>
  sharp(path.join(SHOTS, name)).extract({ left, top, width, height }).removeAlpha().raw().toBuffer();
const differ = (a, b) => {
  let n = 0;
  for (let i = 0; i < a.length; i += 3)
    if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) n += 1;
  return n;
};
let bad = 0;
let pairs = 0;
for (const name of names) {
  const [lang, z, x, y] = name.replace(".png", "").split("-");
  for (const [dx, dy] of [[META, 0], [0, META]]) {
    const next = `${lang}-${z}-${Number(x) + dx}-${Number(y) + dy}.png`;
    if (!names.has(next)) continue;
    const cut = EDGE + TILES - BAND / 2;
    const near = EDGE - BAND / 2;
    const size = dx ? [BAND, TILES] : [TILES, BAND];
    const first = await strip(name, dx ? cut : EDGE, dx ? EDGE : cut, ...size);
    const second = await strip(next, dx ? near : EDGE, dx ? EDGE : near, ...size);
    const moved = await strip(next, dx ? near : EDGE + 40, dx ? EDGE + 40 : near, ...size);
    const n = differ(first, second);
    pairs += 1;
    bad += n > 0;
    console.log(`${name} | ${next}: ${n} px differ on the cut, control ${differ(first, moved)}`);
  }
}
console.log(`${pairs} pairs, ${bad} with a difference`);
