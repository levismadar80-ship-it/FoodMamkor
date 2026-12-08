// MEH-4464: which group buys and bags join «היום» and «הסתיימו» of the
// orders tab. The clock is pinned: 8/12/2026 10:00 Israel (08:00 UTC).
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
import { toolLists, groupBuyHref } from "@/lib/owner-tool-items";

const NOW = new Date("2026-12-08T08:00:00Z");
const gb = (over = {}) => ({ id: "g1", status: "funded", pickup_starts_at: "2026-12-08T14:00:00", pickup_ends_at: "2026-12-08T16:00:00", deadline: "2026-12-07T20:00:00", ...over });
const bag = (over = {}) => ({ id: "b1", date: "2026-12-08", status: "active", pickup_start: "2026-12-08T15:00:00Z", pickup_end: "2026-12-08T17:00:00Z", ...over });
const keys = (items) => items.map((i) => i.key);

describe("toolLists", () => {
  it("nothing in, nothing out (and a broken payload is nothing)", () => {
    expect(toolLists(null, NOW)).toEqual({ today: [], done: [] });
    expect(toolLists({ groupBuys: "x", bagsToday: {}, bagsHistory: null }, NOW)).toEqual({ today: [], done: [] });
  });

  it("today: a collecting group buy picked up today, and today's bag that was not cancelled", () => {
    const { today, done } = toolLists({
      groupBuys: [gb(), gb({ id: "g2", pickup_starts_at: "2026-12-09T14:00:00" }), gb({ id: "g3", status: "open" })],
      bagsToday: [bag(), bag({ id: "b2", date: "2026-12-09" }), bag({ id: "b3", status: "cancelled" })],
    }, NOW);
    expect(keys(today)).toEqual(["gb-g1", "gb-g3", "bag-b1"]);
    expect(done).toEqual([]);
  });

  it("a pickup at 00:30 Israel (22:30 UTC the day before) is today", () => {
    // Naive-UTC parsing is shown only on a runner in Israel time
    // (TZ=Asia/Jerusalem: local parsing fails this case); CI runs in UTC.
    const { today } = toolLists({ groupBuys: [gb({ pickup_starts_at: "2026-12-07T22:30:00" })] }, NOW);
    expect(keys(today)).toEqual(["gb-g1"]);
  });

  it("done: fulfilled and cancelled group buys of the last 30 days, newest first, and the bag history", () => {
    const { today, done } = toolLists({
      groupBuys: [
        gb({ id: "old", status: "fulfilled", pickup_ends_at: "2026-10-01T10:00:00" }),
        gb({ id: "f", status: "fulfilled", pickup_ends_at: "2026-12-05T10:00:00" }),
        gb({ id: "c", status: "cancelled", pickup_ends_at: null, deadline: "2026-12-07T10:00:00" }),
      ],
      bagsHistory: [bag({ id: "h1", date: "2026-12-06", pickup_end: "2026-12-06T17:00:00Z" }), bag({ id: "hx", status: "cancelled" })],
    }, NOW);
    expect(today).toEqual([]);
    expect(keys(done)).toEqual(["gb-c", "bag-h1", "gb-f"]);
  });

  it("a group buy's own card on its screen", () => {
    expect(groupBuyHref("a b")).toBe("/producer/dashboard/group-buys?gb=a%20b");
  });
});
