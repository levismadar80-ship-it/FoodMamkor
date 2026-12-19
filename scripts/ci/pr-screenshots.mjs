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
if (process.env.PR_SCREENSHOTS_DRY_RUN) {
  console.log(pages.join("\n"));
  for (const u of unresolved) console.log(`unresolved ${u}`);
  process.exit(0);
}

// FRONTEND_DIR: the PR checkout whose build is captured; this script itself
// may come from another checkout (the workflow's own revision).
const require = createRequire(path.join(process.env.FRONTEND_DIR || path.join(root, "frontend"), "package.json"));
const { chromium, webkit } = require("@playwright/test");

mkdirSync(OUT, { recursive: true });
writeFileSync(path.join(OUT, "unresolved.txt"), unresolved.map((u) => u + "\n").join(""));
// localePrefix is "as-needed": Hebrew has no prefix, so the path is the route.
const normRoute = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
// One file name per route: every character but [A-Za-z0-9-/] is hex-escaped
// after "_", then "/" becomes "__", so /food/a-b and /food/a/b differ.
const slug = (p) =>
  p === "/"
    ? "home"
    : p
        .slice(1)
        .replace(/[^A-Za-z0-9\-/]/g, (c) => "_" + c.charCodeAt(0).toString(16).padStart(2, "0"))
        .replace(/\//g, "__");

const manifest = [];

// Signed-in pages (pilot on #6703, #6676, #6595, 19/12: every /admin and owner
// dashboard capture ended on /login). The industry way, and the E2E suite's
// (e2e/global-setup.ts, Playwright's auth guide): sign in once per role with a
// seeded test account, keep its storageState, reuse it. Same accounts and
// secrets as the E2E run; without the secret the page opens signed out, as
// before, and the verdict still names the /login redirect.
const ROLES = {
  admin: { email: "demo-admin@example.com", passwordEnv: "DEMO_ADMIN_PASSWORD" },
  producer: { email: "demo-owner@example.com", passwordEnv: "DEMO_OWNER_PASSWORD" },
};
function roleFor(route) {
  if (route === "/admin" || route.startsWith("/admin/")) return "admin";
  if (route === "/producer/dashboard" || route.startsWith("/producer/dashboard/")) return "producer";
  return null;
}
const states = new Map();
async function signedInState(role) {
  if (states.has(role)) return states.get(role);
  const { email, passwordEnv } = ROLES[role];
  const password = process.env[passwordEnv];
  let state;
  if (password) {
    const { request } = require("@playwright/test");
    const api = await request.newContext({ baseURL: BASE });
    const res = await api.post("/api/auth/login", { data: { email, password } });
    const token = res.ok() ? (await res.json()).access_token : null;
    if (token) {
      state = await api.storageState();
      state.origins = [{ origin: new URL(BASE).origin, localStorage: [{ name: "token", value: token }] }];
    } else {
      console.log(`pr-screenshots: sign-in as ${role} failed (HTTP ${res.status()}); its pages open signed out`);
    }
    await api.dispose();
  } else {
    console.log(`pr-screenshots: ${passwordEnv} not set; ${role} pages open signed out`);
  }
  states.set(role, state);
  return state;
}
// The demo accounts are shared with the E2E run: a capture only reads. Any
// write to the API is refused (refresh is how the session renews, so it
// passes; logout would end the shared session, so it is refused too).
async function blockWrites(context, state) {
  // WebKit keeps no Secure cookie on plain-http localhost (Chromium does), and
  // /admin checks the __Secure-Fgp cookie: the pilot's WebKit /admin capture
  // ended on /login (#6888). The API calls carry the session cookies in their
  // own header, so every browser sends them.
  const cookie = (state?.cookies ?? []).map((c) => `${c.name}=${c.value}`).join("; ");
  await context.route(/\/api\//, (route) => {
    const req = route.request();
    const headers = cookie ? { ...req.headers(), cookie } : req.headers();
    if (req.method() === "GET" || req.method() === "HEAD" || req.method() === "OPTIONS") return route.continue({ headers });
    if (/\/api\/auth\/refresh$/.test(new URL(req.url()).pathname)) return route.continue({ headers });
    return route.abort();
  });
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
  // One context per role: a public page opens signed out, an /admin or owner
  // dashboard page as the seeded demo account (signedInState below).
  const contexts = new Map();
  const pageFor = async (route) => {
    const role = roleFor(route);
    if (!contexts.has(role)) {
      const storageState = role ? await signedInState(role) : undefined;
      const context = await browser.newContext({ locale: "he-IL", ...contextOptions, storageState });
      if (role) await blockWrites(context, storageState);
      contexts.set(role, await context.newPage());
    }
    return contexts.get(role);
  };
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
    } catch (e) {
      error = e.message.split("\n")[0];
      console.log(`pr-screenshots: ${p} did not load (${error})`);
    }
    const finalRoute = error ? null : normRoute(new URL(page.url()).pathname);
    const file = path.join(OUT, `${slug(p)}-${name}.jpg`);
    if (!error) await page.screenshot({ path: file, fullPage: true, type: "jpeg", quality: 70 });
    manifest.push({
      route: p,
      status,
      final_route: finalRoute,
      error,
      browser: used.name(),
      viewport: page.viewportSize(),
      file: error ? null : path.basename(file),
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
