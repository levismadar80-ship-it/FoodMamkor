/**
 * MEH-2478 review #3726 — the group-buy Offer states facts a crawler can trust:
 *   - priceValidUntil is the deadline's ISRAEL date (the stored deadline is a
 *     naive UTC timestamp — 22:30 UTC on 1 Nov is already 2 Nov in Israel);
 *   - a full group buy (commits at max_participants) is SoldOut, never
 *     InStock — joining it is refused (group_buys.py «קבוצת הרכישה מלאה»);
 *   - a naive deadline is read as UTC whatever the runtime's time zone.
 */
import { describe, it, expect } from "vitest";
import { buildGroupBuyJsonLd } from "@/lib/seo";
import { groupBuyJoinState, isGroupBuyLive } from "@/lib/group-buy-join";

const NOW = new Date("2026-10-28T12:00:00Z");
const BASE = {
  id: "11111111-1111-1111-1111-111111111111",
  title: "רכש משותף",
  product_name: "שמן זית",
  price_per_unit_group: 60,
  status: "open",
  deadline: "2026-11-01T22:30:00",
  max_participants: 10,
  commits_count: 3,
};
const offerOf = (gb) =>
  buildGroupBuyJsonLd(gb, "he", NOW)["@graph"].find((n) => n["@type"] === "Product").offers;

describe("group-buy Offer facts", () => {
  it("priceValidUntil is the Israel calendar date of a naive-UTC deadline", () => {
    expect(offerOf(BASE).priceValidUntil).toBe("2026-11-02");
  });

  it("a full group buy is SoldOut", () => {
    expect(offerOf({ ...BASE, commits_count: 10 }).availability).toBe("https://schema.org/SoldOut");
  });

  it("control: room left and before the deadline → InStock", () => {
    expect(offerOf(BASE).availability).toBe("https://schema.org/InStock");
  });

  // MEH-3289: a funded group keeps taking joiners until it is full.
  it("funded with room → InStock; funded and full → SoldOut", () => {
    expect(offerOf({ ...BASE, status: "funded" }).availability).toBe("https://schema.org/InStock");
    expect(offerOf({ ...BASE, status: "funded", commits_count: 10 }).availability).toBe("https://schema.org/SoldOut");
  });

  it("fulfilled or cancelled → OutOfStock", () => {
    expect(offerOf({ ...BASE, status: "fulfilled" }).availability).toBe("https://schema.org/OutOfStock");
    expect(offerOf({ ...BASE, status: "cancelled" }).availability).toBe("https://schema.org/OutOfStock");
  });

  // MEH-4467: the page refuses a join here, so the offer must not say InStock.
  it("the last unit is taken → SoldOut; the business stopped joins → OutOfStock", () => {
    expect(offerOf({ ...BASE, units_left: 0 }).availability).toBe("https://schema.org/SoldOut");
    expect(offerOf({ ...BASE, joins_closed: true }).availability).toBe("https://schema.org/OutOfStock");
  });

  it.each([
    ["open", {}],
    ["open", { units_left: 1, joins_closed: false }],
    ["full", { commits_count: 9, outside_participants: 1 }],
    ["full", { units_left: 0 }],
    ["closed", { joins_closed: true, units_left: 0 }],
    ["ended", { joins_closed: true, deadline: "2026-10-28T11:30:00" }],
    ["ended", { status: "cancelled" }],
    ["ended", { deadline: null }],
  ])("join state %s for %o", (state, facts) => {
    expect(groupBuyJoinState({ ...BASE, ...facts }, NOW)).toBe(state);
  });

  it("a full or closed group stays live, so its page stays in the sitemap", () => {
    expect(isGroupBuyLive({ ...BASE, units_left: 0, joins_closed: true }, NOW)).toBe(true);
  });

  it("a naive deadline is UTC: 11:30 UTC is already past at 12:00 UTC", () => {
    expect(isGroupBuyLive({ ...BASE, deadline: "2026-10-28T11:30:00" }, NOW)).toBe(false);
    expect(isGroupBuyLive({ ...BASE, deadline: "2026-10-28T12:30:00" }, NOW)).toBe(true);
  });
});
