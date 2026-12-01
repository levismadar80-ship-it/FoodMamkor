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
import { computeUnitPrice, PRICING_EXAMPLE } from "@/lib/pricing-calculator";

describe("computeUnitPrice", () => {
  it("the guide's jam jar: 9 + 4 + 15 min at 60/h = 28, +25% = 35", () => {
    expect(computeUnitPrice(PRICING_EXAMPLE)).toEqual({
      costPerUnit: 28,
      extraPerUnit: 7,
      price: 35,
      marginPct: 20,
    });
  });

  it("splits a batch: 120 ingredients and 90 min at 60/h for 12 cookies, 1 packaging, 50%", () => {
    const r = computeUnitPrice({
      ingredients: "120", units: "12", packaging: "1", minutes: "90", hourlyRate: "60", markupPct: "50",
    });
    // (120 + 90) / 12 + 1 = 18.5 cost; × 1.5 = 27.75
    expect(r?.costPerUnit).toBe(18.5);
    expect(r?.price).toBe(27.75);
  });

  it("no price without a batch yield; empty and negative costs count as 0", () => {
    expect(computeUnitPrice({ ...PRICING_EXAMPLE, units: "" })).toBeNull();
    expect(computeUnitPrice({ ...PRICING_EXAMPLE, units: "0" })).toBeNull();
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

describe("PricingCalculator", () => {
  it("opens on the example's 35₪ and updates as a field changes", () => {
    renderCalc();
    expect(screen.getByTestId("pricing-result").textContent).toBe("35₪");
    fireEvent.change(screen.getByLabelText(he.guides.pricing_calculator.fields.markupPct.label), {
      target: { value: "50" },
    });
    expect(screen.getByTestId("pricing-result").textContent).toBe("42₪");
  });

  it("an empty batch yield shows the hint instead of a price", () => {
    renderCalc();
    fireEvent.change(screen.getByLabelText(he.guides.pricing_calculator.fields.units.label), {
      target: { value: "" },
    });
    expect(screen.queryByTestId("pricing-result")).toBeNull();
    expect(screen.getByText(he.guides.pricing_calculator.empty)).toBeTruthy();
  });

  it("en: labels come from en.json", () => {
    renderCalc("en", en);
    expect(screen.getByText(en.guides.pricing_calculator.title)).toBeTruthy();
    expect(screen.queryByText(he.guides.pricing_calculator.title)).toBeNull();
  });

  it("GuideArticle renders a `node` block in place", () => {
    render(<GuideBlocks blocks={[{ type: "p", text: "לפני" }, { type: "node", node: <span>NODE</span> }]} />);
    expect(screen.getByText("NODE")).toBeTruthy();
  });
});
