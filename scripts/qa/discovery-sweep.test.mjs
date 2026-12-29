// Self-test of discovery-sweep.mjs's pure parts, against the real route table.
// Run: node --test scripts/qa/discovery-sweep.test.mjs
// The browser half (screenChecks) has its own self-test:
// frontend/e2e/flows/00-screen-checks-selftest.spec.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routesFromTable } from "./sweep-coverage.mjs";
import { formatIndex, isPicture, launchChromium, resolveCommit } from "./screens.mjs";
import { roleFor, skipReason, routeOfPageFile, sampleFor, shotName, locPaths, sweepTarget, checkedDemoState, navigationProblem, exactStagingContext, verifyStagingDemoRole, readDemoFixture, sitemapPaths, installBoundedRoutes, coverageByWidth, reuseRefused } from "./discovery-sweep.mjs";

const routes = routesFromTable(readFileSync(new URL("../../docs/FEATURES.md", import.meta.url), "utf8"));

test("every route gets exactly one role, and the discovery pages are public", () => {
  assert.ok(routes.length > 100, `read ${routes.length} routes`);
  for (const r of ["/", "/map", "/producers", "/producers/[category]", "/producer/[id]", "/events", "/rescue", "/group-buys"]) {
    assert.equal(roleFor(r), "anon", r);
    assert.equal(skipReason(r), null, r);
  }
  assert.equal(roleFor("/producer/dashboard/orders"), "owner");
  assert.equal(roleFor("/admin/producers/[id]/edit"), "admin");
  assert.equal(roleFor("/favorites"), "consumer");
});

test("one-time links are skipped with a reason; nothing public is", () => {
  assert.match(skipReason("/claim/[token]"), /one-time/);
  assert.match(skipReason("/newsletter/unsubscribe"), /email/);
  assert.match(skipReason("/dev/components"), /developer/);
  const skippedPublic = routes.filter((r) => roleFor(r) === "anon" && skipReason(r));
  // Every skip names a page no visitor browses to; derive the count, then read it.
  assert.ok(skippedPublic.length < 30, skippedPublic.join(" "));
});

test("a page file maps to its route, route groups dropped", () => {
  assert.equal(routeOfPageFile("frontend/app/[locale]/(whats-on)/events/[id]/page.jsx"), "/events/[id]");
  assert.equal(routeOfPageFile("frontend/app/[locale]/page.js"), "/");
  assert.equal(routeOfPageFile("frontend/components/HeroSearch.jsx"), null);
});

test("a dynamic route samples a real link, never a static page or a more specific route", () => {
  const hrefs = ["/producers/season", "/producers/region/sharon", "/producers/bakery", "/producers/bakery/sharon"];
  assert.equal(sampleFor("/producers/[category]", hrefs, routes), "/producers/bakery");
  assert.equal(sampleFor("/producers/[category]/[region]", hrefs, routes), "/producers/bakery/sharon");
  assert.equal(sampleFor("/producers/region/[region]", hrefs, routes), "/producers/region/sharon");
  assert.equal(sampleFor("/events/[id]", hrefs, routes), null);
});

test("two Hebrew slugs of one length get two screenshot files", () => {
  assert.notEqual(shotName("390", "/מאפייה"), shotName("390", "/חלבנה"));
  assert.match(shotName("1280", "/producers/bread"), /^1280_producers_bread-[0-9a-f]{8}\.png$/);
});

test("a file link is never a sample of /[slug]", () => {
  assert.equal(sampleFor("/[slug]", ["/sitemap.xml", "/meshek-dvash"], routes), "/meshek-dvash");
});

test("sitemap <loc> entries become paths, locale dropped", () => {
  const xml = `<urlset><url><loc>https://mehamakor.co.il/producers/region/sharon</loc></url><url><loc>https://mehamakor.co.il/en/stories/gindi-farm</loc></url><url><loc>https://mehamakor.co.il/</loc></url></urlset>`;
  assert.deepEqual(locPaths(xml, "https://mehamakor.co.il"), ["/producers/region/sharon", "/stories/gindi-farm", "/"]);
});

// End to end: the real script, a real browser, a fixture server. A clean page
// is the control (measured, nothing flagged), so an empty flagged list from a
// sweep that never ran cannot pass for a clean site.
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync as read, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const page = (body) => `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>בדיקה</title>
<style>body{margin:0;font:16px sans-serif;color:#1c1a17;background:#f5f0e8}input,button{min-width:48px;min-height:48px}</style></head>
<body><main><h1>בית</h1><button type="button" style="background:#2e6853;color:#fff;border:0">הזמנה</button>${body}</main></body></html>`;

function sweepAgainst(html, { handle = () => false, args = [], shots = false, env = {} } = {}) {
  return new Promise((resolve, reject) => {
    const srv = createServer((req, res) => {
      if (handle(req, res)) return;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
    }).listen(0, "127.0.0.1", () => {
      const out = mkdtempSync(join(tmpdir(), "discovery-sweep-"));
      const base = `http://127.0.0.1:${srv.address().port}`;
      execFile(process.execPath, [new URL("./discovery-sweep.mjs", import.meta.url).pathname, "--base", base, "--only", "/", "--out", out, ...(shots ? ["--no-save"] : ["--no-shots"]), ...args],
        { timeout: 120_000, env: { ...process.env, ...env } }, (err, stdout) => {
          srv.close();
          if (err) return reject(err);
          resolve({ stdout, flagged: read(join(out, "flagged.md"), "utf8"), report: JSON.parse(read(join(out, "report.json"), "utf8")),
            coverage: JSON.parse(read(join(out, "coverage.json"), "utf8")), list: read(join(out, "sweep-list.txt"), "utf8") });
        });
    });
  });
}

test("end to end: a clean page is measured at all four widths and not flagged (control)", async () => {
  const r = await sweepAgainst(page(`<input type="search" aria-label="חיפוש">`));
  assert.deepEqual(r.report.filter((x) => x.route === "/" && x.metrics).map((x) => x.viewport), ["390", "768", "1024", "1280"], r.stdout);
  // The same page at every width: no cross-width row.
  assert.deepEqual(r.report.filter((x) => x.viewport === "all"), []);
  assert.doesNotMatch(r.flagged, /Search shown twice/);
  assert.deepEqual(r.coverage, { covered: ["/"], partial: [], measured: 4 });
  assert.match(r.list, /^\/$/m);
});

test("end to end: a page with two search fields lands in flagged.md", async () => {
  const box = `<input type="search" aria-label="חיפוש">`;
  const r = await sweepAgainst(page(box + box));
  assert.match(r.flagged, /## 390 \/\n[\s\S]*Search shown twice/);
  assert.match(r.flagged, /## 1280 \/\n[\s\S]*Search shown twice/);
});

test("only canonical staging can use a demo fixture; canonicalizes known alias offline", () => {
  assert.deepEqual(sweepTarget("https://staging.mehamakor.online", "admin", true), { base: "https://staging.mehamakor.co.il", local: false });
  assert.throws(() => sweepTarget("https://mehamakor.co.il", "admin", true), /canonical staging/);
  assert.throws(() => sweepTarget("http://127.0.0.1:3000", "owner", true), /canonical staging/);
  assert.throws(() => sweepTarget("https://staging.mehamakor.co.il", "consumer", false), /--storage-state/);
  assert.throws(() => sweepTarget("https://qa.invalid", "anon", false), /canonical/);
  assert.throws(() => sweepTarget("https://staging.mehamakor.co.il/he", "anon", false), /origin/);
  assert.throws(() => sweepTarget("https://mehamakor.co.il", "anon", true), /anonymous/);
});
test("fixture auth scoped beyond exact staging is rejected", () => {
  const good = { origins: [{ origin: "https://staging.mehamakor.co.il", localStorage: [{ name: "token", value: "synthetic" }] }],
    cookies: [{ domain: "staging.mehamakor.co.il" }] };
  assert.equal(checkedDemoState(good), good);
  assert.throws(() => checkedDemoState({ ...good, cookies: [{ domain: ".mehamakor.co.il" }] }), /staging-only/);
  assert.throws(() => checkedDemoState({ ...good, origins: [...good.origins, { origin: "https://qa.invalid" }] }), /staging-only/);
  assert.throws(() => checkedDemoState({ ...good, origins: [{
    ...good.origins[0], localStorage: [...good.origins[0].localStorage, { name: "token", value: "different-synthetic-session" }],
  }] }), /staging-only/);
});
test("HTTP errors and protection or alternate pages cannot count as reached", () => {
  const base = "https://staging.mehamakor.co.il";
  assert.equal(navigationProblem(200, base + "/he/producers", base, "/producers"), null);
  assert.equal(navigationProblem(200, base + "/he/%D7%93%D7%91%D7%A9", base, "/דבש"), null);
  assert.match(navigationProblem(500, base + "/he/producers", base, "/producers"), /500/);
  assert.match(navigationProblem(200, "https://vercel.com/login", base, "/producers"), /outside/);
  assert.match(navigationProblem(200, base + "/he/login", base, "/producers"), /login/);
});

test("the staging context refuses a request on an unexpected redirect origin before forwarding", () => {
  const calls = [];
  const ctx = { on() {}, request: { get(url) { calls.push(url); }, storageState() {} } };
  const request = exactStagingContext(ctx).request;
  request.get("https://staging.mehamakor.co.il/");
  assert.throws(() => request.get("https://qa.invalid/"), /canonical origin/);
  assert.deepEqual(calls, ["https://staging.mehamakor.co.il/"]);
});

test("staging checks the server identity once, never the fixture's self-asserted role", async () => {
  const state = {
    origins: [{ origin: "https://staging.mehamakor.co.il", localStorage: [
      { name: "token", value: "synthetic-test-token" },
      { name: "email", value: "demo-admin@example.com" },
    ] }],
    cookies: [{ domain: "staging.mehamakor.co.il" }],
  };
  let disposed = 0, json = 0;
  const api = (body, status = 200) => ({
    async get(url, opts) {
      assert.equal(url, "https://staging.mehamakor.co.il/api/auth/me");
      assert.equal(opts.maxRedirects, 0);
      assert.equal(opts.headers.Authorization, "Bearer synthetic-test-token");
      return { status: () => status, json: async () => { json++; return body; }, dispose: async () => { disposed++; } };
    },
  });
  const demoAdmin = { email: "demo-admin@example.com", role: "admin" };
  await verifyStagingDemoRole(api(demoAdmin), "admin", state);
  await assert.rejects(verifyStagingDemoRole(api({ ...demoAdmin, role: "consumer" }), "admin", state), /did not verify/);
  await assert.rejects(verifyStagingDemoRole(api({ ...demoAdmin, email: "person@example.invalid" }), "admin", state), /did not verify/);
  await assert.rejects(verifyStagingDemoRole(api(demoAdmin, 307), "admin", state), /did not verify/);
  await assert.rejects(verifyStagingDemoRole(api(demoAdmin, 401), "admin", state), /did not verify/);
  await assert.rejects(verifyStagingDemoRole({ get: async () => { throw Error("synthetic-test-token"); } }, "admin", state),
    (e) => /did not verify/.test(e.message) && !e.message.includes("synthetic-test-token"));
  assert.equal(json, 3, "never parses redirect or unauthorized bodies");
  assert.equal(disposed, 5, "no response body retained");
});

test("a malformed fixture cannot expose its contents or the private filename in errors", () => {
  const sanitized = (e) => /valid staging-only/.test(e.message) && !/test-private/.test(e.message);
  assert.throws(() => readDemoFixture("test-private-file", () => "test-private-content"), sanitized);
  assert.throws(() => readDemoFixture("test-private-file", () => { throw Error("test-private-filename"); }), sanitized);
});

const pw = createRequire(new URL("../../frontend/package.json", import.meta.url))("playwright");

async function listen(handler) {
  const server = createServer(handler);
  await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
  return { server, url: "http://127.0.0.1:" + server.address().port, close: () => new Promise((r) => server.close(r)) };
}

test("public sitemap is isolated: no demo cookie, no redirect, no external index entry", async () => {
  let outsideHits = 0, firstCookie;
  const outside = await listen((_req, res) => { outsideHits++; res.end("<urlset/>"); });
  let base, redirectIndex;
  const fixture = await listen((req, res) => {
    res.setHeader("content-type", "application/xml");
    if (req.url === "/sitemap.xml") {
      firstCookie = req.headers.cookie;
      res.setHeader("set-cookie", "sitemap-only=local; Path=/");
      if (redirectIndex) {
        res.writeHead(302, { location: outside.url + "/destination.xml" });
        return res.end();
      }
      return res.end("<sitemapindex><sitemap><loc>" + outside.url + "/external.xml</loc></sitemap>" +
        "<sitemap><loc>" + base + "/sub.xml</loc></sitemap></sitemapindex>");
    }
    res.end("<urlset><url><loc>" + base + "/he/events</loc></url><url><loc>" + outside.url + "/not-a-local-page</loc></url></urlset>");
  });
  base = fixture.url;
  const browser = await launchChromium(pw.chromium);
  try {
    const ctx = await browser.newContext();
    await ctx.addCookies([{ name: "demo", value: "synthetic", url: base }]);
    assert.deepEqual(await sitemapPaths(pw.request, base), { paths: ["/events"], problems: [] });
    assert.equal(firstCookie, undefined);
    assert.deepEqual((await ctx.cookies(base)).map((c) => c.name), ["demo"]);
    redirectIndex = true;
    const blocked = await sitemapPaths(pw.request, base);
    assert.deepEqual(blocked.paths, []);
    assert.match(blocked.problems.join(" "), /HTTP 302/);
    assert.equal(outsideHits, 0, "neither the sitemap redirect nor out-of-origin index entry is fetched");
  } finally {
    await browser.close();
    await fixture.close();
    await outside.close();
  }
});

test("Chromium never reaches either redirect target, another origin, a write or WebSocket", async () => {
  let outsideHits = 0, sameOriginRedirectTarget = 0, writes = 0, sockets = 0, allowed = 0;
  const readHeaders = [];
  const outside = await listen((_req, res) => { outsideHits++; res.end("bad"); });
  const fixture = await listen((req, res) => {
    if (req.url === "/to-outside") {
      res.writeHead(302, { location: outside.url + "/redirected" }); return res.end();
    }
    if (req.url === "/to-same-origin") {
      res.writeHead(307, { location: "/same-origin-target" }); return res.end();
    }
    if (req.url === "/same-origin-target") sameOriginRedirectTarget++;
    if (req.method === "POST") writes++;
    if (req.url === "/ok") allowed++;
    if (req.url === "/synthetic-profile") readHeaders.push([req.headers.cookie, req.headers.authorization]);
    return res.end("control-page");
  });
  fixture.server.on("upgrade", (_req, socket) => { sockets++; socket.destroy(); });
  const browser = await launchChromium(pw.chromium);
  try {
    // Live synthetic negative control: continuation checks only the first hop.
    const legacy = await browser.newContext({ serviceWorkers: "block" });
    await legacy.route("**/*", (r) => new URL(r.request().url()).origin === fixture.url ? r.continue() : r.abort());
    const oldTab = await legacy.newPage();
    await oldTab.goto(fixture.url + "/to-outside");
    assert.equal(outsideHits, 1, "the old first-hop guard followed the response to the other loopback server");
    await legacy.close();
    outsideHits = 0;
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    await ctx.addCookies([{ name: "demo", value: "synthetic", url: fixture.url }]);
    await installBoundedRoutes(ctx, fixture.url);
    const tab = await ctx.newPage();
    assert.equal((await tab.goto(fixture.url + "/to-outside")).status(), 403);
    assert.equal((await tab.goto(fixture.url + "/to-same-origin")).status(), 403);
    assert.equal((await tab.goto(outside.url + "/direct")).status(), 403);
    const good = await tab.goto(fixture.url + "/ok");
    assert.equal(good.status(), 200);
    assert.match(await tab.locator("body").innerText(), /control-page/);
    const controls = await tab.evaluate(async () => {
      const read = await fetch("/synthetic-profile", { headers: { Authorization: "Bearer synthetic-only" } }).then((r) => r.ok);
      const write = await fetch("/write", { method: "POST" }).then(() => false, () => true);
      const websocket = await new Promise((resolve) => {
        const socket = new WebSocket("ws://" + location.host + "/socket");
        socket.addEventListener("close", () => resolve(true), { once: true });
        socket.addEventListener("open", () => resolve(false), { once: true });
        setTimeout(() => resolve(false), 2_000);
      });
      return { read, write, websocket };
    });
    assert.deepEqual(controls, { read: true, write: true, websocket: true });
    assert.deepEqual(readHeaders, [["demo=synthetic", "Bearer synthetic-only"]], "same-origin authenticated reads still work");
    assert.deepEqual({ outsideHits, sameOriginRedirectTarget, writes, sockets, allowed },
      { outsideHits: 0, sameOriginRedirectTarget: 0, writes: 0, sockets: 0, allowed: 1 });
  } finally {
    await browser.close();
    await fixture.close();
    await outside.close();
  }
});

test("coverage requires every requested width for the same route and path", () => {
  const row = (route, path, viewport, problems = []) => ({ route, path, viewport, metrics: {}, problems });
  const coverage = coverageByWidth([
    row("/events", "/events", "390"),
    row("/events", "/events", "1280", ["[NOT CHECKED] HTTP 500"]),
    row("/events", "/events", "all"),
    row("/events", "/events", "band"),
    row("/other", "/events", "1280"),
    row("/map", "/map", "390"), row("/map", "/map", "1280"),
  ], ["390", "1280"]);
  assert.deepEqual(coverage.covered, ["/map"]);
  assert.deepEqual(coverage.partial.map(({ route, missing }) => [route, missing]),
    [["/events", ["1280"]], ["/other", ["390"]]]);
  assert.equal(coverage.measured, 4);
});

test("end to end: one withheld width makes a real sweep partial, not covered", async () => {
  let redirects = 0, destinations = 0;
  const html = page('<script>if (innerWidth < 500) { const img = new Image(); img.alt = "fixture"; img.src = "/blocked-visual"; document.body.append(img); }</script>')
    .replace("<head>", '<head><meta name="viewport" content="width=device-width,initial-scale=1">');
  const r = await sweepAgainst(html, { args: ["--widths", "390,1280", "--no-states", "--no-band"], handle(req, res) {
    if (req.url === "/blocked-visual") {
      redirects++;
      res.writeHead(302, { location: "/must-not-fetch-visual" });
      res.end(); return true;
    }
    if (req.url === "/must-not-fetch-visual") destinations++;
    return false;
  } });
  assert.deepEqual({ redirects, destinations }, { redirects: 1, destinations: 0 });
  assert.deepEqual(r.coverage, { covered: [], partial: [{ route: "/", path: "/", measured: ["1280"], missing: ["390"] }], measured: 1 });
  assert.doesNotMatch(r.list, /^\/$/m);
  assert.match(r.flagged, /Partial only: \/ missing widths 390/);
});

// Real pictures: a 1x1 PNG and an 8x8 JPEG. HOLLOW has a JPEG's ends and nothing to draw.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const JPG = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAFA3PEY8MlBGQUZaVVBfeMiCeG5uePWvuZHI////////////////////////////////////////////////////wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8Ad//Z", "base64");
const HOLLOW = Buffer.from("ffd8ffe000104a46494600010100000100010000ffd9", "hex");

/** A picture set with one guest picture at 390. `bytes` null: the row has no file. */
function storeWith(route, file, bytes) {
  const store = mkdtempSync(join(tmpdir(), "screens-"));
  mkdirSync(join(store, "one"));
  if (bytes !== null) writeFileSync(join(store, "one", file), bytes);
  writeFileSync(join(store, "one/index.tsv"), formatIndex([{ route, width: "390", viewer: "guest", data: "local demo", commit: resolveCommit("HEAD"), taken: new Date().toISOString(), file, state: "", ignore: "", note: "" }]));
  return store;
}

const FAST = ["--no-states", "--no-band"];
const sweepHome = async (store, body, ...more) => {
  const r = await sweepAgainst(page(body), { shots: true, env: { SCREENS_DIR: store }, args: ["--widths", "390,1280", ...FAST, ...more] });
  return { ...r, seen: Object.fromEntries(r.report.filter((x) => x.path === "/" && x.metrics).map((x) => [x.viewport, [Boolean(x.shot), x.picture?.file ?? null]])) };
};

test("a file is a picture only when it is whole", () => {
  const dir = mkdtempSync(join(tmpdir(), "pictures-"));
  const file = (name, bytes) => (writeFileSync(join(dir, name), bytes), join(dir, name));
  assert.equal(isPicture(file("a.png", PNG)), true);
  assert.equal(isPicture(file("a.jpg", JPG)), true);
  assert.equal(isPicture(file("cut.png", PNG.subarray(0, 40))), false);
  assert.equal(isPicture(file("cut.jpg", JPG.subarray(0, 60))), false);
  assert.equal(isPicture(file("text.jpg", "x")), false);
  assert.equal(isPicture(file("empty.jpg", "")), false);
  assert.equal(isPicture(join(dir, "missing.jpg")), false);
});

test("an earlier picture counts only when the address runs this checkout", () => {
  const head = resolveCommit("HEAD");
  assert.equal(reuseRefused({ local: true, commit: null }, head), null);
  assert.equal(reuseRefused({ local: false, commit: "HEAD" }, head), null);
  assert.match(reuseRefused({ local: false, commit: null }, head), /name the commit/);
  assert.match(reuseRefused({ local: false, commit: "0123456789" }, head), /the address runs 0123456789/);
  assert.match(reuseRefused({ local: false, commit: "HEAD" }, null), /edited and not committed/);
});

test("end to end: a page with a current picture is measured and not photographed again, unless --again says why", async () => {
  const store = storeWith("/", "home.jpg", JPG);
  const [reused, forced] = await Promise.all([sweepHome(store, ""), sweepHome(store, "", "--again", "the picture was taken before a server change")]);
  // 1280 has no picture yet: it is taken. Both widths are measured (they have a row).
  assert.deepEqual(reused.seen, { 390: [false, join(store, "one/home.jpg")], 1280: [true, null] });
  assert.deepEqual(forced.seen, { 390: [true, null], 1280: [true, null] });
  await assert.rejects(sweepHome(store, "", "--again"), /--again needs a reason/);
  await assert.rejects(sweepHome(store, "", "--stale", "--again", "x"), /pick one/);
});

test("end to end: same code, other content with a finding: photographed as it is now, the earlier picture is a reference", async () => {
  const store = storeWith("/", "home.jpg", JPG);
  const r = await sweepHome(store, `<input type="search" aria-label="חיפוש"><input type="search" aria-label="חיפוש">`);
  assert.deepEqual(r.seen[390], [true, join(store, "one/home.jpg")], r.flagged);
  assert.match(r.flagged, /!\[\]\([^)]*390[^)]*\.png\)/);
  assert.match(r.flagged, /for reference, not proof/);
});

test("end to end: a finding seen only after scrolling gets a page picture and says the state itself has none", async () => {
  const store = storeWith("/", "home.jpg", JPG);
  const bar = `<header style="position:fixed;top:0;inset-inline:0;height:61px;background:#2e6853"></header>
    <div style="padding-top:61px"><div data-testid="producers-sticky-controls" style="position:sticky;top:36px;height:48px">מיון</div><div style="height:3000px"></div></div>`;
  const r = await sweepAgainst(page(bar), { shots: true, env: { SCREENS_DIR: store }, args: ["--widths", "390", "--no-band"] });
  const row = r.report.find((x) => x.path === "/" && x.metrics);
  assert.equal(row.stateProblems, 1, JSON.stringify(row.problems));
  assert.ok(row.shot);
  assert.match(r.flagged, /No picture of the scrolled or opened state/);
});

test("end to end: a broken or missing picture, or an address on another commit, does not save the photograph", async () => {
  const runs = await Promise.all([
    sweepHome(storeWith("/", "home.jpg", "x"), ""),
    sweepHome(storeWith("/", "home.jpg", null), ""),
    sweepHome(storeWith("/", "home.jpg", HOLLOW), ""),
    sweepHome(storeWith("/", "home.jpg", JPG), "", "--commit", "0123456789"),
  ]);
  for (const r of runs) assert.deepEqual(r.seen, { 390: [true, null], 1280: [true, null] }, r.stdout);
  assert.match(runs[3].stdout, /no earlier picture counts as current/);
});

test("end to end: the sample page is one the site links to, not an old address of the picture set", async () => {
  const store = storeWith("/gone-business", "gone.jpg", JPG);
  const r = await sweepAgainst(page(`<a href="/he/real-business">עסק</a>`), { shots: true, env: { SCREENS_DIR: store }, args: ["--only", "/,/real-business", "--widths", "390", ...FAST] });
  assert.deepEqual(r.report.filter((x) => x.route === "/[slug]").map((x) => x.path), ["/real-business"], r.stdout);
});
