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
//           PR_SCREENSHOTS_DRY_RUN=1 (print the pages and stop), FRONTEND_DIR
//           (the checkout whose node_modules hold Playwright).
// Output:   OUT_DIR/*.jpg, pages.txt, unresolved.txt (dynamic pages that need a
//           real URL) and manifest.json: one entry per shot with the route,
//           the HTTP status, the route the page ended on, the browser that
//           really ran, the viewport and the file. The workflow turns them
//           into the `PR screenshots` status (scripts/ci/pr-screenshots-verdict.py).
//           Exit 0 with no files when the diff has no UI file (same test as
//           pr-evidence-guard.sh is_ui_file) and no `Screenshot pages:` line.
//           DEMO_ADMIN_PASSWORD / DEMO_OWNER_PASSWORD / DEMO_CONSUMER_PASSWORD
//           (optional): a page behind login (/admin, /producer/dashboard, a
//           buyer's own pages) is shot signed in as that staging demo account
//           (MEH-3816, 21/12: #7046's admin and dashboard shots all ended on
//           /login). Without the variable the page opens signed out and the
//           verdict names the /login it ended on.
//           The cookie banner is closed on every shot, except on a PR that
//           changes the banner or its consent code.
// Does NOT: compare against a baseline (the VRT specs do that), or open
//           anything but BASE_URL.
//
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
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

// frontend/app/[locale]/(group)/producers/page.js → { route: "/producers" }
// frontend/app/[locale]/producer/[slug]/page.js → { dynamic: "/producer/[slug]" }:
// a dynamic page has no URL without a real identifier, so it is never
// replaced by its parent (review on #6820, 19/12); the PR names one with a
// `Screenshot pages:` line, and until then the verdict fails.
function routeOf(file) {
  if (!file.startsWith("frontend/app/")) return { route: "/" };
  const segs = file.slice("frontend/app/".length).split("/").slice(0, -1);
  const out = [];
  for (const s of segs) {
    if (s === "[locale]" || /^\(.*\)$/.test(s)) continue;
    if (s === "api") return null;
    if (/^[@_]/.test(s)) break;
    if (s.startsWith("[")) return { dynamic: "/" + [...out, s].join("/") };
    out.push(s);
  }
  return { route: "/" + out.join("/") };
}

const ui = files.filter(isUi);
let pages = [];
const override = (process.env.PR_BODY || "").match(/^[\s>*-]*Screenshot pages:\s*(.+)$/im);
if (override) pages = override[1].split(/[\s,]+/).filter((p) => SAFE_PATH.test(p) && !p.includes("//"));
// An explicit `Screenshot pages:` line asks for a capture even on a diff with
// no UI file (that is how the capture is exercised on a non-UI PR).
if (ui.length === 0 && pages.length === 0) {
  console.log("pr-screenshots: no UI file in the diff — nothing to capture");
  process.exit(0);
}
let unresolved = [];
if (pages.length === 0) {
  const mapped = ui.map(routeOf).filter((m) => m !== null);
  pages = mapped.filter((m) => m.route).map((m) => m.route);
  unresolved = [...new Set(mapped.filter((m) => m.dynamic).map((m) => m.dynamic))];
  if (pages.length === 0 && unresolved.length === 0) pages = ["/"];
}
pages = [...new Set(pages)].slice(0, MAX_PAGES);

// MEH-3816 follow-up: a changed state that no URL opens (a picked map card, an open
// sheet) is captured from a `Screenshot state:` line: a route, then clicks,
// e.g. `Screenshot state: /map click [data-testid="map-marker"]`. Up to 3
// lines; each is shot at both widths after its clicks. A step that fails is
// recorded with its error, and the visual reviewer reports the state as not
// captured. #6413's broken row lived in such a state; the CI shot of `/`
// could never have shown it.
// `fill <selector> with "<value>"` types a sample value, for a step that opens only
// after typing (MEH-4467: steps 2 and 3 of the business sign-up). A state that
// types sends no write to the server: only the screen is captured.
const MAX_STATES = 3;
const CLICKS = /click\s+(.+?)(?=\s+click\s+|$)/g;
const FILL = /^fill\s+(.+?)\s+with\s+"(.*?)"(?=\s+(?:click|fill)\s|\s*$)\s*/;
const CLICK = /^click\s+(.+?)(?=\s+click\s|\s+fill\s+.+?\swith\s|\s*$)\s*/;
function parseSteps(text) {
  if (!/(^|\s)fill\s.+?\swith\s/.test(text) && !/^fill\s/.test(text)) {
    return [...text.matchAll(CLICKS)].map((x) => ({ click: x[1].trim() }));
  }
  const steps = [];
  for (let rest = text.trim(); rest; ) {
    const fill = rest.match(FILL);
    const click = fill ? null : rest.match(CLICK);
    // A part that is neither fails the state: a dropped `fill` would let the
    // next click run on an empty form and pass for the screen that was asked.
    if (!fill && !click) return [...steps, { unread: rest }];
    steps.push(fill ? { fill: fill[1], value: fill[2] } : { click: click[1] });
    rest = rest.slice((fill || click)[0].length);
  }
  return steps;
}
const states = [...(process.env.PR_BODY || "").matchAll(/^[\s>*-]*Screenshot state:\s*(\S+)\s+(.+)$/gim)]
  .map((m) => ({ route: m[1], steps: parseSteps(m[2]) }))
  .filter((st) => SAFE_PATH.test(st.route) && !st.route.includes("//") && st.steps.length > 0)
  .slice(0, MAX_STATES);
if (process.env.PR_SCREENSHOTS_DRY_RUN) {
  for (const st of states) console.log(`state ${st.route} ${JSON.stringify(st.steps)}`);
  console.log(pages.join("\n"));
  for (const u of unresolved) console.log(`unresolved ${u}`);
  process.exit(0);
}

// MEH-3816 (21/12): the demo passwords are read here and removed from the
// environment before any code from the PR head (the screenChecks helper
// below) is imported into this process.
const PASSWORDS = {};
for (const k of ["DEMO_ADMIN_PASSWORD", "DEMO_OWNER_PASSWORD", "DEMO_CONSUMER_PASSWORD"]) {
  PASSWORDS[k] = process.env[k] || "";
  delete process.env[k];
}

// FRONTEND_DIR: the PR checkout whose build is captured; this script itself
// may come from another checkout (the workflow's own revision).
const require = createRequire(path.join(process.env.FRONTEND_DIR || path.join(root, "frontend"), "package.json"));
const { chromium, webkit } = require("@playwright/test");

// The measured half of the screenshot-review skill (MEH-3816 follow-up): screenChecks
// from the PR head's frontend/e2e/_screen-checks.mjs (overflow, cut-off bars,
// tap targets, broken images, axe, the same label twice, layout shift). Its
// lines go into the manifest, and scripts/ci/visual-review.py hands them to
// the fresh reviewer with the images. Best effort: a head without the helper
// still gets its screenshots, and the manifest says the checks did not run.
let screenChecks = null;
// A head from before MEH-4778 has no waitForLoadedState; its shots are taken as before.
let waitForLoadedState = null;
try {
  const helper = path.join(process.env.FRONTEND_DIR || path.join(root, "frontend"), "e2e", "_screen-checks.mjs");
  ({ screenChecks, waitForLoadedState = null } = await import(pathToFileURL(helper).href));
} catch (e) {
  console.log(`pr-screenshots: screenChecks unavailable (${e.message.split("\n")[0]})`);
}

mkdirSync(OUT, { recursive: true });
writeFileSync(path.join(OUT, "unresolved.txt"), unresolved.map((u) => u + "\n").join(""));
// localePrefix is "as-needed": Hebrew has no prefix, so the path is the route.
const normRoute = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
// One file name per route: every character but [A-Za-z0-9-/] is hex-escaped
// after "_", then "/" becomes "__", so /food/a-b and /food/a/b differ.
// Reserve "_root": escaped characters start with two hex digits and "/" is "__".
const slug = (p) =>
  p === "/"
    ? "_root"
    : p
        .slice(1)
        .replace(/[^A-Za-z0-9\-/]/g, (c) => "_" + c.charCodeAt(0).toString(16).padStart(2, "0"))
        .replace(/\//g, "__");

const manifest = [];

// MEH-3816 (21/12): pages behind login, and the staging demo account that sees
// each (the same three accounts frontend/e2e/global-setup.ts signs in).
const ROLES = [
  { role: "admin", match: /^\/admin(\/|$)/, email: "demo-admin@example.com", env: "DEMO_ADMIN_PASSWORD" },
  { role: "owner", match: /^\/producer\/dashboard(\/|$)/, email: "demo-owner@example.com", env: "DEMO_OWNER_PASSWORD" },
  {
    role: "consumer",
    match: /^\/(my-orders|my-group-buys|settings|messages|favorites|cart)(\/|$)/,
    email: "demo-consumer@example.com",
    env: "DEMO_CONSUMER_PASSWORD",
  },
];
// The role is picked on the path without its locale prefix and query, so
// «/he/settings» and «/en/admin?x=1» sign in like «/settings» and «/admin»;
// the page is still opened at the URL as written.
const rolePath = (route) => {
  const path = String(route).split(/[?#]/)[0];
  return path.replace(/^\/(he|en)(?=\/|$)/, "") || "/";
};
const roleFor = (route) => ROLES.find((r) => r.match.test(rolePath(route))) || null;
const FGP = "__Secure-Fgp";

// One browser context per role, so a signed-in page never shares a session
// with a public one. Each role logs in once per run (/auth/login allows 5 a
// minute per IP), through the local server's /api proxy, and both browsers
// reuse that session. Any failure leaves the page signed out, and the verdict
// then names the /login it ended on.
const logins = new Map();
async function loginOnce(context, account) {
  if (logins.has(account.role)) return logins.get(account.role);
  let session = null;
  const password = PASSWORDS[account.env];
  if (!password) {
    console.log(`pr-screenshots: ${account.env} is not set; ${account.role} pages open signed out`);
  } else {
    try {
      let res = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        res = await context.request.post(BASE + "/api/auth/login", {
          data: { email: account.email, password },
          failOnStatusCode: false,
          maxRedirects: 0,
        });
        if (res.status() !== 429 || attempt === 2) break;
        await new Promise((r) => setTimeout(r, 61000));
      }
      const token = res.ok() ? (await res.json()).access_token : null;
      const cookies = (await context.cookies()).filter((c) => c.name === FGP || c.name === "refresh_token");
      if (token && cookies.some((c) => c.name === FGP)) session = { token, cookies };
      else console.log(`pr-screenshots: the demo ${account.role} login answered HTTP ${res.status()}`);
    } catch (e) {
      console.log(`pr-screenshots: the demo ${account.role} login failed (${e.message.split("\n")[0]})`);
    }
  }
  logins.set(account.role, session);
  return session;
}

const CHANGES_COOKIE_BANNER = /cookie-?(banner|consent|settings)/i.test(process.env.CHANGED_FILES || "");

async function openPage(browser, contextOptions, account) {
  // Reduced motion: a still of a card halfway through its fade, or an arrow
  // halfway through its turn, reads as a broken screen (22/12, train 22).
  const context = await browser.newContext({ locale: "he-IL", reducedMotion: "reduce", ...contextOptions });
  // The consent banner covered cards and prices on every public shot (22/12).
  // It has its own specs; here it hides the change under review, unless the
  // banner IS the change.
  if (!CHANGES_COOKIE_BANNER) {
    await context.addInitScript(() => {
      if (window.top === window) localStorage.setItem("cookieConsent", "essential");
    });
  }
  const page = await context.newPage();
  if (!account) return page;
  const session = await loginOnce(context, account);
  if (!session) return page;
  await context.addCookies(session.cookies);
  // The token is bound to the __Secure-Fgp cookie. WebKit does not send a
  // Secure cookie to http://localhost (measured 21/12 with Playwright's WebKit),
  // and route.continue() cannot add a Cookie header (measured: dropped), so an
  // /api call that lacks the session cookies is fetched with them and
  // fulfilled. Chromium sends them itself and goes through untouched.
  await context.route(BASE + "/api/**", async (route) => {
    try {
      const headers = await route.request().allHeaders();
      const have = headers.cookie || "";
      const add = session.cookies
        .filter((c) => !have.includes(c.name + "=") && (c.name === FGP || route.request().url().includes(c.path)))
        .map((c) => `${c.name}=${c.value}`);
      if (add.length === 0) return await route.continue();
      const cookie = [have, ...add].filter(Boolean).join("; ");
      const response = await route.fetch({ headers: { ...headers, cookie }, maxRedirects: 0 });
      return await route.fulfill({ response });
    } catch {
      return route.continue().catch(() => {});
    }
  });
  await context.addInitScript((t) => {
    if (window.top !== window) return;
    if (!localStorage.getItem("token")) localStorage.setItem("token", t);
  }, session.token);
  console.log(`pr-screenshots: signed in as the demo ${account.role}`);
  return page;
}

// A full-page shot does not scroll, so loading="lazy" images, the map and
// reveal-on-scroll blocks stayed empty and read as broken (22/12, first
// working runs of Visual review). Scroll down once, wait, go back up.
async function loadBelowTheFold(page) {
  await page
    .evaluate(async () => {
      for (let y = 0, n = 0; y < document.documentElement.scrollHeight && n < 60; y += window.innerHeight * 0.8, n++) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 120));
      }
    })
    .catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  // «Network idle» is not «drawn»: a lazy map was photographed mid-load (MEH-4778).
  await waitForLoadedState?.(page);
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  await page.waitForTimeout(400);
}

async function shootState(page, name, used, st, i) {
  let status = null;
  let error = null;
  const types = st.steps.some((s) => s.fill || s.unread);
  const noWrites = (route) =>
    ["GET", "HEAD", "OPTIONS"].includes(route.request().method()) ? route.fallback() : route.abort();
  try {
    const unread = st.steps.find((s) => s.unread);
    if (unread) throw new Error(`cannot read this part of the Screenshot state line: ${unread.unread}`);
    if (types) await page.route("**/*", noWrites);
    const response = await page.goto(BASE + st.route, { waitUntil: "load", timeout: 30000 });
    status = response ? response.status() : null;
    await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
    for (const s of st.steps) {
      const target = page.locator(s.fill || s.click).first();
      if (s.fill) await target.fill(s.value, { timeout: 10000 });
      else await target.click({ timeout: 10000 });
      await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
    }
    await waitForLoadedState?.(page);
  } catch (e) {
    error = e.message.split("\n")[0];
    console.log(`pr-screenshots: state ${i + 1} on ${st.route} failed (${error})`);
  }
  const file = path.join(OUT, `${slug(st.route)}-state${i + 1}-${name}.jpg`);
  // A form that was typed into is longer than the screen; an open sheet or card is not.
  if (types) await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {}); // else the sticky bar lands mid-page
  await page.screenshot({ path: file, fullPage: types, type: "jpeg", quality: 70 }).catch(() => {});
  let problems = null;
  if (!error && screenChecks) {
    try {
      problems = (await screenChecks(page, `${name} state ${i + 1}`)).problems;
    } catch (e) {
      problems = [`screenChecks failed: ${e.message.split("\n")[0]}`];
    }
  }
  manifest.push({
    route: st.route,
    state: st.steps.map((s) => (s.fill ? `fill ${s.fill} with "${s.value}"` : s.unread || `click ${s.click}`)).join(" "),
    status,
    final_route: error ? null : normRoute(new URL(page.url()).pathname),
    error,
    browser: used.name(),
    viewport: page.viewportSize(),
    file: path.basename(file),
    problems,
  });
  if (types) {
    // The next state shares this tab: a saved draft must not open it half filled.
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
    await page.goto("about:blank").catch(() => {});
    await page.unroute("**/*", noWrites).catch(() => {});
  }
}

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
  const sessions = new Map();
  const pageFor = async (route) => {
    const account = roleFor(route);
    const key = account ? account.role : "public";
    if (!sessions.has(key)) sessions.set(key, await openPage(browser, contextOptions, account));
    return sessions.get(key);
  };
  for (const [i, st] of states.entries()) await shootState(await pageFor(st.route), name, used, st, i);
  for (const p of pages) {
    const page = await pageFor(p);
    // The HTTP status and the route the page ended on go in the manifest, so
    // a 404, a login redirect or a failed load cannot pass for the page
    // (review on #6820): the verdict accepts only a 2xx on the asked route.
    let status = null;
    let error = null;
    try {
      const response = await page.goto(BASE + p, { waitUntil: "load", timeout: 30000 });
      status = response ? response.status() : null;
      await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
      await loadBelowTheFold(page);
    } catch (e) {
      error = e.message.split("\n")[0];
      console.log(`pr-screenshots: ${p} did not load (${error})`);
    }
    const finalRoute = error ? null : normRoute(new URL(page.url()).pathname);
    const file = path.join(OUT, `${slug(p)}-${name}.jpg`);
    if (!error) await page.screenshot({ path: file, fullPage: true, type: "jpeg", quality: 70 });
    let problems = null;
    if (!error && screenChecks) {
      try {
        problems = (await screenChecks(page, `${name} ${p}`)).problems;
      } catch (e) {
        problems = [`screenChecks failed: ${e.message.split("\n")[0]}`];
      }
    }
    manifest.push({
      route: p,
      status,
      final_route: finalRoute,
      error,
      browser: used.name(),
      viewport: page.viewportSize(),
      file: error ? null : path.basename(file),
      problems,
    });
    console.log(`pr-screenshots: ${p} ${name} status=${status} final=${finalRoute}`);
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
