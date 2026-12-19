#!/usr/bin/env node
//
// Module:   pr-screenshots.mjs
// Purpose:  Rule 23/38 screenshots without a person (Topaz 18/12/2026: PRs sat
//           waiting for someone to capture and attach them). Run by
//           .github/workflows/pr-screenshots.yml on a PR, against the PR's
//           production build served on localhost (staging backend). Captures the most-affected pages at the rule
//           38 sizes — phone 390×844 WebKit + desktop 1280 Chromium — as
//           compressed JPEGs, for the workflow to upload and link on the PR.
// Input:    env CHANGED_FILES (one path per line), PR_BODY (optional line
//           `Screenshot pages: /a, /b` overrides the derived pages), BASE_URL
//           (default http://localhost:3000), OUT_DIR (default pr-screenshots),
//           PR_SCREENSHOTS_DRY_RUN=1 (print the pages and stop).
// Output:   OUT_DIR/*.jpg, OUT_DIR/pages.txt and OUT_DIR/manifest.json (one entry
//           per shot: route, browser that really ran, viewport, file). The workflow
//           turns the manifest into the `PR screenshots` status that Mergify
//           requires; a Chromium fallback is recorded as chromium, never as
//           webkit. Exit 0 with no files when the diff has no UI file (same
//           test as pr-evidence-guard.sh is_ui_file).
// Does NOT: compare against a baseline (the VRT specs do that), log in, or
//           open anything but BASE_URL.
//
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");

const BASE = process.env.BASE_URL || "http://localhost:3000";
const OUT = path.resolve(process.env.OUT_DIR || "pr-screenshots");
const MAX_PAGES = 6;
const SAFE_PATH = /^\/[A-Za-z0-9/_.\-]*$/;

const files = (process.env.CHANGED_FILES || "").split("\n").map((f) => f.trim()).filter(Boolean);

// Same as pr-evidence-guard.sh is_ui_file.
const isUi = (f) =>
  /^frontend\/(app|components)\//.test(f) && !/__tests__|\.test\.|\.spec\.|\.md$/.test(f);

// frontend/app/[locale]/(group)/producers/[slug]/page.js → /producers
function routeOf(file) {
  if (!file.startsWith("frontend/app/")) return "/";
  const segs = file.slice("frontend/app/".length).split("/").slice(0, -1);
  const out = [];
  for (const s of segs) {
    if (s === "[locale]" || /^\(.*\)$/.test(s)) continue;
    if (s === "api") return null;
    if (/^[[@_]/.test(s)) break;
    out.push(s);
  }
  return "/" + out.join("/");
}

const ui = files.filter(isUi);
if (ui.length === 0) {
  console.log("pr-screenshots: no UI file in the diff — nothing to capture");
  process.exit(0);
}

let pages = [];
const override = (process.env.PR_BODY || "").match(/^[\s>*-]*Screenshot pages:\s*(.+)$/im);
if (override) pages = override[1].split(/[\s,]+/).filter((p) => SAFE_PATH.test(p) && !p.includes("//"));
if (pages.length === 0) pages = ui.map(routeOf).filter((p) => p !== null);
pages = [...new Set(pages.length ? pages : ["/"])].slice(0, MAX_PAGES);
if (process.env.PR_SCREENSHOTS_DRY_RUN) {
  console.log(pages.join("\n"));
  process.exit(0);
}

const require = createRequire(path.join(root, "frontend", "package.json"));
const { chromium, webkit } = require("@playwright/test");

mkdirSync(OUT, { recursive: true });
const slug = (p) => (p === "/" ? "home" : p.slice(1).replace(/[^A-Za-z0-9]+/g, "-"));

const manifest = [];

async function shoot(browserType, name, contextOptions) {
  let browser;
  let used = browserType;
  try {
    browser = await browserType.launch();
  } catch (e) {
    if (browserType === chromium) throw e;
    console.log(`pr-screenshots: ${name} browser unavailable (${e.message.split("\n")[0]}), using Chromium`);
    used = chromium;
    browser = await chromium.launch();
    name += "-chromium";
  }
  const context = await browser.newContext({ locale: "he-IL", ...contextOptions });
  const page = await context.newPage();
  for (const p of pages) {
    try {
      await page.goto(BASE + p, { waitUntil: "networkidle", timeout: 30000 });
    } catch (e) {
      console.log(`pr-screenshots: ${p} did not settle (${e.message.split("\n")[0]}); capturing anyway`);
    }
    const file = path.join(OUT, `${slug(p)}-${name}.jpg`);
    await page.screenshot({ path: file, fullPage: true, type: "jpeg", quality: 70 });
    manifest.push({ route: p, browser: used.name(), viewport: page.viewportSize(), file: path.basename(file) });
    console.log(`pr-screenshots: ${file}`);
  }
  await browser.close();
}

await shoot(webkit, "phone-390", {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
await shoot(chromium, "desktop-1280", { viewport: { width: 1280, height: 800 } });
writeFileSync(path.join(OUT, "pages.txt"), pages.join("\n") + "\n");
writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
