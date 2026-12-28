#!/usr/bin/env node
// Module:   discovery-sweep
// Purpose:  Shoot every page in the docs/FEATURES.md route table at four
//           widths (390, 768, 1024, 1280) and measure each screen with
//           screenChecks (frontend/e2e/_screen-checks.mjs): overflow, clipping,
//           tap size, broken images, axe, search shown twice, the same label
//           on two controls, the same heading twice, layout shift, controls in
//           the first screen; then, from frontend/e2e/_discovery-states.mjs,
//           the screen scrolled, with «סינון» / the city dialog open, and
//           after Back; then across the four widths, from
//           frontend/e2e/_responsive-checks.mjs, the controls each width
//           shows (header, main, the «סינון» sheet) and ReDeCheck's five
//           responsive layout failures. No model runs here. A reviewer (Sonnet) then
//           reads only the screenshots in flagged.md plus the pages a PR
//           changed: docs/qa/discovery-page-checklist.md «How it runs».
// Usage:    node scripts/qa/discovery-sweep.mjs [--base URL] [--role anon|owner|consumer|admin]
//                [--only /a,/b] [--changed] [--out DIR] [--no-shots] [--no-states] [--no-band]
//                [--widths 390,1280] [--stale] [--again "REASON"] [--commit SHA] [--no-save]
//           Every page is measured, but one with a current picture in the
//           shared set (scripts/qa/screens.mjs check) is not photographed
//           again at 390 or 1280 (Sapir 24/12 and 28/12). A page with a
//           finding at that width is photographed as it is now; its earlier picture is
//           named for reference only. An address that is not local needs
//           --commit, equal to this checkout, or no picture counts as
//           current. The set holds no tablet pictures.
//           --again    photograph it all the same, and say why
//           --stale    skip those pages altogether
//           --commit   the staging commit --base runs; a local server is taken
//                      to run this checkout's HEAD
//           --no-save  do not add the pictures to the shared set. By default an
//                      anonymous sweep of staging code saves its 390 and 1280
//                      pictures there and prints the ones that look different
//           --base     default http://localhost:3000 (staging: the bypass and
//                      TLS cap of .claude/rules/testing.md are applied when
//                      VERCEL_AUTOMATION_BYPASS_SECRET is set)
//           --role     which routes: anon = public pages (default); owner =
//                      /producer/dashboard/*; consumer = the signed-in customer
//                      pages; admin = /admin/*. Signed-in roles require a fresh
//                      staging-only demo --storage-state PATH; no logins are submitted.
//                     Account identity is verified by read-only /api/auth/me;
//                     signed-in sweeps never write screenshots.
//           --only     these routes or paths only (comma separated)
//           --no-states  skip the three states of _discovery-states.mjs
//           --no-band    skip the 320–1440 band (40px steps) on the widest screen
//                      (scrolled bars, an overlay open, Back), which run on
//                      every screen by default
//           --widths   a subset of 390,768,1024,1280 (default all four)
//           --changed  only the pages whose page file changed vs origin/staging
//                      (components are not mapped: name routes with --only)
// Output:   <out>/report.json (every screen, every problem, metrics),
//           <out>/flagged.md (only screens with problems, with their PNGs),
//           <out>/sweep-list.txt (input for sweep-coverage.mjs), PNGs.
// Exit:     0 always after a run that measured (findings are for reading);
//           2 when nothing could be measured (bad base, login refused).
// Does NOT: judge. Duplicates in meaning, wrong words, a state that is not on
//           the screen: that is the checklist's judged half, for the reviewer.
//           Never writes inside a test glob (workflow rule 42).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { changeReader, formatIndex, launchChromium, plan, readStore, patternOf, refuseBranch, reportSave, resolveCommit, save, serverNote, storeDir } from "./screens.mjs";
import { routesFromTable, routeRegExp, uncovered, normalisePath } from "./sweep-coverage.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const STAGING = "https://staging.mehamakor.co.il";
const PUBLIC = new Set(["https://mehamakor.co.il", "https://www.mehamakor.co.il"]);
const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);
// Mirrors the seeded roles in frontend/e2e/global-setup.ts and testing.md.
const DEMO = Object.freeze({
  owner: { email: "demo-owner@example.com", role: "producer" },
  consumer: { email: "demo-consumer@example.com", role: "consumer" },
  admin: { email: "demo-admin@example.com", role: "admin" },
});
const ROLES = new Set(["anon", ...Object.keys(DEMO)]);

export function sweepTarget(raw, role, hasState) {
  const u = new URL(raw);
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password || u.pathname !== "/" || u.search || u.hash) {
    throw new Error("--base must be an HTTP(S) origin");
  }
  const base = u.origin === "https://staging.mehamakor.online" ? STAGING : u.origin;
  const local = LOCAL.has(u.hostname);
  if (!local && base !== STAGING && !PUBLIC.has(base)) throw new Error("--base must be loopback or a canonical FoodMamkor deployment");
  if (role !== "anon" && (base !== STAGING || !hasState)) throw new Error("signed-in sweeps require canonical staging and a fresh local demo --storage-state fixture");
  if (role === "anon" && hasState) throw new Error("anonymous sweeps do not load storage state");
  return { base, local };
}

export function checkedDemoState(s) {
  const data = s?.origins?.[0]?.localStorage;
  const tokens = Array.isArray(data) ? data.filter((x) => x?.name === "token") : [];
  // The Playwright browser and the preflight must use the same single token.
  if (!Array.isArray(s?.origins) || !Array.isArray(s?.cookies) || s.origins.length !== 1 ||
      s.origins[0]?.origin !== STAGING || tokens.length !== 1 || typeof tokens[0].value !== "string" || !tokens[0].value ||
      s.cookies.some((x) => x?.domain !== new URL(STAGING).hostname)) {
    throw new Error("--storage-state must be a fresh staging-only demo fixture");
  }
  return s;
}

/** Check the server's authenticated identity, never caller-supplied fixture claims. */
export async function verifyStagingDemoRole(api, role, state) {
  const expected = Object.hasOwn(DEMO, role) ? DEMO[role] : null;
  if (!expected) throw new Error("a signed-in staging demo role is required");
  const data = checkedDemoState(state).origins[0].localStorage;
  const token = data.find(({ name }) => name === "token").value;
  let response, actual;
  try {
    response = await api.get(STAGING + "/api/auth/me", {
      headers: { Authorization: "Bearer " + token },
      maxRedirects: 0, failOnStatusCode: false, timeout: 10_000,
    });
    if (response.status() === 200) actual = await response.json();
  } catch {
    // Never surface HTTP diagnostics containing a bearer token or response body.
  } finally {
    await response?.dispose?.().catch(() => {});
  }
  if (actual?.email !== expected.email || actual?.role !== expected.role) {
    throw new Error("staging did not verify the requested seeded demo account; no signed-in pages were opened");
  }
}

export function exactStagingContext(ctx) {
  return { on: ctx.on.bind(ctx), request: {
    get(url, options) {
      if (new URL(url).origin !== STAGING) throw new Error("the staging bypass cannot leave its canonical origin");
      return ctx.request.get(url, options);
    },
    storageState: ctx.request.storageState.bind(ctx.request),
  } };
}

export function readDemoFixture(file, read = readFileSync) {
  try {
    return checkedDemoState(JSON.parse(read(file, "utf8")));
  } catch {
    // JSON parse and filesystem errors may contain private file text or paths.
    throw new Error("could not read a valid staging-only demo storage-state fixture");
  }
}

export function navigationProblem(status, finalUrl, base, path) {
  if (status === null || status < 200 || status >= 300) return "[NOT CHECKED] HTTP " + (status ?? "no response");
  const final = new URL(finalUrl);
  if (final.origin !== base) return "[NOT CHECKED] redirected outside the sweep origin";
  if (normalisePath(final.pathname) !== normalisePath(new URL(path, base).pathname)) return "[NOT CHECKED] redirected to " + normalisePath(final.pathname);
  return null;
}

/** Routes no sweep can open by itself: a one-time link from an email or a message. */
export const SKIP = [
  [/\[token\]/, "a one-time link from an email or a message"],
  [/^\/order\/\[id\]$/, "an order page reached from the order link only"],
  [/^\/(newsletter|unsubscribe|delivery-waitlist|order-destinations|freshness|holiday-hours)\//, "a confirm or unsubscribe link from an email"],
  [/^\/(verify-email|reset-password|account-deleted|oauth\/authorize)$/, "reached from an email or another flow only"],
  [/^\/dev\//, "developer page, not shown to users"],
];

/** Which demo account a route needs. */
export function roleFor(route) {
  if (route.startsWith("/producer/dashboard")) return "owner";
  if (route.startsWith("/admin")) return "admin";
  if (/^\/(favorites|my-group-buys|my-orders|messages|settings)$/.test(route)) return "consumer";
  return "anon";
}

export function skipReason(route) {
  const hit = SKIP.find(([re]) => re.test(route));
  return hit ? hit[1] : null;
}

/** `frontend/app/[locale]/(whats-on)/events/[id]/page.jsx` → `/events/[id]`. */
export function routeOfPageFile(file) {
  const m = file.match(/^frontend\/app\/\[locale\]\/(.*?)\/?page\.(js|jsx|ts|tsx)$/);
  if (!m) return null;
  const segs = m[1].split("/").filter((s) => s && !/^\(.*\)$/.test(s));
  return "/" + segs.join("/");
}

/**
 * File name for a screenshot. The readable part keeps ASCII only, so a
 * short hash of the path keeps two Hebrew slugs from landing on one file.
 */
export function shotName(vpName, path) {
  const hash = createHash("sha1").update(path).digest("hex").slice(0, 8);
  return `${vpName}${path.replace(/[^a-zA-Z0-9]+/g, "_").slice(0, 60)}-${hash}.png`;
}

/**
 * First collected href that fits a dynamic route, or null. A path that is
 * itself a static route (`/producers/season` fits `/producers/[category]`)
 * is that page, not a sample of this one; nor is one that fits a more
 * specific dynamic route (`/producers/region/x` is not a `[category]/[region]`).
 */
export function sampleFor(route, hrefs, allRoutes = []) {
  const re = routeRegExp(route);
  const statics = new Set(allRoutes.filter((r) => !r.includes("[")));
  const depth = (r) => (r.match(/\[/g) || []).length;
  const moreSpecific = allRoutes.filter((r) => r !== route && r.includes("[") && depth(r) < depth(route));
  // A file (`/sitemap.xml`, `/llms.txt`) fits `/[slug]` but is not a page.
  return hrefs.find((h) => re.test(h) && !/\.[a-z0-9]+$/i.test(h) && !statics.has(h) && !moreSpecific.some((o) => routeRegExp(o).test(h))) ?? null;
}

function args(argv) {
  const a = { base: "http://localhost:3000", role: "anon", only: null, changed: false, out: null, shots: true, states: true, band: true, widths: null, stateFile: null, stale: false, again: null, commit: null, save: true };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--base") a.base = argv[++i].replace(/\/$/, "");
    else if (k === "--role") a.role = argv[++i];
    else if (k === "--storage-state") a.stateFile = argv[++i];
    else if (k === "--only") a.only = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (k === "--changed") a.changed = true;
    else if (k === "--out") a.out = argv[++i];
    else if (k === "--no-shots") a.shots = false;
    else if (k === "--stale") a.stale = true;
    else if (k === "--again") {
      a.again = argv[++i]?.trim();
      if (!a.again || a.again.startsWith("--")) throw new Error("--again needs a reason: why is the current picture not enough?");
    }
    else if (k === "--commit") a.commit = argv[++i];
    else if (k === "--no-save") a.save = false;
    else if (k === "--no-states") a.states = false;
    else if (k === "--no-band") a.band = false;
    else if (k === "--widths") a.widths = argv[++i].split(",").map((s) => s.trim());
  }
  if (a.stale && a.again) throw new Error("--stale skips pages with a picture and --again photographs them: pick one");
  if (!ROLES.has(a.role)) throw new Error("--role must be anon, owner, consumer or admin");
  Object.assign(a, sweepTarget(a.base, a.role, Boolean(a.stateFile)));
  // Signed-in pages can include private information even on a demo account.
  // Never create screenshot files for this mode.
  if (a.role !== "anon") a.shots = false;
  if (a.widths?.some((w) => !["390", "768", "1024", "1280"].includes(w))) throw new Error("invalid --widths subset");
  a.out ??= join(ROOT, "qa-artifacts/discovery-sweep", `${new Date().toISOString().slice(0, 10)}-${a.role}`);
  return a;
}

function changedRoutes() {
  const out = execFileSync("git", ["diff", "--name-only", "origin/staging...HEAD"], { cwd: ROOT, encoding: "utf8" });
  return out.split("\n").map(routeOfPageFile).filter(Boolean);
}

/** What the pictures of a local server show: HEAD, unless the code has uncommitted edits. */
function localCommit() {
  const git = (...x) => execFileSync("git", x, { cwd: ROOT, encoding: "utf8" }).trim();
  return git("status", "--porcelain", "--", "frontend", "backend") ? null : git("rev-parse", "--short=9", "HEAD");
}

/**
 * Why no earlier picture may stand for what this address shows, or null.
 * A picture is judged against this checkout, so the address has to run it.
 * The site does not say which commit it runs: --commit is the runner's word.
 */
export function reuseRefused({ local, commit }, head = localCommit()) {
  if (!commit) return local ? null : "name the commit this address runs with --commit";
  return resolveCommit(commit) === head ? null : `the address runs ${resolveCommit(commit)} and this checkout is ${head ?? "edited and not committed"}`;
}

/** The browser can draw the whole file: isPicture reads only its ends. `blank` is an empty page. */
export async function decodes(blank, file) {
  const url = `data:image/${/\.png$/i.test(file) ? "png" : "jpeg"};base64,${readFileSync(file).toString("base64")}`;
  return blank.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return img.naturalWidth > 0 && img.naturalHeight > 0;
  }, url).catch(() => false);
}

/** A picture with a hole in it: not a picture of the page, so it is not shared. */
const HOLE = /Still loading|Broken image|visual resource/;
const hole = (r) => r.partial || r.problems.some((p) => HOLE.test(p));

/** Rows for the shared set (screens.mjs) from a finished sweep. */
export function indexRows(report, { commit, local, taken }) {
  return report
    .filter((r) => r.shot && ["390", "1280"].includes(String(r.viewport)) && !hole(r))
    .map((r) => ({ route: r.path, width: r.viewport, viewer: "guest", data: local ? "local demo" : "live content", commit, taken, file: basename(r.shot), ignore: r.ignore ?? "", note: "" }));
}

/** Adds the sweep's pictures to the shared set, or says in one line why not. */
async function shareShots(a, report, reshoot) {
  const skip = (why) => console.log(`pictures not added to the shared set: ${why}`);
  if (!existsSync(dirname(storeDir()))) return skip(`${dirname(storeDir())} is not on this machine`);
  const commit = a.commit ? resolveCommit(a.commit) : a.local ? localCommit() : null;
  if (!commit) return skip(a.local ? "the code has uncommitted edits" : "name the commit this address runs with --commit");
  const no = refuseBranch(ROOT, commit);
  if (no) return skip(no);
  const rows = indexRows(report, { commit, local: a.local, taken: new Date().toISOString() });
  const holes = report.filter((r) => r.shot && hole(r)).length;
  if (holes) console.log(`${holes} picture(s) not shared: still loading, too tall, or an image from another site was missing`);
  if (!rows.length) return skip("no whole picture at 390 or 1280");
  writeFileSync(join(a.out, "index.tsv"), formatIndex(rows));
  console.log(reportSave(await save(a.out, { reshoot })));
}

/** Wait until the page stops growing: 10 frames in a row with the same height. */
async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    let last = -1, same = 0, frames = 0;
    while (same < 10 && frames < 600) {
      await new Promise((r) => requestAnimationFrame(r));
      const h = document.documentElement.scrollHeight;
      same = h === last ? same + 1 : 0;
      last = h;
      frames++;
    }
  });
}

/** Read URL values without reinterpreting external hosts as local paths. */
function sitemapLocations(xml, base) {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].flatMap((m) => {
    try {
      const u = new URL(m[1], base);
      return u.origin === base && !u.username && !u.password && !u.search && !u.hash ? [u] : [];
    } catch { return []; }
  });
}

export function locPaths(xml, base) {
  return sitemapLocations(xml, base).map((u) => normalisePath(u.pathname));
}

/** Unauthenticated discovery cannot share or mutate the browser cookie jar. */
export async function sitemapPaths(factory, base) {
  const api = await factory.newContext({ storageState: { cookies: [], origins: [] } });
  const problems = [];
  const get = async (pathname) => {
    let response;
    try {
      const url = new URL(pathname, base);
      if (url.origin !== base || !url.pathname.endsWith(".xml")) throw new Error();
      response = await api.get(url.href, { maxRedirects: 0, failOnStatusCode: false, timeout: 10_000 });
      if (response.status() < 200 || response.status() >= 300) {
        problems.push("[NOT CHECKED] public sitemap returned HTTP " + response.status());
        return "";
      }
      const xml = await response.text();
      if (!/<(?:urlset|sitemapindex)\b/i.test(xml)) {
        problems.push("[NOT CHECKED] public sitemap response was not a sitemap");
        return "";
      }
      return xml;
    } catch {
      problems.push("[NOT CHECKED] public sitemap request failed");
      return "";
    } finally {
      await response?.dispose?.().catch(() => {});
    }
  };
  try {
    const top = await get("/sitemap.xml");
    if (!/<sitemapindex\b/i.test(top)) return { paths: locPaths(top, base), problems };
    const index = [...new Set(sitemapLocations(top, base).map((u) => u.pathname))];
    const results = await Promise.all(index.filter((p) => p !== "/sitemap.xml" && p.endsWith(".xml")).map(get));
    return { paths: results.flatMap((xml) => /<urlset\b/i.test(xml) ? locPaths(xml, base) : []), problems };
  } finally {
    await api.dispose();
  }
}

const VISUAL_RESOURCES = new Set(["image", "stylesheet", "font", "script", "document"]);

/** A redirect is never handed to the browser; route.continue only checks the first hop. */
export async function installBoundedRoutes(ctx, base, denied = () => {}) {
  await ctx.routeWebSocket("**/*", (ws) => ws.close({ code: 1008, reason: "QA does not open WebSockets" }));
  await ctx.route("**/*", async (route) => {
    const req = route.request();
    const settled = async () => {
      if (VISUAL_RESOURCES.has(req.resourceType())) denied();
      if (req.isNavigationRequest()) {
        // Commit a local error page without fetching a target. Chromium's
        // deferred chrome-error navigation after abort can race the next visit.
        await route.fulfill({ status: 403, contentType: "text/plain", body: "QA withheld this navigation" }).catch(() => {});
      } else {
        await route.abort().catch(() => {});
      }
    };
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method()) || new URL(req.url()).origin !== base) {
      await settled();
      return;
    }
    let response;
    try {
      response = await route.fetch({ maxRedirects: 0, maxRetries: 0, timeout: 15_000 });
      if (response.status() >= 300 && response.status() < 400) {
        await settled();
        return;
      }
      await route.fulfill({ response });
    } catch {
      await settled();
    } finally {
      await response?.dispose?.().catch(() => {});
    }
  });
}

/** One path is covered only when that route and path were measured at every requested width. */
export function coverageByWidth(report, requestedWidths) {
  const widths = [...new Set(requestedWidths)];
  const groups = new Map();
  let measured = 0;
  for (const r of report) {
    if (!widths.includes(r.viewport)) continue;
    const key = JSON.stringify([r.route, r.path]);
    if (!groups.has(key)) groups.set(key, { route: r.route, path: r.path, seen: new Set() });
    if (r.path && r.metrics && !r.problems.some((p) => p.startsWith("[NOT CHECKED]"))) {
      groups.get(key).seen.add(r.viewport);
      measured++;
    }
  }
  const covered = new Set();
  const partial = [];
  for (const { route, path, seen } of groups.values()) {
    if (path && widths.length && widths.every((w) => seen.has(w))) covered.add(path);
    else if (seen.size) partial.push({ route, path, measured: widths.filter((w) => seen.has(w)), missing: widths.filter((w) => !seen.has(w)) });
  }
  return { covered: [...covered], partial, measured };
}

async function main() {
  const a = args(process.argv.slice(2));
  const req = createRequire(join(ROOT, "frontend/package.json"));
  const { chromium, request } = req("playwright");
  const { screenChecks } = await import(pathToFileURL(join(ROOT, "frontend/e2e/_screen-checks.mjs")).href);
  const { discoveryStates } = await import(pathToFileURL(join(ROOT, "frontend/e2e/_discovery-states.mjs")).href);
  const { scopeBypassToOrigin } = await import(pathToFileURL(join(ROOT, "frontend/e2e/_bypass-scope.mjs")).href);
  const { WIDTHS, collectLayout, crossWidth, bandLayouts, bandFindings } = await import(pathToFileURL(join(ROOT, "frontend/e2e/_responsive-checks.mjs")).href);

  const all = routesFromTable(readFileSync(join(ROOT, "docs/FEATURES.md"), "utf8"));
  if (!all.length) {
    console.error("no routes read from docs/FEATURES.md: every result would be void");
    process.exit(2);
  }
  let routes = all.filter((r) => roleFor(r) === a.role);
  if (a.changed) {
    const ch = new Set(changedRoutes());
    routes = routes.filter((r) => ch.has(r));
    console.log(`--changed: ${routes.length} page file(s) changed vs origin/staging`);
  }
  const known = [];
  const pictured = new Map(); // "<path> <width>" → the current picture in the shared set
  if (a.stale || (a.shots && !a.again)) {
    const ask = Object.assign([...routes], { all });
    const refused = reuseRefused(a);
    if (refused) console.log(`no earlier picture counts as current: ${refused}`);
    const rows = refused ? [] : readStore(storeDir());
    const since = changeReader(ROOT);
    const lines = plan({ routes: ask, rows, since, viewer: "guest", data: a.local ? "local demo" : "live content" });
    if (a.shots) for (const { current } of lines) if (current) pictured.set(`${current.route} ${current.width}`, { file: current.abs, commit: current.commit, taken: current.taken });
    const need = new Set(lines.filter((l) => !l.current).map((l) => l.route));
    // The pages that link to a sample may be skipped: the last picture's address is the sample.
    if (a.stale) for (const r of rows) if (need.has(patternOf(r.route, all))) known.push(r.route);
    const note = serverNote(lines, since);
    if (note) console.log(note);
    console.log(`${need.size} of ${routes.length} page(s) need a new picture; the others are not photographed again (--again "<reason>" does)`);
    if (a.stale) routes = routes.filter((r) => need.has(r));
    if (!routes.length) return;
  }
  if (a.again) console.log(`photographing pages again: ${a.again}`);
  if (a.only) routes = routes.filter((r) => a.only.some((o) => o === r || routeRegExp(r).test(o)));

  const remote = !a.local;
  const storageState = a.stateFile ? readDemoFixture(a.stateFile) : undefined;
  if (storageState) {
    // A fresh private output folder avoids overwriting existing shared files.
    mkdirSync(dirname(resolve(a.out)), { recursive: true, mode: 0o700 });
    try {
      mkdirSync(a.out, { mode: 0o700 });
    } catch {
      throw new Error("signed-in sweeps require a new private --out directory");
    }
  } else {
    mkdirSync(a.out, { recursive: true });
  }
  const browser = await launchChromium(chromium, remote ? { args: ["--ssl-version-max=tls1.2"] } : {});
  const list = [];
  const report = [];
  const hrefs = new Set(known);
  const statics = routes.filter((r) => !r.includes("["));
  const dynamics = routes.filter((r) => r.includes("["));

  for (const r of all.filter((x) => roleFor(x) === a.role)) {
    const why = skipReason(r);
    if (why) list.push(`skip ${r} -- ${why}`);
  }

  // Static pages first at every requested width; their links seed dynamic samples.
  const screens = [];
  for (const [vpName, viewport, mobile] of WIDTHS.filter(([w]) => !a.widths || a.widths.includes(w))) {
    const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, locale: "he-IL",
      storageState, serviceWorkers: "block", acceptDownloads: false });
    const blocked = { visual: 0 };
    await installBoundedRoutes(ctx, a.base, () => { blocked.visual++; });
    if (a.base === STAGING && process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
      await scopeBypassToOrigin(exactStagingContext(ctx), STAGING, { "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET });
    }
    if (storageState && !screens.length) await verifyStagingDemoRole(ctx.request, a.role, storageState);
    await ctx.addInitScript((origin) => {
      if (location.origin === origin) localStorage.setItem("cookieConsent", "essential");
    }, a.base);
    const page = await ctx.newPage();
    screens.push({ vpName, ctx, page, blocked });
  }

  const blank = pictured.size ? await browser.newPage() : null;
  const layouts = new Map(); // path → { width: collectLayout() }
  const visit = async ({ vpName, page, blocked }, route, path) => {
    blocked.visual = 0;
    const shot = join(a.out, shotName(vpName, path));
    const row = { route, path, viewport: vpName, shot: null, status: null, problems: [], metrics: null };
    try {
      const res = await page.goto(`${a.base}/he${path === "/" ? "" : path}`, { waitUntil: "load", timeout: 45_000 });
      row.status = res?.status() ?? null;
      await settle(page);
      row.finalPath = normalisePath(new URL(page.url()).pathname);
      const problem = navigationProblem(row.status, page.url(), a.base, path);
      if (problem) {
        row.problems.push(problem);
      } else {
        for (const h of await page.$$eval("a[href]", (as) => as.map((x) => x.getAttribute("href")))) {
          const p = (h || "").replace(/^https?:\/\/[^/]+/, "").replace(/^\/(he|en)(?=\/|$)/, "").replace(/[?#].*$/, "");
          if (p.startsWith("/")) hrefs.add(p || "/");
        }
        const earlier = pictured.get(`${path} ${vpName}`);
        row.picture = earlier && (await decodes(blank, earlier.file)) ? earlier : null;
        const photograph = async () => {
          // A map differs on every shot: not a change (screens.mjs save).
          row.ignore = await page.$$eval(".leaflet-container, [data-screens-ignore]", (els) =>
            els.map((e) => e.getBoundingClientRect()).filter((b) => b.width && b.height)
              .map((b) => [b.left + scrollX, b.top + scrollY, b.width, b.height].map(Math.round).join(",")).join(";"));
          // A very tall page (an endless list) can fail a full-page shot:
          // fall back to the first screen, and measure either way.
          await page
            .screenshot({ path: shot, fullPage: true })
            .catch(() => page.screenshot({ path: shot }).then(() => { row.partial = true; }))
            .then(() => (row.shot = shot), (e) => row.problems.push(`[NO SHOT] ${String(e.message).split("\n")[0]}`));
        };
        if (a.shots && !row.picture) await photograph();
        const r = await screenChecks(page, `${vpName} ${path}`);
        row.problems.push(...r.problems);
        row.metrics = { ...r.discovery.metrics, placementMeasured: r.placement.metrics.measured, keyActions: r.placement.metrics.keyActions };
        // Controls and layout at this width, compared across widths at the end.
        const lay = await collectLayout(page, { openSheet: a.local });
        if (lay.error) row.problems.push("[NOT CHECKED] layout collection failed");
        if (!layouts.has(path)) layouts.set(path, { route });
        layouts.get(path)[vpName] = lay;
        // Small-range failures between the fixed widths: once per page, on
        // the widest (desktop) screen, resized through the band and back.
        if (a.band && vpName === screens[screens.length - 1].vpName) {
          const band = bandFindings(await bandLayouts(page));
          if (band.length) report.push({ route, path, viewport: "band", shot: null, problems: band });
        }
        // Then the states the first screen never shows: scrolled, an overlay
        // open, and Back. Last, because Back navigates.
        if (a.states) {
          const st = await discoveryStates(page, { interactive: a.local });
          row.problems.push(...st.problems);
          row.states = st.ran;
          row.stateProblems = st.problems.length;
        }
        // The earlier picture may show other content: a finding gets its own,
        // from a fresh load, because the checks above scroll, open and go back.
        if (a.shots && row.picture && row.problems.length) {
          await page.goto(`${a.base}/he${path === "/" ? "" : path}`, { waitUntil: "load", timeout: 45_000 });
          await settle(page);
          await photograph();
        }
      }
    } catch (e) {
      row.problems.push(`[NOT CHECKED] ${String(e.message).split("\n")[0]}`);
    }
    if (blocked.visual) row.problems.push("[NOT CHECKED] visual resource or navigation withheld by the origin/redirect boundary");
    report.push(row);
  };

  // The sitemap names category, region, diet and story pages that no menu
  // links to; its paths seed the samples for dynamic routes.
  const sitemap = await sitemapPaths(request, a.base);
  for (const p of sitemap.paths) hrefs.add(p);
  if (sitemap.problems.length) report.push({ route: "/sitemap.xml", path: null, viewport: "sitemap", problems: sitemap.problems });

  for (const r of statics) if (!skipReason(r)) for (const sc of screens) await visit(sc, r, r);
  // Rounds: a sample page carries links to other samples (a business page
  // links its category page), so repeat until a round finds nothing new.
  let todo = dynamics.filter((r) => !skipReason(r));
  // Among the addresses the site links to, one that has a picture comes first.
  const hasPicture = (h) => screens.some((s) => pictured.has(`${h} ${s.vpName}`));
  const linked = () => [...hrefs].sort((x, y) => hasPicture(y) - hasPicture(x));
  for (let found = true; found && todo.length; ) {
    found = false;
    for (const r of [...todo]) {
      const sample = sampleFor(r, linked(), all);
      if (!sample) continue;
      found = true;
      todo = todo.filter((x) => x !== r);
      for (const sc of screens) await visit(sc, r, sample);
    }
  }
  for (const r of todo) {
    for (const sc of screens) report.push({ route: r, path: null, viewport: sc.vpName, problems: ["[NOT CHECKED] no link to a sample page on the pages visited"] });
  }
  if (a.shots && a.save) {
    // The second look at a page that seems to have changed (screens.mjs save).
    const reshoot = async ({ route, width }) => {
      const { page } = screens.find((s) => s.vpName === width);
      const path = join(a.out, "again-" + shotName(width, route));
      try {
        await page.goto(`${a.base}/he${route === "/" ? "" : route}`, { waitUntil: "load", timeout: 45_000 });
        await settle(page);
        await page.screenshot({ path, fullPage: true });
        return path;
      } catch {
        return null; // no second picture: the first one counts
      }
    };
    await shareShots(a, report, reshoot).catch((e) => console.log(`pictures not added to the shared set: ${e.message}`));
  }
  for (const sc of screens) await sc.ctx.close();
  await browser.close();

  // Across widths: one row per page, viewport "all".
  for (const [path, { route, ...byWidth }] of layouts) {
    const problems = crossWidth(byWidth);
    if (problems.length) report.push({ route, path, viewport: "all", shot: null, problems });
  }

  const coverage = coverageByWidth(report, screens.map((s) => s.vpName));
  list.push(...coverage.covered);
  writeFileSync(join(a.out, "report.json"), JSON.stringify(report, null, 1));
  writeFileSync(join(a.out, "coverage.json"), JSON.stringify(coverage, null, 1));
  writeFileSync(join(a.out, "sweep-list.txt"), list.join("\n") + "\n");

  const flagged = report.filter((r) => r.problems.length);
  const md = [
    `# Discovery sweep · ${a.base} · role ${a.role}`,
    "",
    `Screens measured: ${coverage.measured} · with a finding or not checked: ${flagged.length}.`,
    "Read every screen below against docs/qa/discovery-page-checklist.md, then the pages the PR changed.",
    ...coverage.partial.map((p) => "Partial only: " + p.route + " missing widths " + p.missing.join(", ")),
    "",
    ...flagged.flatMap((r) => [`## ${r.viewport} ${r.path ?? r.route}`, r.shot ? `![](${r.shot})` : "", r.picture ? `Earlier picture (${r.picture.commit}, ${r.picture.taken.slice(0, 10)}), for reference, not proof of what is below${a.local ? "" : "; the version of this address is what --commit said, not read from the site"}: ${r.picture.file}` : "", r.stateProblems ? "No picture of the scrolled or opened state: a picture here shows the page as it opens." : "", ...r.problems.map((p) => `- ${p}`), ""]),
  ];
  writeFileSync(join(a.out, "flagged.md"), md.join("\n"));

  const cov = uncovered(all.filter((r) => roleFor(r) === a.role), list.join("\n"));
  console.log(`screens measured: ${coverage.measured} · flagged: ${flagged.length} · out: ${a.out}`);
  console.log(`routes for role ${a.role}: ${cov.covered + cov.skipped + cov.missing.length} · covered ${cov.covered} · skipped ${cov.skipped} · not covered ${cov.missing.length}`);
  // With --only / --changed / --stale the rest is not covered by design: name only what
  // was asked for and not reached.
  const asked = new Set(routes);
  for (const m of cov.missing) if (!(a.only || a.changed || a.stale) || asked.has(m)) console.log("  not covered: " + m);
  process.exit(coverage.measured ? 0 : 2);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(2);
  });
}
