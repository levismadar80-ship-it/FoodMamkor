// MEH-4896 — «לחשב כמה זה עולה לי» beside the product form's cost fields:
// five questions in place that fill both cost fields. An answer that is
// missing or not a number never writes 0 over what she typed, Enter does not
// save the product, and a product priced by weight is asked in kilos.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import api from "@/lib/api";
import ProductsSection from "@/components/ProductsSection";
import { unitCostFromAnswers } from "@/components/dashboard/CostCalculator";
import { pricingCalculatorCopy } from "@/lib/pricing-calculator-copy";
import { openMoreDetails } from "./helpers/product-more";

vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const P = he.settings.products;
const F = P.form;
/** A field's name, with or without the star or «(לא חובה)» after it. @param {string} name */
const starts = (name) => (/** @type {string} */ text) => text.startsWith(name);
const BATCH = { ingredients: "90", units: "10", minutes: "60", hourlyRate: "50", packaging: "1.5" };
const field = (name) => screen.getByTestId(`cost-calc-${name}`);
const type = (name, value) => fireEvent.change(field(name), { target: { value } });
const fill = (answers) => Object.entries(answers).forEach(([name, value]) => type(name, value));
const result = () => screen.getByTestId("cost-calc-result").textContent;
const costOf = (name) => screen.getByTestId(`product-cost-${name}-input`);

async function openCalculator() {
  api.get.mockResolvedValue({ data: [] });
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProductsSection />
    </NextIntlClientProvider>,
  );
  fireEvent.click(await screen.findByText(P.empty.cta));
  fireEvent.change(screen.getByPlaceholderText(F.name_placeholder), { target: { value: "עוגת גבינה" } });
  openMoreDetails();
  fireEvent.click(screen.getByText(F.cost_calc_open));
}

beforeEach(() => vi.clearAllMocks());

describe("unitCostFromAnswers", () => {
  it.each([
    ["both parts", BATCH, null, { materials: 10.5, labour: 5 }],
    ["comma decimals", { ...BATCH, packaging: "1,5" }, null, { materials: 10.5, labour: 5 }],
    ["no wage: work is unknown, not 0", { ...BATCH, hourlyRate: "" }, null, { materials: 10.5, labour: null }],
    ["packaging alone is not the materials", { units: "10", packaging: "1.5" }, null, { materials: null, labour: null }],
    ["no yield", { ...BATCH, units: "" }, null, { materials: null, labour: null }],
    ["an answer that is not a number", { ...BATCH, ingredients: "90 ₪" }, null, null],
    ["a rounding remainder stays in its part", { ingredients: "0", units: "200", minutes: "67", hourlyRate: "60", packaging: "0.335" }, null, { materials: 0.34, labour: 0.34 }],
    ["per kilo", { ...BATCH, units: "2.5", packaging: "" }, "kg", { materials: 36, labour: 20 }],
    ["per 100 g: a tenth of a kilo", { ...BATCH, units: "2.5", packaging: "" }, "100g", { materials: 3.6, labour: 2 }],
    ["per 100 g rounds once", { ingredients: "10.46", units: "10" }, "100g", { materials: 0.1, labour: null }],
    ["per 100 g: packaging is per kilo too", { ingredients: "36", units: "1", packaging: "4" }, "100g", { materials: 4, labour: null }],
  ])("%s", (_name, answers, unit, want) => expect(unitCostFromAnswers(answers, unit)).toEqual(want));
});

describe("CostCalculator in the product form", () => {
  it("the guide's calculator asks the same questions, in both languages, and keeps its own", () => {
    for (const { guides, settings } of [he, en]) {
      const { fields, fields_kg: byKilo } = pricingCalculatorCopy(guides.pricing_calculator, settings.products.form);
      expect(fields).toMatchObject(settings.products.form.cost_calc_fields);
      expect(byKilo).toMatchObject(settings.products.form.cost_calc_fields_kg);
      expect(fields.packaging.helper).toBeTruthy(); // the guide's own line beside a shared label
      expect(fields.profitPct.label).toBeTruthy();
    }
  });

  it("opens in place, says what is missing, and fills both cost fields", async () => {
    await openCalculator();
    for (const { label } of Object.values(F.cost_calc_fields)) expect(screen.getByLabelText(starts(label))).toBeInTheDocument();
    expect(result()).toBe(F.cost_calc_need);
    fireEvent.click(screen.getByText(F.cost_calc_use));
    expect(field("ingredients")).toHaveFocus();

    fill(BATCH);
    expect(result()).toBe("כל יחידה עולה לכם 10.50 ₪ בחומרי גלם ואריזה, ו-5 ₪ בעבודה");
    fireEvent.click(screen.getByText(F.cost_calc_use));
    expect(screen.queryByTestId("cost-calc")).toBeNull();
    expect(screen.getByTestId("cost-calc-open")).toHaveFocus();
    expect(costOf("materials").value).toBe("10.50");
    expect(costOf("labour").value).toBe("5");
  });

  it("a part with no answer leaves its field as it was", async () => {
    await openCalculator();
    fireEvent.change(costOf("labour"), { target: { value: "7" } });
    fill({ ingredients: "20", units: "4" });
    expect(result()).toBe("כל יחידה עולה לכם 5 ₪ בחומרי גלם ואריזה");
    fireEvent.click(screen.getByText(F.cost_calc_use));
    expect(costOf("materials").value).toBe("5");
    expect(costOf("labour").value).toBe("7");
  });

  it("an answer that is not a number says so and changes nothing", async () => {
    await openCalculator();
    fireEvent.change(costOf("materials"), { target: { value: "18" } });
    fill({ ...BATCH, units: "עשר" });
    expect(screen.getByText(P.errors.number_invalid)).toBeInTheDocument();
    fireEvent.click(screen.getByText(F.cost_calc_use));
    expect(field("units")).toHaveFocus();
    expect(costOf("materials").value).toBe("18");
    expect(result()).toBe(""); // the field says what is wrong; the line does not ask for what is already filled
  });

  it("a cost over what the field takes is not written", async () => {
    await openCalculator();
    fireEvent.change(costOf("materials"), { target: { value: "18" } });
    fill({ ingredients: "50000", units: "1" });
    expect(result()).toBe("יוצא יותר מ-10,000 ₪. כדאי לבדוק את המספרים שמילאתם");
    fireEvent.click(screen.getByText(F.cost_calc_use));
    expect(costOf("materials").value).toBe("18");
    expect(field("units")).toHaveFocus();
  });

  it("work alone gives its cost, and asks only for the yield", async () => {
    await openCalculator();
    fill({ minutes: "60", hourlyRate: "50" });
    fireEvent.click(screen.getByText(F.cost_calc_use));
    expect(field("units")).toHaveFocus();
    type("units", "10");
    expect(result()).toBe("כל יחידה עולה לכם 5 ₪ בעבודה");
  });

  it("a changed price unit does not read a count of units as kilos", async () => {
    await openCalculator();
    fill(BATCH);
    fireEvent.change(screen.getByLabelText(F.price_unit_label), { target: { value: "100g" } });
    await waitFor(() => expect(screen.getByLabelText(starts(F.cost_calc_fields_kg.units.label))).toHaveValue(""));
    expect(result()).toBe(F.cost_calc_need);
    fill({ units: "2.5" });
    expect(result()).toBe("כל 100 גרם עולים לכם 3.60 ₪ בחומרי גלם ואריזה, ו-2 ₪ בעבודה");
  });

  it("Enter uses the numbers and does not save the product", async () => {
    await openCalculator();
    fill(BATCH);
    expect(fireEvent.keyDown(field("packaging"), { key: "Enter" })).toBe(false); // default prevented: no form submit
    expect(costOf("materials").value).toBe("10.50");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("a product priced per kilo is asked in kilos", async () => {
    await openCalculator();
    fireEvent.change(screen.getByLabelText(F.price_unit_label), { target: { value: "kg" } });
    expect(await screen.findByLabelText(starts(F.cost_calc_fields_kg.units.label))).toBeInTheDocument();
    fill({ ingredients: "90", units: "2.5" });
    expect(result()).toBe("כל קילו עולה לכם 36 ₪ בחומרי גלם ואריזה");
  });

  it("closing changes nothing and keeps the answers for the next opening", async () => {
    await openCalculator();
    fill({ ingredients: "20", units: "4" });
    fireEvent.click(screen.getByText(he.common.aria.close));
    expect(screen.queryByTestId("cost-calc")).toBeNull();
    expect(costOf("materials").value).toBe("");
    fireEvent.click(screen.getByText(F.cost_calc_open));
    expect(field("ingredients").value).toBe("20");
  });
});
