import { describe, it, expect, vi } from "vitest";
import { ensureLiveGroupBuy, listIsEmpty, demoGroupBuyPayload, DAYS_AHEAD } from "../e2e/live-group-buy";

// MEH-4065 — the staging E2E refills the demo group buy when it has expired.
// The demo group buy is seeded with a 14-day deadline and nothing reseeds it,
// so /group-buys went empty and nav-throttled.spec.ts:247 failed (30/11/2026).

const NOW = new Date("2026-11-30T20:00:00Z");

/** A stand-in for Playwright's APIRequestContext: one GET body, one POST status. */
function fakeApi({ listStatus = 200, list = [], postStatus = 201, getThrows = false } = {}) {
  return {
    get: vi.fn(async () => {
      if (getThrows) throw new Error("ECONNRESET");
      return { ok: () => listStatus < 400, status: () => listStatus, json: async () => list };
    }),
    post: vi.fn(async () => ({ ok: () => postStatus < 400, status: () => postStatus })),
  };
}

describe("ensureLiveGroupBuy", () => {
  it("adds one group buy, as the owner, when the list is empty", async () => {
    const api = fakeApi({ list: [] });
    const outcome = await ensureLiveGroupBuy(api, "tok", NOW, () => {});
    expect(outcome).toBe("created");
    expect(api.post).toHaveBeenCalledTimes(1);
    const [url, init] = api.post.mock.calls[0];
    expect(url).toBe("/api/group-buys");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(new Date(init.data.deadline).getTime() - NOW.getTime()).toBe(DAYS_AHEAD * 86_400_000);
  });

  it("adds nothing when one group buy is already open", async () => {
    const api = fakeApi({ list: [{ id: "a" }] });
    expect(await ensureLiveGroupBuy(api, "tok", NOW, () => {})).toBe("present");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("adds nothing when many are open", async () => {
    const api = fakeApi({ list: [{ id: "a" }, { id: "b" }, { id: "c" }] });
    expect(await ensureLiveGroupBuy(api, "tok", NOW, () => {})).toBe("present");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("adds nothing and reports when the list cannot be read", async () => {
    const api = fakeApi({ listStatus: 503 });
    const log = vi.fn();
    expect(await ensureLiveGroupBuy(api, "tok", NOW, log)).toBe("failed");
    expect(api.post).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("503"));
  });

  it("reports a refused create without throwing", async () => {
    const api = fakeApi({ list: [], postStatus: 409 });
    const log = vi.fn();
    expect(await ensureLiveGroupBuy(api, "tok", NOW, log)).toBe("failed");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("409"));
  });

  it("reports a network error without throwing", async () => {
    const api = fakeApi({ getThrows: true });
    await expect(ensureLiveGroupBuy(api, "tok", NOW, () => {})).resolves.toBe("failed");
  });
});

describe("listIsEmpty", () => {
  it("reads an array and an { items } page", () => {
    expect(listIsEmpty([])).toBe(true);
    expect(listIsEmpty([{}])).toBe(false);
    expect(listIsEmpty({ items: [] })).toBe(true);
    expect(listIsEmpty({ items: [{}] })).toBe(false);
  });

  it("treats an unknown shape as not empty, so it never adds on a guess", () => {
    expect(listIsEmpty(null)).toBe(false);
    expect(listIsEmpty({ detail: "error" })).toBe(false);
  });
});

describe("demoGroupBuyPayload", () => {
  it("passes the create schema's own rules: group price below regular, min 2", () => {
    const p = demoGroupBuyPayload(NOW);
    expect(p.price_per_unit_group).toBeLessThan(p.price_per_unit_regular);
    expect(p.min_participants).toBeGreaterThanOrEqual(2);
    expect(p.fulfillment_note.length).toBeGreaterThan(0);
  });
});
