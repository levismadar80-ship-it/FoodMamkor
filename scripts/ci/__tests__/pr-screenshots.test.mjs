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
const { writeFileSync } = require("node:fs");
const browser = (name) => ({
  name: () => name,
  async launch() {
    return {
      async close() {},
      async newContext({ viewport }) {
        let handler;
        return { async route(_, h) { handler = h; }, async addInitScript() {}, async addCookies() {},
          async cookies() { return [{ name: "__Secure-Fgp", value: "x", path: "/" }]; },
          request: { async post() { return { status: () => 200, ok: () => true, json: async () => ({ access_token: "t" }) }; } },
          async newPage() {
          let url, me = "", clicked = "";
          return {
            async goto(destination) {
              url = new URL(destination);
              if (url.origin !== "http://127.0.0.1:3000") throw new Error("not a fixture URL");
              me = clicked = "";
              if (handler && !process.env.STUB_NO_ME) await handler({
                request: () => ({ url: () => url.origin + "/api/auth/me", allHeaders: async () => ({ cookie: name === "chromium" ? "__Secure-Fgp=x" : "" }) }),
                async continue() { me = ":served"; },
                async fetch() { return { ok: () => true, json: async () => ({ role: "consumer", phone_verified: true }) }; },
                async fulfill({ json }) { me = json ? ":" + JSON.stringify(json) : ":served"; },
              });
              return { status: () => 200 };
            },
            locator: (sel) => ({ first: () => ({ async click() { clicked += ":" + sel; } }) }),
            async waitForLoadState() {},
            async evaluate() {},
            async waitForTimeout() {},
            url: () => url.href,
            viewportSize: () => viewport,
            async screenshot({ path }) { writeFileSync(path, name + ":" + url.pathname + (process.env.STUB_ME ? me + clicked : "")); },
          };
        } };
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

function captureStates(t, body, extra = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "pr-screenshots-test-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const adapter = path.join(dir, "node_modules/@playwright/test");
  mkdirSync(adapter, { recursive: true });
  writeFileSync(path.join(adapter, "index.js"), stub);
  execFileSync(process.execPath, [generator], { env: {
    ...process.env, CHANGED_FILES: "", PR_BODY: body, BASE_URL: "http://127.0.0.1:3000", OUT_DIR: dir,
    FRONTEND_DIR: dir, PR_SCREENSHOTS_DRY_RUN: "", DEMO_CONSUMER_PASSWORD: "stub", STUB_ME: "1", ...extra,
  } });
  return JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"))
    .map((m) => ({ ...m, shot: readFileSync(path.join(dir, m.file), "utf8") }));
}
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

test("a field outside the list is never edited", (t) => {
  const shots = captureStates(t, PAGE + "Screenshot state: /my-orders as role=true click #open");
  assert.deepEqual(shots.filter((m) => m.state).map((m) => [m.state, m.shot.includes("role")]), [["click #open", false], ["click #open", false]]);
});

test("a state whose user was never read is reported, not passed", (t) => {
  const shots = captureStates(t, PAGE + "Screenshot state: /my-orders as phone_verified=false", { STUB_NO_ME: "1" });
  assert.ok(shots.filter((m) => m.state).every((m) => /never read/.test(m.error)));
});
