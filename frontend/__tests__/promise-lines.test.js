// MEH-4467: lines whose promise depends on the item: when the payment link
// opens (group with price tiers), and whether a new workshop is on the site.
import { describe, it, expect } from "vitest";
import { payLineKey } from "@/lib/payment-info";
import { publishedToastKey } from "@/lib/experience-toast";

const PREPAY = { timing: "advance", link: "https://payboxapp.page.link/abc" };

describe("payLineKey", () => {
  it("no prepay link: the plain line, tiers or not", () => {
    expect(payLineKey({}, null)).toBe("pay_line");
    expect(payLineKey({ price_tiers: [{}] }, null)).toBe("pay_line");
  });
  it("one fixed price: the link opens at the goal", () => {
    expect(payLineKey({ price_tiers: null }, PREPAY)).toBe("pay_line_prepay");
    expect(payLineKey({ price_tiers: [] }, PREPAY)).toBe("pay_line_prepay");
  });
  it("tiers or a big-buyer price: only once the price is final", () => {
    expect(payLineKey({ price_tiers: [{ min_units: 10 }] }, PREPAY)).toBe("pay_line_prepay_final");
    expect(payLineKey({ bulk_price_per_unit: "30.00" }, PREPAY)).toBe("pay_line_prepay_final");
  });
});

describe("publishedToastKey", () => {
  it("a public business: on the site now", () => {
    expect(publishedToastKey({ host: { producer_id: "1" } })).toBe("toast_published");
  });
  it("a business not up yet, or none: waits for it", () => {
    expect(publishedToastKey({ host: {} })).toBe("toast_waiting");
    expect(publishedToastKey(undefined)).toBe("toast_waiting");
  });
});
