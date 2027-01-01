#!/usr/bin/env node
/**
 * Module:   render_smoke
 * Purpose:  After a release, open a few live business pages in a real browser
 *           at phone size, scroll through them, and fail when a section that
 *           was in view is still invisible (opacity below 1) or the page body
 *           is nearly empty. post-deploy-checks.yml rolls production back on
 *           exit 1.
 * Does NOT: decide the rollback (the workflow does), log in, write anything,
 *           or check pixels. It only reads computed opacity and text length.
 * Why:      MEH-4129 (v1.5.28, 01/12/2026): «אודות» sat at opacity 0 on every
 *           business page for ~20 minutes. smoke_production.py is HTTP only,
 *           and Playwright's toBeVisible() counts an opacity-0 element as
 *           visible, so nothing that existed could see it. MEH-4134.
 * Exit:     0 every page rendered · 1 a page rendered wrong twice in a row
 *           (the only code that may trigger a rollback) · 2 the check could
 *           not run (no browser, API down, no business found, or a page
 *           answered HTTP >= 400 twice, which a backend or network outage
 *           also causes): never a rollback.
 * Usage:    node scripts/checks/render_smoke.mjs --base-url https://mehamakor.co.il
 *           node scripts/checks/render_smoke.mjs --self-test
 *           Playwright resolves from frontend/node_modules.
 *           PLAYWRIGHT_CHROMIUM_PATH overrides the browser binary.
 *           VERCEL_AUTOMATION_BYPASS_SECRET (optional) reaches a protected
 *           staging or preview host; scoped to the target origin only
 *           (frontend/e2e/_bypass-scope.mjs, MEH-3607). Production needs none.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, "..", "..", "frontend", "package.json"));

const PAGES = 3;
const MIN_TEXT = 200;
// The selector names every block that fades in on scroll
// (components/FadeInSection.jsx renders `.reveal`), plus the about section by
// id, so a future reveal mechanism on «אודות» is still covered.
const WATCHED = ".reveal, #section-bio";

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const BYPASS = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || "";

async function launch(baseUrl) {
  const { chromium, devices } = require("playwright");
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;
  const browser = await chromium.launch({ executablePath, args: ["--disable-best-effort-tasks"] }); // MEH-4854: see chromiumLaunch in frontend/playwright.config.ts
  const context = await browser.newContext({ ...devices["iPhone 13"] });
  if (baseUrl && BYPASS) {
    const { scopeBypassToOrigin } = await import(path.join(HERE, "..", "..", "frontend", "e2e", "_bypass-scope.mjs"));
    await scopeBypassToOrigin(context, baseUrl, { "x-vercel-protection-bypass": BYPASS });
  }
  return { browser, context };
}

/**
 * Scroll the whole document a step at a time so every block enters the
 * viewport, then list the watched blocks that are still not opaque. A block
 * pinned to the viewport (position: fixed on it or an ancestor) or with no
 * size is skipped: scrolling cannot bring it into view.
 * @returns {Promise<{stuck: string[], text: number}>}
 */
async function measure(page) {
  await page.evaluate(async () => {
    const step = Math.max(200, Math.floor(window.innerHeight * 0.6));
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 250));
    }
    window.scrollTo(0, 0);
  });
  const read = () =>
    page.evaluate((sel) => {
      const pinned = (el) => {
        for (let n = el; n; n = n.parentElement) {
          if (getComputedStyle(n).position === "fixed") return true;
        }
        return false;
      };
      const stuck = [];
      document.querySelectorAll(sel).forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || pinned(el)) return;
        const op = parseFloat(getComputedStyle(el).opacity);
        if (op < 0.99) stuck.push(`${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""} opacity=${op}`);
      });
      const main = document.querySelector("main") || document.body;
      return { stuck, text: (main.innerText || "").trim().length };
    }, WATCHED);
  // A reveal is a short transition: give it up to 3 s to settle.
  let last = await read();
  for (let i = 0; i < 6 && last.stuck.length; i += 1) {
    await page.waitForTimeout(500);
    last = await read();
  }
  return last;
}

/** One page, measured twice from a fresh load. Red only if both runs are red. */
async function checkUrl(context, url) {
  const results = [];
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const page = await context.newPage();
    try {
      const res = await page.goto(url, { waitUntil: "load", timeout: 45_000 });
      if (!res || res.status() >= 400) {
        // An HTTP error is not a render verdict: a backend restart gives it too
        // (review of #5637). It ends as exit 2, never as a rollback.
        results.push({ ok: false, http: true, why: `HTTP ${res ? res.status() : "no response"}` });
      } else {
        await page.waitForTimeout(1500);
        const m = await measure(page);
        const why = [];
        if (m.stuck.length) why.push(`still invisible after scrolling: ${m.stuck.join(", ")}`);
        if (m.text < MIN_TEXT) why.push(`page text only ${m.text} chars`);
        results.push({ ok: why.length === 0, why: why.join("; ") });
      }
    } finally {
      await page.close();
    }
    if (results[results.length - 1].ok) return { ok: true, why: "", attempts: attempt };
  }
  return {
    ok: false,
    http: results.every((r) => r.http),
    why: results.map((r, i) => `run ${i + 1}: ${r.why}`).join(" | "),
    attempts: 2,
  };
}

async function pickPages(baseUrl) {
  const headers = { accept: "application/json" };
  if (BYPASS) headers["x-vercel-protection-bypass"] = BYPASS;
  const res = await fetch(`${baseUrl}/api/producers`, { headers, redirect: "error" });
  if (!res.ok) throw new Error(`GET /api/producers answered ${res.status}`);
  const list = await res.json();
  const withBio = list.filter((p) => p.slug && typeof p.description === "string" && p.description.trim().length > 40);
  if (withBio.length === 0) throw new Error("no business with a description in /api/producers");
  return withBio.slice(0, PAGES).map((p) => `${baseUrl}/${p.slug}`);
}

async function run(baseUrl) {
  let urls;
  let env;
  try {
    urls = await pickPages(baseUrl);
    env = await launch(baseUrl);
  } catch (e) {
    console.error(`render_smoke: could not run (${e.message}). Exit 2: no verdict, no rollback.`);
    return 2;
  }
  let red = 0;
  let unreachable = 0;
  try {
    for (const url of urls) {
      const r = await checkUrl(env.context, url);
      const tag = r.ok ? "  OK  " : r.http ? "  N/A " : "  FAIL";
      console.log(`${tag} ${url}${r.ok ? ` (run ${r.attempts})` : ` — ${r.why}`}`);
      if (!r.ok && r.http) unreachable += 1;
      else if (!r.ok) red += 1;
    }
  } catch (e) {
    console.error(`render_smoke: the browser failed mid-run (${e.message}). Exit 2.`);
    return 2;
  } finally {
    await env.browser.close();
  }
  console.log(`render_smoke: ${urls.length - red - unreachable}/${urls.length} business pages rendered`);
  if (red) return 1;
  if (unreachable) {
    console.error(`render_smoke: ${unreachable} page(s) answered an HTTP error twice. Exit 2: no verdict, no rollback.`);
    return 2;
  }
  return 0;
}

/**
 * Self-test against pages served by the browser itself (no network). Each
 * case states the verdict it must get, so a check that can never go red, or
 * never go green, fails here first.
 */
async function selfTest() {
  const ORIGIN = "https://render-smoke.test";
  const filler = `<p>${"טקסט לבדיקה. ".repeat(40)}</p>`;
  const tall = '<div style="height:1600px"></div>';
  const cases = [
    {
      name: "a reveal that never fires (the MEH-4129 shape)",
      want: false,
      html: `<main>${filler}${tall}<section id="section-bio" class="reveal" style="opacity:0">אודות</section></main>`,
    },
    {
      name: "a reveal that fires when it enters the viewport",
      want: true,
      html: `<main>${filler}${tall}<section id="section-bio" class="reveal" style="opacity:0;transition:opacity .25s">אודות</section></main>
        <script>new IntersectionObserver((es)=>es.forEach((e)=>{if(e.isIntersecting)e.target.style.opacity=1}))
          .observe(document.getElementById('section-bio'));</script>`,
    },
    {
      name: "a hidden block pinned to the viewport is not a reveal",
      want: true,
      html: `<main>${filler}</main><div class="reveal" style="position:fixed;bottom:0;opacity:0">באנר</div>`,
    },
    {
      name: "an empty page body",
      want: false,
      html: "<main><nav>אודות מוצרים משלוח</nav></main>",
    },
    {
      name: "an HTTP 500 is no verdict (http), not a render red",
      want: false,
      wantHttp: true,
      status: 500,
      html: `<main>${filler}</main>`,
    },
  ];
  const env = await launch();
  let bad = 0;
  try {
    await env.context.route(`${ORIGIN}/**`, (route) => {
      const i = Number(new URL(route.request().url()).pathname.slice(1));
      route.fulfill({ status: cases[i].status || 200, contentType: "text/html; charset=utf-8", body: `<!doctype html><html dir="rtl"><body>${cases[i].html}</body></html>` });
    });
    for (let i = 0; i < cases.length; i += 1) {
      const r = await checkUrl(env.context, `${ORIGIN}/${i}`);
      const pass = r.ok === cases[i].want && Boolean(r.http) === Boolean(cases[i].wantHttp);
      if (!pass) bad += 1;
      console.log(`${pass ? "  ok  " : "  BAD "} ${cases[i].name}: wanted ${cases[i].want ? "green" : "red"}, got ${r.ok ? "green" : "red"}${r.why ? ` (${r.why})` : ""}`);
    }
  } finally {
    await env.browser.close();
  }
  console.log(bad ? `render_smoke self-test: ${bad} case(s) wrong` : `render_smoke self-test: ${cases.length}/${cases.length} cases right`);
  return bad ? 1 : 0;
}

const code = process.argv.includes("--self-test")
  ? await selfTest()
  : await run((arg("--base-url") || "https://mehamakor.co.il").replace(/\/$/, ""));
process.exit(code);
