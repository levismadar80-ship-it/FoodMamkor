/**
 * Module:   map-tiles/render
 * Purpose:  Draw our quiet basemap once, as 1024px WebP tiles (512 CSS px), Hebrew and
 *           English, so the site shows plain images and loads no map engine.
 * Touches:  tiles.openfreemap.org (vector tiles and fonts, kept in <work>/cache),
 *           a headless Chromium, and files under <work>. Nothing in the repo.
 * Does NOT: make the files to upload (pack.mjs) or upload them (README.md).
 * History:  MEH-953 (creation).
 *
 * node render.mjs --work <dir> --worker 0/4   run once per worker; safe to stop
 * and start again, finished drawings are skipped.
 *
 * Each drawing covers 4x4 tiles plus a 256px edge on every side that is cut
 * off, so a name near the border is placed the same way in both neighbours
 * (seams.mjs measures it).
 */
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { LANGS } from "./langs.mjs";
import { META, drawings, covers, xToLng, yToLat } from "./coverage.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const WORK = path.resolve(arg("work", "map-tiles-work"));
const [WORKER, WORKERS] = arg("worker", "0/1").split("/").map(Number);
const ONLY = arg("only", ""); // "z/x/y,…" of top-left tiles, for a sample
const SHOTS = arg("shots", ""); // keep the uncut drawings here (seams.mjs)
const EDGE = 256;
const CSS = 512; // one tile on screen
const TILE = 2 * CSS; // its image
const HOST = "https://tiles.openfreemap.org/";
const HERE = import.meta.dirname;
// maplibre-gl, sharp and playwright are not the site's dependencies: README.md.
const need = createRequire(path.join(WORK, "deps", "x.js"));
const sharp = need("sharp");
const { chromium } = createRequire(import.meta.url)("playwright");

fs.mkdirSync(path.join(WORK, "cache"), { recursive: true });
fs.mkdirSync(path.join(WORK, "out"), { recursive: true });

// A place with no name in the page's language is left out rather than shown in
// Arabic. A street in Israel usually has only `name`, which is Hebrew, so a
// street falls back to it unless it holds Arabic letters.
const ARABIC = [..."اليومنربةدعحسفقك"];
const NO_ARABIC = ["all", ...ARABIC.map((c) => ["!", ["in", c, ["get", "name"]]])];
const NAMES = {
  he: {
    name: ["coalesce", ["get", "name:he"], ["get", "name"]],
    place: ["has", "name:he"],
    road: ["any", ["has", "name:he"], ["all", ["has", "name"], NO_ARABIC]],
  },
  en: {
    name: ["coalesce", ["get", "name:en"], ["get", "name:latin"]],
    place: ["any", ["has", "name:en"], ["has", "name:latin"]],
    road: ["any", ["has", "name:en"], ["has", "name:latin"]],
  },
};
function styleFor(origin, tiles) {
  const style = JSON.parse(fs.readFileSync(path.join(HERE, "style.json"), "utf8"));
  style.glyphs = `${origin}/up/fonts/{fontstack}/{range}.pbf`;
  style.sources.openmaptiles = { type: "vector", tiles: [tiles.replace(HOST, `${origin}/up/`)], maxzoom: 14 };
  style.layers = style.layers.flatMap((layer) => {
    const kind = layer.metadata?.label;
    if (!kind) return [layer];
    return Object.entries(NAMES).map(([lang, names]) => ({
      ...layer,
      id: `${layer.id}@${lang}`,
      filter: layer.filter.map((part) => (part === "@label" ? names[kind] : part)),
      layout: { ...layer.layout, "text-field": names.name, visibility: lang === "he" ? "visible" : "none" },
    }));
  });
  return style;
}

const pending = new Map();
/** One upstream file, from the cache or downloaded once. */
function upstream(url) {
  const file = path.join(WORK, "cache", createHash("md5").update(url).digest("hex"));
  if (fs.existsSync(file)) return Promise.resolve(file);
  if (!pending.has(url)) {
    const part = `${file}.${process.pid}`;
    pending.set(url, new Promise((resolve, reject) => {
      // curl, not fetch: Node's fetch ignores HTTPS_PROXY.
      execFile("curl", ["-sf", "--compressed", "--retry", "5", "-m", "60", "-o", part, url], (err) => {
        pending.delete(url);
        if (err) return reject(new Error(`${url}: curl ${err.code}`));
        if (!fs.existsSync(part)) fs.writeFileSync(part, "");
        fs.renameSync(part, file);
        return resolve(file);
      });
    }));
  }
  return pending.get(url);
}

const PAGE = `<!doctype html><meta charset=utf-8><style>body{margin:0}#g{position:absolute;inset:0}</style><div id=g></div>
<script type=module>
const M = await import("/deps/maplibre-gl/dist/maplibre-gl.mjs");
window.errors = [];
const g = new M.Map({ container: "g", style: "/style.json", center: [35, 32], zoom: 1, attributionControl: false, interactive: false,
  fadeDuration: 0, maxZoom: 20, renderWorldCopies: true, maxCanvasSize: [8192, 8192], canvasContextAttributes: { preserveDrawingBuffer: true } });
g.on("error", (e) => errors.push(String(e.error?.message || e.error)));
const idle = () => new Promise((r) => { g.once("idle", r); g.triggerRepaint(); });
window.draw = async (lng, lat, zoom, lang) => {
  for (const l of g.getStyle().layers) { const at = l.id.split("@")[1]; if (at) g.setLayoutProperty(l.id, "visibility", at === lang ? "visible" : "none"); }
  g.jumpTo({ center: [lng, lat], zoom });
  await idle();
  const c = g.getCenter(), v = g.getCanvas();
  return { dx: Math.abs(c.lng - lng), dy: Math.abs(c.lat - lat), w: v.width, zoom: g.getZoom() };
};
g.on("load", () => { window.ready = 1; });
</script>`;

// The only files the drawing page may ask this server for.
const UPSTREAM = /^(?:planet\/[\w-]+\/\d+\/\d+\/\d+\.pbf|fonts\/[\w ,-]+\/\d+-\d+\.pbf)$/;
const DEPS = /^maplibre-gl\/dist\/[\w-][\w.-]*$/;

const planet = JSON.parse(fs.readFileSync(await upstream(`${HOST}planet`), "utf8"));
const TILES = planet.tiles[0];
let failed = [];
const server = createServer(async (req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  const send = (type, body) => { res.writeHead(200, { "content-type": type }); res.end(body); };
  try {
    if (url === "/") return send("text/html", PAGE);
    if (url === "/style.json") return send("application/json", JSON.stringify(styleFor(`http://localhost:${server.address().port}`, TILES)));
    const [, kind, file] = url.match(/^\/(up|deps)\/(.+)$/) || [];
    if (kind === "up" && UPSTREAM.test(file)) {
      const safe = file.split("/").map(encodeURIComponent).join("/");
      return send("application/x-protobuf", fs.readFileSync(await upstream(HOST + safe)));
    }
    if (kind === "deps" && DEPS.test(file)) return send("text/javascript", fs.readFileSync(path.join(WORK, "deps/node_modules", file)));
    if (kind) failed.push(`refused: ${url}`);
  } catch (err) {
    failed.push(String(err));
  }
  res.writeHead(404);
  return res.end();
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));

const store = path.join(WORK, "out", `w${WORKER}of${WORKERS}`);
const doneFile = `${store}.done`;
// Every worker's list, so a run with another number of workers repeats nothing.
// `--only` draws what it is asked for even when it was drawn before.
const lists = fs.readdirSync(path.join(WORK, "out")).filter((f) => f.endsWith(".done"));
const done = new Set(lists.flatMap((f) => fs.readFileSync(path.join(WORK, "out", f), "utf8").split("\n")));
const data = fs.openSync(`${store}.bin`, "a");
let at = fs.fstatSync(data).size;

const jobs = ONLY
  ? ONLY.split(",").map((s) => { const [z, x, y] = s.split("/").map(Number); return { z, x, y }; })
  : drawings().filter((_, i) => i % WORKERS === WORKER);
const size = META * CSS + 2 * EDGE;
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader"] });
const open = async () => {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 2 });
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.waitForFunction("window.ready", null, { timeout: 120_000 });
  return page;
};
let page = await open();
const started = Date.now();
let count = 0;
for (const { z, x, y } of jobs) {
  const key = `${z}/${x}/${y}`;
  if (!ONLY && done.has(key)) continue;
  const rows = [];
  failed = [];
  for (const [lang, deepest] of Object.entries(LANGS)) {
    if (z > deepest) continue;
    const want = [xToLng(x + META / 2, z), yToLat(y + META / 2, z), z, lang];
    const got = await page.evaluate((a) => window.draw(...a), want);
    const errors = await page.evaluate(() => window.errors.splice(0));
    if (errors.length || failed.length) throw new Error(`${key} ${lang}: ${[...errors, ...failed].join("; ")}`);
    if (got.w !== size * 2) throw new Error(`${key}: canvas ${got.w}px, wanted ${size * 2}`);
    if (got.dx > 1e-6 || got.dy > 1e-6 || got.zoom !== z) throw new Error(`${key}: camera moved ${JSON.stringify(got)}`);
    const shot = await page.screenshot({ type: "png" });
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, `${lang}-${z}-${x}-${y}.png`), shot);
    const raw = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const image = { raw: { width: raw.info.width, height: raw.info.height, channels: raw.info.channels } };
    await Promise.all(Array.from({ length: META * META }, async (_, i) => {
      const tx = x + (i % META);
      const ty = y + Math.floor(i / META);
      if (!covers(z, tx, ty)) return;
      const left = 2 * EDGE + (i % META) * TILE;
      const top = 2 * EDGE + Math.floor(i / META) * TILE;
      const body = await sharp(raw.data, image).extract({ left, top, width: TILE, height: TILE }).webp({ quality: 78, effort: 4 }).toBuffer();
      rows.push({ lang, z, x: tx, y: ty, body });
    }));
  }
  let index = "";
  for (const { body, ...tile } of rows) {
    fs.writeSync(data, body, 0, body.length, at);
    index += `${JSON.stringify({ ...tile, at, len: body.length })}\n`;
    at += body.length;
  }
  fs.appendFileSync(`${store}.jsonl`, index);
  fs.appendFileSync(doneFile, `${key}\n`);
  count += 1;
  if (count % 10 === 0) console.log(`${new Date().toISOString()} ${key} · ${count} drawn, ${((Date.now() - started) / count / 1000).toFixed(1)}s each`);
  // A page left open for hours keeps growing.
  if (count % 150 === 0) { await page.close(); page = await open(); }
}
console.log(`worker ${WORKER}: finished, ${count} drawn now`);
await browser.close();
server.close();
