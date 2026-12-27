import { beforeEach, describe, it, expect } from "vitest";
import { GUIDES_READ_KEY, readGuides, rememberGuide, suggestedGuides } from "@/lib/guide-suggestions";
import { dashboardGuideRows } from "@/lib/owner-guides";

/**
 * MEH-4467 — the guides the owner's search offers before she types: the tool
 * she is on, then what the shop lacks, then what fits what she sells.
 */
const HOME = "/producer/dashboard";
const keys = (shop, path = HOME) => suggestedGuides(shop, path).map((guide) => guide.key);
/** A shop with nothing missing. */
const FULL = {
  status: "approved", description: "לחם מחמצת שנאפה כל בוקר", images: [1, 2, 3], products: [1, 2],
  takes_site_orders: true, payment_info: { methods: ["bit"] }, reviews_count: 12,
};

describe("suggestedGuides", () => {
  it("each gap brings its guide first, and a filled gap does not", () => {
    for (const [gap, guide] of [
      [{ images: [1] }, "product_photography"],
      [{ description: "" }, "business_story"],
      [{ takes_site_orders: false }, "orders"],
      [{ payment_info: null }, "getting_paid"],
      [{ reviews_count: 0 }, "asking_for_reviews"],
    ]) {
      expect(keys({ ...FULL, ...gap })[0]).toBe(guide);
      expect(keys(FULL)).not.toContain(guide);
    }
  });

  it("a shop with nothing missing gets what fits what it sells", () => {
    expect(keys(FULL)).toEqual(["product_pricing", "seasonal_calendar", "getting_found"]);
  });

  it("a workshop host with no products is not sent to price, take orders or photograph them", () => {
    const host = keys({ ...FULL, products: [], takes_site_orders: false, payment_info: null, owner_experiences_count: 2 });
    expect(host).toHaveLength(3);
    for (const guide of ["product_pricing", "seasonal_calendar", "orders", "getting_paid"]) expect(host).not.toContain(guide);
  });

  it("no products and no workshop yet: how to publish one", () => {
    expect(keys({ ...FULL, products: [] })[0]).toBe("events_workshops");
  });

  it("a shop waiting for approval is not asked to collect reviews", () => {
    expect(keys({ ...FULL, status: "pending", reviews_count: 0 })).not.toContain("asking_for_reviews");
  });

  it("on a tool's screens its own guide leads, once", () => {
    expect(keys({ ...FULL, images: [] }, `${HOME}/group-buys/new`).slice(0, 2)).toEqual(["group_buys", "product_photography"]);
    const reviews = keys({ ...FULL, reviews_count: 0 }, `${HOME}/reviews`);
    expect(reviews.filter((guide) => guide === "asking_for_reviews")).toHaveLength(1);
  });

  it("an unread shop gets three guides that fit everyone", () => {
    expect(keys(undefined)).toEqual(["getting_found", "customer_messages", "whatsapp_replies"]);
  });

  it("an opened guide gives its place to the next one; with all opened there is none", () => {
    const href = (key) => dashboardGuideRows().find((row) => row.key === key).href;
    const shop = { ...FULL, images: [] };
    expect(keys(shop)[0]).toBe("product_photography");
    const next = suggestedGuides(shop, HOME, [href("product_photography")]).map((guide) => guide.key);
    expect(next).toEqual(["product_pricing", "seasonal_calendar", "getting_found"]);
    expect(suggestedGuides(shop, HOME, dashboardGuideRows().map((row) => row.href))).toEqual([]);
  });
});

describe("rememberGuide", () => {
  beforeEach(() => localStorage.clear());

  it("keeps each opened guide once, and nothing that is not a guide", () => {
    const [first, second] = dashboardGuideRows().map((row) => row.href);
    for (const path of [first, first, second, "/producers", "/about/for-businesses/guides"]) rememberGuide(path);
    expect(readGuides()).toEqual([first, second]);
  });

  it("a broken value reads as nothing opened", () => {
    for (const bad of ["{", "7", "null"]) {
      localStorage.setItem(GUIDES_READ_KEY, bad);
      expect(readGuides()).toEqual([]);
    }
  });
});
