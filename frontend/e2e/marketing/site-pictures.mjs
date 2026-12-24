/**
 * Module:   site-pictures
 * Purpose:  Takes again every picture of a screen that the business guides and
 *           /join/orders show, from the demo business on staging, and keeps the
 *           new one only when the screen really changed. One command, so a
 *           picture never shows last month's design or an old button name.
 * Touches:  frontend/public/images/guides/dashboard/, frontend/public/join/orders/.
 *           Reads staging over HTTP; writes nothing there.
 * Does NOT: take the /join pictures and clips (join-screenshots.mjs), or decide
 *           that a new picture is good: a person reviews the PR.
 * Related:  _sample-data.mjs (the fixed date and numbers), _frame-guards.mjs,
 *           lib/guide-dashboard-links.js, app/[locale]/join/orders/page.js,
 *           __tests__/SitePictures.test.js (every shown picture has a row here).
 * History:  MEH-4407 (creation, 24/12/2026).
 *
 * RUN (from frontend/):
 *   QA_BASE_URL=https://staging.mehamakor.co.il VERCEL_AUTOMATION_BYPASS_SECRET=… \
 *   DEMO_OWNER_PASSWORD=… PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium \
 *     node e2e/marketing/site-pictures.mjs [--only edit-bio,owner-nav] [--check] [--force] [--report changes.md]
 *
 *   --check   writes nothing, only says what changed.
 *   --force   keeps the new picture even when it looks the same.
 *   --report  also writes the list of changes as markdown, for the PR body.
 *
 * Exit: 0 all taken, 1 at least one picture could not be taken (its old file
 * stays as it was), 2 refused to run.
 */
import { chromium } from "playwright";
import sharp from "sharp";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { scopeBypassToOrigin } from "../_bypass-scope.mjs";
import { waitForLoadedState } from "../_screen-checks.mjs";
import { assertNotFlat, assertNotLoading, testMarkLine } from "./_frame-guards.mjs";
import { customerMenu, NOW, PATCHES } from "./_sample-data.mjs";
import { SITE_PICTURES } from "./_site-pictures-list.mjs";

const BASE = (process.env.QA_BASE_URL || "https://staging.mehamakor.co.il").replace(/\/$/, "");
const BYPASS = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || "";
const PASSWORD = process.env.DEMO_OWNER_PASSWORD || "";
const PUBLIC = path.resolve(import.meta.dirname, "../../public");
const VIEWPORT = { width: 390, height: 844 };
const PARALLEL = 4;
// A picture is «changed» when more than this share of its pixels differ by
// more than CHANNEL_STEP in some colour. Two runs of one build differ by 0 to
// 0.02% (text smoothing); one changed word in a card is above 0.1%.
const CHANGED_SHARE = 0.001;
const CHANNEL_STEP = 32;

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : "";
};
const CHECK = process.argv.includes("--check");
const FORCE = process.argv.includes("--force");
const ONLY = arg("--only").split(",").filter(Boolean);

function refuse(why) {
  console.error(`REFUSING: ${why}`);
  process.exit(2);
}
const host = new URL(BASE).hostname;
if (host === "mehamakor.co.il" || host === "www.mehamakor.co.il") refuse("production holds real businesses.");
if (!["localhost", "127.0.0.1"].includes(host) && !BYPASS) refuse("VERCEL_AUTOMATION_BYPASS_SECRET is not set, so every picture would be Vercel's sign-in page.");
if (!PASSWORD) refuse("DEMO_OWNER_PASSWORD is not set.");

async function newContext(browser) {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, locale: "he-IL", timezoneId: "Asia/Jerusalem", reducedMotion: "reduce", baseURL: BASE });
  if (BYPASS) await scopeBypassToOrigin(context, BASE, { "x-vercel-protection-bypass": BYPASS });
  await context.route(/vercel\.live/, (r) => r.abort());
  await context.clock.setFixedTime(new Date(NOW));
  await context.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  for (const [pattern, change] of PATCHES) {
    await context.route((url) => pattern.test(url.pathname), async (route) => {
      if (route.request().method() !== "GET") return route.abort();
      const response = await route.fetch();
      if (!response.ok()) return route.fulfill({ response });
      return route.fulfill({ response, json: change(await response.json()) });
    });
  }
  return context;
}

/**
 * Signs this context in as the demo owner. The access token works only with the
 * cookie the same sign-in sets (auth.py, the fingerprint), so the owner's pages
 * open in this very context.
 */
async function signIn(context) {
  const page = await context.newPage();
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  const answer = await page.evaluate(async ([email, password]) => {
    const r = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
    return { status: r.status, token: r.ok ? (await r.json()).access_token : "" };
  }, ["demo-owner@example.com", PASSWORD]);
  if (!answer.token) throw new Error(`the demo owner could not sign in (HTTP ${answer.status})`);
  // What a customer reads is the owner's own preview of the same menu: the
  // demo business has ordering off on staging, so its public menu is empty.
  const menu = await page.evaluate(async (t) => (await fetch("/api/producers/me/order-menu/preview", { headers: { authorization: `Bearer ${t}` } })).json(), answer.token);
  await page.close();
  await context.addInitScript((t) => localStorage.setItem("token", t), answer.token);
  return customerMenu(menu);
}

/** A visitor's page of the demo business with ordering turned on, for this browser only. */
async function asCustomer(context, menu) {
  await context.route((url) => /\/producers\/[^/]+\/order-menu$/.test(url.pathname), (route) => route.fulfill({ json: menu }));
  await context.route((url) => url.pathname === "/ruach-hasadeh", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/(takes_site_orders\\?":)false/g, "$1true");
    return route.fulfill({ response, body });
  });
}

/** What moves with the scroll or names the staging address does not belong in a picture. */
async function tidy(page, keepFixed) {
  await page.evaluate((keep) => {
    if (!keep) {
      for (const el of document.querySelectorAll("body *")) {
        if (["fixed", "sticky"].includes(getComputedStyle(el).position)) el.style.opacity = "0"; // not visibility: a child can turn that back on
      }
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeValue.includes("staging.mehamakor")) n.nodeValue = n.nodeValue.replace(/staging\.mehamakor\.(co\.il|online)/g, "mehamakor.co.il");
    }
    for (const img of document.images) img.loading = "eager";
  }, keepFixed);
  await page.waitForFunction(() => [...document.querySelectorAll("main img")].every((i) => i.complete), null, { timeout: 20_000 });
  await page.evaluate(() => document.fonts.ready);
}

/** Where the element is once it has a height and has stopped moving. */
async function stableBox(page, target, inView) {
  const read = () => target.evaluate((el, v) => {
    const r = el.getBoundingClientRect();
    return { y: r.top + (v ? 0 : window.scrollY), height: r.height };
  }, inView);
  let last = await read();
  for (let same = 0, tries = 0; same < 4 && tries < 60; tries += 1) {
    await page.waitForTimeout(150);
    const now = await read();
    same = now.height > 0 && now.y === last.y && now.height === last.height ? same + 1 : 0;
    last = now;
  }
  if (!last.height) throw new Error("the element never got a height");
  return last;
}

async function takeOne(context, shot, dir) {
  const page = await context.newPage();
  try {
    await page.goto(shot.route, { waitUntil: "domcontentloaded" });
    const target = shot.target(page).first();
    if (shot.prepare) await shot.prepare(page);
    await target.waitFor({ state: "visible", timeout: 15_000 });
    await waitForLoadedState(page);
    await page.waitForFunction(() => !document.querySelector('main [class*="skeleton"]'), null, { timeout: 15_000 }).catch(() => {}); // assertNotLoading has the last word
    await tidy(page, Boolean(shot.viewport));
    await assertNotLoading(target, shot.file);
    const dirty = testMarkLine(await target.innerText());
    if (dirty) throw new Error(`a test name is in the frame: «${dirty.slice(0, 40)}»`);
    const png = path.join(dir, `${path.basename(shot.file)}.png`);
    const width = shot.width / 2;
    const height = shot.height / 2;
    const box = await stableBox(page, target, Boolean(shot.viewport));
    const starts = { top: 0, bottom: VIEWPORT.height - height };
    const y = starts[shot.viewport] ?? Math.max(0, Math.round(box.y - (shot.pad ?? 8)));
    await page.screenshot({ path: png, fullPage: !shot.viewport, clip: { x: (VIEWPORT.width - width) / 2, y, width, height } });
    await assertNotFlat(png, shot.file);
    return { png, elementHeight: Math.round(box.height) };
  } catch (error) {
    // What was on the screen instead: the first question about a missing picture.
    await page.screenshot({ path: path.join(dir, `FAILED-${path.basename(shot.file)}.png`) }).catch(() => {});
    throw error;
  } finally {
    await page.close();
  }
}

/** The share of pixels that differ, or 1 when there is no old picture of this size. */
async function changedShare(oldFile, newBuffer) {
  if (!existsSync(oldFile)) return 1;
  const read = (input) => sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const [a, b] = await Promise.all([read(await readFile(oldFile)), read(newBuffer)]);
  if (a.info.width !== b.info.width || a.info.height !== b.info.height) return 1;
  let changed = 0;
  for (let i = 0; i < a.data.length; i += 3) {
    if (Math.abs(a.data[i] - b.data[i]) > CHANNEL_STEP || Math.abs(a.data[i + 1] - b.data[i + 1]) > CHANNEL_STEP || Math.abs(a.data[i + 2] - b.data[i + 2]) > CHANNEL_STEP) changed += 1;
  }
  return changed / (a.info.width * a.info.height);
}

const list = SITE_PICTURES.filter((s) => !ONLY.length || ONLY.includes(path.basename(s.file, ".webp")));
if (!list.length) refuse(`--only matches no picture. Names: ${SITE_PICTURES.map((s) => path.basename(s.file, ".webp")).join(", ")}`);

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  args: ["--ssl-version-max=tls1.2"], // testing-specs.md: Vercel resets the sandbox's TLS 1.3
});
const results = [];
const log = (line) => process.env.PICTURES_DEBUG && console.log(line);
try {
  const owner = await newContext(browser);
  const menu = await signIn(owner);
  const dir = await mkdtemp(path.join(os.tmpdir(), "site-pictures-"));
  console.log(`[pictures] working folder: ${dir}`);
  const queue = [...list];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let shot = queue.shift(); shot; shot = queue.shift()) {
      const file = path.join(PUBLIC, shot.file);
      // A customer's cart is kept in her browser, so each picture gets a new one.
      const context = shot.customer ? await newContext(browser) : owner;
      try {
        if (shot.customer) await asCustomer(context, menu);
        const { png, elementHeight } = await takeOne(context, shot, dir);
        // Lossy on purpose: GuideDashboardLinks.test.jsx reads the "VP8 " header.
        const webp = await sharp(png).webp({ quality: 82 }).toBuffer();
        const share = await changedShare(file, webp);
        const changed = FORCE || share > CHANGED_SHARE;
        if (changed && !CHECK) await writeFile(file, webp);
        results.push({ file: shot.file, status: changed ? "changed" : "same", note: `${(share * 100).toFixed(2)}% (element ${elementHeight}px)` });
      } catch (error) {
        results.push({ file: shot.file, status: "FAILED", note: String(error.message).split("\n")[0].slice(0, 200) });
      } finally {
        if (shot.customer) await context.close();
      }
      log(JSON.stringify(results.at(-1)));
    }
  }));
} finally {
  await browser.close();
}

results.sort((a, b) => a.file.localeCompare(b.file));
for (const r of results) console.log(`${r.status.padEnd(8)} ${r.file}  ${r.note}`);
const count = (status) => results.filter((r) => r.status === status).length;
console.log(`${count("changed")} changed, ${count("same")} the same, ${count("FAILED")} failed${CHECK ? " (--check: nothing written)" : ""}`);
if (arg("--report")) {
  const rows = results.filter((r) => r.status !== "same").map((r) => `| \`${r.file}\` | ${r.status} | ${r.note} |`);
  await writeFile(arg("--report"), ["| Picture | Result | Difference |", "|---|---|---|", ...rows, ""].join("\n"));
}
process.exit(count("FAILED") ? 1 : 0);
