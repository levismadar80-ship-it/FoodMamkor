/**
 * MEH-4475 — the «פתוח בשבת» chip (axis `open_saturday`).
 *
 * Shown once ONE loaded business is open on Saturday (`open_saturday` on the
 * list row, backend services/open_saturday.py), on home, /producers and /map,
 * and sent to the API as `?open_saturday=true`.
 */
import { describe, it, expect } from "vitest";
import { FILTER_AXES, axisKeysFor, LISTING_CHIP_ORDER, MAP_CHIP_ORDER } from "@/lib/filter-taxonomy";
import { visibleGatedDietKeys, buildChipParams } from "@/lib/producer-filters";
import he from "@/messages/he.json";

const open = (n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, open_saturday: true }));
const closed = (n) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, open_saturday: false }));

describe("MEH-4475 — open_saturday chip", () => {
  it("is hidden while no loaded business is open on Saturday (0)", () => {
    expect(visibleGatedDietKeys(closed(20))).not.toContain("open_saturday");
    expect(visibleGatedDietKeys([])).not.toContain("open_saturday");
  });

  it("shows with one business (1) and with many", () => {
    expect(visibleGatedDietKeys([...closed(20), ...open(1)])).toContain("open_saturday");
    expect(visibleGatedDietKeys(open(30))).toContain("open_saturday");
  });

  it("stays visible while selected, even when the loaded list has none", () => {
    expect(visibleGatedDietKeys([], { open_saturday: true })).toContain("open_saturday");
  });

  it("is offered on all three surfaces, in the service group", () => {
    expect(FILTER_AXES.open_saturday.surfaces).toEqual(["home", "producers", "map"]);
    expect(FILTER_AXES.open_saturday.group).toBe("service");
    expect(axisKeysFor("home", LISTING_CHIP_ORDER)).toContain("open_saturday");
    expect(axisKeysFor("map", MAP_CHIP_ORDER)).toContain("open_saturday");
  });

  it("sends ?open_saturday=true only when selected", () => {
    expect(buildChipParams({ open_saturday: true })).toMatchObject({ open_saturday: true });
    expect(buildChipParams({ open_saturday: false })).not.toHaveProperty("open_saturday");
  });

  it("carries the label Sapir approved (08/12)", () => {
    expect(he.filter_axes.open_saturday).toEqual({ label: "פתוח בשבת" });
  });
});
