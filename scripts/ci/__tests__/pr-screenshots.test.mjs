/**
 * Generator-to-verdict regression for PR screenshot filename collisions.
 * A local Playwright stub writes route-specific bytes; no browser or network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const generator = fileURLToPath(new URL("../pr-screenshots.mjs", import.meta.url));
const verdict = fileURLToPath(new URL("../pr-screenshots-verdict.py", import.meta.url));

const stub = `
const { appendFileSync, writeFileSync } = require("node:fs");
const ORIGIN = "http://127.0.0.1:3000";
// Runs the page's own question about its photos on a 390×844 screen, one photo at a time.
const askAboutPhotos = (fn) => {
  const photo = (complete, left, top, width = 100) => ({ complete, getBoundingClientRect: () => ({ left, top, width, right: left + width, bottom: top + 100 }) });
  const cases = { loaded: photo(true, 0, 0), belowTheFold: photo(false, 0, 6000), hidden: photo(false, 0, 0, 0), offRight: photo(false, 900, 0), offLeft: photo(false, -200, 0) };
  // An emulated phone's innerWidth grows with a page that is too wide; the device's own width does not.
  globalThis.window = { innerWidth: 1000, innerHeight: 844 };
  return Object.entries(cases).filter(([, img]) => { globalThis.document = { images: [img], documentElement: { clientWidth: 390 } }; return !fn(); }).map(([k]) => k).join() || "nothing";
};
const browser = (name) => ({
  name: () => name,
  async launch() {
    return {
      async close() {},
      async newContext({ viewport }) {
        const env = process.env;
        let handler, opened = 0;
        const context = { async route(_, h) { handler = h; }, async addInitScript() {}, async addCookies() {},
          async cookies() { return [{ name: "__Secure-Fgp", value: "x", path: "/" }]; },
          request: { async post() { return { status: () => 200, ok: () => true, json: async () => ({ access_token: "t" }) }; } },
          async newPage() {
          let url, me = "", other = "", clicked = "", text = "", routes = [];
          const log = (line) => env.STEP_LOG && appendFileSync(env.STEP_LOG, name + " " + line + "\\n");
          const steps = (selector) => ({
            async click() { clicked += ":" + selector; log("click " + selector); },
            async fill(value) { log("fill " + selector + "=" + value); },
            async waitFor() {},
            async focus() { log("focus " + selector); },
            async evaluate() { log("show " + selector); },
            async boundingBox() { return { x: 10, y: 20, width: 20, height: 40 }; },
          });
          return {
            context: () => context,
            async addInitScript(fn, arg) { log(arg ? "built " + JSON.stringify(arg) : String(fn).includes("visualViewport") ? "keyboard ready" : "frame will crash"); },
            async close() { log("tab closed"); },
            async route(matches, h) {
              routes.push([matches, h]);
              // An answer step registers one path. Call it as a GET would, once per server answer.
              if (env.STUB_ANSWER && typeof matches === "function" && matches(new URL(ORIGIN + "/api/new"))) {
                for (const status of [404, 200]) {
                  await h({
                    request: () => ({ method: () => "GET" }),
                    fetch: async () => ({ status: () => status, headers: () => ({ "x-own": "1" }) }),
                    fallback: () => log("server " + status + " passed on"),
                    fulfill: async ({ response, body, headers }) => log("server " + status + " -> " + (response ? "its own answer" : body) + (headers ? " " + JSON.stringify(headers) : "")),
                  });
                }
              }
              // The two reads by POST (an order's page, a cart's price), a write beside them, and an ordinary path, each asked by POST.
              for (const path of env.STUB_POST ? ["/api/product-orders/status", "/api/product-orders/status/cancel", "/api/product-orders/quote", "/api/producers/me/product-orders/manual/quote", "/api/producer-claim/preview", "/api/producer-claim", "/api/new"] : []) {
                if (typeof matches !== "function" || !matches(new URL(ORIGIN + path))) continue;
                await h({
                  request: () => ({ method: () => "POST" }),
                  fetch: async () => ({ status: () => 200 }),
                  fulfill: async ({ body }) => log("post " + path + " -> " + body),
                  fallback: () => log("post " + path + " not answered"),
                });
              }
              // A state that types registers a filter on everything.
              if (matches === "**/*") {
                for (const [method, to] of [["GET", ORIGIN + "/api/x"], ["POST", ORIGIN + "/api/x"], ["POST", "https://places.googleapis.com/v1/x"], ["POST", ORIGIN + "/api/product-orders/quote"]]) {
                  const say = (verdict) => () => log("net " + method + " " + new URL(to).host + " " + verdict);
                  await h({ request: () => ({ method: () => method, url: () => to }), fallback: say("goes out"), abort: say("stopped") });
                }
              }
            },
            async unroute(matches) { routes = routes.filter(([m]) => m !== matches); },
            async goto(destination) {
              if (destination === "about:blank") return null;
              url = new URL(destination);
              if (url.origin !== ORIGIN) throw new Error("not a fixture URL");
              me = clicked = "";
              if (routes.some(([m]) => typeof m === "function" && m(new URL(ORIGIN + "/api/new")))) log("open " + url.pathname + " answered");
              // STUB_ONCE: the page reads the user on its first opening only.
              const skip = env.STUB_NO_ME || (env.STUB_ONCE && opened++ > 0);
              // Another answer with the same field, which must reach the page as it is.
              if (handler && !skip) await handler({
                request: () => ({ url: () => url.origin + "/api/producers/me", allHeaders: async () => ({ cookie: "" }) }),
                async continue() {},
                async fetch() { return { ok: () => true, json: async () => ({ phone_verified: true }) }; },
                async fulfill({ json }) { if (json) other = ":EDITED"; },
              });
              if (handler && !skip) await handler({
                request: () => ({ url: () => url.origin + "/api/auth/me", allHeaders: async () => ({ cookie: name === "chromium" ? "__Secure-Fgp=x" : "" }) }),
                async continue() { me = ":served"; },
                async fetch() { return { ok: () => !env.STUB_STATUS, json: async () => { if (env.STUB_STATUS === "html") throw new Error("not JSON"); return { role: "consumer", phone_verified: true }; } }; },
                async fulfill({ json }) { me = json ? ":" + JSON.stringify(json) : ":served"; },
              });
              // The page asks for its data: an answer turns "loading" into "loaded".
              text = "loading";
              const answer = async () => { text = "loaded"; };
              const held = routes.find(([m]) => typeof m === "function" && m(new URL("/api/list", url)));
              if (held) held[1]({ request: () => ({ resourceType: () => "fetch" }), fallback: answer, abort: () => { text = "did not load"; }, fulfill: ({ status, body }) => { text = "refused " + status + " " + body; } });
              else await answer();
              return { status: () => 200 };
            },
            async waitForLoadState() {},
            async waitForFunction(fn) { if (String(fn).includes("__frameCrashed") && env.STUB_NO_CRASH) throw new Error("timeout"); if (String(fn).includes("__builtUnread") && env.STUB_UNREAD) throw new Error("timeout"); if (String(fn).includes("document.images")) log("photos" + (env.STUB_PHOTOS ? " " + askAboutPhotos(fn) : "")); },
            async waitForTimeout() {},
            async evaluate(fn) { if (String(fn).includes("localStorage.clear")) log("storage cleared"); if (String(fn).includes("visualViewport")) log("keyboard opens"); },
            locator: (selector) => ({ first: () => steps(selector) }),
            mouse: {
              async move(x, y) { log("move " + x + "," + y); },
              async down() { log("down"); },
              async up() { log("up"); },
            },
            url: () => url.href,
            viewportSize: () => viewport,
            async setViewportSize(size) { viewport = size; },
            async screenshot({ path, fullPage }) {
              if (clicked || env.STEP_LOG) log("shot " + (fullPage ? "whole page" : "one screen"));
              writeFileSync(path, name + ":" + url.pathname + (env.STUB_ME ? me + other + clicked : "") + (env.STUB_TEXT ? ":" + text : ""));
            },
          };
        } };
        return context;
      },
    };
  },
});
exports.webkit = browser("webkit");
exports.chromium = browser("chromium");
`;

function assertCaptures(t, routes, changedFiles = []) {
  const dir = mkdtempSync(path.join(tmpdir(), "pr-screenshots-test-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const adapter = path.join(dir, "node_modules/@playwright/test");
  mkdirSync(adapter, { recursive: true });
  writeFileSync(path.join(adapter, "index.js"), stub);
  const env = {
    ...process.env,
    CHANGED_FILES: changedFiles.join("\n"),
    PR_BODY: changedFiles.length ? "" : "Screenshot pages: " + routes.join(", "),
    BASE_URL: "http://127.0.0.1:3000",
    OUT_DIR: dir,
    FRONTEND_DIR: dir,
    PR_SCREENSHOTS_DRY_RUN: "",
  };
  execFileSync(process.execPath, [generator], { env });
  const result = execFileSync("python3", ["-I", verdict, dir], { encoding: "utf8" }).trim();
  assert.equal(result, `success|${routes.length} pages: WebKit 390 + Chromium 1280`);
  const shots = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
  assert.deepEqual(shots.map(({ route, browser }) => [route, browser]),
    ["webkit", "chromium"].flatMap(browser => routes.map(route => [route, browser])));
  assert.equal(new Set(shots.map(({ file }) => file)).size, shots.length);
  for (const { file, route, browser } of shots) {
    assert.equal(readFileSync(path.join(dir, file), "utf8"), browser + ":" + route);
  }
}

test("derived root and /home pages do not overwrite each other", (t) => {
  assertCaptures(t, ["/home", "/"], [
    "frontend/app/[locale]/home/page.jsx",
    "frontend/components/Home.jsx",
  ]);
});

test("nested routes and literal punctuation keep distinct screenshot files", (t) => {
  assertCaptures(t, ["/", "/home", "/_root", "/food/a-b", "/food/a/b", "/food/a__b"]);
});

function capture(t, body, extra = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "pr-screenshots-test-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const adapter = path.join(dir, "node_modules/@playwright/test");
  mkdirSync(adapter, { recursive: true });
  writeFileSync(path.join(adapter, "index.js"), stub);
  const log = path.join(dir, "steps.log");
  writeFileSync(log, "");
  execFileSync(process.execPath, [generator], { env: {
    ...process.env, CHANGED_FILES: "", PR_BODY: body, BASE_URL: "http://127.0.0.1:3000", OUT_DIR: dir,
    FRONTEND_DIR: dir, PR_SCREENSHOTS_DRY_RUN: "", STEP_LOG: log, ...extra,
  } });
  const shots = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"))
    .map((m) => ({ ...m, shot: readFileSync(path.join(dir, m.file), "utf8") }));
  // One browser's steps, up to the shot of the state.
  const lines = readFileSync(log, "utf8").split("\n").filter((l) => l.startsWith("webkit ")).map((l) => l.slice(7));
  return { shots, steps: lines.slice(0, lines.findIndex((l) => l.startsWith("shot ")) + 1), lines };
}
const captureStates = (t, body, extra = {}) =>
  capture(t, body, { DEMO_CONSUMER_PASSWORD: "stub", STUB_ME: "1", ...extra }).shots;

const runState = (t, line, extra) => {
  const { shots, steps } = capture(t, `Screenshot pages: /map\nScreenshot state: ${line}`, extra);
  return { shots: shots.filter((s) => s.state), steps };
};
const NET = ["net GET 127.0.0.1:3000 goes out", "net POST 127.0.0.1:3000 stopped", "net POST places.googleapis.com goes out", "net POST 127.0.0.1:3000 goes out"];

test("a state line clicks, types, drags and scrolls, in the order written", (t) => {
  const line = '/map click [data-testid="add"], a:has-text("עוד") fill #city input with "תל אביב" drag .pin by -60,40 show .hint';
  const { shots, steps } = runState(t, line);
  assert.deepEqual(steps, [
    ...NET, 'click [data-testid="add"], a:has-text("עוד")', "fill #city input=תל אביב",
    "move 20,40", "down", "move -40,80", "up", "show .hint", "photos", "shot one screen",
  ]);
  assert.equal(shots.length, 2);
  assert.equal(shots[0].error, null);
  assert.equal(`/map ${shots[0].state}`, line);
});

test("`type … into` keeps the shot to one screen, `fill` alone shoots the whole form", (t) => {
  const typed = '/map click .a:visible, .b:visible type "זכרון יעקב" into [role="dialog"] input click button:has-text("תל אביב")';
  const one = runState(t, typed);
  assert.equal(`/map ${one.shots[0].state}`, typed);
  assert.deepEqual(one.steps, [
    ...NET, "click .a:visible, .b:visible", 'fill [role="dialog"] input=זכרון יעקב',
    'click button:has-text("תל אביב")', "photos", "shot one screen",
  ]);
  assert.equal(runState(t, '/map fill #name with "רותי" click #next').steps.at(-1), "shot whole page");
});

test("a state that only clicks sends its requests as they are", (t) => {
  assert.deepEqual(runState(t, "/map click #a").steps, ["click #a", "photos", "shot one screen"]);
});

for (const [bad, unread] of [["fill #city", "fill #city"], ["click #a fill #n with 'x' click #next", "fill #n with 'x' click #next"], ["drag .pin", "drag .pin"], ["press Enter", "press Enter"]]) {
  test(`«${bad}» is reported as a failed state, and no step of it runs`, (t) => {
    const { shots, steps } = runState(t, `/map ${bad}`);
    assert.equal(shots.length, 2);
    assert.ok(shots[0].error.endsWith(`Screenshot state line: ${unread}`));
    assert.deepEqual(steps, ["shot one screen"]);
  });
}

test("a whole page is shot only after the photos below the fold loaded", (t) => {
  const { lines } = capture(t, "Screenshot pages: /about", { STUB_PHOTOS: "1" });
  assert.deepEqual(lines.filter((l) => /^(photos|shot)/.test(l)), ["photos belowTheFold", "shot whole page"]);
});

test("an answer step fills in only for a route the server does not have", (t) => {
  const { shots, steps } = runState(t, '/map answer /api/new with {"center":{"lat":32.9,"lng":35}} click #go', { STUB_ANSWER: "1" });
  assert.equal(shots[0].error, null);
  assert.deepEqual(steps.slice(0, 3), ['server 404 -> {"center":{"lat":32.9,"lng":35}}', "server 200 -> its own answer", "click #go"]);
});

test("a pretended answer is in place before the page opens, replaces a real one, and ends with its shot", (t) => {
  const line = 'pretend /api/new with {"open":true} click #go';
  const { shots, lines } = capture(t, `Screenshot pages: /map\nScreenshot state: /map ${line}`, { STUB_ANSWER: "1" });
  assert.deepEqual([shots[0].state, shots[0].error], [line, null]);
  assert.deepEqual(lines, [
    'server 404 -> {"open":true}', 'server 200 -> {"open":true}', "open /map answered", "click #go", "photos", "shot one screen", "storage cleared", "photos", "shot whole page",
  ]);
});

test("the reads that ask by POST (an order's page, the price of a cart and of an order the owner adds, a joining link) are pretended; a write and any other POST are not", (t) => {
  const posts = (step) => runState(t, `/map ${step} with {"status":"confirmed"} click #go`, { STUB_POST: "1" }).steps.filter((s) => s.startsWith("post"));
  assert.deepEqual(posts("pretend /api/product-orders/status"), ['post /api/product-orders/status -> {"status":"confirmed"}']);
  assert.deepEqual(posts("pretend /api/product-orders/quote"), ['post /api/product-orders/quote -> {"status":"confirmed"}']);
  assert.deepEqual(posts("pretend /api/producers/me/product-orders/manual/quote"), ['post /api/producers/me/product-orders/manual/quote -> {"status":"confirmed"}']);
  assert.deepEqual(posts("pretend /api/producer-claim/preview"), ['post /api/producer-claim/preview -> {"status":"confirmed"}']);
  assert.deepEqual(posts("pretend /api/producer-claim"), ["post /api/producer-claim not answered"]);
  assert.deepEqual(posts("pretend /api/product-orders/status/cancel"), ["post /api/product-orders/status/cancel not answered"]);
  assert.deepEqual(posts("pretend /api/new"), ["post /api/new not answered"]);
  assert.deepEqual(posts("answer /api/product-orders/status"), ["post /api/product-orders/status not answered"]);
});

test("a pretended send is answered in the browser, only on its own path, and every other write is stopped", (t) => {
  const run = (line, extra = { STUB_POST: "1" }) => runState(t, `/map ${line} click #go`, extra);
  const { shots, steps } = run('pretend POST /api/new with `{"id":"1"}`');
  assert.deepEqual([shots[0].state, shots[0].error, shots[0].sent], ['pretend POST /api/new with {"id":"1"} click #go', null, true]);
  assert.deepEqual(steps.filter((s) => s.startsWith("post")), ['post /api/new -> {"id":"1"}']);
  assert.deepEqual(steps.filter((s) => s.startsWith("net POST 127.0.0.1")), ["net POST 127.0.0.1:3000 stopped", "net POST 127.0.0.1:3000 goes out"]); // the second is the price of a cart, a read
  // A read of the same path keeps the server's own answer.
  assert.deepEqual(run('pretend POST /api/new with {"id":"1"}', { STUB_ANSWER: "1" }).steps.filter((s) => s.startsWith("server")), ["server 404 passed on", "server 200 passed on"]);
});

test("a pretended send that never happened, a sign-in path and a broken answer fail the state", (t) => {
  const error = (line) => runState(t, `/map ${line} click #go`).shots[0].error;
  assert.match(error('pretend POST /api/new with {"id":"1"}'), /never sent anything to \/api\/new/);
  for (const bad of ['/api/auth/login with {"a":1}', "/api/new with {bad}", "/api/new"]) assert.match(error(`pretend POST ${bad}`), /cannot read this part/);
  assert.equal(runState(t, "/map click #go").shots[0].sent, false);
});

test("a pretended answer may stand in a code span", (t) => {
  const posts = runState(t, '/map pretend /api/product-orders/status with `{"status":"pending"}` click #go', { STUB_POST: "1" }).steps.filter((s) => s.startsWith("post /api/product-orders/status "));
  assert.deepEqual(posts, ['post /api/product-orders/status -> {"status":"pending"}']);
});

test("a pretended header is added to the server's own answer, and only an X- header off the sign-in paths", (t) => {
  const line = 'pretend /api/new header X-Facet-Counts with {"price_up_to:30": 9} click #go';
  const { shots, steps } = runState(t, `/map ${line}`, { STUB_ANSWER: "1" });
  assert.deepEqual([shots[0].state, shots[0].error], [line, null]);
  assert.equal(steps[1], 'server 200 -> its own answer {"x-own":"1","x-facet-counts":"{\\"price_up_to:30\\":9}"}');
  for (const bad of ["/api/new header Set-Cookie", "/api/auth/me header X-Role"]) {
    assert.match(runState(t, `/map pretend ${bad} with {"a":1} click #go`).shots[0].error, /cannot read this part/);
  }
});

test("a pretended answer never says who is signed in", (t) => {
  const { shots } = runState(t, '/map pretend /api/auth/me with {"role":"admin"} click #go');
  assert.match(shots[0].error, /cannot read this part of the Screenshot state line: pretend \/api\/auth\/me/);
});

test("a build setting is in place before the page opens, in a tab of its own", (t) => {
  const line = "built with NEXT_PUBLIC_APPLE_CLIENT_ID=capture show .apple";
  const { shots, lines } = capture(t, `Screenshot pages: /map\nScreenshot state: /map ${line}`);
  assert.deepEqual([shots[0].state, shots[0].error], [line, null]);
  assert.deepEqual(lines, ['built {"NEXT_PUBLIC_APPLE_CLIENT_ID":"capture"}', "show .apple", "photos", "shot one screen", "storage cleared", "tab closed", "photos", "shot whole page"]);
  assert.match(runState(t, `/map ${line}`, { STUB_UNREAD: "1" }).shots[0].error, /never read that build setting/);
  assert.match(runState(t, "/map built with NEXT_PUBLIC_APPLE_CLIENT_ID=capture").shots[0].error, /needs a `show <selector>`/);
});

test("the words of a new step inside a selector stay in the selector", (t) => {
  assert.deepEqual(runState(t, "/map click text=Site built with love").steps[0], "click text=Site built with love");
});

test("a `fail` path gets no answer, ends with its shot, and one nobody asked for fails the state", (t) => {
  const run = (state) => capture(t, `Screenshot pages: /food\nScreenshot state: ${state}`, { STUB_TEXT: "1" })
    .shots.filter((s) => s.browser === "webkit");
  const [failed, after] = run("/map fail /api/list show .retry");
  assert.deepEqual([failed.state, failed.error, failed.failed], ["fail /api/list show .retry", null, true]);
  assert.match(failed.shot, /:did not load$/);
  assert.match(after.shot, /:loaded$/);
  const [refused, next] = run('/map fail /api/list with 422 `{"detail":[{"type":"bad"}]}` click #go');
  assert.deepEqual([refused.state, refused.error, refused.failed], ['fail /api/list with 422 {"detail":[{"type":"bad"}]} click #go', null, true]);
  assert.match(refused.shot, /refused 422 \{"detail":\[\{"type":"bad"\}\]\}$/);
  assert.match(next.shot, /:loaded$/);
  for (const bad of ["/api/list with 200 {}", "/api/list with 422 {bad}", "/api/auth/me with 401 {}"]) assert.match(run(`/map fail ${bad} show .retry`)[0].error, /cannot read this part/);
  assert.match(run("/map fail /api/other show .retry")[0].error, /never asked for \/api\/other/);
  assert.match(run("/map fail /api/auth/me show .retry")[0].error, /cannot read this part/);
});

test("a setting that is not public, or has no value, is not read", (t) => {
  for (const bad of ["built with SECRET_KEY=a", "built with NEXT_PUBLIC_A click #go"]) {
    assert.match(runState(t, `/map ${bad}`).shots[0].error, /cannot read this part of the Screenshot state line: built with/);
  }
});

test("`crash frame` is armed before the page opens, and an unbroken page is never passed off as the error page", (t) => {
  const { shots, steps } = runState(t, "/map crash frame");
  assert.deepEqual([shots[0].state, shots[0].error], ["crash frame", null]);
  assert.deepEqual(steps, ["frame will crash", "photos", "shot one screen"]);
  assert.match(runState(t, "/map crash frame", { STUB_NO_CRASH: "1" }).shots[0].error, /the frame did not fail/);
  const next = capture(t, "Screenshot pages: /map\nScreenshot state: /map crash frame\nScreenshot state: /map click #go").lines;
  assert.deepEqual(next, ["frame will crash", "photos", "shot one screen", "storage cleared", "tab closed", "click #go", "photos", "shot one screen", "photos", "shot whole page"]);
});

test("`keyboard on` is ready before the page opens, goes to its field, and is a phone's only", (t) => {
  const line = '/map at 390 click #go keyboard on [data-testid="city"] show .hint';
  const { shots, steps } = runState(t, line);
  assert.deepEqual(shots.map((s) => [s.browser, s.state, s.error]), [["webkit", line.replace("/map ", ""), null]]);
  assert.deepEqual(steps, ["keyboard ready", "click #go", 'focus [data-testid="city"]', "keyboard opens", "show .hint", "photos", "shot one screen"]);
  for (const wide of ["", "at 1280 "]) {
    for (const s of runState(t, `/map ${wide}keyboard on #city`).shots) assert.match(s.error, /needs a phone's width/);
  }
  const next = capture(t, "Screenshot pages: /map\nScreenshot state: /map at 390 keyboard on #city\nScreenshot state: /map click #go").lines;
  assert.ok(next.indexOf("tab closed") > 0 && next.indexOf("tab closed") < next.indexOf("click #go"), "the next picture gets a tab with no keyboard");
});

test("an answer step with broken JSON is reported", (t) => {
  const { shots } = runState(t, "/map answer /api/new with {nope} click #go");
  assert.ok(shots[0].error);
});

test("a `hold` state is shot while its request waits, and the page after it is loaded", (t) => {
  const run = (state) => capture(t, `Screenshot pages: /food\nScreenshot state: ${state}`, { STUB_TEXT: "1" })
    .shots.filter((s) => s.browser === "webkit");
  const [held, page] = run("/food hold /list");
  assert.deepEqual([held.state, held.error], ["hold /list", null]);
  assert.equal(held.shot, "webkit:/food:loading");
  assert.equal(page.shot, "webkit:/food:loaded");
  const [clicked] = run("/food hold /list click #tab");
  assert.deepEqual([clicked.state, clicked.error, clicked.shot], ["hold /list click #tab", null, "webkit:/food:loading"]);
  const [missed] = run("/food hold /other");
  assert.match(missed.error, /no request to \/other/);
});

test("`at` shoots the state once, at its own width, and the pages keep theirs", (t) => {
  const shots = captureStates(t, "Screenshot pages: /food\nScreenshot state: /food at 320 show footer\nScreenshot state: /food at 1440 click #a");
  assert.deepEqual(shots.map((s) => [s.browser, s.viewport.width, s.state, s.error]), [
    ["webkit", 320, "at 320 show footer", null], ["webkit", 390, undefined, null],
    ["chromium", 1440, "at 1440 click #a", null], ["chromium", 1280, undefined, null],
  ]);
  for (const s of captureStates(t, "Screenshot pages: /food\nScreenshot state: /food at 100 click #a").filter((x) => x.state)) {
    assert.match(s.error, /cannot read this part of the Screenshot state line: at 100 click #a/);
  }
});

const PAGE = "Screenshot pages: /my-orders\n";

test("`as` edits the signed-in user for its own shot only, in both browsers", (t) => {
  const shots = captureStates(t, PAGE + "Screenshot state: /my-orders as phone_verified=false\nScreenshot state: /my-orders as phone_verified=false click #open");
  assert.equal(shots.length, 6);
  for (const b of ["webkit", "chromium"]) {
    const [closed, open, page] = shots.filter((m) => m.browser === b);
    const user = ':{"role":"consumer","phone_verified":false}';
    assert.deepEqual([closed.state, closed.error, closed.shot], ["as phone_verified=false", null, b + ":/my-orders" + user]);
    assert.deepEqual([open.state, open.shot], ["as phone_verified=false click #open", b + ":/my-orders" + user + ":#open"]);
    assert.equal(page.shot, b + ":/my-orders:served");
  }
});

for (const as of ["as role=true", "as phone_verified=False", "As phone_verified=false", "as phone_verified = false",
  "as phone_verified=false,", "as phone_verified=false as email_verified=false", "as"]) {
  test(`\`${as}\` is an error on its shot, never a shot of the unchanged user`, (t) => {
    for (const steps of ["", " click #open"]) {
      const shots = captureStates(t, PAGE + "Screenshot state: /my-orders " + as + steps).filter((m) => m.state);
      assert.equal(shots.length, 2);
      for (const m of shots) {
        assert.equal(m.state, as + steps);
        assert.match(m.error, /`as` takes one of phone_verified, email_verified/);
        assert.ok(!m.shot.includes("#open"));
      }
    }
  });
}

for (const [why, extra] of [["was never read", { STUB_NO_ME: "1" }], ["came back as an error", { STUB_STATUS: "401" }], ["was not JSON", { STUB_STATUS: "html" }]]) {
  test(`a state whose user ${why} is reported, not passed`, (t) => {
    const shots = captureStates(t, PAGE + "Screenshot state: /my-orders as phone_verified=false", extra).filter((m) => m.state);
    assert.equal(shots.length, 2);
    assert.ok(shots.every((m) => /never read/.test(m.error)));
  });
}

test("a user read for one state does not vouch for the next", (t) => {
  const line = "Screenshot state: /my-orders as phone_verified=false\n";
  const shots = captureStates(t, PAGE + line + line, { STUB_ONCE: "1" }).filter((m) => m.state && m.browser === "chromium");
  assert.deepEqual(shots.map((m) => /never read/.test(m.error || "")), [false, true]);
});
