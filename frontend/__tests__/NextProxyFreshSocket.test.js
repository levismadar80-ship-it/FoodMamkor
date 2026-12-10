/**
 * MEH-4502 — the `next start` rewrite proxy never sends a request down a
 * pooled backend socket (scripts/next-proxy-fresh-socket.cjs explains why).
 *
 * Runs Next's own proxy code (`proxyRequest`, the function a rewrite to
 * BACKEND_URL calls) in a child Node process, in front of an upstream that
 * drops a connection the second time it is used, the way an edge does after
 * its idle timeout. The child is a separate process because the preload
 * patches http.Agent for the whole process, and jsdom must not see that.
 *
 * Control first: without the preload the same run must produce a 500, or
 * the upstream never dropped anything and the green below would mean nothing.
 */
import { it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const OK = 200;
const PROXY_ERROR = 500;
const CHILD_TIMEOUT_MS = 30_000;
const PRELOAD = path.join(process.cwd(), "scripts/next-proxy-fresh-socket.cjs");

const SCRIPT = `
const http = require("http");
const { proxyRequest } = require("next/dist/server/lib/router-utils/proxy-request.js");
const uses = new WeakMap();
const upstream = http.createServer({ keepAliveTimeout: 60000 }, (req, res) => {
  const n = (uses.get(req.socket) || 0) + 1;
  uses.set(req.socket, n);
  if (n > 1) return req.socket.resetAndDestroy();
  res.end("{}");
});
console.error = () => {};
upstream.listen(0, "127.0.0.1", () => {
  const target = "http://127.0.0.1:" + upstream.address().port + "/producers";
  const front = http.createServer((req, res) => { proxyRequest(req, res, new URL(target)).catch(() => {}); });
  front.listen(0, "127.0.0.1", async () => {
    const agent = new http.Agent({ keepAlive: true });
    const statuses = [];
    for (let i = 0; i < 4; i++) {
      statuses.push(await new Promise((done) =>
        http.get({ host: "127.0.0.1", port: front.address().port, path: "/api/producers", agent }, (res) => {
          res.resume();
          res.on("end", () => done(res.statusCode));
        }),
      ));
    }
    process.stdout.write("@@" + JSON.stringify(statuses));
    process.exit(0);
  });
});`;

function run(preload) {
  const args = preload ? ["--require", PRELOAD, "-e", SCRIPT] : ["-e", SCRIPT];
  const out = execFileSync(process.execPath, args, {
    cwd: process.cwd(),
    timeout: CHILD_TIMEOUT_MS,
    stdio: ["ignore", "pipe", "ignore"],
  }).toString();
  return JSON.parse(out.slice(out.indexOf("@@") + 2));
}

it("control: without the preload, a request on a dropped pooled socket comes back as Next's 500", () => {
  expect(run(false)).toContain(PROXY_ERROR);
});

it("with the preload, every proxied request reaches the backend (four 200s)", () => {
  expect(run(true)).toEqual([OK, OK, OK, OK]);
});

it("the https agent (Railway is https) asks the same hook: with the preload it keeps no socket", () => {
  // https.Agent's own keepSocketAlive ends by calling http.Agent's, looked up
  // at call time; this runs it rather than reading Node's source.
  const ask = `const https = require("https"); const net = require("net");
    process.stdout.write("@@" + JSON.stringify(new https.Agent({ keepAlive: true }).keepSocketAlive(new net.Socket())));`;
  const answer = (args) =>
    JSON.parse(execFileSync(process.execPath, [...args, "-e", ask], { timeout: CHILD_TIMEOUT_MS }).toString().split("@@")[1]);
  expect(answer([])).toBe(true);
  expect(answer(["--require", PRELOAD])).toBe(false);
});

it("npm run start loads the preload", () => {
  // A config shape: nothing in the unit suite runs `npm run start`.
  const { scripts } = JSON.parse(readFileSync(path.join(process.cwd(), "package.json"), "utf8"));
  expect(scripts.start).toContain("--require ./scripts/next-proxy-fresh-socket.cjs");
  expect(scripts.start).toContain("next start -p 3000");
});
