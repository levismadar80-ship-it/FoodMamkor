#!/usr/bin/env node
/**
 * Module:   release/home_pictures
 * Purpose:  Before a version goes up: the whole home page as it is on the live
 *           site beside the one about to replace it (staging), on a phone and a
 *           computer, in one picture per width. Two changes that are each fine
 *           alone can look wrong together, and nobody had looked at both on one
 *           page (Sapir 29/12: a cream strip between the green bands).
 * Usage:    node scripts/release/home_pictures.mjs --out DIR
 *             [--live URL] [--next URL] [--page /]
 *           Staging needs VERCEL_AUTOMATION_BYPASS_SECRET.
 * Output:   DIR/home-phone.png, DIR/home-computer.png, and DIR/summary.md:
 *           what screenChecks measures on the new page and not on the live one.
 * Exit:     0 pictures were made (findings are for reading), 1 one of the pages
 *           did not open or did not finish loading, 2 wrong arguments.
 * Does NOT: judge how the page looks (the thread that runs the release opens
 *           the pictures, docs/RELEASE_CHECKLIST.md part ב׳), change anything,
 *           or visit any page but the home page: two visits to each site.
 * Related:  .github/workflows/release-pictures.yml, frontend/e2e/_screen-checks.mjs
 * History:  MEH-2441 (Sapir 29/12, «מאשרת»).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const WIDTHS = [
  { name: "phone", title: "טלפון", viewport: { width: 390, height: 844 }, scale: 2 },
  { name: "computer", title: "מחשב", viewport: { width: 1280, height: 800 }, scale: 1 },
];

export function parseArgs(argv) {
  const a = { out: "", live: "https://mehamakor.co.il", next: "https://staging.mehamakor.co.il", page: "/" };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, "");
    if (!argv[i].startsWith("--") || !(key in a) || !argv[i + 1]) throw new Error(`unknown or empty argument ${argv[i]}`);
    a[key] = argv[i + 1];
  }
  if (!a.out) throw new Error("--out DIR is required");
  return a;
}

/** A finding without its numbers: 48px and 47px of the same strip are one finding. */
const shape = (problem) => problem.replace(/\d+(\.\d+)?/g, "#");

/** What the new page has and the live one has not. */
export function onlyNew(next, live) {
  const known = new Set(live.map(shape));
  return next.filter((p) => !known.has(shape(p)));
}

export function summary(rows) {
  return rows
    .map(({ title, fresh }) => `**${title}:** ${fresh.length ? `\n${fresh.map((p) => `- ${p}`).join("\n")}` : "המדידה לא מצאה משהו חדש."}`)
    .join("\n\n");
}

/** Scroll to the end and back, so everything that loads on the way is there. */
async function loadWholePage(page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) {
      scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 200));
    }
    scrollTo(0, 0);
    await Promise.all([...document.images].filter((i) => i.currentSrc).map((i) => i.decode().catch(() => {})));
  });
}

async function shoot(browser, base, path, width, file, checks) {
  const { scopeBypassToOrigin } = await import(pathToFileURL(join(ROOT, "frontend/e2e/_bypass-scope.mjs")).href);
  const context = await browser.newContext({ viewport: width.viewport, deviceScaleFactor: width.scale, locale: "he-IL", reducedMotion: "reduce" });
  try {
    const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    if (secret && new URL(base).hostname.startsWith("staging.")) {
      await scopeBypassToOrigin(context, base, { "x-vercel-protection-bypass": secret });
    }
    const page = await context.newPage();
    const answer = await page.goto(new URL(path, base).href, { waitUntil: "load", timeout: 45_000 });
    if (!answer?.ok()) throw new Error(`${base}${path} answered ${answer?.status()}`);
    await page.locator("main h1").first().waitFor({ timeout: 15_000 });
    await loadWholePage(page);
    if (!(await checks.waitForLoadedState(page))) throw new Error(`${base}${path}: a loading message stayed on the page`);
    await page.screenshot({ path: file, fullPage: true });
    return (await checks.screenChecks(page, width.name)).problems;
  } finally {
    await context.close();
  }
}

/** Both pictures in one, from the top, with a title over each. */
async function sideBySide(browser, width, live, next, file) {
  const img = (f) => `data:image/png;base64,${readFileSync(f).toString("base64")}`;
  const w = Math.min(width.viewport.width, 700);
  const page = await browser.newPage({ viewport: { width: w * 2 + 60, height: 800 }, deviceScaleFactor: width.name === "phone" ? 1.5 : 1 });
  try {
    await page.setContent(`<html dir="rtl"><style>body{margin:20px;background:#ddd;font:bold 22px sans-serif;display:flex;gap:20px;align-items:flex-start}
      figure{margin:0;width:${w}px}img{width:100%;display:block}figcaption{padding:8px 0}</style>
      <figure><figcaption>באתר עכשיו</figcaption><img src="${img(live)}"></figure>
      <figure><figcaption>עומד לעלות</figcaption><img src="${img(next)}"></figure></html>`);
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
    await page.screenshot({ path: file, fullPage: true });
  } finally {
    await page.close();
  }
}

async function main() {
  let a;
  try {
    a = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`home_pictures: ${e.message}`);
    process.exit(2);
  }
  mkdirSync(a.out, { recursive: true });
  const { chromium } = createRequire(join(ROOT, "frontend/package.json"))("playwright");
  const { launchChromium } = await import(pathToFileURL(join(ROOT, "scripts/qa/screens.mjs")).href);
  const checks = await import(pathToFileURL(join(ROOT, "frontend/e2e/_screen-checks.mjs")).href);
  const browser = await launchChromium(chromium);
  try {
    const rows = [];
    for (const width of WIDTHS) {
      const file = (which) => join(a.out, `${which}-${width.name}.png`);
      const live = await shoot(browser, a.live, a.page, width, file("live"), checks);
      const next = await shoot(browser, a.next, a.page, width, file("next"), checks);
      await sideBySide(browser, width, file("live"), file("next"), join(a.out, `home-${width.name}.png`));
      rows.push({ title: width.title, fresh: onlyNew(next, live) });
    }
    writeFileSync(join(a.out, "summary.md"), `${summary(rows)}\n`);
    console.log(summary(rows));
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(`home_pictures: ${e.message}`);
    process.exit(1);
  });
}
