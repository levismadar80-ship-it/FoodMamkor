// Self-test of discovery-sweep.mjs's pure parts, against the real route table.
// Run: node --test scripts/qa/discovery-sweep.test.mjs
// The browser half (screenChecks) has its own self-test:
// frontend/e2e/flows/00-screen-checks-selftest.spec.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routesFromTable } from "./sweep-coverage.mjs";
import { roleFor, skipReason, routeOfPageFile, sampleFor, shotName, locPaths, sweepTarget, checkedDemoState, navigationProblem, exactStagingContext, verifyStagingDemoRole, readDemoFixture } from "./discovery-sweep.mjs";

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
  assert.deepEqual(locPaths(xml), ["/producers/region/sharon", "/stories/gindi-farm", "/"]);
});

// End to end: the real script, a real browser, a fixture server. A clean page
// is the control (measured, nothing flagged), so an empty flagged list from a
// sweep that never ran cannot pass for a clean site.
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync as read } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const page = (body) => `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>בדיקה</title>
<style>body{margin:0;font:16px sans-serif;color:#1c1a17;background:#f5f0e8}input,button{min-width:48px;min-height:48px}</style></head>
<body><main><h1>בית</h1><button type="button" style="background:#2e6853;color:#fff;border:0">הזמנה</button>${body}</main></body></html>`;

function sweepAgainst(html) {
  return new Promise((resolve, reject) => {
    const srv = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
    }).listen(0, "127.0.0.1", () => {
      const out = mkdtempSync(join(tmpdir(), "discovery-sweep-"));
      const base = `http://127.0.0.1:${srv.address().port}`;
      execFile(process.execPath, [new URL("./discovery-sweep.mjs", import.meta.url).pathname, "--base", base, "--only", "/", "--out", out, "--no-shots"],
        { timeout: 120_000 }, (err, stdout) => {
          srv.close();
          if (err) return reject(err);
          resolve({ stdout, flagged: read(join(out, "flagged.md"), "utf8"), report: JSON.parse(read(join(out, "report.json"), "utf8")) });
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
