import { describe, it, expect, vi } from "vitest";
import { israelWeekNumber, selectFeaturedProducer, reachesPlace } from "@/lib/featured-producer";

// MEH-542: §10 "Meet a Producer" data source. Guards the recommended →
// editorial-object mapping and the no-recommended → null self-hide path.

const recommended = {
  id: "uuid-1",
  name: "Shikma Farm",
  city: "Kfar Vradim",
  slug: "havat-hashikma",
  is_recommended: true,
  short_description: "  Goat cheese from our farm  ",
  description: "  The farm story.  ",
  images: ["photo-1.jpg", "photo-2.jpg"],
  categories: [{ id: 3, name: "Cheese" }],
};

describe("selectFeaturedProducer", () => {
  it("maps the first eligible recommended producer to the editorial shape", () => {
    const result = selectFeaturedProducer([recommended]);
    expect(result).toEqual({
      id: "uuid-1",
      logo: null,
      name: "Shikma Farm",
      city: "Kfar Vradim",
      category: "Cheese",
      photo: "photo-1.jpg",
      quote: "Goat cheese from our farm", // trimmed
      href: "/havat-hashikma",
      handover: { delivery: null, pickupCity: null, morePickup: false },
    });
  });

  it("carries the business's logo for the band's round badge (22/12/2026)", () => {
    const result = selectFeaturedProducer([{ ...recommended, logo_url: "logo.jpg" }]);
    expect(result?.logo).toBe("logo.jpg");
  });

  it("never emits an attribution field (lives in the component meta line)", () => {
    const result = selectFeaturedProducer([recommended]);
    expect(result).not.toHaveProperty("attribution");
  });

  it("returns null when nothing is recommended and no business has a photo", () => {
    const plain = { ...recommended, is_recommended: false, images: [] };
    expect(selectFeaturedProducer([plain])).toBeNull();
  });

  // MEH-4406: no editor's pick → the block still shows a business, a
  // different one each Israel week, whatever order the rows loaded in.
  describe("weekly rotation without a recommended business", () => {
    const rows = ["c", "a", "b"].map((id) => ({
      ...recommended,
      id,
      slug: id,
      is_recommended: false,
      short_description: `Pick ${id}`,
    }));
    const sunday = new Date("2026-12-20T10:00:00Z"); // Sunday in Israel
    const nextSunday = new Date("2026-12-27T10:00:00Z");

    it("shows a business with a photo when none is recommended", () => {
      expect(selectFeaturedProducer(rows, sunday)).not.toBeNull();
    });

    it("picks the same business whatever the load order", () => {
      const reversed = [...rows].reverse();
      expect(selectFeaturedProducer(reversed, sunday).href).toBe(selectFeaturedProducer(rows, sunday).href);
    });

    it("moves to another business the next week", () => {
      expect(selectFeaturedProducer(rows, nextSunday).href).not.toBe(selectFeaturedProducer(rows, sunday).href);
    });

    it("keeps one business all week, Sunday to Saturday in Israel", () => {
      // Saturday 23:30 Israel = 21:30 UTC, still the same week.
      const saturdayNight = new Date("2026-12-26T21:30:00Z");
      expect(selectFeaturedProducer(rows, saturdayNight).href).toBe(selectFeaturedProducer(rows, sunday).href);
      expect(israelWeekNumber(saturdayNight)).toBe(israelWeekNumber(sunday));
      expect(israelWeekNumber(nextSunday)).toBe(israelWeekNumber(sunday) + 1);
    });

    it("skips businesses without a photo", () => {
      const noPhoto = rows.map((row) => (row.id === "a" ? row : { ...row, images: [] }));
      expect(selectFeaturedProducer(noPhoto, sunday).href).toBe("/a");
    });

    it("passes over a business the grid's first screen already shows, for the next one", () => {
      const many = Array.from({ length: 15 }, (_, i) => ({ ...rows[0], id: `p${String(i).padStart(2, "0")}`, slug: `p${i}` }));
      const weeks = Array.from({ length: 15 }, (_, i) => new Date(sunday.getTime() + i * 7 * 86_400_000));
      const picks = weeks.map((week) => selectFeaturedProducer(many, week).id);
      expect([...new Set(picks)].sort()).toEqual(["p12", "p13", "p14"]);
    });

    it("a recommended business still wins over the rotation", () => {
      const picked = { ...rows[0], id: "z", slug: "z", is_recommended: true, short_description: "Editors" };
      expect(selectFeaturedProducer([...rows, picked], sunday).href).toBe("/z");
    });
  });

  it("returns null when the recommended producer has no usable short_description", () => {
    const blank = { ...recommended, short_description: "   " };
    const missing = { ...recommended, short_description: null };
    expect(selectFeaturedProducer([blank])).toBeNull();
    expect(selectFeaturedProducer([missing])).toBeNull();
  });

  it("skips recommended-but-unusable rows and picks the eligible one", () => {
    const skip = { ...recommended, id: "uuid-skip", short_description: "" };
    const pick = { ...recommended, id: "uuid-pick", slug: "second", short_description: "Valid tagline" };
    const result = selectFeaturedProducer([skip, pick]);
    expect(result.href).toBe("/second");
    expect(result.quote).toBe("Valid tagline");
  });

  // MEH-1484: among several eligible recommended producers, feature the newest
  // (smallest days_since_created), so curating a new pick rotates the module.
  it("picks the newest recommended producer by days_since_created", () => {
    const older = { ...recommended, id: "old", slug: "old", days_since_created: 40, short_description: "Older pick" };
    const newer = { ...recommended, id: "new", slug: "new", days_since_created: 3, short_description: "Newer pick" };
    const mid = { ...recommended, id: "mid", slug: "mid", days_since_created: 20, short_description: "Mid pick" };
    const result = selectFeaturedProducer([older, newer, mid]);
    expect(result.href).toBe("/new");
    expect(result.quote).toBe("Newer pick");
  });

  it("falls back to stable load order on same-day ties", () => {
    const a = { ...recommended, id: "a", slug: "a", days_since_created: 10, short_description: "A" };
    const b = { ...recommended, id: "b", slug: "b", days_since_created: 10, short_description: "B" };
    expect(selectFeaturedProducer([a, b]).href).toBe("/a"); // first loaded wins the tie
  });

  it("sinks rows missing days_since_created below dated ones", () => {
    const noDay = { ...recommended, id: "n", slug: "n", short_description: "N" }; // undefined key
    const withDay = { ...recommended, id: "w", slug: "w", days_since_created: 99, short_description: "W" };
    // even though noDay loads first, the dated row is treated as newer-known and wins
    expect(selectFeaturedProducer([noDay, withDay]).href).toBe("/w");
  });

  it("falls back to the UUID route when the producer has no slug", () => {
    const noSlug = { ...recommended, slug: null };
    expect(selectFeaturedProducer([noSlug]).href).toBe("/producer/uuid-1");
  });

  it("leaves photo/category undefined-safe when absent", () => {
    const sparse = {
      id: "uuid-2",
      name: "Morning Bakery",
      slug: "boker",
      is_recommended: true,
      short_description: "Sourdough bread",
    };
    const result = selectFeaturedProducer([sparse]);
    expect(result.photo).toBeUndefined();
    expect(result.category).toBeUndefined();
    expect(result).not.toHaveProperty("story"); // MEH-2441: not mapped
    expect(result.quote).toBe("Sourdough bread");
  });

  it("is null-safe on empty / nullish input", () => {
    expect(selectFeaturedProducer([])).toBeNull();
    expect(selectFeaturedProducer(null)).toBeNull();
  });
});

// 22/12/2026 (Sapir's decision card): the band says how a buyer gets the food.
describe("handover facts", () => {
  /** @param {object} over @param {string|null} [city] */
  const facts = (over, city = null) => selectFeaturedProducer([{ ...recommended, ...over }], undefined, city)?.handover;
  const pickup = (city) => ({ kind: "pickup", city });

  it("says nationwide only when no city is excluded", () => {
    const row = { delivers: true, delivery_nationwide: true };
    expect(facts(row)?.delivery).toBe("nationwide");
    expect(facts({ ...row, delivery_excluded_cities: ["חיפה"] })?.delivery).toBe("some");
    expect(facts({ delivers: true })?.delivery).toBe("some");
  });

  it("reads the pickup city off the pickup rows, not the business's own city", () => {
    const row = { city: "חולון", locations: [{ kind: "branch", city: "חולון" }, pickup("באר שבע")] };
    expect(facts(row)).toMatchObject({ pickupCity: "באר שבע", morePickup: false });
  });

  it("prefers the visitor's city, then the business's own", () => {
    const row = { city: "גאולים", locations: [pickup("עלי"), pickup("גאולים"), pickup("ירושלים")] };
    expect(facts(row, "ירושלים")).toMatchObject({ pickupCity: "ירושלים", morePickup: true });
    expect(facts(row, "אילת")?.pickupCity).toBe("גאולים");
  });
});

describe("reachesPlace: can she get food from this business", () => {
  const HAIFA = { lat: 32.8, lng: 35 };
  const near = (/** @type {object} */ over) => reachesPlace({ ...over }, { geo: HAIFA, radiusKm: 30 });
  const inHaifa = (/** @type {object} */ over) => reachesPlace({ ...over }, { city: "חיפה" });
  const branch = { kind: "branch", city: "חיפה", ...HAIFA };
  const farPickup = { kind: "pickup", city: "באר שבע", lat: 31.25, lng: 34.8 };

  it("city: delivery, or pickup in that city; not a shop there that hands over elsewhere", () => {
    expect(inHaifa({ delivers: true })).toBe(true);
    expect(inHaifa({ offers_pickup: true, locations: [farPickup, { kind: "pickup", city: "חיפה" }] })).toBe(true);
    expect(inHaifa({ offers_pickup: true, locations: [branch, farPickup] })).toBe(false);
    expect(inHaifa({ locations: [branch] })).toBe(false);
  });

  it("city: two spellings of one city match", () => {
    const row = { offers_pickup: true, locations: [{ kind: "pickup", city: "קריית גת" }] };
    expect(reachesPlace(row, { city: "קרית גת" })).toBe(true);
  });

  it("near me: a near pickup point or delivery everywhere; not a near branch with far pickup or partial delivery", () => {
    expect(near({ offers_pickup: true, locations: [{ kind: "market_stand", city: "עכו", lat: 32.92, lng: 35.07 }] })).toBe(true);
    expect(near({ delivers: true, delivery_nationwide: true })).toBe(true);
    expect(near({ delivers: true, delivery_nationwide: true, delivery_excluded_cities: ["חיפה"] })).toBe(false);
    expect(near({ delivers: true, offers_pickup: true, locations: [branch, farPickup] })).toBe(false);
    expect(near({ offers_pickup: true, locations: [{ kind: "pickup", city: "חיפה", lat: null, lng: null }] })).toBe(false);
  });
});

describe("no list yet (MEH-4825)", () => {
  // The home page is prerendered. A clock read there makes Next render the page
  // on every visit, and this is what the browser body calls when the server got
  // no list.
  it.each([null, undefined, [], [{ id: "a", short_description: "" }]])("%j does not read the clock", (rows) => {
    vi.stubGlobal("Date", class { constructor() { throw new Error("clock read"); } });
    try {
      expect(selectFeaturedProducer(rows)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
