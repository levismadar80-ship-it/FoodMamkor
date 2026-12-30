/**
 * MEH-4124 — the pricing calculator in the «איך לתמחר מוצר» guide: the math
 * (lib/pricing-calculator.js) and the live result on screen.
 */
import { beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import PricingCalculator from "@/components/PricingCalculator";
import { GuideBlocks } from "@/components/GuideArticle";
import {
  computeUnitPrice,
  EXEMPT_DEALER_CEILING_ILS,
  EXEMPT_DEALER_CEILING_YEAR,
  parseCostInput,
  PRICING_EXAMPLE,
  roundUpPrice,
} from "@/lib/pricing-calculator";
import { quoteText } from "@/components/pricing/PricingSummary";
import { pricingCalculatorCopy } from "@/lib/pricing-calculator-copy";

const calculatorCopy = (messages) => pricingCalculatorCopy(messages.guides.pricing_calculator, messages.settings.products.form);

/** A field that may stay empty says so in its label. */
const mayBeEmpty = (/** @type {string} */ label) => `${label} ${he.common.optional_suffix}`;

// What one test types is kept in the browser, and must not meet the next one.
beforeEach(() => localStorage.clear());

describe("roundUpPrice — a price that fits a price tag (10/12)", () => {
  // Real prices from the site: Fischgrund bread 25.21 (sells at 25),
  // Yamit muffins 53.13 (sells at 50), Lior rolls 82.5.
  it.each([[25.21, 26], [53.13, 55], [82.5, 85], [130.4, 135], [212.3, 220], [12, 12], [55, 55], [0.4, 1]])("%s → %s", (p, r) => {
    expect(roundUpPrice(p)).toBe(r);
  });
  it("never goes below the price, and moves it by less than one step", () => {
    // Prices come out of round2, so walk them in agorot.
    for (let c = 1; c < 60000; c += 37) {
      const p = c / 100;
      const r = roundUpPrice(p);
      const step = p < 50 ? 1 : p < 200 ? 5 : 10;
      expect(r).toBeGreaterThanOrEqual(p);
      expect(r - p).toBeLessThan(step);
    }
  });
});

describe("selling by weight (10/12)", () => {
  // Real case: jam by the kilo, 2.5 kg from 60 ₪ of fruit and sugar.
  const c = /** @type {any} */ (calculatorCopy(he));
  const jam = { ingredients: "60", units: "2.5", minutes: "120", hourlyRate: "60", packaging: "0", overheadPct: "10", profitPct: "25" };
  it("2.5 kilos from a batch gives a price per kilo", () => {
    const r = computeUnitPrice({ ...jam, byWeight: true });
    expect(r?.parts.materials).toBe(24);
    expect(r?.price).toBe(97.2);
    expect(r?.byWeight).toBe(true);
  });
  it("by weight ignores a pack size, and an order of 1.5 kilos is not cut to 1", () => {
    const r = computeUnitPrice({ ...jam, byWeight: true, packSize: "6", event: true, quantity: "1.5" });
    expect(r?.price).toBe(97.2);
    expect(r?.perUnit).toBeNull();
    expect(r?.total).toBe(145.8);
  });
  it("the screen says kilo everywhere once «לפי משקל» is picked", () => {
    renderCalc();
    fireEvent.click(screen.getByRole("radio", { name: c.sell.kg }));
    expect(screen.getByLabelText(c.fields_kg.units.label)).toBeTruthy();
    expect(screen.queryByLabelText(mayBeEmpty(c.fields.packSize.label))).toBeNull();
    expect(screen.getByText(c.result_label_kg)).toBeTruthy();
    expect(screen.getByText(c.summary_title_kg)).toBeTruthy();
    expect(quoteText(/** @type {any} */ ({ price: 97.2, total: null, perUnit: null, byWeight: true }), false, (k, v) => `${k}:${v?.price}`)).toBe("quote.kg:97.20\u00A0₪");
  });
});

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

  it("with VAT and a fee together, the fee is on the gross price and she still keeps the pre-fee amount + VAT", () => {
    // 100 × 1.18 / 0.98 = 120.41; 2% of 120.41 = 2.41 → 120.41 − 2.41 = 118 = 100 + 18 VAT
    const r = computeUnitPrice({ ingredients: "100", units: "1", feePct: "2", vat: true });
    expect(r?.price).toBe(120.41);
    expect(r?.parts.vat).toBe(18);
    expect(r?.parts.fee).toBe(2.41);
  });

  it("delivery is a pass-through: fixed costs and profit are not added on it", () => {
    // 4 × 1.5 = 6, + 100/250 = 0.4 → 6.4 (not 4.4 × 1.5 = 6.6)
    const r = computeUnitPrice({ ingredients: "4", units: "1", profitPct: "50", delivery: "100", quantity: "250", event: true });
    expect(r?.price).toBe(6.4);
  });

  it("profit 0% never shows a negative profit row: a rounding agora goes to materials", () => {
    for (let n = 1; n <= 60; n++) {
      const r = computeUnitPrice({ ingredients: String(n * 0.37), units: "7", overheadPct: "13", feePct: "1.7", vat: true });
      expect(r?.parts.profit).toBeGreaterThanOrEqual(0);
      const sum = Object.values(r?.parts ?? {}).reduce((a, x) => a + x, 0);
      expect(Math.round(sum * 100) / 100).toBe(r?.price);
    }
  });

  it("an event of one unit or a fractional quantity", () => {
    expect(computeUnitPrice({ ingredients: "10", units: "1", quantity: "1", event: true })?.total).toBe(10);
    expect(computeUnitPrice({ ingredients: "10", units: "1", quantity: "2.7", event: true })?.quantity).toBe(2);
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
    // 10 / (1 − 0.9) = 100; / (1 − 0.9) = 1000
    expect(computeUnitPrice({ ingredients: "10", units: "1", wastePct: "100", feePct: "100" })?.price).toBe(1000);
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
      <PricingCalculator copy={calculatorCopy(messages)} />
    </NextIntlClientProvider>,
  );
}

describe("computeUnitPrice: a pack (10/12)", () => {
  // A real product on the site: a box of 6 muffins (yamit-desserts, 50₪).
  // 30₪ of ingredients and 45 min at 60/h make 12; the box costs 5.
  const muffins = { ingredients: "30", units: "12", minutes: "45", hourlyRate: "60", packaging: "5", overheadPct: "10", profitPct: "15", packSize: "6" };

  it("prices the box: 6 × (2.5 + 3.75) + 5 = 42.5 cost, +25% = 53.13, 8.86 a muffin", () => {
    const r = computeUnitPrice(muffins);
    expect(r?.costPerUnit).toBe(42.5);
    expect(r?.price).toBe(53.13);
    expect(r?.perUnit).toBe(8.86);
    expect(r?.parts.packaging).toBe(5);
  });

  it("packSize 1, empty or 0 is the old per-unit price, with no per-unit line", () => {
    for (const packSize of ["1", "", "0"]) {
      const r = computeUnitPrice({ ...PRICING_EXAMPLE, packSize });
      expect([r?.price, r?.perUnit, r?.packSize]).toEqual([35, null, 1]);
    }
  });

  it("an event of packs counts packs: 3 boxes and 30₪ delivery", () => {
    const r = computeUnitPrice({ ...muffins, event: true, quantity: "3", delivery: "30" });
    expect(r?.price).toBe(63.13);
    expect(r?.total).toBe(189.39);
  });

  it("a pack stops at 1,000 units, so a typo never prices a billion-unit box", () => {
    expect(computeUnitPrice({ ...PRICING_EXAMPLE, packSize: "99999999" })?.packSize).toBe(1000);
  });

  it("fee 0% shows no «דמי סליקה» row from a rounding agora", () => {
    expect(computeUnitPrice(muffins)?.parts.fee).toBe(0);
  });
});

describe("parseCostInput", () => {
  it.each([
    ["2,5", 2.5], ["2.5", 2.5], ["0,500", 0.5], ["0,250", 0.25], ["1,234", 1234], ["1,234.5", 1234.5], [" 12 ", 12], ["", 0],
  ])("%s → %s", (raw, n) => expect(parseCostInput(raw)).toBe(n));
  it.each(["abc", "1e3", "0x10", "1.2.3", "-5"])("%s is not a number", (raw) => {
    expect(Number.isNaN(parseCostInput(raw))).toBe(true);
  });
  it("a huge typo is capped, never ∞", () => {
    expect(Number.isFinite(computeUnitPrice({ ...PRICING_EXAMPLE, ingredients: "9".repeat(400) })?.price)).toBe(true);
  });
});

describe("PricingCalculator", () => {
  it("the עוסק פטור line shows the ceiling and its year from the constants (MEH-3739)", () => {
    const { container } = renderCalc();
    const line = [...container.querySelectorAll("p")].find((p) => p.textContent?.includes("עוסק פטור לא גובה"));
    expect(line?.textContent).toContain(`עד מחזור של ${EXEMPT_DEALER_CEILING_ILS.toLocaleString("en-US")}\u00A0₪ בשנה, נכון ל-${EXEMPT_DEALER_CEILING_YEAR}`);
    expect(line?.textContent).not.toContain("{");
  });

  it("opens on the example's 35₪ and updates as a field changes", () => {
    renderCalc();
    expect(screen.getByTestId("pricing-result").textContent).toBe("35\u00A0₪");
    fireEvent.change(screen.getByLabelText(calculatorCopy(he).fields.profitPct.label), {
      target: { value: "40" },
    });
    expect(screen.getByTestId("pricing-result").textContent).toBe("42\u00A0₪");
  });

  it("a pack: the bar says «למארז של 6» and the price of one unit, the packaging field is per pack", () => {
    renderCalc();
    const P = calculatorCopy(he);
    fireEvent.change(screen.getByLabelText(mayBeEmpty(P.fields.packSize.label)), { target: { value: "6" } });
    expect(screen.getByText("מחיר מומלץ למארז של 6")).toBeInTheDocument();
    // 6 × (9 + 15) + 4 = 148, +25% = 185
    expect(screen.getByTestId("pricing-result").textContent).toBe("185\u00A0₪");
    expect(screen.getByTestId("pricing-per-unit").textContent).toBe("יחידה אחת: 30.83\u00A0₪");
    expect(screen.getByLabelText(P.fields_pack.packaging.label)).toHaveValue("4");
    expect(screen.getByTestId("pricing-step-packaging")).toHaveTextContent("מארז של 6 · 4 ₪ למארז");
    expect(screen.getByText(P.summary_title_pack)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(mayBeEmpty(P.fields.packSize.label)), { target: { value: "1" } });
    expect(screen.queryByTestId("pricing-per-unit")).toBeNull();
    expect(screen.getByText(P.result_label)).toBeInTheDocument();
  });

  it("the quote names the pack", () => {
    const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v = {}) => `${k}|${Object.values(v).join(",")}`;
    const r = computeUnitPrice({ ...PRICING_EXAMPLE, packSize: "6" });
    expect(quoteText(/** @type {any} */ (r), false, t)).toBe("quote.pack|185\u00A0₪,6");
    const e = computeUnitPrice({ ...PRICING_EXAMPLE, packSize: "6", event: true, quantity: "2" });
    expect(quoteText(/** @type {any} */ (e), false, t)).toBe("quote.pack_event|2,6,185\u00A0₪,370\u00A0₪");
  });

  it("event mode asks for a quantity and shows the order total", () => {
    renderCalc();
    const c = calculatorCopy(he);
    expect(screen.queryByTestId("pricing-total")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: c.mode.event }));
    fireEvent.change(screen.getByLabelText(c.fields.quantity.label), { target: { value: "250" } });
    // 35 per jar, no delivery yet: 250 × 35
    expect(screen.getByTestId("pricing-total").textContent).toBe("8,750\u00A0₪");
    expect(screen.getByText("סה״כ ל-250 יחידות")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(mayBeEmpty(c.fields.delivery.label)), { target: { value: "100" } });
    // 28 × 1.25 + 100/250 = 35.4 (delivery is not marked up)
    expect(screen.getByTestId("pricing-result").textContent).toBe("35.40\u00A0₪");
    expect(screen.getByTestId("pricing-profit-share").textContent).toContain("אפשר לעגל את המחיר למעלה ל-36\u00A0₪");
    fireEvent.change(screen.getByLabelText(c.fields.quantity.label), { target: { value: "1" } });
    expect(screen.getByText("סה״כ ליחידה אחת")).toBeTruthy();
    // back to a price per unit: no quantity, no delivery field, no total
    fireEvent.click(screen.getByRole("radio", { name: c.mode.unit }));
    expect(screen.queryByLabelText(mayBeEmpty(c.fields.delivery.label))).toBeNull();
    expect(screen.queryByTestId("pricing-total")).toBeNull();
    expect(screen.getByTestId("pricing-result").textContent).toBe("35\u00A0₪");
    // a whole price needs no rounding hint
    expect(screen.getByTestId("pricing-profit-share").textContent).not.toContain("לעגל");
  });

  it("a field that is not a number hides the price and asks for the fix, with its step open", () => {
    renderCalc();
    const c = calculatorCopy(he);
    fireEvent.change(screen.getByLabelText(c.fields.overheadPct.label), { target: { value: "עשרה" } });
    expect(screen.queryByTestId("pricing-result")).toBeNull();
    expect(screen.getByTestId("pricing-empty").textContent).toBe(c.fix_fields);
    expect(screen.getByTestId("pricing-step-overhead").hasAttribute("open")).toBe(true);
  });

  it("only the first step opens at start; a closed step says its values, waste and fee included", () => {
    renderCalc();
    expect(screen.getByTestId("pricing-step-materials").hasAttribute("open")).toBe(true);
    expect(screen.getByTestId("pricing-step-labour").hasAttribute("open")).toBe(false);
    expect(screen.getByTestId("pricing-step-labour-summary").textContent).toBe("15 דק׳ · 60\u00A0₪ לשעה");
    expect(screen.getByTestId("pricing-step-materials-summary").textContent).toBe("9\u00A0₪ · 1 יח׳");
    const c = calculatorCopy(he);
    fireEvent.change(screen.getByLabelText(mayBeEmpty(c.fields.wastePct.label)), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText(mayBeEmpty(c.fields.feePct.label)), { target: { value: "1.5" } });
    expect(screen.getByTestId("pricing-step-materials-summary").textContent).toBe("מהדוגמה · 9\u00A0₪ · 1 יח׳ · פחת 5%");
    expect(screen.getByTestId("pricing-step-profit-summary").textContent).toBe("מהדוגמה · 15% · פטור · סליקה 1.5%");
  });

  it("copy: the button says «הועתק» only while the copied quote is still the one on screen", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderCalc();
    const c = calculatorCopy(he);
    fireEvent.click(screen.getByTestId("pricing-copy"));
    await waitFor(() => expect(screen.getByTestId("pricing-copy").textContent).toBe(c.copied));
    expect(writeText).toHaveBeenCalledWith("הצעת מחיר: 35\u00A0₪ ליחידה.");
    fireEvent.change(screen.getByLabelText(c.fields.profitPct.label), { target: { value: "40" } });
    expect(screen.getByTestId("pricing-copy").textContent).toBe(c.copy);
  });

  it("reset goes back to the example", () => {
    renderCalc();
    const c = calculatorCopy(he);
    fireEvent.change(screen.getByLabelText(c.fields.profitPct.label), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: c.reset }));
    expect(screen.getByTestId("pricing-result").textContent).toBe("35\u00A0₪");
  });

  it("עוסק מורשה adds VAT to the price on screen", () => {
    renderCalc();
    fireEvent.click(screen.getByRole("radio", { name: "עוסק מורשה (מע״מ 18%)" }));
    expect(screen.getByTestId("pricing-result").textContent).toBe("41.30\u00A0₪");
    expect(screen.getByRole("radio", { name: "עוסק מורשה (מע״מ 18%)" })).toBeTruthy();
  });

  it("the quote a customer gets has no emoji or exclamation mark, and names the total in an event", () => {
    const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v = {}) =>
      `${k}|${Object.values(v).join(",")}`;
    const r = computeUnitPrice({ ...PRICING_EXAMPLE, event: true, quantity: "10" });
    expect(quoteText(/** @type {any} */ (r), false, t)).toBe("quote.event|10,35\u00A0₪,350\u00A0₪");
    for (const q of [...Object.values(calculatorCopy(he).quote), ...Object.values(calculatorCopy(en).quote)]) {
      expect(q).not.toMatch(/[!\p{Extended_Pictographic}]/u);
    }
  });

  it("an empty batch yield shows the hint instead of a price", () => {
    renderCalc();
    fireEvent.change(screen.getByLabelText(calculatorCopy(he).fields.units.label), {
      target: { value: "" },
    });
    expect(screen.queryByTestId("pricing-result")).toBeNull();
    expect(screen.getByText(calculatorCopy(he).empty)).toBeTruthy();
  });

  it("a field that is not a number says so, and is marked invalid", () => {
    renderCalc();
    const field = screen.getByLabelText(calculatorCopy(he).fields.minutes.label);
    fireEvent.change(field, { target: { value: "רבע שעה" } });
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(calculatorCopy(he).invalid)).toBeTruthy();
  });

  it("en: labels and the empty hint come from en.json", () => {
    renderCalc("en", en);
    const units = screen.getByLabelText(calculatorCopy(en).fields.units.label);
    fireEvent.change(units, { target: { value: "" } });
    expect(screen.getByText(calculatorCopy(en).empty)).toBeTruthy();
    expect(screen.queryByText(calculatorCopy(he).title)).toBeNull();
  });

  it("GuideArticle renders a `node` block in place", () => {
    render(<GuideBlocks blocks={[{ type: "p", text: "לפני" }, { type: "node", node: <span>NODE</span> }]} />);
    expect(screen.getByText("NODE")).toBeTruthy();
  });
});
