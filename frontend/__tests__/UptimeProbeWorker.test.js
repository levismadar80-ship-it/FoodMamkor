// MEH-2202: the uptime-probe Cloudflare Worker (infra/cloudflare/uptime-probe/
// worker.js) run against a fake fetch: the probes' pass/fail rules, and the
// two-ticks issue rule it shares with .github/workflows/uptime.yml.
import { describe, expect, it } from "vitest";
import { ownBasemap } from "@/lib/basemap";
import { CHECKS, LABEL, PENDING, TEXT, TITLE, handle, partState, probe, statusHtml, tick } from "../../infra/cloudflare/uptime-probe/worker.js";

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

  it("the map check asks for a tile of the background the site draws now (MEH-953)", () => {
    const [address] = ownBasemap("he").url.split("{z}");
    expect(url("map tiles")).toMatch(/\/\d+\/\d+\/\d+\.webp$/);
    expect(url("map tiles").startsWith(address)).toBe(true);
  });

  it("a tile answered 200 with x-blocked is a failure", async () => {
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

// The public page (Refs MEH-4467). KV is faked with JSON text, as the real one
// stores it.
function fakeKv(initial = null, { failGet = false, failPut = false } = {}) {
  const kv = { value: initial && JSON.stringify(initial), puts: 0 };
  kv.get = async () => {
    if (failGet) throw new Error("kv down");
    return kv.value ? JSON.parse(kv.value) : null;
  };
  kv.put = async (_key, v) => {
    if (failPut) throw new Error("kv full");
    kv.puts += 1;
    kv.value = v;
  };
  return kv;
}
const HALF_HOUR = 30 * 60 * 1000;
const at = (n) => new Date(NOW.getTime() + n * HALF_HOUR);
const run = async (kv, bads, from = 0) => {
  for (const [i, names] of bads.entries()) {
    const w = fakeWorld({ bad: Object.fromEntries(names.map((n) => [url(n), 500])) });
    await tick({ ...ENV, STATUS: kv }, w.fetchFn, noSleep, at(from + i));
  }
  return JSON.parse(kv.value);
};
const page = async (kv, path = "/", now = NOW, method = "GET") =>
  handle(new Request(`https://status.mehamakor.co.il${path}`, { method }), { STATUS: kv }, now);

describe("status page: what is kept", () => {
  it("one failing tick is «checking again» and leaves no history", async () => {
    const kv = fakeKv();
    let s = await run(kv, [["email"]]);
    expect(partState(s, "email", NOW.getTime())).toBe("maybe");
    expect(partState(s, "home", NOW.getTime())).toBe("ok");
    s = await run(kv, [[]]);
    expect(s.history).toEqual([]);
  });

  it("two failing ticks are a problem, kept from the first failure to the recovery", async () => {
    const kv = fakeKv();
    const down = await run(kv, [["email"], ["email"]]);
    expect(partState(down, "email", at(1).getTime())).toBe("down");
    const up = await run(fakeKv(down), [[]], 2);
    expect(up.parts).toEqual({});
    expect(up.history).toEqual([{ name: "email", start: at(0).toISOString(), end: at(2).toISOString() }]);
  });

  it("two single failures days apart are not one long problem", async () => {
    const s = await run(fakeKv(await run(fakeKv(), [["email"]])), [["email"]], 240);
    expect(s.parts.email).toEqual({ since: at(240).toISOString(), ticks: 1 });
    expect(s.first).toBe(at(240).toISOString());
    expect(s.history).toEqual([]);
  });

  it("a problem before a gap ends when it was last seen, not when checks came back", async () => {
    const down = await run(fakeKv(), [["email"], ["email"]]);
    const s = await run(fakeKv(down), [["email"]], 240);
    expect(s.history).toEqual([{ name: "email", start: at(0).toISOString(), end: at(1).toISOString() }]);
    expect(s.parts.email.ticks).toBe(1);
  });

  it("one missed tick is not a gap", async () => {
    const s = await run(fakeKv(await run(fakeKv(), [["email"]])), [["email"]], 2);
    expect(s.parts.email).toEqual({ since: at(0).toISOString(), ticks: 2 });
    expect(s.first).toBe(at(0).toISOString());
  });

  it("history older than 90 days is dropped, and at most 50 entries stay", async () => {
    const day = (n) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000).toISOString();
    const row = (n) => ({ name: "home", start: day(n), end: day(n) });
    const s = await run(fakeKv({ at: day(1), first: day(200), parts: {}, history: [...Array(60).fill(row(5)), row(91)] }), [[]]);
    expect(s.history).toHaveLength(50);
    const t = await run(fakeKv({ at: at(-1).toISOString(), first: day(200), parts: {}, history: [row(5), row(91)] }), [[]]);
    expect(t.history).toEqual([row(5)]);
    expect(t.first).toBe(day(200));
  });

  it("a dead GitHub token still updates the page", async () => {
    const kv = fakeKv();
    const w = fakeWorld({ bad: { [url("home")]: 500 }, ghFail: true });
    await expect(tick({ ...ENV, STATUS: kv }, w.fetchFn, noSleep, NOW)).rejects.toThrow(/GitHub/);
    expect(JSON.parse(kv.value).parts.home.ticks).toBe(1);
  });

  it.each([["read", { failGet: true }], ["write", { failPut: true }]])("a failed KV %s never overwrites and never stops the alert", async (_n, opts) => {
    const kv = fakeKv({ at: NOW.toISOString(), parts: {}, history: [] }, opts);
    const before = kv.value;
    const w = fakeWorld({ bad: { [url("home")]: 500 } });
    expect((await tick({ ...ENV, STATUS: kv }, w.fetchFn, noSleep, NOW)).outcome).toBe("first-failure");
    expect(kv.value).toBe(before);
  });
});

describe("status page: what is shown", () => {
  const healthy = { at: NOW.toISOString(), first: NOW.toISOString(), parts: {}, history: [] };

  it("all healthy, in Hebrew and in English, and the day the watching began", async () => {
    const he = await (await page(fakeKv(healthy))).text();
    expect(he).toContain('<html lang="he" dir="rtl">');
    expect(he).toContain("כל מה שבדקנו עובד");
    expect(he).toContain("לא היו תקלות קודמות מאז 15.12.2026.");
    const en = await (await page(fakeKv(healthy), "/en/")).text();
    expect(en).toContain('<html lang="en" dir="ltr">');
    expect(en).toContain("Everything we checked works");
  });

  it("a problem names the part and since when, and never the internal error", async () => {
    const kv = fakeKv();
    await run(kv, [["home", "ai"], ["home", "ai"]]);
    const html = await (await page(kv, "/", at(1))).text();
    expect(html).toContain("יש תקלה");
    expect(html.match(/class="s-down">תקלה מאז/g)).toHaveLength(2);
    expect(html).toMatch(/15\.12\.2026, 10:15/); // Israel clock, 08:15 UTC
    expect(html).not.toMatch(/HTTP 500|api\/health/);
  });

  it("a past problem shows one date, or both when it ran past midnight", async () => {
    const history = [
      { name: "email", start: "2026-12-10T11:15:00.000Z", end: "2026-12-10T13:45:00.000Z" },
      { name: "ai", start: "2026-12-08T21:15:00.000Z", end: "2026-12-08T23:15:00.000Z" },
    ];
    const he = await (await page(fakeKv({ ...healthy, history }))).text();
    expect(he).toContain("10.12.2026, מ-13:15 עד 15:45");
    expect(he).toContain("8.12.2026, 23:15 עד 9.12.2026, 01:15");
    expect(he).not.toContain("לא היו תקלות");
    expect(await (await page(fakeKv({ ...healthy, history }), "/en")).text()).toContain("10/12/2026, 13:15 to 15:45");
  });

  it.each([
    ["nothing stored", () => fakeKv()],
    ["KV down", () => fakeKv(healthy, { failGet: true })],
    ["no binding", () => undefined],
    ["the last tick is 76 minutes old", () => fakeKv({ ...healthy, at: new Date(NOW.getTime() - 76 * 60 * 1000).toISOString() })],
  ])("%s: says it does not know, never that all is well", async (_n, kv) => {
    const res = await page(kv());
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("אין כרגע מידע עדכני");
    expect(html).not.toContain("כל מה שבדקנו עובד");
    expect(html).not.toContain('class="s-ok"');
    expect(html).not.toContain("לא היו תקלות");
  });

  it("a result one hour old is still current", async () => {
    const html = await (await page(fakeKv(healthy), "/", at(2))).text();
    expect(html).toContain("כל מה שבדקנו עובד");
  });

  it("every check has a name in both languages, and no other check is shown", () => {
    for (const lang of ["he", "en"]) {
      expect(Object.keys(TEXT[lang].parts).sort()).toEqual(CHECKS.map(([n]) => n).sort());
      const html = statusHtml(healthy, lang, NOW);
      for (const name of Object.values(TEXT[lang].parts)) expect(html).toContain(`<span>${name}</span>`);
    }
  });

  it("other paths are 404, a write is 405, and nothing is stored by a visit", async () => {
    const kv = fakeKv(healthy);
    expect((await page(kv, "/admin")).status).toBe(404);
    expect((await page(kv, "/", NOW, "POST")).status).toBe(405);
    const head = await page(kv, "/", NOW, "HEAD");
    expect([head.status, await head.text()]).toEqual([200, ""]);
    expect(head.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(kv.puts).toBe(0);
  });
});
