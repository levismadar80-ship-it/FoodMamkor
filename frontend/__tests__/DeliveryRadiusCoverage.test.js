import { describe, expect, it } from "vitest";
import { radiusCoverage } from "@/lib/delivery-radius-coverage";

// Public demo, not a merchant's registered point or anyone's home. Accuracy
// numbers are illustrative bounds, not measurements by the mapping provider.
const center = { lat: 32.8095506, lon: 34.9956831, accuracyMeters: 20 }; // MadaTech
const museum = { lat: 32.815133, lon: 34.992573, accuracyMeters: 20 }; // Haifa Museum of Art
const border = { lat: 32.8092469, lon: 34.9851203, accuracyMeters: 20 }; // Tikotin
const outside = { lat: 32.8285363, lon: 34.9724917, accuracyMeters: 20 }; // Maritime Museum

describe("opt-in dispatch radius preview", () => {
  it("distinguishes covered interior, uncertain edge and outside for one city", () => {
    expect(radiusCoverage(center, museum, 1000)).toMatchObject({ state: "inside" });
    expect(radiusCoverage(center, border, 1000)).toMatchObject({ state: "edge" });
    expect(radiusCoverage(center, outside, 1000)).toMatchObject({ state: "outside" });
  });

  it("does not silently turn poorer location accuracy into coverage", () => {
    expect(radiusCoverage(center, { ...museum, accuracyMeters: null }, 1000).state).toBe("unknown");
    expect(radiusCoverage({ ...center, accuracyMeters: 0 }, museum, 1000).state).toBe("unknown");
    expect(radiusCoverage(center, { ...museum, accuracyMeters: 650 }, 1000).state).toBe("edge");
  });

  it("requires a valid point and a bounded pilot radius", () => {
    expect(radiusCoverage(center, { ...museum, lat: 91 }, 1000)).toEqual({ state: "unknown", distanceMeters: null });
    expect(radiusCoverage(null, museum, 1000).state).toBe("unknown");
    expect(radiusCoverage(center, museum, Infinity).state).toBe("unknown");
    expect(radiusCoverage(center, museum, 0).state).toBe("unknown");
    expect(radiusCoverage(center, museum, 50001).state).toBe("unknown");
  });

  it("keeps threshold equality at review rather than rounding it into eligibility", () => {
    const { distanceMeters } = radiusCoverage(center, museum, 1000);
    expect(radiusCoverage(center, museum, distanceMeters + 80).state).toBe("edge");
  });

  it("calculates shortest distance across the longitude seam", () => {
    const result = radiusCoverage(
      { lat: 0, lon: 179.999, accuracyMeters: 4 },
      { lat: 0, lon: -179.999, accuracyMeters: 4 }, 500,
    );
    expect(result.state).toBe("inside");
    expect(Math.round(result.distanceMeters)).toBe(222);
  });
});
