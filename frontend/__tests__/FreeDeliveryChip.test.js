/**
 * MEH-4074 — the «משלוח חינם» chip waits until one business has it, so the
 * filter panel does not show it and then take it away when the counts answer.
 * The cases are those of the server's ?free_delivery=true with no city asked
 * (backend services/listing_extra_filters.py free_delivery_condition).
 */
import { describe, it, expect } from "vitest";
import { slimCardList } from "@/lib/delivery-fee";
import { GATED_AXIS_PREDICATES, visibleAxisChips } from "@/lib/producer-filters";
import { ProducersResponseSchema } from "@/lib/schemas";
import ROW from "./fixtures/producer-list-row.json";

const free = GATED_AXIS_PREDICATES.free_delivery;
const area = (terms = {}) => ({ city: "חיפה", delivery_fee: null, free_delivery_above: null, ...terms });
const business = (terms = {}) => ({
  offers_delivery: true, delivery_nationwide: false, delivery_fee: null, free_delivery_above: null, delivery_areas: [], ...terms,
});

describe("MEH-4074 — who delivers free", () => {
  it.each([
    ["a city's fee is 0", { delivery_areas: [area(), area({ delivery_fee: 0 })] }],
    ["a city is free from a total", { delivery_fee: 30, delivery_areas: [area({ free_delivery_above: 250 })] }],
    ["the business's fee is 0 and the city states none", { delivery_fee: 0, delivery_areas: [area()] }],
    ["the business is free from a total", { free_delivery_above: 300, delivery_areas: [area({ delivery_fee: 20 })] }],
    ["nationwide, fee 0, no city rows", { delivery_nationwide: true, delivery_fee: 0 }],
    ["nationwide, free from a total", { delivery_nationwide: true, free_delivery_above: 300 }],
  ])("counts: %s", (_name, terms) => expect(free(business(terms))).toBe(true));

  it.each([
    ["nothing is stated", { delivery_areas: [area()] }],
    ["every city has a fee, over a business fee of 0", { delivery_fee: 0, delivery_areas: [area({ delivery_fee: 25 })] }],
    ["the terms reach no city and it is not nationwide", { delivery_fee: 0, free_delivery_above: 300 }],
    ["it does not deliver", { offers_delivery: false, delivery_fee: 0, delivery_areas: [area({ delivery_fee: 0 })] }],
    ["the row has no delivery cities field", { delivery_fee: 0, delivery_areas: undefined }],
  ])("does not count: %s", (_name, terms) => expect(free(business(terms))).toBe(false));
});

// The gate may count the server page's card rows, which keep one city per kind
// of terms (slimCardList), and it always counts rows the schema parsed.
it("a city's free total survives the card row and the parse", () => {
  const row = { ...ROW, ...business({ delivery_areas: [area({ delivery_fee: 30 }), area({ delivery_fee: 30, free_delivery_above: 250 })] }) };
  const [slim] = slimCardList([row]);
  const parsed = ProducersResponseSchema.parse([slim]);
  expect(free(parsed[0])).toBe(true);
});

describe("MEH-4074 — the chip", () => {
  const shown = (catalog, extra = {}) =>
    visibleAxisChips({ chips: [{ key: "free_delivery" }], catalog, status: "ready", complete: true, ...extra }).length === 1;
  const yes = business({ delivery_nationwide: true, delivery_fee: 0 });

  it.each([[0, false], [1, true], [30, true]])("%i businesses with it: offered = %s", (n, offered) => {
    expect(shown([business(), ...Array.from({ length: n }, () => yes)])).toBe(offered);
  });

  it("a visitor who has it on keeps it, so it can be switched off", () => {
    expect(shown([business()], { chipState: { free_delivery: true } })).toBe(true);
  });

  it("waits while the catalog loads, and the server's count decides until then", () => {
    expect(shown(null, { status: "pending" })).toBe(false);
    expect(shown(null, { status: "pending", pendingCounts: { counts: { free_delivery: 1 }, complete: true } })).toBe(true);
    expect(shown(null, { status: "pending", pendingCounts: { counts: { free_delivery: 0 }, complete: true } })).toBe(false);
  });
});
