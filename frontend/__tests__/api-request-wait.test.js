/**
 * MEH-4467 — a request that timed out is reported with where it waited
 * (lib/request-wait.js). Without it, 31/12's report could not say whether the
 * browser had sent the request at all.
 */
import { describe, it, expect, vi, afterEach } from "vitest";

const captureException = vi.hoisted(() => vi.fn());
vi.mock("@/lib/sentry-capture", () => ({ captureException }));

import api from "../lib/api.js";

const PATH = "/admin/dashboard";

function failWith(code) {
  api.defaults.adapter = (config) => Promise.reject(Object.assign(new Error("x"), { code, config }));
  return api.post(PATH).catch(() => captureException.mock.calls.at(-1)[1].extra);
}

/** @param {number} requestStart 0: the browser never sent it */
function browserSaw(requestStart) {
  performance.getEntriesByType = () => [
    { name: `${window.location.origin}/api${PATH}`, requestStart, nextHopProtocol: "h3" },
    { name: `${window.location.origin}/api/categories`, requestStart: 7, nextHopProtocol: "h2" },
  ];
}

afterEach(() => {
  delete performance.getEntriesByType;
  vi.clearAllMocks();
});

describe("the report of a request that timed out", () => {
  it("says the browser never sent it", async () => {
    browserSaw(0);
    expect((await failWith("ECONNABORTED")).waited).toEqual({ tab: "visible", online: true, sent: false, protocol: "h3" });
  });

  it("says it was sent and got no answer", async () => {
    browserSaw(12);
    expect((await failWith("ECONNABORTED")).waited.sent).toBe(true);
  });

  it("does not guess when the browser kept no record", async () => {
    performance.getEntriesByType = () => [];
    expect((await failWith("ECONNABORTED")).waited.sent).toBeNull();
  });

  it("any other failure is reported as before", async () => {
    expect(await failWith("ERR_BAD_RESPONSE")).not.toHaveProperty("waited");
  });
});
