/**
 * Module:   RedactReporter
 * Purpose:  Run Playwright for real, leak a dummy secret through every channel a
 *           report has, and assert that nothing CI uploads still holds it
 *           (MEH-3607). The run without the reporter is the control: it shows
 *           that the leaks are real and that this test can see them.
 * Does NOT: open a browser; page traces take the same path as the request trace.
 * Related:  e2e/_redact-reporter.ts · scripts/ci/redact_trace_secrets.py
 * History:  MEH-3607 (creation)
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect } from "vitest";

const FRONTEND = path.resolve(__dirname, "..");
const PW = path.join(FRONTEND, "node_modules/@playwright/test");
const SECRET = 'dummy"secret 9';

const SPEC = `
const http = require("node:http");
const { test, expect, request } = require(${JSON.stringify(PW)});
const S = process.env.DEMO_CONSUMER_PASSWORD;
test("leaks everywhere", async ({}, info) => {
  const server = http.createServer((_, res) => res.end("{}")).listen(0);
  const base = "http://127.0.0.1:" + server.address().port;
  const api = await request.newContext({ extraHTTPHeaders: { "x-secret": encodeURIComponent(S) } });
  await api.post(base + "/?t=" + encodeURIComponent(S), { data: { password: S } });
  await test.step("typed " + S, async () => {});
  await info.attach("note", { body: "body " + S, contentType: "text/plain" });
  info.annotations.push({ type: "note", description: S });
  console.log("out " + S);
  console.error("err " + S);
  server.close();
  throw new Error("boom " + S, { cause: new Error("cause " + S) });
});
`;

async function run(reporter, { failSetup = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "redact-"));
  fs.writeFileSync(path.join(dir, "leak.spec.cjs"), SPEC);
  fs.writeFileSync(path.join(dir, "setup.cjs"), "module.exports = () => { throw new Error('setup ' + process.env.DEMO_CONSUMER_PASSWORD); };");
  const reporters = [
    ...(reporter ? [[path.join(FRONTEND, "e2e/_redact-reporter.ts"), { root: dir }]] : []),
    ["html", { open: "never", outputFolder: path.join(dir, "playwright-report") }],
    ["json", { outputFile: path.join(dir, "playwright-report/results.json") }],
    ["blob", { outputDir: path.join(dir, "blob-report") }],
  ];
  const config = { testDir: dir, testMatch: "*.spec.cjs", outputDir: path.join(dir, "test-results"), reporter: reporters, use: { trace: "retain-on-first-failure" }, ...(failSetup ? { globalSetup: path.join(dir, "setup.cjs") } : {}) };
  const file = path.join(dir, "playwright.config.cjs");
  fs.writeFileSync(file, `module.exports = ${JSON.stringify(config)};`);
  await new Promise((resolve) => {
    spawn(process.execPath, [path.join(PW, "cli.js"), "test", "-c", file], {
      cwd: dir,
      env: { ...process.env, DEMO_CONSUMER_PASSWORD: SECRET, NODE_OPTIONS: "" },
      stdio: "ignore",
    }).on("close", resolve);
  });
  return leaks(dir);
}

/** Files that still hold the secret, zips and the html report's own zip opened. */
async function leaks(dir) {
  const script = `
import base64, io, json, pathlib, re, sys, zipfile
hits, seen = set(), set()
def look(name, data):
    if data[:4] == b"PK\\x03\\x04":
        z = zipfile.ZipFile(io.BytesIO(data))
        for n in z.namelist(): look(name, z.read(n))
        return
    for m in re.findall(rb"data:application/zip;base64,([A-Za-z0-9+/=]+)", data): look(name, base64.b64decode(m))
    if re.search(rb'dummy(\\\\*"|%22|&quot;)secret', data): hits.add(name)
root = pathlib.Path(sys.argv[1])
for d in ("test-results", "playwright-report", "blob-report"):
    for f in (root / d).rglob("*"):
        if f.is_file(): seen.add(d); look(d + "/" + (f.name if f.suffix != ".zip" else "*.zip"), f.read_bytes())
print(json.dumps({"seen": sorted(seen), "hits": sorted(hits)}))`;
  const out = await new Promise((resolve) => {
    let text = "";
    const child = spawn("python3", ["-c", script, dir]);
    child.stdout.on("data", (d) => (text += d));
    child.on("close", () => resolve(text));
  });
  return JSON.parse(out);
}

describe("Playwright output that CI uploads (MEH-3607)", () => {
  it("holds no secret after a failing test, and did without the reporter", async () => {
    const [raw, cleaned] = await Promise.all([run(false), run(true)]);
    expect(raw.hits).toEqual(expect.arrayContaining(["blob-report/*.zip", "playwright-report/index.html", "playwright-report/results.json", "test-results/*.zip"]));
    expect(cleaned).toEqual({ seen: raw.seen, hits: [] });
  }, 60_000);

  it("holds no secret when global setup itself fails", async () => {
    const [raw, cleaned] = await Promise.all([run(false, { failSetup: true }), run(true, { failSetup: true })]);
    expect(raw.hits).toContain("playwright-report/results.json");
    expect(cleaned).toEqual({ seen: raw.seen, hits: [] });
  }, 60_000);
});
