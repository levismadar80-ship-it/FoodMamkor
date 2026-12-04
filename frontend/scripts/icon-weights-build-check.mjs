#!/usr/bin/env node
/**
 * Module:   icon-weights-build-check
 * Purpose:  MEH-4277 — fail the CI build when the Phosphor weights loader
 *           (lib/phosphor-weights-loader.cjs, next.config.js turbopack.rules)
 *           stopped applying. Nothing else would notice: icons still render,
 *           only the ~45 KB it saves comes back.
 * How:      after `next build`, reads .next/static/chunks. A `["duotone",` map
 *           entry means an icon module went through unstripped (every icon
 *           has one; `["light",` is not used, an unrelated array in the
 *           dashboard starts with it). Control: at
 *           least one `["regular",` entry, or the chunks are not the icon
 *           build and every pass would be void.
 * Runs:     as `postbuild`, in CI only, like static-routes-guard.mjs. Exits 0
 *           on Vercel (VERCEL_ENV set) and outside CI unless run with --force.
 * Usage:    node scripts/icon-weights-build-check.mjs [--force]
 * History:  MEH-4277 (creation, reviewer finding).
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHUNKS = path.join(ROOT, ".next/static/chunks");

/** Pure: count the weight entries in a set of chunk sources. */
export function countWeights(sources) {
  let regular = 0;
  let dropped = 0;
  for (const src of sources) {
    regular += (src.match(/\["regular",/g) || []).length;
    dropped += (src.match(/\["duotone",/g) || []).length;
  }
  return { regular, dropped };
}

function main() {
  const force = process.argv.includes("--force");
  if (process.env.VERCEL_ENV) return 0;
  if (!process.env.CI && !force) {
    console.log("icon-weights-build-check: skipped outside CI (--force runs it locally)");
    return 0;
  }
  if (!existsSync(CHUNKS)) {
    console.error(`icon-weights-build-check: ${CHUNKS} is missing — run after next build`);
    return 1;
  }
  const sources = readdirSync(CHUNKS)
    .filter((f) => f.endsWith(".js"))
    .map((f) => readFileSync(path.join(CHUNKS, f), "utf8"));
  const { regular, dropped } = countWeights(sources);
  if (regular === 0) {
    console.error("icon-weights-build-check: no Phosphor icon found in the chunks — the check cannot see the icons, every pass is void");
    return 1;
  }
  if (dropped > 0) {
    console.error(
      `icon-weights-build-check: ${dropped} duotone icon entries in the build — the weights loader in next.config.js turbopack.rules did not run (MEH-4277)`,
    );
    return 1;
  }
  console.log(`icon-weights-build-check: OK — ${regular} icons, no dropped weight in the build`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main());
