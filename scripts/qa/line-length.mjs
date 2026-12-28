#!/usr/bin/env node
// Module:   line-length
// Purpose:  Find running text whose lines are too long to read on a computer:
//           opens every page in a list, reads where the browser really broke
//           each line, and reports blocks of two lines or more with a line over
//           --max characters (75 by default, docs/DESIGN.md «Line length»).
// Usage:    node scripts/qa/line-length.mjs [--base URL] [--role anon|owner|admin]
//                [--routes FILE | --only /a,/b] [--width 1280] [--max 75] [--out FILE.json]
//           FILE is one path per line. Staging needs VERCEL_AUTOMATION_BYPASS_SECRET
//           and, for a role, the DEMO_*_PASSWORD of testing-specs.md.
// Exit:     0 nothing over the limit; 1 some lines are; 2 a page was not read.
// Does NOT: open closed cards or tabs, and reads only: nothing is filled or saved.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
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
const MAX = Number(arg("max", "75"));
const WIDTH = Number(arg("width", "1280"));
const AT_ONCE = 6;
const DEMO = { owner: ["demo-owner@example.com", "DEMO_OWNER_PASSWORD"], admin: ["demo-admin@example.com", "DEMO_ADMIN_PASSWORD"],
  consumer: ["demo-consumer@example.com", "DEMO_CONSUMER_PASSWORD"] };

/** Runs in the page: every block of two lines or more with its longest line, in characters. A text that fits one line is not counted. */
function readBlocks(max) {
  const isInline = (e) => getComputedStyle(e).display.startsWith("inline") || getComputedStyle(e).display === "contents";
  const out = [];
  for (const el of document.body.querySelectorAll("p,li,dd,dt,div,span,h1,h2,h3,h4,blockquote,figcaption,td,label,summary,small")) {
    if (el.closest("script,style,[aria-hidden=true],pre,.sr-only") || isInline(el)) continue;
    if (el.textContent.trim().length <= max || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    // Only the block that holds the text itself: no block children.
    if ([...el.querySelectorAll("*")].some((c) => !isInline(c) && c.textContent.trim())) continue;
    const lines = new Map();
    const half = parseFloat(getComputedStyle(el).fontSize) / 2;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walk.nextNode()) {
      const node = walk.currentNode;
      for (const m of node.data.matchAll(/\S+/g)) {
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const r = range.getBoundingClientRect();
        if (r.width < 1) continue;
        // Words of one line share a middle, up to half a letter's height.
        const mid = r.top + r.height / 2;
        const at = [...lines.keys()].find((k) => Math.abs(k - mid) < half) ?? mid;
        lines.set(at, (lines.get(at) ?? -1) + m[0].length + 1);
      }
    }
    const longest = Math.max(0, ...lines.values());
    if (lines.size < 2 || longest <= max) continue;
    out.push({ longest, lines: lines.size, tag: el.tagName.toLowerCase(), size: getComputedStyle(el).fontSize,
      width: Math.round(el.getBoundingClientRect().width), cls: String(el.className).slice(0, 120),
      where: el.closest("footer") ? "footer" : el.closest("[role=dialog]") ? "dialog" : "main",
      text: el.innerText.replace(/\s+/g, " ").slice(0, 60) });
  }
  return { url: location.pathname + location.search, blocks: out };
}

async function signIn(context) {
  if (ROLE === "anon") return;
  const [email, env] = DEMO[ROLE];
  const res = await context.request.post(`${BASE}/api/auth/login`, { data: { email, password: process.env[env] } });
  if (!res.ok()) throw new Error(`login as ${ROLE} answered ${res.status()}`);
  const { access_token: token } = await res.json();
  await context.addInitScript(([origin, t]) => {
    if (location.origin === origin) localStorage.setItem("token", t);
  }, [BASE, token]);
}

async function main() {
  const todo = arg("only") ? arg("only").split(",") : readFileSync(arg("routes"), "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
  if (!todo.length) {
    console.error("no pages to read");
    return 2;
  }
  const browser = await chromium.launch({ args: ["--ssl-version-max=tls1.2"], executablePath: process.env.PW_CHROMIUM || undefined });
  const context = await browser.newContext({ viewport: { width: WIDTH, height: 900 }, locale: "he-IL", timezoneId: "Asia/Jerusalem" });
  if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET && BASE.includes("staging")) {
    await scopeBypassToOrigin(context, BASE, { "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET });
  }
  await signIn(context);
  const rows = [];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    const page = await context.newPage();
    for (let path = todo.shift(); path !== undefined; path = todo.shift()) {
      try {
        const res = await page.goto(BASE + path, { waitUntil: "load", timeout: 40000 });
        const ready = await page.waitForFunction(() => {
          const n = document.body.innerText.length;
          const same = window.__n === n && !document.querySelector("[data-route-loader]");
          window.__n = n;
          return same && n > 200;
        }, null, { polling: 700, timeout: 15000 }).then(() => true, () => false);
        const status = res?.status();
        const read = await page.evaluate(readBlocks, MAX);
        // A wall, an error page, a sign-in redirect or a page still loading says nothing about this path.
        const error = status !== 200 ? `status ${status}` : !ready ? "still loading after 15 s" : /\/login(\?|$)/.test(read.url) && !path.includes("/login") ? "sent to sign in" : "";
        rows.push({ path, ...read, ...(error && { error, blocks: [] }) });
      } catch (e) {
        rows.push({ path, error: String(e).split("\n")[0], blocks: [] });
      }
    }
  }));
  await browser.close();
  rows.sort((a, b) => a.path.localeCompare(b.path));
  if (arg("out")) writeFileSync(resolve(arg("out")), JSON.stringify(rows, null, 1));
  for (const r of rows) {
    const note = r.error ? `UNREAD: ${r.error}` : r.url.replace(/^\/he/, "") === r.path ? "" : `-> ${r.url}`;
    console.log(`${String(r.blocks.length).padStart(3)} over ${MAX}  ${r.path}  ${note}`);
    for (const b of r.blocks) console.log(`      ${b.longest} characters, ${b.width}px at ${b.size}, ${b.where} <${b.tag}> «${b.text}»`);
  }
  const unread = rows.filter((r) => r.error).length;
  const over = rows.filter((r) => r.blocks.length).length;
  console.log(`${rows.length} pages, ${over} with a line over ${MAX}, ${unread} not read`);
  return unread ? 2 : over ? 1 : 0;
}
process.exit(await main());
