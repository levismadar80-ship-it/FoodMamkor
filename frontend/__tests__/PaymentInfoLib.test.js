/**
 * MEH-3035 — the payment lists. They are the server's (schemas.py), read from
 * the generated server-constants.json, which tests/test_shared_constants.py
 * keeps fresh; what is checked here is the serializer.
 */
import { describe, it, expect } from "vitest";
import { serializePaymentInfo, paymentStateFrom } from "@/lib/payment-info";

describe("payment-info lists (MEH-3035)", () => {
  it("round-trips a stored value and collapses empty to null", () => {
    const v = { methods: ["bit", "cash"], timing: "deposit", note: "מקדמה" };
    expect(serializePaymentInfo(paymentStateFrom(v))).toEqual(v);
    expect(serializePaymentInfo(paymentStateFrom(null))).toBeNull();
    expect(serializePaymentInfo({ methods: new Set(), timing: null, note: "   " })).toBeNull();
  });
});
