#!/usr/bin/env node
// @ts-check
/**
 * shared-parts-picture — one screen with its shared parts outlined in green and
 * the parts written by hand in red (MEH-4821, after Uber's «Base Counter»).
 *
 * Module:   scripts/qa/shared-parts-picture.mjs
 * Purpose:  React's development build keeps, on every element, the component that
 *           wrote it. For each button, link, field, heading, table and opening row
 *           on the screen: written by a part of components/ui or by an owner in
 *           one-owner-per-job.json is green, by any other component red. A link
 *           drawn by the library itself is left alone, as in shared-parts.mjs.
 * Input:    a running `next dev` (a production build has no such record).
 * Does NOT: send anything: every request of the page that is not a GET is stopped.
 * Usage:    node scripts/qa/shared-parts-picture.mjs --base http://localhost:3000 --out DIR /he /he/producers
 *           [--width 390]
 * Related:  scripts/qa/shared-parts.mjs (the same count from the code, every page).
 */
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { partNames, score } from "./shared-parts.mjs";

const args = process.argv.slice(2);
/** @param {string} name @param {string} other */
const option = (name, other) => {
  const at = args.indexOf(name);
  return at < 0 ? other : args.splice(at, 2)[1];
};
const base = option("--base", "http://localhost:3000");
const out = option("--out", "");
const width = Number(option("--width", "390"));
if (!out || args.length === 0) throw new Error("Error: give --out DIR and at least one address, e.g. --out /tmp/parts /he");
mkdirSync(out, { recursive: true });

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { chromium } = createRequire(import.meta.url)("playwright");
const names = partNames(root);

/** Runs in the page. @param {{ shared: string[], own: string[] }} known */
function outline({ shared, own }) {
  const isShared = new Set(shared), isOwn = new Set(own);
  const count = { shared: 0, hand: 0, /** @type {Record<string, number>} */ by: {} };
  for (const el of document.querySelectorAll("button, a, input:not([type=hidden]), select, textarea, summary, table, h1, h2, h3")) {
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2 || el.closest("nextjs-portal")) continue;
    const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
    if (!key) continue;
    // The component whose code holds the tag; through a library link, up to ours.
    let owner = /** @type {any} */ (el)[key]._debugOwner, direct = true, kind = "";
    for (; owner && !kind; owner = owner._debugOwner ?? owner.owner) {
      const type = owner.type;
      const name = owner.name ?? type?.displayName ?? type?.name ?? type?.render?.name ?? "";
      if (isShared.has(name)) kind = "shared";
      else if (isOwn.has(name)) kind = direct ? "hand" : "library";
      if (kind === "hand") count.by[name] = (count.by[name] ?? 0) + 1;
      direct = false;
    }
    if (kind !== "shared" && kind !== "hand") continue;
    count[kind] += 1;
    /** @type {HTMLElement} */ (el).style.outline = `3px solid ${kind === "shared" ? "#1a9c4a" : "#e01b24"}`;
    /** @type {HTMLElement} */ (el).style.outlineOffset = "-1px";
  }
  return count;
}

const browser = await chromium.launch();
try {
  for (const address of args) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: 2 });
    await page.route("**/*", (route) => (route.request().method() === "GET" ? route.fallback() : route.abort()));
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
    await page.goto(base + address, { waitUntil: "load", timeout: 180_000 });
    await page.waitForTimeout(4000);
    const n = await page.evaluate(outline, names);
    if (n.shared + n.hand === 0) throw new Error(`Error: no part was recognised on ${address}: is this a \`next dev\` server?`);
    await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => el.remove()));
    const file = path.join(out, `${width}-${address.replace(/\W+/g, "-").replace(/^-|-$/g, "") || "home"}.png`);
    await page.screenshot({ path: file, fullPage: true });
    console.log(`${String(score(n.shared, n.hand)).padStart(3)}%  ${n.shared} shared, ${n.hand} by hand  ${address}  ${JSON.stringify(n.by)}  ${file}`);
    await page.close();
  }
} finally {
  await browser.close();
}
