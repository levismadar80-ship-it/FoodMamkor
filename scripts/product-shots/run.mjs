/**
 * Module:   product-shots/run
 * Purpose:  Takes every product picture and clip again from its recipe,
 *           compares each with the file the site has, and replaces only what
 *           changed. Nobody has to remember to retake a picture.
 * Usage:    bash scripts/product-shots/stack.sh up
 *           node scripts/product-shots/run.mjs [--only id,id] [--check]
 *           (--check compares and reports, and replaces nothing)
 * Touches:  frontend/public/** (the changed files) and
 *           frontend/lib/product-shots.json (id → file and size).
 * Output:   $SHOTS_DIR/report.json, $SHOTS_DIR/report.md, and before/after
 *           pairs in $SHOTS_DIR/out. Exit 1 when a recipe is broken; the
 *           pictures of the other recipes are still replaced.
 * Why a new name for a changed picture: the image optimizer and browsers keep
 *           the old picture under the old address, so the name carries a hash.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { BASE, ROOT, sharp, start, stop } from "./lib.mjs";
import { RECIPES } from "./recipes.mjs";
import { differs } from "./compare.mjs";
import { encodeClip, posterOf } from "./clip.mjs";

const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
const check = args.includes("--check");
const PUBLIC = join(ROOT, "frontend/public");
const MANIFEST = join(ROOT, "frontend/lib/product-shots.json");
// The screens each clip stops on: compared, never served.
const STILLS = join(ROOT, "frontend/e2e/visual/product-shots/stills");
const DIR = process.env.SHOTS_DIR || "/tmp/product-shots";
const OUT = join(DIR, "out");
mkdirSync(OUT, { recursive: true });

const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
const hash = (buffer) => createHash("sha256").update(buffer).digest("hex").slice(0, 8);

/** PNG of the screen → the picture as the site serves it. */
async function encode(png, r) {
  let image = sharp(png).removeAlpha();
  if (r.width) image = sharp(await image.resize({ width: r.inner ?? r.width, kernel: "lanczos3" }).png().toBuffer());
  const meta = await image.metadata();
  if (r.height && !r.background && meta.height > r.height) {
    image = sharp(await image.extract({ left: 0, top: 0, width: meta.width, height: r.height }).png().toBuffer());
  }
  if (r.background) image = sharp(await image.resize({ width: r.width, height: r.height, fit: "contain", background: r.background }).png().toBuffer());
  return image.webp({ quality: r.quality, effort: 6 }).toBuffer({ resolveWithObject: true });
}

/** Write `buffer` under a name with its hash. In CI the file it replaces goes; on a computer it is only named. */
function replace(oldSrc, dir, id, ext, buffer) {
  const src = `/${dir}/${id}.${hash(buffer)}.${ext}`;
  mkdirSync(dirname(join(PUBLIC, src)), { recursive: true });
  writeFileSync(join(PUBLIC, src), buffer);
  if (oldSrc && oldSrc !== src && existsSync(join(PUBLIC, oldSrc))) {
    if (process.env.CI) unlinkSync(join(PUBLIC, oldSrc));
    else console.log(`  no longer used: frontend/public${oldSrc}`);
  }
  return src;
}

if (!(await fetch(BASE).catch(() => null))?.ok) {
  console.error(`product-shots: nothing answers on ${BASE}. Start it: bash scripts/product-shots/stack.sh up`);
  process.exit(2);
}
const report = { changed: [], same: [], broken: [] };
await start();
for (const r of RECIPES) {
  if (only && !only.includes(r.id)) continue;
  try {
    const made = await r.shoot();
    const old = manifest[r.id];
    const isClip = r.kind === "clip";
    const next = isClip ? { data: await posterOf(made), info: made.size } : await encode(made, r);
    const name = r.name ?? r.id.replace(/^[a-z]+-/, "");
    const stills = join(STILLS, `${name}.webp`);
    const before = isClip ? stills : old && join(PUBLIC, old.src);
    // A clip is compared by the screens it stops on, before it is encoded.
    const fresh = isClip ? made.stills : next.data;
    const how = before && existsSync(before) ? await differs(before, fresh) : "there is no file yet";
    writeFileSync(join(OUT, `${r.id}.after.webp`), fresh);
    if (before && existsSync(before)) writeFileSync(join(OUT, `${r.id}.before.webp`), readFileSync(before));
    if (!how) {
      report.same.push(r.id);
    } else {
      report.changed.push({ id: r.id, how });
      if (!check) {
        const size = { width: next.info.width, height: next.info.height };
        if (isClip) writeFileSync(stills, made.stills);
        manifest[r.id] = isClip
          ? {
              src: replace(old?.src, r.dir, name, "mp4", await encodeClip(made)),
              poster: replace(old?.poster, r.dir, `${name}-poster`, "webp", next.data),
              ...size,
            }
          : { src: replace(old?.src, r.dir, name, "webp", next.data), ...size };
      }
    }
    console.log(how ? "CHANGED" : "same   ", r.id, how || "");
  } catch (e) {
    report.broken.push({ id: r.id, why: e.message.split("\n")[0].slice(0, 300) });
    console.log("BROKEN ", r.id, report.broken.at(-1).why);
  }
}
await stop();

if (!check && report.changed.length) {
  const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(MANIFEST, JSON.stringify(sorted, null, 2) + "\n");
}
writeFileSync(join(DIR, "report.json"), JSON.stringify(report, null, 2));
const list = (rows) => rows.map((x) => `- \`${x.id}\`: ${x.how ?? x.why}`).join("\n") || "- none";
writeFileSync(
  join(DIR, "report.md"),
  `${report.changed.length} changed, ${report.same.length} the same, ${report.broken.length} broken recipes.\n\n**Changed**\n${list(report.changed)}\n\n**Broken recipes** (the site keeps the old picture)\n${list(report.broken)}\n`,
);
console.log(`product-shots: ${report.changed.length} changed, ${report.same.length} the same, ${report.broken.length} broken.`);
process.exitCode = report.broken.length ? 1 : 0;
