/**
 * MEH-4000 — the «הזמנה במהמקור» chip (axis `site_orders`).
 *
 * Shown once ONE business in the loaded catalog takes orders on the site
 * (`takes_site_orders`, the same answer as the business page's «הוספה»), on
 * home, /producers and /map, and sent to the API as `?site_orders=true`.
 */
import { describe, it, expect } from "vitest";
import { FILTER_AXES, axisKeysFor, LISTING_CHIP_ORDER, MAP_CHIP_ORDER } from "@/lib/filter-taxonomy";
import { visibleGatedDietKeys, buildChipParams } from "@/lib/producer-filters";
import { SERVICE_CHIP_KEYS } from "@/lib/map-chips";
import he from "@/messages/he.json";

const takes = (n) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, takes_site_orders: true }));
const other = (n) => Array.from({ length: n }, (_, i) => ({ id: `o${i}`, takes_site_orders: false }));

describe("MEH-4000 — site_orders chip", () => {
  it("is hidden while no loaded business takes orders on the site", () => {
    expect(visibleGatedDietKeys(other(20))).not.toContain("site_orders");
    expect(visibleGatedDietKeys([])).not.toContain("site_orders");
  });

  it("shows once one business takes orders, and with many", () => {
    expect(visibleGatedDietKeys([...other(20), ...takes(1)])).toContain("site_orders");
    expect(visibleGatedDietKeys(takes(30))).toContain("site_orders");
  });

  it("stays visible while selected, even when the loaded list has none", () => {
    expect(visibleGatedDietKeys([], { site_orders: true })).toContain("site_orders");
  });

  it("is offered on all three surfaces and promoted into the service row", () => {
    expect(FILTER_AXES.site_orders.surfaces).toEqual(["home", "producers", "map"]);
    expect(axisKeysFor("home", LISTING_CHIP_ORDER)).toContain("site_orders");
    expect(axisKeysFor("producers", LISTING_CHIP_ORDER)).toContain("site_orders");
    expect(axisKeysFor("map", MAP_CHIP_ORDER)).toContain("site_orders");
    expect(SERVICE_CHIP_KEYS).toContain("site_orders");
  });

  it("sends ?site_orders=true only when selected", () => {
    expect(buildChipParams({ site_orders: true })).toMatchObject({ site_orders: true });
    expect(buildChipParams({ site_orders: false })).not.toHaveProperty("site_orders");
  });

  it("carries the copy Sapir approved word for word (29/11)", () => {
    expect(he.filter_axes.site_orders).toEqual({
      label: "הזמנה במהמקור",
      subtext: "בתי עסק שאפשר לשלוח להם הזמנה ישירות מעמוד בית העסק",
    });
  });
});
