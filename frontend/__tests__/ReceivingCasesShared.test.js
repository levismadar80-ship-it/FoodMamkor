/**
 * MEH-4467: the browser and the server agree on whether a page says how
 * customers get what the business sells. tests/test_meh4467_receiving_gate.py
 * reads the same file, so a change on one side fails on the other.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  MISSING_LOCATION,
  MISSING_RECEIVING,
  declaresReceiving,
  receivingAnchor,
  submissionMissingItems,
} from "@/lib/submission-gate";
import { ANCHOR_TO_KEY } from "@/lib/dashboard-edit-anchors";

// A fixture, not source text: the same cases the backend test reads.
const { cases } = JSON.parse(readFileSync(resolve(__dirname, "../../tests/fixtures/receiving_cases.json"), "utf8"));

const page = ({ products, workshops, delivery_cities, locations, ...rest }) => ({
  ...rest,
  products: Array.from({ length: products }, (_, id) => ({ id })),
  owner_experiences_count: workshops,
  delivery_areas: delivery_cities.map((city) => ({ city })),
  locations: locations.map((loc) => ({ city: "חיפה", ...loc })),
});

describe("how customers receive the goods: one rule in the browser and the server", () => {
  it.each(cases.map((c) => [c.name, c]))("%s", (_name, c) => {
    expect(declaresReceiving(page(c.producer))).toBe(c.declares);
  });
});

describe("what the owner is told", () => {
  const silent = {
    has_physical_location: true,
    locations: [{ kind: "branch", is_primary: true, lat: 32.8, lng: 35, opening_hours: null }],
    products: [{ id: 1 }],
  };

  it("a place with no hours: this row, and not the location row", () => {
    const missing = submissionMissingItems(silent);
    expect(missing).toContain(MISSING_RECEIVING);
    expect(missing).not.toContain(MISSING_LOCATION);
  });

  it("delivery only with no city: the location row alone", () => {
    const missing = submissionMissingItems({ ...silent, has_physical_location: false, offers_delivery: true, locations: [] });
    expect(missing).toContain(MISSING_LOCATION);
    expect(missing).not.toContain(MISSING_RECEIVING);
  });

  it("the link opens the card that holds the missing answer", () => {
    expect(receivingAnchor(silent)).toBe("hours");
    expect(receivingAnchor({ ...silent, offers_delivery: true })).toBe("delivery");
    expect(ANCHOR_TO_KEY).toMatchObject({ hours: "hours", delivery: "delivery" });
  });
});
