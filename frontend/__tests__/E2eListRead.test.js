import { beforeEach, describe, expect, it, vi } from "vitest";

// MEH-4467 — a test's own read of the business list waits out the runner's
// per-address limit (429), and only that. The wait must be added to the test's
// time, or the wait itself times the test out.
const info = { timeout: 45_000, annotations: [], setTimeout: vi.fn((ms) => void (info.timeout = ms)) };
vi.mock("@playwright/test", () => ({ test: { info: () => info } }));

const { readList, waitOutRefusals } = await import("../e2e/flows/_list-read");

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
