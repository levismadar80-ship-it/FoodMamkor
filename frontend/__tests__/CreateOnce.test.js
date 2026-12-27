/**
 * Module:   CreateOnce.test
 * Purpose:  A form sent again after its answer got lost carries the first
 *           try's key; other content, another address, or a settled send gets
 *           a new one.
 * Related:  lib/create-once.js, tests/test_create_once.py
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

import api from "@/lib/api";
import { createOnce } from "@/lib/create-once";
import { forgetSendMemory } from "@/lib/send-once";

const keys = () => vi.mocked(api.post).mock.calls.map(([, , config]) => config.headers["Idempotency-Key"]);
const LOST = new Error("Network Error");

beforeEach(() => {
  localStorage.clear();
  forgetSendMemory();
  vi.mocked(api.post).mockReset();
});

describe("createOnce", () => {
  it("sends the body as it is, with a key beside it", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { id: "1" } });
    await createOnce("event", "/events", { title: "שוק" }, { timeout: 60_000 });
    const [url, body, config] = vi.mocked(api.post).mock.calls[0];
    expect([url, body, config.timeout]).toEqual(["/events", { title: "שוק" }, 60_000]);
    expect(keys()[0]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("the same form after a lost answer keeps the key, and a new one starts once it was answered", async () => {
    vi.mocked(api.post).mockRejectedValueOnce(LOST).mockResolvedValue({ data: {} });
    await expect(createOnce("event", "/events", { title: "שוק" })).rejects.toBe(LOST);
    await createOnce("event", "/events", { title: "שוק" });
    await createOnce("event", "/events", { title: "שוק" });
    const [first, again, deliberate] = keys();
    expect(again).toBe(first);
    expect(deliberate).not.toBe(first);
  });

  it("other content or another business is another row", async () => {
    vi.mocked(api.post).mockRejectedValue(LOST);
    for (const [url, title] of [["/a", "x"], ["/a", "y"], ["/b", "x"]]) {
      await expect(createOnce("event", url, { title })).rejects.toBe(LOST);
    }
    expect(new Set(keys()).size).toBe(3);
  });
});
