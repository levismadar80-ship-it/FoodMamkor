/**
 * Module:   map-tiles/pack
 * Purpose:  Join the drawn tiles into the files that are uploaded to R2, and
 *           refuse to when a tile is missing or damaged.
 * Touches:  reads <work>/out, writes <work>/upload/tiles/<version>/.
 * Does NOT: draw (render.mjs) or upload (README.md).
 * Related:  infra/cloudflare/image-cache/worker.js reads the same layout.
 * History:  MEH-953 (creation).
 *
 * node pack.mjs --work <dir> [--version v1]
 *
 * One pack holds 64x64 tiles of one language and zoom: 4096 entries of offset
 * and length (u32, little endian), then the images. A few dozen files instead
 * of tens of thousands, small enough for the dashboard's upload.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { LANGS } from "./langs.mjs";
import { MIN_ZOOM, covers, gridFor } from "./coverage.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const WORK = path.resolve(arg("work", "map-tiles-work"));
const VERSION = arg("version", "v1");
const TO = path.join(WORK, "upload", "tiles", VERSION);
const SIDE = 64;
const HEADER = SIDE * SIDE * 8;

const packs = new Map(); // file → Map(slot → where the image is)
const seen = new Set();
for (const name of fs.readdirSync(path.join(WORK, "out")).filter((f) => f.endsWith(".jsonl"))) {
  const file = path.join(WORK, "out", name.replace(/jsonl$/, "bin"));
  for (const line of fs.readFileSync(path.join(WORK, "out", name), "utf8").split("\n").filter(Boolean)) {
    const { lang, z, x, y, at, len } = JSON.parse(line);
    const key = `${lang}/${z}/${Math.floor(x / SIDE)}_${Math.floor(y / SIDE)}.bin`;
    if (!packs.has(key)) packs.set(key, new Map());
    packs.get(key).set((y % SIDE) * SIDE + (x % SIDE), { file, at, len });
    seen.add(`${lang}/${z}/${x}/${y}`);
  }
}

const missing = [];
for (const [lang, deepest] of Object.entries(LANGS))
  for (let z = MIN_ZOOM; z <= deepest; z += 1) {
    const g = gridFor(z);
    for (let y = g.y0; y < g.y0 + g.h; y += 1)
      for (let x = g.x0; x < g.x0 + g.w; x += 1)
        if (covers(z, x, y) && !seen.has(`${lang}/${z}/${x}/${y}`)) missing.push(`${lang}/${z}/${x}/${y}`);
  }
if (missing.length) {
  console.error(`${missing.length} tiles were not drawn, first: ${missing.slice(0, 5).join(", ")}`);
  process.exit(1);
}

const open = new Map();
const handle = (file) => open.get(file) ?? open.set(file, fs.openSync(file)).get(file);
let total = 0;
let biggest = 0;
for (const [key, tiles] of packs) {
  const head = Buffer.alloc(HEADER);
  const bodies = [];
  const same = new Map(); // empty sea and desert repeat: kept once
  let at = HEADER;
  for (const [slot, from] of [...tiles].sort((a, b) => a[0] - b[0])) {
    const body = Buffer.alloc(from.len);
    fs.readSync(handle(from.file), body, 0, from.len, from.at);
    if (body.toString("latin1", 0, 4) !== "RIFF" || body.toString("latin1", 8, 12) !== "WEBP" || body.readUInt32LE(4) + 8 !== from.len)
      throw new Error(`${key} slot ${slot}: not a whole WebP`);
    const hash = createHash("sha1").update(body).digest("hex");
    if (!same.has(hash)) {
      same.set(hash, at);
      bodies.push(body);
      at += body.length;
    }
    head.writeUInt32LE(same.get(hash), slot * 8);
    head.writeUInt32LE(from.len, slot * 8 + 4);
  }
  fs.mkdirSync(path.dirname(path.join(TO, key)), { recursive: true });
  fs.writeFileSync(path.join(TO, key), Buffer.concat([head, ...bodies]));
  total += at;
  biggest = Math.max(biggest, at);
}
// The list of packs, uploaded last: until it is there the Worker answers 404
// and the site shows its other map, never a half-empty one.
fs.writeFileSync(path.join(TO, "ready.txt"), `${[...packs.keys()].sort().join("\n")}\n`);
const mb = (n) => `${(n / 1e6).toFixed(0)} MB`;
console.log(`${seen.size} tiles, ${packs.size} packs, ${mb(total)}, biggest ${mb(biggest)} → ${TO}`);
