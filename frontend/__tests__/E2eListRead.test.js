import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// MEH-4467 — a test's own read of the business list waits out the runner's
// per-address limit (429), and only that. The wait must be added to the test's
// time, or the wait itself times the test out.
const info = { timeout: 45_000, annotations: [], setTimeout: vi.fn((ms) => void (info.timeout = ms)) };
vi.mock("@playwright/test", () => ({ test: { info: () => info } }));

const { postLogin, readList, waitOutRefusals } = await import("../e2e/flows/_list-read");

const res = (status, headers = {}) => ({ status: () => status, headers: () => headers });

const requestOf = (...answers) => ({ get: vi.fn(async () => answers.shift()) });

beforeEach(() => {
  vi.useFakeTimers();
  info.timeout = 45_000;
  info.setTimeout.mockImplementation((ms) => void (info.timeout = ms));
  info.annotations = [];
});

describe("readList", () => {
  it("waits as long as the backend says, gives the test that time, and returns the list", async () => {
    const request = requestOf(res(429, { "retry-after": "50" }), res(200));
    const read = readList(request, "/api/producers");
    await vi.advanceTimersByTimeAsync(49_000);
    expect(request.get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await read).status()).toBe(200);
    expect(info.timeout).toBe(95_000);
    expect(info.annotations.map((a) => a.type)).toEqual(["rate-limited"]);
  });

  it("adds a second wait to the first inside a beforeAll hook, whose own time `timeout` does not show", async () => {
    const hook = [];
    info.setTimeout.mockImplementation((ms) => void hook.push(ms));
    const read = readList(
      requestOf(res(429, { "retry-after": "50" }), res(429, { "retry-after": "1" }), res(200)),
      "/api/producers",
    );
    await vi.advanceTimersByTimeAsync(51_000);
    expect((await read).status()).toBe(200);
    expect(hook).toEqual([95_000, 96_000]);
  });

  it("returns a broken backend's answer on the first try", async () => {
    const request = requestOf(res(503));
    expect((await readList(request, "/api/producers")).status()).toBe(503);
    expect(request.get).toHaveBeenCalledTimes(1);
    expect(info.timeout).toBe(45_000);
  });

  it("leaves a test with no time limit without one", async () => {
    info.timeout = 0;
    const read = readList(requestOf(res(429, { "retry-after": "1" }), res(200)), "/api/producers");
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await read).status()).toBe(200);
    expect(info.timeout).toBe(0);
  });
});

/** Each sign-in call of a file by itself: it waits when it is what withRateLimitRetry or waitingOut is given to run. */
function signInsIn(text) {
  const before = text.replaceAll(/\s/g, "").split(/\.post\(["'`]\/api\/auth\/login["'`]/).slice(0, -1);
  const waiting = ["withRateLimitRetry(()=>", 'waitingOut("/api/auth/login",()=>'].flatMap((helper) => [`${helper}ctx`, `${helper}request`]);
  return { all: before.length, bare: before.filter((code) => !waiting.some((end) => code.endsWith(end))).length };
}

// 1/1/2027: the night's business sign-up walk was refused at its own sign-in (429), on both tries (run 53069776091).
describe("postLogin", () => {
  const data = { email: "a@example.com", password: "x" };
  const signInOf = (...answers) => ({ post: vi.fn(async () => answers.shift()) });

  it("waits out the limit, in time it adds to the test's, and signs in with the same details", async () => {
    const request = signInOf(res(429, { "retry-after": "50" }), res(200));
    const login = postLogin(request, data);
    await vi.advanceTimersByTimeAsync(50_000);
    expect((await login).status()).toBe(200);
    expect(request.post.mock.calls).toEqual(Array(2).fill(["/api/auth/login", { data }]));
    expect(info.timeout).toBe(95_000);
  });

  it("returns a wrong password on the first try", async () => {
    const request = signInOf(res(401), res(200));
    expect((await postLogin(request, data)).status()).toBe(401);
    expect(request.post).toHaveBeenCalledTimes(1);
  });

  it("no browser test signs in without waiting", () => {
    const root = path.join(__dirname, "../e2e");
    const posts = fs.readdirSync(root, { recursive: true })
      .filter((f) => /\.m?ts$/.test(f) && !f.includes("node_modules"))
      .map((f) => [f, fs.readFileSync(path.join(root, f), "utf8")])
      .map(([f, text]) => ({ f, ...signInsIn(text) })).filter(({ all }) => all > 0);
    expect(posts.length, "control: the search finds the sign-ins there are").toBeGreaterThan(3);
    expect(posts.filter(({ bare }) => bare > 0).map(({ f }) => f), "use postLogin (e2e/flows/_list-read.ts)").toEqual([]);
  });

  it("a bare sign-in beside a wrapped one in the same file is still found", () => {
    const wrapped = 'await withRateLimitRetry(() =>\n  ctx.post("/api/auth/login", { data }),\n);';
    const own = 'return waitingOut("/api/auth/login", () => request.post("/api/auth/login", { data }));';
    const bare = "await request.post('/api/auth/login', { data });";
    expect(signInsIn(`${wrapped}\n${own}`)).toEqual({ all: 2, bare: 0 });
    expect(signInsIn(`${wrapped}\n${bare}`)).toEqual({ all: 2, bare: 1 });
  });
});

describe("waitOutRefusals", () => {
  it("makes a plain get wait and ask again, with its options", async () => {
    const request = requestOf(res(429, { "retry-after": "10" }), res(200));
    const { get } = request;
    waitOutRefusals(request);
    const read = request.get("/api/events", { maxRedirects: 0 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await read).status()).toBe(200);
    expect(get.mock.calls).toEqual([["/api/events", { maxRedirects: 0 }], ["/api/events", { maxRedirects: 0 }]]);
    expect(info.timeout).toBe(55_000);
  });

  it("returns any other answer on the first try", async () => {
    const request = requestOf(res(500), res(200));
    waitOutRefusals(request);
    expect((await request.get("/api/events")).status()).toBe(500);
  });

  it("does not wait twice over: called again, or read through readList", async () => {
    const refused = Array.from({ length: 20 }, () => res(429, { "retry-after": "1" }));
    const request = requestOf(...refused);
    const { get } = request;
    waitOutRefusals(request);
    waitOutRefusals(request);
    const read = readList(request, "/api/producers");
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await read).status()).toBe(429);
    expect(get).toHaveBeenCalledTimes(4);
  });
});
