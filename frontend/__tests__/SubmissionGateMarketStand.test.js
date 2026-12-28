import { describe, it, expect } from "vitest";
import { submissionMissingItems } from "@/lib/submission-gate";
import { producerCompleteness } from "@/lib/producer-completeness";

/**
 * MEH-4423 (T9): the client mirror of submission_gate._has_location for a
 * business that sells only at a market stand. The dashboard checklist reads
 * this; it must agree with the server (tests/test_meh4423_market_stand_signup.py).
 */
const standOnly = (locations) => ({
  images: ["https://res.cloudinary.com/x/image/upload/a.jpg"],
  products: [{ id: 1 }],
  categories: [{ id: 1 }],
  phone_verified: true,
  owner_email_verified: true,
  has_physical_location: false,
  offers_delivery: false,
  partner_stores: [],
  sells_at_markets: true,
  city: "חיפה",
  phone: "0501234567",
  locations,
});

describe("MEH-4423 — a market stand is the location", () => {
  it("control: stand-only with no stand row is missing the location", () => {
    expect(submissionMissingItems(standOnly([]))).toEqual(["location"]);
  });

  it("a market_stand row with a town satisfies it", () => {
    const stand = { kind: "market_stand", city: "חיפה", label: "שוק האיכרים" };
    expect(submissionMissingItems(standOnly([stand]))).toEqual([]);
  });

  it("a pickup row does not stand in for a market stand", () => {
    const pickup = { kind: "pickup", city: "חיפה" };
    expect(submissionMissingItems(standOnly([pickup]))).toEqual(["location"]);
  });

  it("completeness does not ask a stand-only business for a pin", () => {
    expect(producerCompleteness(standOnly([])).missing).not.toContain("coords");
  });
});
