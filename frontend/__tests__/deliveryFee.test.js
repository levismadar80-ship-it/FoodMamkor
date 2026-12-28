import { describe, it, expect } from "vitest";
import { resolveDeliveryFee, resolveDeliveryMinimum, slimCardList } from "@/lib/delivery-fee";
import { ProducerListSchema } from "@/lib/schemas";

// MEH-2602 — card and business page read ONE fee. The staging sweep found the
// card «25₪» beside the page «מ-20₪» for the same business.
describe("resolveDeliveryFee", () => {
  it("varying effective fees → the cheapest, as a 'from' price", () => {
    // The staging case: one area overrides to 20, the others inherit 25.
    const areas = [{ delivery_fee: 20 }, { delivery_fee: null }, {}];
    expect(resolveDeliveryFee(25, areas)).toEqual({ fee: 20, from: true });
  });

  it("every area agrees → that value, not the producer rate", () => {
    expect(resolveDeliveryFee(25, [{ delivery_fee: 20 }, { delivery_fee: 20 }])).toEqual({
      fee: 20,
      from: false,
    });
  });

  it("no areas → the producer rate", () => {
    expect(resolveDeliveryFee(25, [])).toEqual({ fee: 25, from: false });
  });

  it("a free area is a fee of 0, not an absence", () => {
    expect(resolveDeliveryFee(25, [{ delivery_fee: 0 }, {}])).toEqual({ fee: 0, from: true });
  });

  // MEH-3968: a fee stated for SOME areas only is not a fee for all of them.
  it("one free area, others with no stated fee → null, never a blanket 0", () => {
    expect(resolveDeliveryFee(null, [{ delivery_fee: 0 }, {}, { delivery_fee: null }])).toEqual({
      fee: null,
      from: false,
    });
  });

  it("one priced area, others with no stated fee → null, never that price for all", () => {
    expect(resolveDeliveryFee(null, [{ delivery_fee: 20 }, {}])).toEqual({ fee: null, from: false });
  });

  it("nothing stated anywhere → null", () => {
    expect(resolveDeliveryFee(null, [{}, { delivery_fee: null }])).toEqual({
      fee: null,
      from: false,
    });
  });
});

describe("resolveDeliveryMinimum — one minimum for the whole business, or none on the card", () => {
  it.each([
    ["its own, no areas", { delivery_min_order: 150 }, 150],
    ["its own, areas that add nothing", { delivery_min_order: 150, delivery_areas: [{ min_order: null }, {}] }, 150],
    ["the same in every area", { delivery_areas: [{ min_order: 199 }, { min_order: 199 }] }, 199],
    ["in some areas only", { delivery_areas: [{ min_order: 199 }, {}] }, null],
    ["another one in one area", { delivery_min_order: 150, delivery_areas: [{ min_order: 200 }, {}] }, null],
    ["every area with its own instead", { delivery_min_order: 150, delivery_areas: [{ min_order: 200 }, { min_order: 200 }] }, 200],
    ["nationwide, a city with another one", { delivery_min_order: 100, delivery_nationwide: true, delivery_areas: [{ min_order: 300 }] }, null],
    ["nationwide, cities that add nothing", { delivery_min_order: 100, delivery_nationwide: true, delivery_areas: [{ min_order: null }] }, 100],
    ["a higher minimum for an order on the site", { delivery_min_order: 100, site_order_minimum_agorot: 15000 }, 150],
    ["a lower minimum for an order on the site", { delivery_min_order: 100, site_order_minimum_agorot: 5000 }, 100],
    ["cities that differ only under the site's own minimum", { delivery_areas: [{ min_order: 80 }, {}], site_order_minimum_agorot: 15000 }, 150],
    ["none, or zero", { delivery_min_order: 0, delivery_areas: null }, null],
    ["nothing stated", {}, null],
  ])("%s", (_name, producer, expected) => {
    expect(resolveDeliveryMinimum(producer)).toBe(expected);
    expect(resolveDeliveryMinimum(slimCardList([producer])[0])).toBe(expected);
    // Rows fetched in the browser pass the schema first, which drops what it does not know.
    expect(resolveDeliveryMinimum(ProducerListSchema.parse({ id: "1", name: "x", ...producer, delivery_areas: producer.delivery_areas ?? undefined }))).toBe(expected);
  });
});
