#!/usr/bin/env node
/**
 * Module:   gallery-site (MEH-4467, Sapir 26/12/2026: «אז תשתמש בreg cli»)
 * Purpose:  Turns the pictures of frontend/e2e/gallery into one page that shows
 *           every screen of the site, what changed since last time on top. The
 *           comparison and the page are reg-cli's (MIT); this file brings the
 *           last pictures and names them alike.
 * Usage:    node scripts/qa/gallery-site.mjs <pictures> <site> [address of the gallery that is online now]
 * Output:   <site>/index.html, reg.json (the same list for a session to read), actual/, expected/, diff/
 * Does NOT: take pictures, or publish. With no gallery online every picture is new.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const REG_CLI = "reg-cli@0.19.0";
/** The part of a picture that may differ and still count as the same: a date or a clock, not a moved line. */
const SAME_UP_TO = "0.0005";
const AT_ONCE = 8;
/** Not for search engines, and each name reads in the direction of its own words. */
const HEAD = '<meta name="robots" content="noindex"><style>span, a, p, li, h3, button { unicode-bidi: plaintext }</style>';

/** One screen keeps one name here even when its title changes: the folder, and the route in the brackets. */
export const screenOf = (file) => {
  const route = /\(([^()]*)\)\.png$/.exec(file)?.[1];
  return route ? `${path.posix.dirname(file)}/${route}` : file;
};

/** Where to keep each earlier picture: beside the new one of the same screen, or under its own name when that screen is gone. */
export function placeEarlier(earlier, now) {
  const today = new Map(now.map((file) => [screenOf(file), file]));
  return earlier.map((file) => [file, today.get(screenOf(file)) ?? file]);
}

const pngs = (dir) => readdirSync(dir, { recursive: true }).map((f) => String(f).split(path.sep).join("/")).filter((f) => f.endsWith(".png"));

async function bringEarlier(online, now, into) {
  const list = await fetch(new URL("reg.json", online));
  if (!list.ok) return console.log(`no gallery at ${online} yet (HTTP ${list.status}): every picture is new`);
  const { actualItems } = await list.json();
  const queue = placeEarlier(actualItems.filter((f) => f.endsWith(".png") && !f.split("/").includes("..")), now);
  let missed = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let job; (job = queue.shift()); ) {
      const [from, to] = job;
      const got = await fetch(new URL(`actual/${from.split("/").map(encodeURIComponent).join("/")}`, online)).catch(() => null);
      if (!got?.ok) { missed += 1; continue; }
      const file = path.join(into, to);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(await got.arrayBuffer()));
    }
  }));
  if (missed) console.log(`::warning::${missed} earlier pictures did not arrive and show as new`);
}

async function main([pictures, site, online]) {
  if (!pictures || !site || !existsSync(pictures)) throw new Error("usage: gallery-site.mjs <pictures> <site> [address]");
  const [actual, expected, diff] = ["actual", "expected", "diff"].map((d) => path.join(site, d));
  for (const dir of [actual, expected, diff]) mkdirSync(dir, { recursive: true });
  cpSync(pictures, actual, { recursive: true });
  const now = pngs(actual);
  if (now.length === 0) throw new Error(`no pictures in ${pictures}`);
  if (online) await bringEarlier(online, now, expected);

  const report = path.join(site, "index.html");
  const ran = spawnSync("npx", ["--yes", REG_CLI, actual, expected, diff, "-R", report, "-J", path.join(site, "reg.json"), "-I", "-T", SAME_UP_TO], { stdio: ["ignore", "ignore", "inherit"] });
  if (ran.status !== 0) throw new Error(`reg-cli ended with ${ran.status}`);
  const html = readFileSync(report, "utf8");
  writeFileSync(report, html.replace("<head>", `<head>${HEAD}`));
  const { newItems, deletedItems, failedItems, passedItems } = JSON.parse(readFileSync(path.join(site, "reg.json"), "utf8"));
  console.log(`${now.length} pictures: ${failedItems.length} changed, ${newItems.length} new, ${deletedItems.length} gone, ${passedItems.length} the same`);
}

if (process.argv[1] && import.meta.filename === path.resolve(process.argv[1])) await main(process.argv.slice(2));
