// MEH-4443: dates on the market's own pages are formatted with MARKET.locale.
// Israel ("he-IL") is covered by the existing format-date / rescue tests; here
// a market with another tag proves the formatters read the table, not a literal.
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/site-region", async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, MARKET: { ...real.MARKET, locale: "en-GB" } };
});

const { formatEventDate, formatDate } = await import("@/lib/format-date");
const { dayLabel } = await import("@/lib/product-orders");

// 2026-11-20 is a Friday.
describe("date formatting follows MARKET.locale", () => {
  it("formatEventDate on a /he page uses the market tag", () => {
    expect(formatEventDate("2026-11-20", "he")).toMatch(/^Friday,? 20 November$/);
  });

  it("formatDate on a /he page uses the market tag", () => {
    expect(formatDate("2026-11-20T10:00:00Z", "he", "long")).toMatch(/November/);
  });

  it("the order sheet's day label uses the market tag", () => {
    expect(dayLabel("2026-11-20T10:00:00Z", "he")).toBe("Friday 20.11");
  });
});
