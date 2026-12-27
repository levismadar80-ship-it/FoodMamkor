// MEH-4896 — «לחשב כמה זה עולה לי» beside the product form's cost fields:
// closed it is one button; open it asks five questions, says what is missing
// while the batch yield is blank, and «להשתמש במספרים האלה» fills both cost
// fields of the form and closes.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import api from "@/lib/api";
import ProductsSection from "@/components/ProductsSection";
import { unitCostFromAnswers } from "@/components/dashboard/CostCalculator";
import { openMoreDetails } from "./helpers/product-more";

vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const P = he.settings.products;
const F = P.form;
const type = (testId, value) => fireEvent.change(screen.getByTestId(testId), { target: { value } });

async function openAddForm() {
  api.get.mockResolvedValue({ data: [] });
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProductsSection />
    </NextIntlClientProvider>,
  );
  fireEvent.click(await screen.findByText(P.empty.cta));
  openMoreDetails();
}

beforeEach(() => vi.clearAllMocks());

describe("unitCostFromAnswers", () => {
  it("splits one unit into materials with packaging, and work", () => {
    expect(unitCostFromAnswers({ ingredients: "90", units: "10", minutes: "60", hourlyRate: "50", packaging: "1.5" }))
      .toEqual({ materials: 10.5, labour: 5 });
  });

  it("is null until the batch yield is filled", () => {
    expect(unitCostFromAnswers({ ingredients: "90" })).toBeNull();
  });
});

describe("CostCalculator in the product form", () => {
  it("asks in the guide's words, in both languages", () => {
    for (const messages of [he, en]) {
      const guide = messages.guides.pricing_calculator.fields;
      for (const [name, copy] of Object.entries(messages.settings.products.form.cost_calc_fields)) {
        expect(guide[name]).toMatchObject(copy);
      }
    }
  });

  it("opens in place, asks for the yield first, and fills both cost fields", async () => {
    await openAddForm();
    expect(screen.queryByTestId("cost-calc")).toBeNull();
    fireEvent.click(screen.getByText(F.cost_calc_open));
    expect(screen.getByTestId("cost-calc-result").textContent).toBe(F.cost_calc_need_units);
    for (const { label } of Object.values(F.cost_calc_fields)) expect(screen.getByLabelText(label)).toBeInTheDocument();
    fireEvent.click(screen.getByText(F.cost_calc_use));
    expect(document.activeElement).toBe(screen.getByTestId("cost-calc-units"));

    type("cost-calc-ingredients", "90");
    type("cost-calc-units", "10");
    type("cost-calc-minutes", "60");
    type("cost-calc-hourlyRate", "50");
    type("cost-calc-packaging", "1.5");
    expect(screen.getByTestId("cost-calc-result").textContent)
      .toBe(F.cost_calc_result.replace("{materials}", "10.50").replace("{labour}", "5"));

    fireEvent.click(screen.getByText(F.cost_calc_use));
    expect(screen.queryByTestId("cost-calc")).toBeNull();
    expect(document.getElementById("new-product-cost-materials").value).toBe("10.50");
    expect(document.getElementById("new-product-cost-labour").value).toBe("5");
  });

  it("a part with no answer leaves its field as it was, never 0", async () => {
    await openAddForm();
    fireEvent.change(document.getElementById("new-product-cost-labour"), { target: { value: "7" } });
    fireEvent.click(screen.getByText(F.cost_calc_open));
    type("cost-calc-units", "4");
    fireEvent.click(screen.getByText(F.cost_calc_use));
    expect(document.activeElement).toBe(screen.getByTestId("cost-calc-ingredients"));
    type("cost-calc-ingredients", "20");
    fireEvent.click(screen.getByText(F.cost_calc_use));
    expect(document.getElementById("new-product-cost-materials").value).toBe("5");
    expect(document.getElementById("new-product-cost-labour").value).toBe("7");
  });

  it("closing leaves the cost fields as they were, and the answers for the next opening", async () => {
    await openAddForm();
    fireEvent.click(screen.getByText(F.cost_calc_open));
    type("cost-calc-units", "4");
    type("cost-calc-ingredients", "20");
    fireEvent.click(screen.getByText(F.cost_calc_close));
    expect(screen.queryByTestId("cost-calc")).toBeNull();
    expect(document.getElementById("new-product-cost-materials").value).toBe("");
    fireEvent.click(screen.getByText(F.cost_calc_open));
    expect(screen.getByTestId("cost-calc-ingredients").value).toBe("20");
  });
});
