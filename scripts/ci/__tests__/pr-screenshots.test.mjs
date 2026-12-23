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
        return { async addInitScript() {}, async newPage() {
          let url;
          const done = [];
          return {
            async goto(destination) {
              url = new URL(destination);
              if (url.origin !== "http://127.0.0.1:3000") throw new Error("not a fixture URL");
              return { status: () => 200 };
            },
            async waitForLoadState() {},
            async evaluate() {},
            async waitForTimeout() {},
            async waitForFunction() { done.push(["photos"]); },
            locator: (sel) => ({ first: () => ({
              async click() { done.push(["click", sel]); },
              async fill(text) { done.push(["fill", sel, text]); },
            }) }),
            url: () => url.href,
            viewportSize: () => viewport,
            async screenshot({ path }) { writeFileSync(path, name + ":" + url.pathname); if (done.length) writeFileSync(path + ".steps", JSON.stringify(done)); },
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

test("a state line clicks and types in order, then waits for the photos on screen", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "pr-screenshots-test-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const adapter = path.join(dir, "node_modules/@playwright/test");
  mkdirSync(adapter, { recursive: true });
  writeFileSync(path.join(adapter, "index.js"), stub);
  const state = 'click [data-testid="a"]:visible, [data-testid="b"]:visible type "זכרון יעקב" into [role="dialog"] input click button:has-text("תל אביב")';
  execFileSync(process.execPath, [generator], { env: {
    ...process.env, CHANGED_FILES: "", PR_BODY: `Screenshot pages: /\nScreenshot state: / ${state}`,
    BASE_URL: "http://127.0.0.1:3000", OUT_DIR: dir, FRONTEND_DIR: dir, PR_SCREENSHOTS_DRY_RUN: "",
  } });
  const shots = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8")).filter((s) => s.state);
  assert.equal(shots.length, 2);
  for (const shot of shots) {
    assert.equal(shot.error, null);
    assert.equal(shot.state, state);
    assert.deepEqual(JSON.parse(readFileSync(path.join(dir, `${shot.file}.steps`), "utf8")), [
      ["click", '[data-testid="a"]:visible, [data-testid="b"]:visible'],
      ["fill", '[role="dialog"] input', "זכרון יעקב"],
      ["click", 'button:has-text("תל אביב")'],
      ["photos"],
    ]);
  }
});
