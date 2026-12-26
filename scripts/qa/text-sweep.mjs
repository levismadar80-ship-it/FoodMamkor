#!/usr/bin/env node
// Module:   text-sweep
// Purpose:  Count the explaining text each screen shows before anyone taps:
//           opens every page in a list as a phone, and reads the visible small
//           lines (up to 14px, four words or more, outside links, buttons,
//           labels, headings, header, nav and footer). Ranks the screens by
//           that count, so trimming starts at the fullest one, and a line shown
//           on many screens is seen as one line.
// Usage:    node scripts/qa/text-sweep.mjs [--base URL] [--role anon|owner|admin]
//                [--only /a,/b] [--out FILE.json]
//           Staging needs VERCEL_AUTOMATION_BYPASS_SECRET and, for a role,
//           DEMO_OWNER_PASSWORD / DEMO_ADMIN_PASSWORD (testing.md). SWEEP_EMAIL
//           signs in as another account, for a local seed.
// Exit:     0 when every page was read; 1 when some were not (marked UNREAD);
//           2 when none could be read.
// Does NOT: judge a line. Whether it repeats its title, prevents a mistake or
//           only explains is docs/COPY_STYLE.md §9, read by a person.
//           Reads only: no form is filled and nothing is saved.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scopeBypassToOrigin } from "../../frontend/e2e/_bypass-scope.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const { chromium } = createRequire(resolve(ROOT, "frontend/package.json"))("@playwright/test");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};
const BASE = arg("base", "https://staging.mehamakor.co.il");
const ROLE = arg("role", "anon");
const OUT = resolve(arg("out", `/tmp/text-sweep-${ROLE}.json`));
const AT_ONCE = 4;

const D = "/producer/dashboard";
const EDIT_GROUPS = ["profile", "products", "location", "contact", "trust"];
const PAGES = {
  anon: ["/", "/producers", "/map", "/events", "/experiences", "/group-buys", "/about", "/join", "/login",
    "/register", "/register/producer", "/contact", "/pricing"],
  owner: [D, ...EDIT_GROUPS.map((g) => `${D}/edit?group=${g}`),
    ...["orders", "orders/new", "orders/day", "tools", "insights", "share", "reviews", "recipes", "rescue",
      "rescue/schedule", "group-buys", "experiences", "experiences/new", "events", "events/new", "qr-card",
      "google-profile", "followers", "offer", "whats-new"].map((p) => `${D}/${p}`), "/settings"],
  admin: ["", "/producers", "/producers/new", "/users", "/recipes", "/reports", "/kashrut", "/group-buys",
    "/experiences", "/settings", "/billing", "/analytics", "/ai-visibility", "/content", "/copy", "/testimonials",
    "/videos", "/category-requests", "/name-change-requests"].map((p) => `/admin${p}`),
};
const DEMO = { owner: ["demo-owner@example.com", "DEMO_OWNER_PASSWORD"], admin: ["demo-admin@example.com", "DEMO_ADMIN_PASSWORD"] };

/** Runs in the page: the visible explaining lines, each once per element. */
function readLines() {
  const skip = "a,button,label,h1,h2,h3,h4,nav,header,footer,[role=tooltip],[role=switch],[role=tab],script,style,option,select,textarea,input,table";
  const root = document.querySelector("main") ?? document.body;
  const lines = [];
  // A line a control names as its description explains it, also inside a button.
  const described = new Set([...root.querySelectorAll("[aria-describedby]")]
    .flatMap((c) => c.getAttribute("aria-describedby").split(/\s+/)));
  for (const el of root.querySelectorAll("p,span,div,li,dd,small")) {
    if ((el.closest(skip) && !described.has(el.id)) || el.closest("[aria-hidden=true]")) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (!own || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const text = el.innerText.replace(/\s+/g, " ").trim();
    const words = text.split(" ").length;
    if (words < 4 || parseFloat(getComputedStyle(el).fontSize) > 14.5) continue;
    if (el.getBoundingClientRect().height < 2 || lines.some((l) => l.text === text && l.el.contains(el))) continue;
    lines.push({ el, text, words });
  }
  return { url: location.pathname + location.search, total: root.innerText.split(/\s+/).length,
    height: document.documentElement.scrollHeight, lines: lines.map(({ text, words }) => ({ text, words })) };
}

// Screens whose content sits behind cards or tabs, one open at a time.
const OPENABLE = /\/dashboard\/(edit|orders$)/;

/** Opens each card (or tab) in turn and adds the lines it shows. */
async function openInTurn(page, read) {
  const targets = page.locator("main").locator("[role=tab], [aria-expanded=false]:not([aria-haspopup])");
  const names = await targets.evaluateAll((els) => {
    // «?» and «מה זה?» stay closed: their text is what the screen does not show.
    const isMark = (e) => e.textContent.trim() === "?" || /help|whats-this|-info$/.test(e.dataset.testid ?? "");
    return els.filter((e) => e.checkVisibility() && !isMark(e)).map((e, i) => {
    e.dataset.sweep = String(i);
    return e.textContent.trim().slice(0, 40);
    });
  });
  for (let i = 0; i < names.length; i += 1) {
    const target = page.locator(`[data-sweep="${i}"]`);
    if (!(await target.count())) continue;
    await target.click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(900);
    const now = await page.evaluate(readLines);
    for (const line of now.lines) {
      if (!read.lines.some((l) => l.text === line.text)) read.lines.push({ ...line, card: names[i] });
    }
  }
}

async function signIn(context) {
  if (ROLE === "anon") return;
  const [demo, env] = DEMO[ROLE];
  const email = process.env.SWEEP_EMAIL || demo; // a local seed has its own accounts
  const res = await context.request.post(`${BASE}/api/auth/login`, { data: { email, password: process.env[env] } });
  if (!res.ok()) throw new Error(`login as ${ROLE} answered ${res.status()}`);
  const { access_token: token } = await res.json();
  await context.addInitScript(([origin, t]) => {
    if (location.origin === origin) localStorage.setItem("token", t);
  }, [BASE, token]);
}

async function main() {
  const browser = await chromium.launch({ args: ["--ssl-version-max=tls1.2"], executablePath: process.env.PW_CHROMIUM || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL",
    timezoneId: "Asia/Jerusalem" });
  if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET && BASE.includes("staging")) {
    await scopeBypassToOrigin(context, BASE, { "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET });
  }
  await signIn(context);
  const todo = arg("only") ? arg("only").split(",") : [...PAGES[ROLE]];
  const rows = [];
  const worker = async () => {
    const page = await context.newPage();
    // A page whose API answered 5xx shows a loader, and a loader has few words:
    // without this it would be reported as the shortest screen on the site.
    let broken = "";
    page.on("response", (r) => { if (r.status() >= 500) broken = `${r.status()} from ${new URL(r.url()).pathname}`; });
    for (let path = todo.shift(); path !== undefined; path = todo.shift()) {
      try {
        broken = "";
        const res = await page.goto(BASE + path, { waitUntil: "load", timeout: 40000 });
        // The page is ready when its text has stopped growing.
        await page.waitForFunction(() => {
          const n = document.body.innerText.length;
          const same = window.__n === n && !document.querySelector("[data-route-loader]");
          window.__n = n;
          return same && n > 200;
        }, null, { polling: 1200, timeout: 20000 }).catch(() => {});
        const read = await page.evaluate(readLines);
        if (OPENABLE.test(path)) await openInTurn(page, read);
        if (broken) throw new Error(broken);
        rows.push({ path, status: res?.status(), ...read, words: read.lines.reduce((s, l) => s + l.words, 0) });
      } catch (e) {
        rows.push({ path, error: String(e).split("\n")[0], lines: [], words: 0 });
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  await browser.close();
  rows.sort((a, b) => b.words - a.words);
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(rows, null, 1));
  for (const r of rows) console.log(`${String(r.words).padStart(5)} words in ${String(r.lines.length).padStart(3)} lines  ${r.path}${r.error ? `  UNREAD: ${r.error}` : r.url?.startsWith(r.path.split("?")[0]) ? "" : `  -> ${r.url}`}`);
  console.log(`report: ${OUT}`);
  return rows.every((r) => r.error) ? 2 : rows.some((r) => r.error) ? 1 : 0;
}
process.exit(await main());
