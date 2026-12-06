/**
 * MEH-4124 v2 — «ספרו במילים או הדביקו את ההודעה» on the pricing calculator:
 * the server's draft fills the steps, a cost the text left out is emptied and
 * asked for, and its step opens.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import PricingCalculator from "@/components/PricingCalculator";
import { applyDraft } from "@/lib/pricing-draft";
import { PRICING_EXAMPLE } from "@/lib/pricing-calculator";

const AI = he.guides.pricing_calculator.ai_fill;
const TEXT = "מבקשים 200-250 קינוחים לאירוע. קמח 20, חמאה 35.5, שוקולד 60, יוצא 40. שעתיים וחצי. קופסה 1.5, משלוח 80. עוסק פטור.";
const NONE = {
  ingredients: null, units: null, waste_pct: null, minutes: null, hourly_rate: null, packaging: null,
  delivery: null, quantity: null, overhead_pct: null, profit_pct: null, fee_pct: null, vat: null,
};
const DRAFT = { ...NONE, ingredients: 115.5, units: 40, minutes: 150, packaging: 1.5, delivery: 80, quantity: 250, vat: "exempt" };

const apiMock = vi.hoisted(() => ({ next: /** @type {any} */ (null), post: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));

beforeEach(() => {
  apiMock.post.mockReset();
  apiMock.post.mockImplementation(() =>
    apiMock.next instanceof Error ? Promise.reject(apiMock.next) : Promise.resolve({ data: { draft: apiMock.next } }),
  );
});

function renderCalc() {
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <PricingCalculator copy={he.guides.pricing_calculator} />
    </NextIntlClientProvider>,
  );
}

async function fill(draft) {
  apiMock.next = draft;
  fireEvent.change(screen.getByTestId("pricing-ai-text"), { target: { value: TEXT } });
  fireEvent.click(screen.getByTestId("pricing-ai-read"));
}

describe("applyDraft", () => {
  it("writes the stated numbers, empties and asks for an unstated cost, keeps unstated percents", () => {
    const r = applyDraft({ ...PRICING_EXAMPLE }, DRAFT, PRICING_EXAMPLE);
    expect(r.values).toMatchObject({ ingredients: "115.5", units: "40", minutes: "150", hourlyRate: "", packaging: "1.5", delivery: "80", quantity: "250" });
    expect(r.values.profitPct).toBe(PRICING_EXAMPLE.profitPct);
    expect(r.missing).toEqual(["hourlyRate"]);
    expect(r.filled).toBe(7); // six numbers + VAT
    expect([r.event, r.vat]).toEqual([true, false]);
  });

  it("an event with a delivery charge but no quantity asks for the quantity", () => {
    expect(applyDraft({ ...PRICING_EXAMPLE }, { ...NONE, delivery: 50 }, PRICING_EXAMPLE).missing).toContain("quantity");
  });

  it("a cost she typed, or an earlier fill gave, stays and is not asked for again", () => {
    const r = applyDraft({ ...PRICING_EXAMPLE, hourlyRate: "70", ingredients: "115.5" }, { ...NONE, packaging: 2 }, PRICING_EXAMPLE);
    expect([r.values.hourlyRate, r.values.ingredients, r.values.packaging]).toEqual(["70", "115.5", "2"]);
    expect(r.missing).toEqual(["units", "minutes"]);
  });

  it("nothing said is nothing filled, and the choices stay", () => {
    const r = applyDraft({ ...PRICING_EXAMPLE }, NONE, PRICING_EXAMPLE);
    expect([r.filled, r.event, r.vat]).toEqual([0, null, null]);
  });
});

describe("PricingAiFill on the calculator", () => {
  it("the button waits for 20 characters", () => {
    renderCalc();
    fireEvent.change(screen.getByTestId("pricing-ai-text"), { target: { value: "קמח 20" } });
    expect(screen.getByTestId("pricing-ai-read")).toBeDisabled();
  });

  it("fills the calculator, switches to an event order, asks for the hourly rate and opens its step", async () => {
    renderCalc();
    expect(screen.getByTestId("pricing-step-labour")).not.toHaveAttribute("open");
    await fill(DRAFT);
    const outcome = await screen.findByTestId("pricing-ai-outcome");
    expect(apiMock.post).toHaveBeenCalledWith("/pricing/ai-fill", { text: TEXT });
    expect(outcome).toHaveTextContent("מילאנו 7 פרטים מהטקסט");
    expect(within(screen.getByTestId("pricing-ai-missing")).getAllByRole("listitem").map((li) => li.textContent))
      .toEqual([he.guides.pricing_calculator.fields.hourlyRate.label]);
    expect(screen.getByTestId("pricing-step-labour")).toHaveAttribute("open");
    expect(screen.getByRole("textbox", { name: he.guides.pricing_calculator.fields.ingredients.label })).toHaveValue("115.5");
    expect(screen.getByRole("textbox", { name: he.guides.pricing_calculator.fields.quantity.label })).toHaveValue("250");
    expect(screen.getByTestId("pricing-total")).toBeInTheDocument();
  });

  it("«חזרה לדוגמה» clears the fill box's lines with the numbers", async () => {
    renderCalc();
    await fill(DRAFT);
    await screen.findByTestId("pricing-ai-outcome");
    fireEvent.click(screen.getByRole("button", { name: he.guides.pricing_calculator.reset }));
    expect(screen.queryByTestId("pricing-ai-outcome")).toBeNull();
  });

  it("a text with no numbers for the calculator says so and keeps the example", async () => {
    renderCalc();
    await fill(NONE);
    await screen.findByText(AI.empty);
    expect(screen.getByRole("textbox", { name: he.guides.pricing_calculator.fields.ingredients.label })).toHaveValue(PRICING_EXAMPLE.ingredients);
  });

  it("the server's 503 is shown in Hebrew, nothing changes", async () => {
    renderCalc();
    await fill(Object.assign(new Error("503"), { response: { status: 503, data: { detail: "לא הצלחנו לקרוא את הטקסט כרגע. אפשר למלא את הפרטים ידנית." } } }));
    await screen.findByText(/לא הצלחנו לקרוא/);
    expect(screen.queryByTestId("pricing-ai-outcome")).toBeNull();
  });

  it("a malformed answer is the failure message, not a crash", async () => {
    renderCalc();
    await fill({ ingredients: "lots" });
    await waitFor(() => expect(screen.getByText(AI.failed)).toBeInTheDocument());
  });
});
