/**
 * MEH-4110 — lib/whats-on-ssr.js: which lists the home page reads on the
 * server for its «מה קורה» strip, and what it hands on.
 *
 * serverFirstJson is the mock (its own behaviour has its own callers); what
 * is under test is the paths asked, the null hand-on, and the sort + cap.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const serverFirstJson = vi.fn();
vi.mock("@/lib/server-first-json", () => ({ serverFirstJson: (...a) => serverFirstJson(...a) }));

const { fetchWhatsOnSeed, WHATS_ON_SEED_ROWS } = await import("@/lib/whats-on-ssr");

beforeEach(() => {
  serverFirstJson.mockReset();
  serverFirstJson.mockResolvedValue([]);
});
afterEach(() => vi.unstubAllEnvs());

describe("fetchWhatsOnSeed", () => {
  it("pilot off: asks the three public lists, with the events limit, and no baskets", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    const seed = await fetchWhatsOnSeed();
    expect(serverFirstJson.mock.calls.map((call) => call[0])).toEqual([
      "/events/upcoming?limit=6",
      "/experiences",
      "/group-buys",
    ]);
    expect(Object.keys(seed)).toEqual(["event", "experience", "groupBuy"]);
  });

  it("pilot on: the baskets list is asked too", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    const seed = await fetchWhatsOnSeed();
    expect(serverFirstJson.mock.calls.map((call) => call[0])).toContain("/rescue/offers");
    expect(seed.rescue).toEqual([]);
  });

  it("a list that could not be read is null, and the others still come", async () => {
    serverFirstJson.mockImplementation((path) => Promise.resolve(path === "/experiences" ? null : [{ id: 1 }]));
    const seed = await fetchWhatsOnSeed();
    expect(seed.experience).toBeNull();
    expect(seed.event).toEqual([{ id: 1 }]);
  });

  it("a long list is cut to the soonest rows; a row with no date is the first to go", async () => {
    const days = Array.from({ length: 40 }, (_, i) => ({ id: i, deadline: `2026-09-${String(40 - i).padStart(2, "0")}` }));
    serverFirstJson.mockImplementation((path) => Promise.resolve(path === "/group-buys" ? [{ id: "x" }, ...days] : []));
    const { groupBuy } = await fetchWhatsOnSeed();
    expect(groupBuy).toHaveLength(WHATS_ON_SEED_ROWS);
    expect(groupBuy[0]).toEqual({ id: 39, deadline: "2026-09-01" });
    expect(groupBuy.some((row) => row.id === "x")).toBe(false);
  });
});
