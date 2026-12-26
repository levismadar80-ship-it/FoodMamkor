/**
 * MEH-4467: a read whose connection dropped is sent once more after a second;
 * a write, a timeout, a server fault and a phone with no network are not.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/sentry-capture", () => ({ captureException: vi.fn() }));

import { captureException } from "@/lib/sentry-capture";
import api from "../lib/api.js";

const fail = (code, response) => (config) => Promise.reject(Object.assign(new Error("x"), { config, code, response }));
const answer = (config) => Promise.resolve({ status: 200, data: "ok", headers: {}, config });

/** Runs one request to its end, however long it waits. */
async function run(method, ...adapters) {
  const adapter = vi.fn();
  for (const a of adapters) adapter.mockImplementationOnce(a);
  const done = api[method]("/x", ...(method === "get" ? [] : [{}]), { adapter }).then((r) => r.data, () => "failed");
  await vi.advanceTimersByTimeAsync(5000);
  return { result: await done, sent: adapter.mock.calls.length };
}

describe("a read whose connection dropped", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    captureException.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("is sent again and nothing is reported", async () => {
    expect(await run("get", fail("ERR_NETWORK"), answer)).toEqual({ result: "ok", sent: 2 });
    expect(captureException).not.toHaveBeenCalled();
  });

  it("is given up after the second time, reported once", async () => {
    expect(await run("get", fail("ERR_NETWORK"), fail("ERR_NETWORK"), answer)).toEqual({ result: "failed", sent: 2 });
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it("nothing else is sent twice", async () => {
    expect((await run("post", fail("ERR_NETWORK"), answer)).sent).toBe(1);
    expect((await run("get", fail("ECONNABORTED"), answer)).sent).toBe(1);
    expect((await run("get", fail("ERR_BAD_RESPONSE", { status: 503, data: "" }), answer)).sent).toBe(1);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect((await run("get", fail("ERR_NETWORK"), answer)).sent).toBe(1);
  });
});
