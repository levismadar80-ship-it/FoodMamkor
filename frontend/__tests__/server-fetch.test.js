/**
 * MEH-977: serverFetch() — explicit timeout + bounded retry on transient
 * Vercel→Railway socket errors (ECONNRESET / UND_ERR_SOCKET).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// server-fetch.js imports "server-only", which throws when loaded outside a
// React Server Component. Stub it to a no-op so the module is testable.
vi.mock("server-only", () => ({}));
vi.mock("@/lib/sentry-capture", () => ({ captureException: vi.fn() }));

import { serverFetch } from "@/lib/server-fetch";

function transientError(code) {
  const err = new TypeError("fetch failed");
  err.cause = { code };
  return err;
}

const OK = { ok: true, status: 200 };

describe("serverFetch (MEH-977)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("retries a transient ECONNRESET to success", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(transientError("ECONNRESET"))
      .mockResolvedValueOnce(OK);
    vi.stubGlobal("fetch", fetchMock);

    const res = await serverFetch("http://api/x", {}, { retries: 2, backoffMs: 1 });

    expect(res).toBe(OK);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries a transient UND_ERR_SOCKET to success", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(transientError("UND_ERR_SOCKET"))
      .mockResolvedValueOnce(OK);
    vi.stubGlobal("fetch", fetchMock);

    const res = await serverFetch("http://api/x", {}, { retries: 2, backoffMs: 1 });

    expect(res).toBe(OK);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does NOT retry a non-transient error", async () => {
    const fetchMock = vi.fn().mockRejectedValue(transientError("ENOTFOUND"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      serverFetch("http://api/x", {}, { retries: 2, backoffMs: 1 }),
    ).rejects.toThrow("fetch failed");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("throws after exhausting retries on persistent transient errors", async () => {
    const fetchMock = vi.fn().mockRejectedValue(transientError("ECONNRESET"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      serverFetch("http://api/x", {}, { retries: 2, backoffMs: 1 }),
    ).rejects.toThrow("fetch failed");
    // first attempt + 2 retries = 3 calls
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does NOT retry a timeout AbortError (no .code → not transient)", async () => {
    // Our own timeout aborts the fetch → AbortError, which carries no `.code`,
    // so isTransient() is false and it propagates without a retry. Pins the
    // behaviour against accidentally adding "AbortError" to TRANSIENT_CODES.
    const abortErr = new DOMException("The operation was aborted.", "AbortError");
    const fetchMock = vi.fn().mockRejectedValue(abortErr);
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      serverFetch("http://api/x", {}, { retries: 2, backoffMs: 1 }),
    ).rejects.toThrow(/aborted/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does NOT retry a non-ok HTTP response (returns it as-is)", async () => {
    const notFound = { ok: false, status: 404 };
    const fetchMock = vi.fn().mockResolvedValue(notFound);
    vi.stubGlobal("fetch", fetchMock);

    const res = await serverFetch("http://api/x", {}, { retries: 2, backoffMs: 1 });

    expect(res).toBe(notFound);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // Next refreshes a stale stored answer without the signal, so the limit must
  // hold even when `fetch` itself never settles.
  it("stops at its own limit when fetch never settles", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    await expect(serverFetch("http://api/x", {}, { timeoutMs: 5 })).rejects.toThrow(/abort/i);
  });

  it("stops at the caller's limit while the body hangs", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => new Promise(() => {}) }));
    const caller = new AbortController();
    const res = await serverFetch("http://api/x", { signal: caller.signal });
    const read = res.json();
    caller.abort(new Error("out of time"));
    await expect(read).rejects.toThrow("out of time");
  });

  it("reads a real body under a caller's limit", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("[1]", { headers: { "x-total-count": "1" } })));
    const res = await serverFetch("http://api/x", { signal: new AbortController().signal });
    expect([await res.json(), res.headers.get("x-total-count")]).toEqual([[1], "1"]);
  });

  it("a caller that gave up already gets its own reason, once", async () => {
    const fetchMock = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    const signal = AbortSignal.abort(new Error("gone"));
    await expect(serverFetch("http://api/x", { signal }, { backoffMs: 1 })).rejects.toThrow("gone");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("without a caller's limit the body may take longer than the limit on the headers", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      json: () => new Promise((resolve) => { setTimeout(resolve, 30, "late but whole"); }),
    })));
    const res = await serverFetch("http://api/x", {}, { timeoutMs: 5 });
    await expect(res.json()).resolves.toBe("late but whole");
  });
});

// A read that fails for good used to be swallowed by every caller's
// `catch { return null; }`, so a backend that stopped answering the server
// left no trace outside Vercel's log. It is reported once, here.
describe("serverFetch reports a read that failed for good", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reports the error with the first path segment only, then throws it", async () => {
    const { captureException } = await import("@/lib/sentry-capture");
    const err = transientError("ENOTFOUND");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(err));

    await expect(serverFetch("http://api/producer-preview/SECRET-CODE", {}, { retries: 0 })).rejects.toBe(err);

    expect(captureException).toHaveBeenCalledWith(err, expect.objectContaining({ tags: { server_fetch: "/producer-preview" } }));
    expect(JSON.stringify(vi.mocked(captureException).mock.calls)).not.toContain("SECRET-CODE");
  });

  // MEH-4467: an AbortError alone could not say whether the backend was slow,
  // the page queued behind itself, or the function had been frozen.
  it("says how long it waited, how many reads ran beside it, and the names of the filters, never their values", async () => {
    const { captureException } = await import("@/lib/sentry-capture");
    vi.mocked(captureException).mockClear();
    vi.stubGlobal("fetch", vi.fn((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
    })));
    const slow = () => serverFetch("http://api/producers?q=SECRET&category=7&cities=a&cities=b", {}, { retries: 0, timeoutMs: 20 });

    await Promise.allSettled([slow(), slow(), slow()]);

    const reports = vi.mocked(captureException).mock.calls.map(([, hint]) => hint.contexts.server_fetch);
    expect(reports.map((report) => report.in_flight)).toEqual([1, 2, 3]);
    expect(reports[0]).toMatchObject({ timeout_ms: 20, attempt: 1, params: "category,cities,q" });
    expect(reports[0].elapsed_ms).toBeGreaterThanOrEqual(19);
    expect(JSON.stringify(reports)).not.toContain("SECRET");

    // Settled reads are no longer counted.
    vi.mocked(captureException).mockClear();
    await slow().catch(() => {});
    expect(vi.mocked(captureException).mock.calls[0][1].contexts.server_fetch.in_flight).toBe(1);
  });

  it("does not report a read its caller cancelled", async () => {
    const { captureException } = await import("@/lib/sentry-capture");
    vi.mocked(captureException).mockClear();
    const caller = new AbortController();
    caller.abort();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("aborted", "AbortError")));

    await expect(serverFetch("http://api/x", { signal: caller.signal }, { retries: 0 })).rejects.toBeTruthy();

    expect(captureException).not.toHaveBeenCalled();
  });
});
