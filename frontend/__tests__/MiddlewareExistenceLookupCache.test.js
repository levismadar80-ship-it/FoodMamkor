/**
 * MEH-4605 #1 — the middleware's existence lookups were uncached (the
 * `next.revalidate` hint is not honoured in middleware), so every request for
 * the same slug cost a backend GET, and during a slow or down backend every
 * request waited its own 3 s before failing open (Vercel: 65 TimeoutErrors in
 * 7 days, in bursts of one slug).
 *
 * DISCRIMINATION: against the pre-MEH-4605 middleware, the "one GET" cases
 * count two or three fetches and fail, and the breaker case fetches again
 * after two timeouts. The controls (a 5xx is not kept, a miss still 404s, the
 * cache expires, the breaker closes) stop "never fetch" from passing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next-intl/middleware", () => ({
  default: () => () => ({ headers: new Headers(), __intl: true }),
}));

const rewrite = vi.fn((url, init) => ({ __rewrite: true, url, status: init?.status, headers: new Headers() }));
const redirect = vi.fn((url, status) => ({ __redirect: true, url, status, headers: new Map() }));
vi.mock("next/server", () => ({
  NextResponse: {
    rewrite: (url, init) => rewrite(url, init),
    redirect: (url, status) => redirect(url, status),
    next: () => ({ __next: true }),
  },
}));

vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn() }));

import middleware from "@/middleware";
import { BREAKER_OPEN_MS, BREAKER_THRESHOLD, LOOKUP_TTL_MS, cachedLookup } from "@/lib/existence-lookup";

const requestFor = (pathname) => {
  const nextUrl = {
    pathname,
    search: "",
    searchParams: new URLSearchParams(),
    clone() {
      return { ...nextUrl, clone: nextUrl.clone };
    },
  };
  return { nextUrl, url: `https://staging.mehamakor.online${pathname}`, headers: new Map() };
};

const answer = (status, body = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const is404 = (res) => res?.__rewrite === true && res.status === 404;

let errors;
beforeEach(() => {
  rewrite.mockClear();
  redirect.mockClear();
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("middleware existence lookups — cache (MEH-4605)", () => {
  it("asks the backend once for a business seen again within the TTL", async () => {
    global.fetch = vi.fn(async () => answer(200));
    await middleware(requestFor("/pri-teva"));
    await middleware(requestFor("/pri-teva"));
    await middleware(requestFor("/en/pri-teva"));
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("shares one GET between requests for the same slug that arrive together", async () => {
    let release;
    global.fetch = vi.fn(() => new Promise((resolve) => { release = () => resolve(answer(200)); }));
    const a = middleware(requestFor("/pri-teva"));
    const b = middleware(requestFor("/pri-teva"));
    await Promise.resolve();
    release();
    await Promise.all([a, b]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps an answered miss: the second request still 404s without a GET", async () => {
    global.fetch = vi.fn(async () => answer(404, { detail: "Producer not found" }));
    expect(is404(await middleware(requestFor("/no-such-farm")))).toBe(true);
    expect(is404(await middleware(requestFor("/no-such-farm")))).toBe(true);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("never keeps a 5xx: the next request asks again (control)", async () => {
    global.fetch = vi.fn(async () => answer(503));
    await middleware(requestFor("/pri-teva"));
    await middleware(requestFor("/pri-teva"));
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it("asks again once the TTL has passed (control)", async () => {
    vi.useFakeTimers();
    global.fetch = vi.fn(async () => answer(200));
    await middleware(requestFor("/pri-teva"));
    vi.advanceTimersByTime(LOOKUP_TTL_MS + 1);
    await middleware(requestFor("/pri-teva"));
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it("caches the /producer/<id> lookup too", async () => {
    global.fetch = vi.fn(async () => answer(404));
    expect(is404(await middleware(requestFor("/producer/999999")))).toBe(true);
    expect(is404(await middleware(requestFor("/producer/999999")))).toBe(true);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("a value marked not to keep is recomputed (unit)", async () => {
    const run = vi.fn(async () => ({ value: 1, keep: false }));
    await cachedLookup("k", run);
    await cachedLookup("k", run);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe("a diet page is looked up once a minute (MEH-4900)", () => {
  it("two visits, one backend read", async () => {
    global.fetch = vi.fn(async () => new Response("[]", { status: 200, headers: { "x-total-count": "9" } }));
    await middleware(requestFor("/producers/diet/vegan"));
    const reads = global.fetch.mock.calls.length;
    expect(is404(await middleware(requestFor("/producers/diet/vegan")))).toBe(false);
    expect([reads, global.fetch.mock.calls.length]).toEqual([1, 1]);
  });
});

describe("middleware existence lookups — timeout breaker (MEH-4605)", () => {
  const timeout = () => Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });

  it("after two timeouts, other slugs fail open at once without a GET, and only the timeouts are logged", async () => {
    global.fetch = vi.fn(async () => { throw timeout(); });
    const results = [];
    for (const path of ["/pri-teva", "/avigail", "/meshek-dvir", "/producer/42"]) {
      results.push(await middleware(requestFor(path)));
    }
    expect(global.fetch).toHaveBeenCalledTimes(BREAKER_THRESHOLD);
    for (const res of results) expect(is404(res)).toBe(false);
    expect(errors).toHaveBeenCalledTimes(BREAKER_THRESHOLD);
  });

  it("one timeout alone does not pause the other checks (control)", async () => {
    global.fetch = vi.fn(async () => { throw timeout(); });
    await middleware(requestFor("/pri-teva"));
    global.fetch = vi.fn(async () => answer(404));
    expect(is404(await middleware(requestFor("/no-such-farm")))).toBe(true);
  });

  it("closes after BREAKER_OPEN_MS and checks again (control)", async () => {
    vi.useFakeTimers();
    global.fetch = vi.fn(async () => { throw timeout(); });
    await middleware(requestFor("/pri-teva"));
    await middleware(requestFor("/avigail"));
    vi.advanceTimersByTime(BREAKER_OPEN_MS + 1);
    global.fetch = vi.fn(async () => answer(404));
    expect(is404(await middleware(requestFor("/no-such-farm")))).toBe(true);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("an HTTP 5xx does not open the breaker (control)", async () => {
    global.fetch = vi.fn(async () => answer(502));
    await middleware(requestFor("/pri-teva"));
    global.fetch = vi.fn(async () => answer(404));
    expect(is404(await middleware(requestFor("/no-such-farm")))).toBe(true);
  });
});
