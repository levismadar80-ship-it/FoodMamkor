import { describe, expect, it, vi } from "vitest";

const clock = vi.hoisted(() => vi.fn(() => "2026-12-10"));
vi.mock("@/lib/israel-date", async (load) => ({ ...(await load()), israelToday: clock }));

import { initOrderDate } from "@/components/OrderDateRow";
import { readDiscoveryScope } from "@/lib/filter-url";

/**
 * MEH-4074: a link with no date must not read the clock. /map is prerendered,
 * and a clock read there failed `next build` («Render in Browser») while every
 * unit test passed.
 */
describe("a link's date and the clock", () => {
  it("does not read the clock when the link has no date", () => {
    readDiscoveryScope(new URLSearchParams("has_delivery=true"));
    expect(initOrderDate(new URLSearchParams(""))).toBe("");
    expect(clock).not.toHaveBeenCalled();
  });

  it("reads it to drop a past date", () => {
    expect(initOrderDate(new URLSearchParams("available_on=2026-12-09"))).toBe("");
    expect(initOrderDate(new URLSearchParams("available_on=2026-12-11"))).toBe("2026-12-11");
    expect(clock).toHaveBeenCalled();
  });
});
