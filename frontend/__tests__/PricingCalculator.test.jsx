/**
 * MEH-4124 — the pricing calculator in the «איך לתמחר מוצר» guide: the math
 * (lib/pricing-calculator.js) and the live result on screen.
 */
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import PricingCalculator from "@/components/PricingCalculator";
import { GuideBlocks } from "@/components/GuideArticle";
import { computeUnitPrice, parseCostInput, PRICING_EXAMPLE } from "@/lib/pricing-calculator";
import { quoteText } from "@/components/pricing/PricingSummary";

describe("computeUnitPrice", () => {
  it("the guide's jam jar: 9 + 4 + 15 min at 60/h = 28, +10% fixed +15% profit = 35", () => {
    const r = computeUnitPrice(PRICING_EXAMPLE);
    expect(r?.price).toBe(35);
    expect(r?.costPerUnit).toBe(28);
    expect(r?.total).toBeNull();
    expect(r?.parts).toEqual({ materials: 9, labour: 15, packaging: 4, overhead: 2.8, profit: 4.2, fee: 0, vat: 0 });
  });

  it("splits a batch: 120 ingredients and 90 min at 60/h for 12 cookies, 1 packaging, 50%", () => {
    const r = computeUnitPrice({
      ingredients: "120", units: "12", packaging: "1", minutes: "90", hourlyRate: "60", profitPct: "50",
    });
    // (120 + 90) / 12 + 1 = 18.5 cost; × 1.5 = 27.75
    expect(r?.costPerUnit).toBe(18.5);
    expect(r?.price).toBe(27.75);
  });

  it("waste spreads the batch over the units that sell: 20 units, 5% waste = 19", () => {
    const r = computeUnitPrice({ ingredients: "190", units: "20", wastePct: "5" });
    expect(r?.parts.materials).toBe(10);
    expect(r?.price).toBe(10);
  });

  it("the payment fee is taken off what she charges, so she still keeps the price before it", () => {
    // 98 / (1 − 2%) = 100; the fee part is 2
    const r = computeUnitPrice({ ingredients: "98", units: "1", feePct: "2" });
    expect(r?.price).toBe(100);
    expect(r?.parts.fee).toBe(2);
    expect(r?.parts.profit).toBe(0);
  });

  it("עוסק מורשה adds 18% VAT on top; עוסק פטור does not", () => {
    expect(computeUnitPrice({ ingredients: "100", units: "1", vat: true })?.price).toBe(118);
    expect(computeUnitPrice({ ingredients: "100", units: "1", vat: false })?.price).toBe(100);
  });

  it("an event order spreads one delivery charge over the quantity and gives the total", () => {
    // per unit 4 + 100/250 = 4.4; × 250 = 1100
    const r = computeUnitPrice({ ingredients: "4", units: "1", delivery: "100", quantity: "250", event: true });
    expect(r?.price).toBe(4.4);
    expect(r?.total).toBe(1100);
    expect(r?.quantity).toBe(250);
  });

  it("delivery counts only in an event order", () => {
    expect(computeUnitPrice({ ingredients: "4", units: "1", delivery: "100", quantity: "250" })?.price).toBe(4);
  });

  it("the parts always add up to the price shown", () => {
    const r = computeUnitPrice({
      ingredients: "37", units: "7", wastePct: "3", minutes: "41", hourlyRate: "53", packaging: "1.7",
      overheadPct: "11", profitPct: "23", feePct: "1.5", vat: true, event: true, delivery: "45", quantity: "33",
    });
    const sum = Object.values(r?.parts ?? {}).reduce((a, n) => a + n, 0);
    expect(Math.round(sum * 100) / 100).toBe(r?.price);
  });

  it("waste and fee stop at 90%, so a typo never divides by zero", () => {
    expect(Number.isFinite(computeUnitPrice({ ingredients: "10", units: "1", wastePct: "100", feePct: "100" })?.price)).toBe(true);
  });

  it("no price without a batch yield, or without a quantity in an event order; empty and negative costs count as 0", () => {
    expect(computeUnitPrice({ ...PRICING_EXAMPLE, units: "" })).toBeNull();
    expect(computeUnitPrice({ ...PRICING_EXAMPLE, units: "0" })).toBeNull();
    expect(computeUnitPrice({ ...PRICING_EXAMPLE, event: true, quantity: "" })).toBeNull();
    expect(computeUnitPrice({ units: "1", ingredients: "-5", packaging: "2,5" })?.price).toBe(2.5);
  });
});

function renderCalc(locale = "he", messages = he) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <PricingCalculator copy={messages.guides.pricing_calculator} />
    </NextIntlClientProvider>,
  );
}

describe("parseCostInput", () => {
  it.each([
    ["2,5", 2.5], ["2.5", 2.5], ["1,234", 1234], ["1,234.5", 1234.5], [" 12 ", 12], ["", 0],
  ])("%s → %s", (raw, n) => expect(parseCostInput(raw)).toBe(n));
  it.each(["abc", "1e3", "0x10", "1.2.3", "-5"])("%s is not a number", (raw) => {
    expect(Number.isNaN(parseCostInput(raw))).toBe(true);
  });
  it("a huge typo is capped, never ∞", () => {
    expect(Number.isFinite(computeUnitPrice({ ...PRICING_EXAMPLE, ingredients: "9".repeat(400) })?.price)).toBe(true);
  });
});

describe("PricingCalculator", () => {
  it("opens on the example's 35₪ and updates as a field changes", () => {
    renderCalc();
    expect(screen.getByTestId("pricing-result").textContent).toBe("35₪");
    fireEvent.change(screen.getByLabelText(he.guides.pricing_calculator.fields.profitPct.label), {
      target: { value: "40" },
    });
    expect(screen.getByTestId("pricing-result").textContent).toBe("42₪");
  });

  it("event mode asks for a quantity and shows the order total", () => {
    renderCalc();
    const c = he.guides.pricing_calculator;
    expect(screen.queryByTestId("pricing-total")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: c.mode.event }));
    fireEvent.change(screen.getByLabelText(c.fields.quantity.label), { target: { value: "250" } });
    // 35 per jar, no delivery yet: 250 × 35
    expect(screen.getByTestId("pricing-total").textContent).toBe("8,750₪");
    fireEvent.change(screen.getByLabelText(c.fields.delivery.label), { target: { value: "100" } });
    // (28 + 0.4) × 1.25 = 35.5
    expect(screen.getByTestId("pricing-result").textContent).toBe("35.5₪");
  });

  it("עוסק מורשה adds VAT to the price on screen", () => {
    renderCalc();
    fireEvent.click(screen.getByRole("radio", { name: he.guides.pricing_calculator.vat.licensed }));
    expect(screen.getByTestId("pricing-result").textContent).toBe("41.3₪");
  });

  it("the quote a customer gets has no emoji or exclamation mark, and names the total in an event", () => {
    const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v = {}) =>
      `${k}|${Object.values(v).join(",")}`;
    const r = computeUnitPrice({ ...PRICING_EXAMPLE, event: true, quantity: "10" });
    expect(quoteText(/** @type {any} */ (r), false, t)).toBe("quote.event|10,35₪,350₪");
    for (const q of Object.values(he.guides.pricing_calculator.quote)) {
      expect(q).not.toMatch(/[!\u{1F300}-\u{1FAFF}]/u);
    }
  });

  it("an empty batch yield shows the hint instead of a price", () => {
    renderCalc();
    fireEvent.change(screen.getByLabelText(he.guides.pricing_calculator.fields.units.label), {
      target: { value: "" },
    });
    expect(screen.queryByTestId("pricing-result")).toBeNull();
    expect(screen.getByText(he.guides.pricing_calculator.empty)).toBeTruthy();
  });

  it("a field that is not a number says so, and is marked invalid", () => {
    renderCalc();
    const field = screen.getByLabelText(he.guides.pricing_calculator.fields.minutes.label);
    fireEvent.change(field, { target: { value: "רבע שעה" } });
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(he.guides.pricing_calculator.invalid)).toBeTruthy();
  });

  it("en: labels and the empty hint come from en.json", () => {
    renderCalc("en", en);
    const units = screen.getByLabelText(en.guides.pricing_calculator.fields.units.label);
    fireEvent.change(units, { target: { value: "" } });
    expect(screen.getByText(en.guides.pricing_calculator.empty)).toBeTruthy();
    expect(screen.queryByText(he.guides.pricing_calculator.title)).toBeNull();
  });

  it("GuideArticle renders a `node` block in place", () => {
    render(<GuideBlocks blocks={[{ type: "p", text: "לפני" }, { type: "node", node: <span>NODE</span> }]} />);
    expect(screen.getByText("NODE")).toBeTruthy();
  });
});
