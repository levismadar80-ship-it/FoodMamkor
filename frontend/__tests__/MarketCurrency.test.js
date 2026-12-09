/**
 * MEH-4468: formatPrice takes its sign and digit grouping from the market
 * (MARKET in lib/site-region.js), so another country is a row in REGIONS.
 * The Israeli outputs themselves are held by utils-phone-price.test.js.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/site-region", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    MARKET: { ...real.MARKET, currency: "EUR", currencySymbol: "€", locale: "de-DE" },
  };
});

const { formatPrice } = await import("@/lib/utils");

describe("formatPrice follows the market", () => {
  it("uses the market's sign", () => {
    expect(formatPrice(35)).toBe("35€");
  });
  it("uses the market's digit grouping", () => {
    // de-DE groups with «.» and marks decimals with «,»; he-IL would give «1,234.5».
    expect(formatPrice(1234.5)).toBe("1.234,5€");
  });
  it("keeps the canon's from and unit forms", () => {
    expect(formatPrice(35, { from: true })).toBe("מ-35€");
    expect(formatPrice(35, { unit: "יחידה" })).toBe("35€ / יחידה");
  });
});
