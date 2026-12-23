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
const log = (line) => process.env.STEP_LOG && appendFileSync(process.env.STEP_LOG, line + "\\n");
const browser = (name) => ({
  name: () => name,
  async launch() {
    return {
      async close() {},
      async newContext({ viewport }) {
        return { async addInitScript() {}, async newPage() {
          let url;
          return {
            async goto(destination) {
              url = new URL(destination);
              if (url.origin !== "http://127.0.0.1:3000") throw new Error("not a fixture URL");
              return { status: () => 200 };
            },
            async waitForLoadState() {},
            // Calls the handler as a GET would, once per server answer.
            async route(matches, handler) {
              if (!matches(new URL("http://127.0.0.1:3000/api/new"))) throw new Error("wrong path");
              for (const status of [404, 200]) {
                await handler({
                  request: () => ({ method: () => "GET" }),
                  fetch: async () => ({ status: () => status }),
                  fulfill: async ({ response, body }) => log("server " + status + " -> " + (response ? "its own answer" : body)),
                });
              }
            },
            async waitForFunction() {},
            async waitForTimeout() {},
            async evaluate() {},
            locator: (selector) => ({ first: () => ({
              async click() { log("click " + selector); },
              async fill(value) { log("fill " + selector + "=" + value); },
              async waitFor() {},
              async evaluate() { log("show " + selector); },
              async boundingBox() { return { x: 10, y: 20, width: 20, height: 40 }; },
            }) }),
            mouse: {
              async move(x, y) { log("move " + x + "," + y); },
              async down() { log("down"); },
              async up() { log("up"); },
            },
            url: () => url.href,
            viewportSize: () => viewport,
            async screenshot({ path }) { writeFileSync(path, name + ":" + url.pathname); },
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

function runState(t, line) {
  const dir = mkdtempSync(path.join(tmpdir(), "pr-screenshots-test-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const adapter = path.join(dir, "node_modules/@playwright/test");
  mkdirSync(adapter, { recursive: true });
  writeFileSync(path.join(adapter, "index.js"), stub);
  const log = path.join(dir, "steps.log");
  writeFileSync(log, "");
  execFileSync(process.execPath, [generator], {
    env: {
      ...process.env,
      CHANGED_FILES: "",
      PR_BODY: `Screenshot pages: /map\nScreenshot state: ${line}`,
      BASE_URL: "http://127.0.0.1:3000",
      OUT_DIR: dir,
      FRONTEND_DIR: dir,
      PR_SCREENSHOTS_DRY_RUN: "",
      STEP_LOG: log,
    },
  });
  const shots = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8")).filter((s) => s.state);
  const steps = readFileSync(log, "utf8").trim().split("\n");
  return { shots, steps: steps.slice(0, steps.length / 2) };
}

test("a state line clicks, types, drags and scrolls, in the order written", (t) => {
  const line = '/map click [data-testid="add"], a:has-text("עוד") fill #city input with "תל אביב" drag .pin by -60,40 show .hint';
  const { shots, steps } = runState(t, line);
  assert.deepEqual(steps, [
    'click [data-testid="add"], a:has-text("עוד")', "fill #city input=תל אביב",
    "move 20,40", "down", "move -40,80", "up", "show .hint",
  ]);
  assert.equal(shots.length, 2);
  assert.equal(shots[0].error, null);
  assert.equal(`/map ${shots[0].state}`, line);
});

test("a fill step without its text is reported as a failed state, not skipped", (t) => {
  const { shots } = runState(t, "/map fill #city");
  assert.match(shots[0].error, /needs: fill/);
});

test("an answer step fills in only for a route the server does not have", (t) => {
  const { shots, steps } = runState(t, '/map answer /api/new with {"center":{"lat":32.9,"lng":35}} click #go');
  assert.equal(shots[0].error, null);
  assert.deepEqual(steps, ['server 404 -> {"center":{"lat":32.9,"lng":35}}', "server 200 -> its own answer", "click #go"]);
});

test("an answer step with broken JSON is reported", (t) => {
  const { shots } = runState(t, "/map answer /api/new with {nope} click #go");
  assert.ok(shots[0].error);
});
