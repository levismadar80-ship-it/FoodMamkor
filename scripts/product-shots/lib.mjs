/**
 * Module:   product-shots/lib
 * Purpose:  What the recipes share: signing in, opening a screen at the fixed
 *           moment, tidying it for a picture, cutting the picture out, and
 *           refusing a picture that shows something it must not.
 */
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const ROOT = join(import.meta.dirname, "../..") + "/";
const require = createRequire(ROOT + "frontend/package.json");
const { chromium } = require("playwright");
export const sharp = require("sharp");

export const env = Object.fromEntries(
  [...readFileSync(join(import.meta.dirname, "clock.env"), "utf8").matchAll(/^(\w+)="?([^"\n]*)"?$/gm)].map((m) => [m[1], m[2]]),
);
const NOW = new Date((process.env.SHOTS_NOW || env.NOW).replace(" UTC", "Z").replace(" ", "T"));
export const BASE = `http://localhost:${env.FRONTEND_PORT}`;
const ACCOUNTS = {
  owner: ["demo-owner@example.com", "OWNER"],
  customer: ["demo-consumer@example.com", "CONSUMER"],
};
/** A page address Next has not cached yet; proxy.mjs takes the suffix off. `rated` keeps the shop's reviews. */
export const fresh = (slug, { rated = false } = {}) => `/p/${slug}-${rated ? "r" : "v"}${process.pid}${Date.now() % 100000}`;

let browser;
const sessions = {};
// A cloud session has its own Chromium at a fixed path; CI installs the one Playwright asks for.
const CLOUD_CHROMIUM = "/opt/pw-browsers/chromium";
export const start = async () =>
  (browser ??= await chromium.launch({
    ...(existsSync(CLOUD_CHROMIUM) ? { executablePath: CLOUD_CHROMIUM } : {}),
    args: ["--disable-best-effort-tasks"], // MEH-4854: see chromiumLaunch in frontend/playwright.config.ts
  }));
export const stop = async () => browser?.close();

async function session(role, options) {
  if (!ACCOUNTS[role]) return { cookies: [], token: null };
  if (!sessions[role]) {
    const context = await browser.newContext(options);
    const [email, who] = ACCOUNTS[role];
    // stack.sh makes them up for each run.
    const accounts = readFileSync(join(process.env.SHOTS_DIR || "/tmp/product-shots", "accounts.env"), "utf8");
    const password = accounts.match(new RegExp(`${who}_PASSWORD=(\\S+)`))[1];
    const r = await context.request.post(`${BASE}/api/auth/login`, { data: { email, password } });
    if (!r.ok()) throw new Error(`sign-in as ${role} answered ${r.status()}`);
    sessions[role] = { token: (await r.json()).access_token, cookies: (await context.storageState()).cookies };
    await context.close();
  }
  return sessions[role];
}

/**
 * Open `url` as `role`. `stub` maps a piece of an API address to a function
 * that gets the real answer and returns the one the picture shows. `at`: the
 * screen as it looks that many hours after the fixed moment.
 */
export async function open(url, { role = "guest", width = 320, scale = 2.5, stub = {}, at = 0, map = null } = {}) {
  const options = {
    viewport: { width, height: 844 }, deviceScaleFactor: scale, isMobile: true, hasTouch: true,
    locale: "he-IL", timezoneId: "Asia/Jerusalem", reducedMotion: "reduce",
  };
  const { cookies, token } = await session(role, options);
  const localStorage = [{ name: "cookieConsent", value: "essential" }];
  if (token) localStorage.push({ name: "token", value: token });
  const context = await browser.newContext({ ...options, storageState: { cookies, origins: [{ origin: BASE, localStorage }] } });
  // Where the map was left (frontend/lib/map-view-state.js): it opens there again.
  if (map) await context.addInitScript((view) => sessionStorage.setItem("map_view_state", view), JSON.stringify({ ...map, ts: +NOW }));
  // The notice about new terms is up for a month, on every page: no picture is about it.
  await context.addInitScript(() => document.addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style");
    style.textContent = '[data-policy-notice] { display: none !important; }';
    document.head.append(style);
  }));
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(+NOW + at * 3_600_000));
  for (const [piece, answer] of Object.entries(stub)) {
    await page.route((u) => u.pathname.startsWith("/api/") && (u.pathname + u.search).includes(piece), async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      // A page that is already closed drops its last requests: not a fault of the recipe.
      const response = await route.fetch().catch(() => null);
      if (!response) return;
      if (!response.ok()) console.log(`  ${response.status()} from ${piece}`);
      return route.fulfill(response.ok() ? { response, json: answer(await response.json()) } : { response });
    });
  }
  // The spices are close-ups of one photo, and live here and not in the photo library.
  await page.route(/spice-\w+/, (route) =>
    route.fulfill({ path: join(ROOT, "frontend/e2e/visual/product-shots/photos", `${route.request().url().match(/spice-\w+/)[0]}.webp`) }));
  // The map's background is the only thing a picture takes from outside this machine.
  // Read by Node, which knows the certificates of the network it runs in.
  await page.route(/^https:\/\/img\.[^/]+\/tiles\//, async (route) => {
    const response = await route.fetch().catch(() => null);
    return response ? route.fulfill({ response }) : route.abort().catch(() => {});
  });
  // An error page must break the recipe, not become a picture (the idea is shot-scraper's --fail).
  const answer = await page.goto(BASE + url, { waitUntil: "load" });
  if (!answer?.ok()) throw new Error(`${url} answered ${answer?.status()}`);
  // The page reads some of its data again after it opens, and draws itself anew.
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await settle(page);
  return page;
}

/** Until every visible picture is in, nothing is loading and the height has stopped changing. */
export async function settle(page) {
  let last = "";
  let same = 0;
  for (let i = 0; i < 60 && same < 4; i++) {
    await page.waitForTimeout(400);
    const now = await page.evaluate(() => {
      const waiting = [...document.querySelectorAll('[aria-busy="true"], .animate-pulse')].filter((e) => e.checkVisibility());
      for (const image of document.images) {
        image.loading = "eager"; // the picture may be taken further down than the first screen
        if (image.checkVisibility() && !image.complete) waiting.push(image);
      }
      return waiting.length ? `waiting for ${waiting[0].outerHTML.slice(0, 120)}` : String(document.body.scrollHeight);
    });
    same = now === last && !now.startsWith("waiting") ? same + 1 : 0;
    last = now;
  }
  if (same < 4) throw new Error(`the screen did not come to rest in 24 s: ${last}`);
  await page.evaluate(() => document.fonts.ready);
}

/** Small print up to 13px so it reads inside a picture, and no floating bars. */
export async function tidy(page, { hideFloating = true } = {}) {
  await page.evaluate((hideFloating) => {
    for (const e of document.querySelectorAll("body *")) {
      const c = getComputedStyle(e);
      if (hideFloating && (c.position === "fixed" || c.position === "sticky")) e.style.visibility = "hidden";
      const hasText = [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
      if (hasText && parseFloat(c.fontSize) < 13) e.style.setProperty("font-size", "13px", "important");
    }
    const MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
    const DATE = new RegExp(`(?:(?:יום )?(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת),? )?[\\u2066-\\u2069]*(\\d\\d?) ב(${MONTHS.join("|")})(?: (20\\d\\d))?[\\u2066-\\u2069]*`, "g");
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walk.nextNode())) {
      n.data = n.data
        .replace(/(?:(?:יום )?(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת),? )?[\u2066-\u2069]*\b(\d\d?)\.(1[0-2]|0?[1-9])\.(20\d\d)[\u2066-\u2069]*/g, (_, d, m, y) =>
          `יום ${new Date(Number(y), m - 1, Number(d)).toLocaleDateString("he-IL", { weekday: "long" }).replace("יום ", "")}`)
        .replace(/ ?[\u2066-\u2069]*\b\d\d?\.(1[0-2]|0[1-9])\b(?!\d| ?₪)[\u2066-\u2069]*/g, "")
        // «רביעי, 6 בינואר 2027» stays true every week as «יום רביעי».
        .replace(DATE, (_, day, month, year) => {
          const m = MONTHS.indexOf(month);
          const date = new Date(year ? Number(year) : new Date().getFullYear() + (m < new Date().getMonth() - 6 ? 1 : 0), m, Number(day));
          return `יום ${date.toLocaleDateString("he-IL", { weekday: "long" }).replace("יום ", "")}`;
        })
        .replace(/http:\/\/localhost:\d+\/p\/[^ ]*/g, "mehamakor.co.il/p/your-shop")
        .replace(/ruach-hasadeh/g, "your-shop");
    }
  }, hideFloating);
}

/**
 * A sample inside a page is not a button: a filled button turns into a dashed
 * outline and a corner icon goes, so nobody presses the picture. In the order
 * sheet the chosen day and hour keep their green line.
 */
export const calm = (page) =>
  page.evaluate(() => {
    const paint = (e, rules) => Object.entries(rules).forEach(([k, v]) => e.style.setProperty(k, v, "important"));
    for (const b of document.querySelectorAll("button, a, [role=button]")) {
      if (!b.innerText.trim() && !b.querySelector("img, input")) {
        b.style.visibility = "hidden";
        continue;
      }
      const [r, g, blue, a = 1] = getComputedStyle(b).backgroundColor.match(/[\d.]+/g).map(Number);
      if (a <= 0.5 || r * 0.3 + g * 0.6 + blue * 0.1 >= 140) continue;
      paint(b, { background: "transparent", "box-shadow": "none" });
      if (b.closest('[data-testid="order-sheet"]')) {
        paint(b, { border: "1px solid #2e6853" });
        for (const x of [b, ...b.querySelectorAll("*")]) paint(x, { color: "#2e6853" });
        continue;
      }
      paint(b, { border: "1px dashed #a9bfb4", "padding-inline": "6px" });
      if (b.innerText.length > 18) paint(b, { "white-space": "nowrap", "font-size": "14px" });
      for (const x of [b, ...b.querySelectorAll("*")]) paint(x, { color: "#4f6f62", "font-weight": "400" });
    }
  });

/** Drop everything in `locator` that comes after (or before) the part with this test id. */
export const cut = (locator, keep) =>
  locator.evaluate((root, keep) => {
    const drop = (id, side) => {
      for (let e = root.querySelector(`[data-testid="${id}"]`); e && e !== root; e = e.parentNode) while (e[side]) e[side].remove();
    };
    if (keep.after) drop(keep.after, "nextSibling");
    if (keep.before) drop(keep.before, "previousSibling");
  }, keep);

/** Top and bottom of an element, in page pixels. */
export const span = (locator) =>
  locator.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return [r.top + scrollY, r.bottom + scrollY];
  });
export const testId = (page, id) => page.locator(`[data-testid="${id}"]`);

const NEVER = [
  [/רוח השדה|localhost|ruach|demo/i, "a made-up name or address of the demo data"],
  [/\b\d\d?[./]\d\d?[./](20)?\d\d\b|\b\d\d?\.(1[0-2]|0[1-9])\b|\d\d? ב(ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר)/, "a calendar date"],
  [/טוען|משהו השתבש|לא הצלחנו/, "a loading or error message"],
];

/** The picture itself. `must` lists words the picture has to show. */
export async function shot(page, clip, { must = [], photos = 0, fullPage = true } = {}) {
  const box = { x: Math.round(clip.x ?? 0), y: Math.round(clip.y), width: Math.round(clip.width), height: Math.round(clip.height) };
  const text = await page.evaluate(({ box, fullPage }) => {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const top = fullPage ? scrollY : 0;
    const out = [];
    let n;
    while ((n = walk.nextNode())) {
      if (!n.data.trim() || !n.parentElement.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width && r.bottom + top > box.y && r.top + top < box.y + box.height && r.right > box.x && r.left < box.x + box.width) out.push(n.data);
    }
    return out.join(" ").replace(/[\u2066-\u2069]/g, "");
  }, { box, fullPage });
  const { missing, shown } = await page.evaluate(({ box, fullPage }) => {
    const top = fullPage ? scrollY : 0;
    const inside = [...document.images].filter((i) => {
      const r = i.getBoundingClientRect();
      return i.checkVisibility() && r.width && r.bottom + top > box.y && r.top + top < box.y + box.height;
    });
    return { missing: inside.find((i) => !i.naturalWidth)?.currentSrc, shown: inside.length };
  }, { box, fullPage });
  if (missing) throw new Error(`a photo in the picture did not load: ${missing.slice(0, 160)}`);
  // The site swaps a photo that fails for a letter, which looks like a picture that worked.
  if (shown < photos) throw new Error(`${photos - shown} of ${photos} photos are missing from the picture`);
  for (const [bad, why] of NEVER) {
    const hit = text.match(bad);
    if (hit) throw new Error(`the picture shows ${why}: «${hit[0]}»`);
  }
  for (const word of must) if (!text.includes(word)) throw new Error(`the picture no longer shows «${word}»`);
  return page.screenshot({ fullPage, clip: box, animations: "disabled" });
}
