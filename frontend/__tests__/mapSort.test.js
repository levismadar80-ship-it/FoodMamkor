import { describe, it, expect } from "vitest";
import { sortProducers } from "@/app/[locale]/map/state/useMapFilters";

// Pure-function coverage for the /map sort dropdown's comparators (map-quality
// batch PR 2). Tel Aviv userLoc; distances: TLV ≈ 0km, Jerusalem ≈ 54km,
// Haifa ≈ 85km.
const userLoc = { lat: 32.0853, lng: 34.7818 };

// MEH-1938 chunk 5a: distance reads producer_locations rows; the lat/lng
// columns are kept on the fixtures and pin nothing on their own.
const at = (lat, lng) => [{ id: `loc-${lat}`, kind: "branch", is_primary: true, lat, lng }];
const tlv = { id: "tlv", name: "תל אביב", lat: 32.0853, lng: 34.7818, locations: at(32.0853, 34.7818), avg_rating: 3.5, reviews_count: 2 };
const jlm = { id: "jlm", name: "ירושלים", lat: 31.7683, lng: 35.2137, locations: at(31.7683, 35.2137), avg_rating: 4.8, reviews_count: 12 };
const haifa = { id: "haifa", name: "חיפה", lat: 32.794, lng: 34.9896, locations: at(32.794, 34.9896), avg_rating: 4.8, reviews_count: 3 };
const noCoords = { id: "nc", name: "בלי מיקום", lat: null, lng: null, locations: [], avg_rating: null, reviews_count: null };

const FEED = [jlm, noCoords, haifa, tlv]; // deliberate non-sorted feed order

describe("sortProducers — nearest", () => {
  it("orders by haversine distance ASC to userLoc, null-coords last", () => {
    const out = sortProducers(FEED, "nearest", userLoc);
    expect(out.map((p) => p.id)).toEqual(["tlv", "jlm", "haifa", "nc"]);
  });

  it("does not mutate the input array", () => {
    const input = [...FEED];
    sortProducers(input, "nearest", userLoc);
    expect(input.map((p) => p.id)).toEqual(FEED.map((p) => p.id));
  });

  it("degrades to feed order without a userLoc (option is disabled in the UI)", () => {
    expect(sortProducers(FEED, "nearest", null).map((p) => p.id)).toEqual(
      FEED.map((p) => p.id),
    );
  });
});

describe("sortProducers — rating", () => {
  it("orders by avg_rating DESC with reviews_count DESC tiebreak, null rating last", () => {
    const out = sortProducers(FEED, "rating", null);
    // jlm (4.8, 12) beats haifa (4.8, 3) on the tiebreak; null rating last
    expect(out.map((p) => p.id)).toEqual(["jlm", "haifa", "tlv", "nc"]);
  });

  it("MEH-2617: one 5.0 review does not outrank 4.8 from twelve; unreviewed stays last", () => {
    const one = { id: "one", avg_rating: 5.0, reviews_count: 1 };
    const many = { id: "many", avg_rating: 4.8, reviews_count: 12 };
    const low = { id: "low", avg_rating: 2.0, reviews_count: 3 };
    const none = { id: "none", avg_rating: 0, reviews_count: 0 };
    expect(sortProducers([none, one, low, many], "rating", null).map((p) => p.id)).toEqual([
      "many",
      "one",
      "low",
      "none",
    ]);
  });

  it("does not crash on all-null rating fields", () => {
    // MEH-2617: "rated" now also needs reviews_count >= 1 (as on the backend).
    const nulls = [{ id: "a" }, { id: "b", avg_rating: null }, { id: "c", avg_rating: 2, reviews_count: 1 }];
    expect(sortProducers(nulls, "rating", null).map((p) => p.id)).toEqual(["c", "a", "b"]);
  });
});

describe("sortProducers — newest", () => {
  it("orders by days_since_created ASC; a tie keeps feed order, a missing age goes last", () => {
    const rows = [
      { id: "none1" },
      { id: "old", days_since_created: 40 },
      { id: "new", days_since_created: 0 },
      { id: "none2", days_since_created: null },
      { id: "mid1", days_since_created: 7 },
      { id: "mid2", days_since_created: 7 },
    ];
    expect(sortProducers(rows, "newest", userLoc).map((p) => p.id)).toEqual([
      "new", "mid1", "mid2", "old", "none1", "none2",
    ]);
    expect(rows[0].id).toBe("none1");
  });
});

describe("sortProducers — daily", () => {
  it("keeps the feed's own order (the backend answers in the day's order)", () => {
    expect(sortProducers(FEED, "daily", userLoc)).toBe(FEED);
  });

  it("treats an unknown sort key as the feed order", () => {
    expect(sortProducers(FEED, "bogus", userLoc)).toBe(FEED);
  });
});

describe("sortProducers — degenerate inputs", () => {
  it("returns [] for a nullish list and short lists unchanged", () => {
    expect(sortProducers(null, "rating", null)).toEqual([]);
    expect(sortProducers(undefined, "nearest", userLoc)).toEqual([]);
    const one = [tlv];
    expect(sortProducers(one, "rating", null)).toBe(one);
  });
});
