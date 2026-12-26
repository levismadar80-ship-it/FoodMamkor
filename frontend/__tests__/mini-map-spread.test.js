/**
 * MEH-953 follow-up (23/12/2026): on a business's own map no pin covers
 * another. The points are the ten of the staging demo business «רוח השדה»,
 * two of them on the same spot, projected by Leaflet itself.
 */
import { describe, it, expect } from "vitest";
import L from "leaflet";
import { spreadPins } from "@/lib/mini-map-spread";

const SHOP = [32.5732, 34.9519];
const PICKUPS = [
  [32.5748, 34.9536], [32.57, 34.95], [32.5769, 34.9548], [32.57, 34.96], [32.5801, 34.9491],
  [32.5726, 34.9575], [32.57, 34.95], [32.5758, 34.9507], [32.5703, 34.9543],
];

const at = (zoom) =>
  [SHOP, ...PICKUPS].map((point, i) => {
    const { x, y } = L.CRS.EPSG3857.latLngToPoint(L.latLng(point), zoom);
    return { x, y, size: i === 0 ? 32 : 24 };
  });

const drawn = (pins) => {
  const moves = spreadPins(pins);
  return pins.map((pin, i) => ({ ...pin, x: pin.x + moves[i].dx, y: pin.y + moves[i].dy }));
};

const coveredPairs = (pins) => {
  let pairs = 0;
  pins.forEach((a, i) =>
    pins.slice(i + 1).forEach((b) => {
      const clear = (a.size + b.size) / 2;
      if (Math.abs(a.x - b.x) < clear && Math.abs(a.y - b.y) < clear) pairs += 1;
    }),
  );
  return pairs;
};

describe("spreadPins", () => {
  it.each([8, 10, 12, 13, 14, 15, 16])("zoom %i: pins that cover each other are drawn apart", (zoom) => {
    const pins = at(zoom);
    // The two pickups on one spot cover each other at every zoom.
    expect(coveredPairs(pins)).toBeGreaterThan(0);
    expect(coveredPairs(drawn(pins))).toBe(0);
  });

  it("the business's own pin stays on its point", () => {
    expect(spreadPins(at(12))[0]).toEqual({ dx: 0, dy: 0 });
  });

  it("a pin with room is not moved", () => {
    const apart = [
      { x: 0, y: 0, size: 32 },
      { x: 60, y: 0, size: 24 },
    ];
    expect(spreadPins(apart)).toEqual([{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }]);
  });

  it("two pins on one spot: the second moves just clear of the first", () => {
    const [first, second] = spreadPins([
      { x: 0, y: 0, size: 24 },
      { x: 0, y: 0, size: 24 },
    ]);
    expect(first).toEqual({ dx: 0, dy: 0 });
    expect(Math.hypot(second.dx, second.dy)).toBeLessThan(32);
    expect(Math.max(Math.abs(second.dx), Math.abs(second.dy))).toBeGreaterThanOrEqual(24);
  });

  it("a pin at the edge moves inwards, not off the framed map", () => {
    // The last pin sits on the right edge, just right of its neighbour.
    const pins = [
      { x: -400, y: 0, size: 32 },
      { x: 390, y: 0, size: 32 },
      { x: 400, y: 0, size: 24 },
    ];
    expect(drawn(pins)[2].x).toBeLessThanOrEqual(416);
    expect(coveredPairs(drawn(pins))).toBe(0);
  });

  it("no pins and one pin", () => {
    expect(spreadPins([])).toEqual([]);
    expect(spreadPins([{ x: 5, y: 5, size: 32 }])).toEqual([{ dx: 0, dy: 0 }]);
  });
});
