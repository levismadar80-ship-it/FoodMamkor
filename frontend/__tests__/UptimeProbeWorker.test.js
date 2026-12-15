// MEH-2202: the uptime-probe Cloudflare Worker (infra/cloudflare/uptime-probe/
// worker.js) run against a fake fetch: the probes' pass/fail rules, and the
// two-ticks issue rule it shares with .github/workflows/uptime.yml.
import { describe, expect, it } from "vitest";
import { CHECKS, LABEL, PENDING, TITLE, probe, tick } from "../../infra/cloudflare/uptime-probe/worker.js";

const ENV = { GITHUB_REPO: "o/r", GITHUB_TOKEN: "t" };
const NOW = new Date("2026-12-15T08:15:00.123Z");
const noSleep = async () => {};
const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });

// site(): every probe URL answers healthy unless `bad` names it.
function fakeWorld({ bad = {}, issues = [], ghFail = false } = {}) {
  const calls = [];
  let next = 100;
  const fetchFn = async (url, init = {}) => {
    const method = init.method || "GET";
    if (url.startsWith("https://api.github.com/")) {
      const path = url.replace("https://api.github.com/repos/o/r", "");
      const body = init.body ? JSON.parse(init.body) : undefined;
      calls.push({ method, path, body });
      expect(init.headers.Authorization).toBe("Bearer t");
      if (ghFail) return new Response("boom", { status: 502 });
      if (method === "GET") {
        const state = new URL(url).searchParams.get("state");
        return json(issues.filter((i) => i.state === state));
      }
      if (method === "POST" && path === "/issues") return json({ number: (next += 1) }, 201);
      return json({});
    }
    const b = bad[url];
    if (b === "throw") throw new TypeError("network down");
    if (b === "blocked") return new Response("x", { status: 200, headers: { "x-blocked": "Referer" } });
    if (typeof b === "number") return new Response("no", { status: b });
    if (typeof b === "string") return new Response(b, { status: 200 });
    return new Response(url.includes("/api/health/") && !url.endsWith("readiness") ? '{"status":"ok"}' : "fine", { status: 200 });
  };
  return { fetchFn, calls };
}

const url = (name) => CHECKS.find(([n]) => n === name)[1];
const writes = (calls) => calls.filter((c) => c.method !== "GET");

describe("probes", () => {
  it("all healthy: no failures, no issue written", async () => {
    const w = fakeWorld();
    const r = await tick(ENV, w.fetchFn, noSleep, NOW);
    expect(r).toEqual({ outcome: "ok", failures: [] });
    expect(writes(w.calls)).toEqual([]);
  });

  it("a 200 that says disabled is a failure (key missing on the server)", async () => {
    const w = fakeWorld({ bad: { [url("ai")]: '{"status":"disabled"}' } });
    expect(await probe(w.fetchFn, noSleep, url("ai"), "ok")).toMatch(/^not ok: .*disabled/);
  });

  it("never calls the billable Places route (uptime.yml owns it)", async () => {
    const w = fakeWorld();
    const seen = [];
    await tick(ENV, async (u, i) => (seen.push(u), w.fetchFn(u, i)), noSleep, NOW);
    expect(seen.filter((u) => u.includes("/api/health/places"))).toEqual([]);
    expect(seen.filter((u) => !u.startsWith("https://api.github.com/"))).toHaveLength(CHECKS.length);
  });

  it("an OSM tile answered 200 with x-blocked is a failure", async () => {
    const w = fakeWorld({ bad: { [url("map tiles")]: "blocked" } });
    expect(await probe(w.fetchFn, noSleep, url("map tiles"), "tile")).toMatch(/^blocked/);
  });

  it("retries twice, so one bad answer then a good one passes", async () => {
    let n = 0;
    const flaky = async () => (n++ === 0 ? new Response("", { status: 503 }) : new Response("fine"));
    expect(await probe(flaky, noSleep, url("home"), "200")).toBeNull();
    expect(n).toBe(2);
  });

  it("a network error on all three tries names the error, after exactly 3 tries", async () => {
    const w = fakeWorld({ bad: { [url("home")]: "throw" } });
    let n = 0;
    const counted = async (u, i) => (n++, w.fetchFn(u, i));
    expect(await probe(counted, noSleep, url("home"), "200")).toBe("error: network down");
    expect(n).toBe(3);
  });

  it("a timeout is named as a timeout", async () => {
    const slow = async () => {
      throw new DOMException("t", "TimeoutError");
    };
    expect(await probe(slow, noSleep, url("home"), "200")).toBe("error: timeout");
  });
});

describe("issue: two failing ticks in a row open it", () => {
  it("first failure creates a closed issue marked pending", async () => {
    const w = fakeWorld({ bad: { [url("home")]: 500 } });
    const r = await tick(ENV, w.fetchFn, noSleep, NOW);
    expect(r.outcome).toBe("first-failure");
    expect(r.failures).toEqual([`home (${url("home")}): HTTP 500`]);
    const wr = writes(w.calls);
    expect(wr[0]).toEqual({ method: "POST", path: "/issues", body: { title: TITLE, labels: [LABEL], body: PENDING } });
    expect(wr[1].path).toBe("/issues/101/comments");
    expect(wr[1].body.body).toContain(`home (${url("home")}): HTTP 500`);
    expect(wr[2]).toEqual({ method: "PATCH", path: "/issues/101", body: { state: "closed" } });
  });

  it("second failure reopens the pending issue with the outage body", async () => {
    const w = fakeWorld({ bad: { [url("ai")]: 500 }, issues: [{ number: 7, state: "closed", title: TITLE, body: PENDING }] });
    expect((await tick(ENV, w.fetchFn, noSleep, NOW)).outcome).toBe("opened");
    const [patch] = writes(w.calls);
    expect(patch.path).toBe("/issues/7");
    expect(patch.body.state).toBe("open");
    expect(patch.body.body).toMatch(/^OUTAGE OPENED 2026-12-15T08:15:00Z/);
  });

  it("an older closed outage (not pending) starts a new pending issue", async () => {
    const w = fakeWorld({ bad: { [url("ai")]: 500 }, issues: [{ number: 7, state: "closed", title: TITLE, body: "OUTAGE OPENED x" }] });
    expect((await tick(ENV, w.fetchFn, noSleep, NOW)).outcome).toBe("first-failure");
  });

  it("an open outage gets a comment while it lasts and closes on recovery", async () => {
    const issues = [{ number: 9, state: "open", title: TITLE, body: "OUTAGE OPENED x" }];
    const down = fakeWorld({ bad: { [url("email")]: 500 }, issues });
    expect((await tick(ENV, down.fetchFn, noSleep, NOW)).outcome).toBe("still-failing");
    expect(writes(down.calls)).toHaveLength(1);
    const up = fakeWorld({ issues });
    expect((await tick(ENV, up.fetchFn, noSleep, NOW)).outcome).toBe("recovered");
    expect(writes(up.calls).at(-1)).toEqual({ method: "PATCH", path: "/issues/9", body: { state: "closed" } });
  });

  it("a single failure followed by a green tick is marked as such, never opened", async () => {
    const w = fakeWorld({ issues: [{ number: 7, state: "closed", title: TITLE, body: PENDING }] });
    expect((await tick(ENV, w.fetchFn, noSleep, NOW)).outcome).toBe("single-failure");
    expect(writes(w.calls)[0].body.body).toMatch(/^single failure/);
  });

  it("the journey issue of uptime.yml (other title) is never touched", async () => {
    const other = { number: 3, state: "open", title: "uptime: mehamakor.co.il probe failing", body: "OUTAGE OPENED x" };
    const w = fakeWorld({ issues: [other] });
    expect((await tick(ENV, w.fetchFn, noSleep, NOW)).outcome).toBe("ok");
    expect(writes(w.calls)).toEqual([]);
  });

  it("reads only issues labelled uptime, and skips a pull request with our title", async () => {
    const pr = { number: 5, state: "open", title: TITLE, body: "x", pull_request: {} };
    const w = fakeWorld({ issues: [pr] });
    expect((await tick(ENV, w.fetchFn, noSleep, NOW)).outcome).toBe("ok");
    expect(w.calls.filter((c) => c.method === "GET").every((c) => c.path.includes(`labels=${LABEL}`))).toBe(true);
  });

  it("a GitHub read error stops the tick instead of opening a duplicate", async () => {
    const w = fakeWorld({ bad: { [url("home")]: 500 }, ghFail: true });
    await expect(tick(ENV, w.fetchFn, noSleep, NOW)).rejects.toThrow(/GitHub GET/);
    expect(writes(w.calls)).toEqual([]);
  });
});
