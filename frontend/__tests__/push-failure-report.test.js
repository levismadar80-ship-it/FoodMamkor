/**
 * MEH-4467: lib/push.js swallows two failures (the key route, the push
 * service) and returns "" / null. The alerts panel shows nothing for either,
 * so the report to Sentry is the only trace a broken push setup leaves.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { captureException } = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock("@/lib/sentry-capture", () => ({ captureException }));

import { getVapidPublicKey, subscribeToPush } from "@/lib/push";

describe("lib/push reports the failures it swallows", () => {
  beforeEach(() => {
    captureException.mockClear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("a key route that fails returns an empty key and is reported", async () => {
    const error = new TypeError("fetch failed");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(error));

    await expect(getVapidPublicKey()).resolves.toBe("");
    expect(captureException).toHaveBeenCalledWith(error, { tags: { push: "vapid-key" } });
  });

  it("a push service that refuses returns null and is reported", async () => {
    const error = new DOMException("push service error", "AbortError");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ json: async () => ({ public_key: "AQAB" }) }),
    );
    vi.stubGlobal("PushManager", function PushManager() {});
    vi.stubGlobal("navigator", {
      serviceWorker: { register: vi.fn().mockRejectedValue(error), ready: new Promise(() => {}) },
    });

    await expect(subscribeToPush()).resolves.toBeNull();
    expect(captureException).toHaveBeenCalledWith(error, { tags: { push: "subscribe" } });
  });
});
