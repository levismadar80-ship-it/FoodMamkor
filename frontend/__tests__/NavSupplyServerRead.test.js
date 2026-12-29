/**
 * MEH-4060 — getNavSupply(): what the layout reads on the server so the
 * conditional nav links are in the HTML. Each case calls the real function
 * against a stubbed backend and checks the answer, including the two that
 * decide what a backend wobble costs: an unknown stays unknown (the browser
 * then asks for itself), and a pilot that is off is a known «no» that asks
 * nothing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/env", () => ({
  SITE_URL: "https://mehamakor.co.il",
  API_URL: "https://api.example.test",
}));

import { getNavSupply, resetSupplyPauses } from "@/lib/listing-supply";

/** @param {{ upcoming?: unknown, experiences?: number, groupBuys?: unknown, rescue?: unknown, down?: string[] }} o */
function stubBackend({ upcoming = [], experiences = 0, groupBuys = [], rescue = [], down = [], tab = { shown: false } } = {}) {
  const bodies = {
    "/events/upcoming?limit=1": upcoming,
    "/experiences/count": { count: experiences },
    "/group-buys": groupBuys,
    "/rescue/offers": rescue,
    "/opportunities-tab": tab,
  };
  global.fetch = vi.fn(async (url) => {
    const path = String(url).replace("https://api.example.test", "");
    if (down.includes(path)) return { ok: false, status: 503, json: async () => ({}) };
    if (!(path in bodies)) throw new Error(`unexpected server read: ${path}`);
    return { ok: true, json: async () => bodies[path] };
  });
}
const asked = () => global.fetch.mock.calls.map(([u]) => String(u).replace("https://api.example.test", ""));

beforeEach(() => {
  resetSupplyPauses();
  vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("getNavSupply (MEH-4060)", () => {
  it("empty shelves → four known «no»", async () => {
    stubBackend();
    expect(await getNavSupply()).toEqual({ events: false, experiences: false, groupBuys: false, rescue: false, opportunitiesTab: false });
  });

  it("one upcoming event, three experiences, one group buy, one bag → four «yes»", async () => {
    stubBackend({ upcoming: [{ id: "e" }], experiences: 3, groupBuys: [{ id: "g" }], rescue: [{ id: "r" }], tab: { shown: true } });
    expect(await getNavSupply()).toEqual({ events: true, experiences: true, groupBuys: true, rescue: true, opportunitiesTab: true });
  });

  it("two experiences is below the link's threshold of three", async () => {
    stubBackend({ experiences: 2 });
    expect((await getNavSupply()).experiences).toBe(false);
  });

  it("the events link asks the UPCOMING feed, capped at one row", async () => {
    stubBackend();
    await getNavSupply();
    expect(asked()).toContain("/events/upcoming?limit=1");
    expect(asked()).not.toContain("/events");
  });

  it("a backend that does not answer → unknown for that link only", async () => {
    stubBackend({ groupBuys: [{ id: "g" }], down: ["/events/upcoming?limit=1", "/experiences/count"] });
    expect(await getNavSupply()).toEqual({ events: null, experiences: null, groupBuys: true, rescue: false, opportunitiesTab: false });
  });

  it("a body of the wrong shape → unknown, not «no»", async () => {
    stubBackend({ upcoming: { items: [] }, groupBuys: "nope", tab: { shown: "yes" } });
    const supply = await getNavSupply();
    expect(supply.events).toBeNull();
    expect(supply.groupBuys).toBeNull();
    expect(supply.opportunitiesTab).toBeNull();
  });

  it("rescue pilot off → a known «no», and the backend is not asked", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    stubBackend({ rescue: [{ id: "r" }] });
    expect((await getNavSupply()).rescue).toBe(false);
    expect(asked()).not.toContain("/rescue/offers");
  });

  it("after a failed read, that feed is not asked again for a while; the others still answer", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    stubBackend({ down: ["/group-buys"] });
    await getNavSupply();
    stubBackend({ upcoming: [{ id: "e" }], groupBuys: [{ id: "g" }] });
    expect(await getNavSupply()).toEqual({ events: true, experiences: false, groupBuys: null, rescue: false, opportunitiesTab: false });
    expect(asked()).not.toContain("/group-buys");
    expect(asked()).toContain("/events/upcoming?limit=1");
  });

  it("the pause ends: 31 s after the failure the feed is asked again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // MEH-3987: the pause is counted on `performance.now()` (a render under
    // cacheComponents may not read the wall clock).
    vi.useFakeTimers({ toFake: ["Date", "performance"] });
    try {
      stubBackend({ down: ["/group-buys"] });
      await getNavSupply();
      vi.advanceTimersByTime(31_000);
      stubBackend({ groupBuys: [{ id: "g" }] });
      expect((await getNavSupply()).groupBuys).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  // 17/12 (spec 57, PR #6595 run 49956273787): the first reads of a
  // `next build` aborted at 2.5 s while the backend was busy, the feed paused
  // for 30 s, and every page of a 21 s static generation was baked with
  // «unknown»; each page's first visitor then saw the links arrive late.
  describe("a backend that answers in 3 s", () => {
    /** fetch that answers after `ms`, and gives up when the caller aborts. */
    function slowBackend(ms) {
      global.fetch = vi.fn(
        (url, init) =>
          new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
              const path = String(url).replace("https://api.example.test", "");
              const body = { "/experiences/count": { count: 3 }, "/opportunities-tab": { shown: true } }[path] ?? [{ id: "x" }];
              resolve({ ok: true, json: async () => body });
            }, ms);
            init?.signal?.addEventListener("abort", () => {
              clearTimeout(timer);
              const err = new Error("aborted");
              err.name = "AbortError";
              reject(err);
            });
          }),
      );
    }
    async function readWithClock() {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      try {
        const pending = getNavSupply();
        await vi.advanceTimersByTimeAsync(3_000);
        return await pending;
      } finally {
        vi.useRealTimers();
      }
    }

    it("during `next build` → the answer is waited for (nobody waits on a first byte)", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.stubEnv("NEXT_PHASE", "phase-production-build");
      slowBackend(3_000);
      expect(await readWithClock()).toEqual({ events: true, experiences: true, groupBuys: true, rescue: true, opportunitiesTab: true });
    });

    it("during a visitor's request → unknown (the first byte is not held for it)", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.stubEnv("NEXT_PHASE", "phase-production-server");
      slowBackend(3_000);
      expect(await readWithClock()).toEqual({ events: null, experiences: null, groupBuys: null, rescue: null, opportunitiesTab: null });
    });
  });

  it("a failed read is logged, naming the feed", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    stubBackend({ down: ["/experiences/count"] });
    await getNavSupply();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("/experiences/count"));
  });
});
