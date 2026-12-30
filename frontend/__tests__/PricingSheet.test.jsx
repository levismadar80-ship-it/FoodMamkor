/**
 * MEH-4124 (30/12): ingredients one by one, numbers kept in the browser, and
 * the check of today's price, as an owner meets them on the screen.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import PricingCalculator from "@/components/PricingCalculator";
import { GOES_ON_SIGN_OUT } from "@/lib/browser-storage";
import { checkPrice, computeUnitPrice, PRICING_EXAMPLE } from "@/lib/pricing-calculator";
import { pricingCalculatorCopy } from "@/lib/pricing-calculator-copy";
import { exampleSheet, parseSheet } from "@/lib/use-pricing-sheet";

const KEY = "mehamakor.pricing_sheet";
const C = pricingCalculatorCopy(he.guides.pricing_calculator, he.settings.products.form);
const I = C.items;
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/toast", () => ({ showToast: toast }));
const apiMock = vi.hoisted(() => ({ draft: /** @type {any} */ (null), post: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));

beforeEach(() => {
  localStorage.clear();
  toast.success.mockReset();
  apiMock.post.mockReset().mockImplementation(() => Promise.resolve({ data: { draft: apiMock.draft } }));
});

const open = () => render(
  <NextIntlClientProvider locale="he" messages={he}><PricingCalculator copy={C} /></NextIntlClientProvider>,
);
// By name, as a screen reader hears it: the star is hidden, «(לא חובה)» is not.
const field = (/** @type {string} */ label) => screen.getByRole("textbox", { name: (n) => n.replace(` ${he.common.optional_suffix}`, "") === label.replace(` ${he.common.optional_suffix}`, "") });
const type = (/** @type {string} */ label, /** @type {string} */ value) => fireEvent.change(field(label), { target: { value } });
const press = (/** @type {string} */ name) => fireEvent.click(screen.getByRole("button", { name }));
const price = () => screen.queryByTestId("pricing-result")?.textContent ?? null;
const undo = () => toast.success.mock.calls.at(-1)?.[1].action.onClick();
function add(/** @type {[string, string, string, string]} */ [name, cost, pack, used]) {
  if (screen.queryByTestId("pricing-item-editor") === null) press(I.add);
  type(I.name, name);
  type(I.price, cost);
  type(I.pack, pack);
  type(I.used, used);
  press(I.done);
}

describe("ingredients one by one", () => {
  it("0: turning it on opens one empty row and asks for it; nothing else to press but the way back", () => {
    open();
    press(I.to_list);
    expect(screen.getByTestId("pricing-item-editor")).toBeInTheDocument();
    expect(screen.getByTestId("pricing-empty").textContent).toBe(C.empty_items);
    expect(screen.queryByRole("button", { name: I.add })).toBeNull();
    // The pressed button is gone: a keyboard or a screen reader goes on from here.
    expect(field(I.name)).toHaveFocus();
    press(I.to_sum);
    expect(field(C.fields.ingredients.label)).toHaveFocus();
    expect(price()).toBe("35\u00A0₪");
  });

  it("1: only the price is a must; with amounts the share is counted, and no sum repeats the row", () => {
    open();
    press(I.to_list);
    type(I.price, "8");
    expect(screen.getByTestId("pricing-item-cost").textContent).toBe("עולה לכם 8\u00A0₪ בכל הכנה.");
    type(I.pack, "1");
    expect(screen.getByTestId("pricing-item-cost").textContent).toBe(I.missing);
    expect(price()).toBeNull();
    expect(field(I.used)).toBeRequired();
    expect(field(I.pack)).not.toBeRequired();
    type(I.used, "500");
    expect(field(I.used)).not.toBeRequired();
    expect(screen.getByTestId("pricing-item-cost").textContent).toBe("עולה לכם 4\u00A0₪ בכל הכנה.");
    press(I.done);
    expect(screen.getByTestId("pricing-item").textContent).toBe("חומר גלם500 גרם4\u00A0₪");
    expect(screen.queryByTestId("pricing-items-total")).toBeNull();
    // (4 + 15 + 4) × 1.25
    expect(price()).toBe("28.75\u00A0₪");
  });

  it("many: the sum, one open at a time, and one tap closes a row and opens the next", () => {
    open();
    press(I.to_list);
    add(["קמח", "8", "1", "500"]);
    add(["סוכר", "5", "1", "200"]);
    expect(screen.getByTestId("pricing-items-total").textContent).toBe(`${I.total}5\u00A0₪`);
    fireEvent.click(screen.getAllByTestId("pricing-item")[0]);
    expect(field(I.name)).toHaveValue("קמח");
    press(I.add);
    expect(screen.getAllByTestId("pricing-item")).toHaveLength(2);
    expect(field(I.name)).toHaveValue("");
    expect(field(I.name)).toHaveFocus();
  });

  it("a row with a missing number says so and holds the price back", () => {
    open();
    press(I.to_list);
    type(I.name, "חמאה");
    press(I.done);
    expect(screen.getByTestId("pricing-step-materials-summary").textContent).toBe("");
    expect(within(screen.getByTestId("pricing-item")).getByText(I.missing_price)).toBeInTheDocument();
    expect(screen.getByTestId("pricing-empty").textContent).toBe(C.empty_item);
  });

  it("beside her own numbers, each one that is still the example's says so, also on the next visit", () => {
    const summary = (/** @type {string} */ step) => screen.getByTestId(`pricing-step-${step}-summary`).textContent;
    const { unmount } = open();
    expect(summary("packaging")).not.toContain("מהדוגמה");
    type(C.fields.ingredients.label, "20");
    expect(summary("packaging")).toMatch(/^מהדוגמה · 4/);
    expect(summary("materials")).not.toContain("מהדוגמה");
    expect(field(C.fields.units.label)).toHaveAccessibleDescription(expect.stringContaining(C.from_example));
    unmount();
    open();
    expect(summary("packaging")).toMatch(/^מהדוגמה · 4/);
    type(C.fields.units.label, "10");
    expect(field(C.fields.units.label)).not.toHaveAccessibleDescription(expect.stringContaining(C.from_example));
    fireEvent.change(screen.getByLabelText(C.fields.packaging.label), { target: { value: "2" } });
    expect(summary("packaging")).toMatch(/^2/);
  });

  it("one unit is «יחידה אחת»", () => {
    open();
    press(I.to_list);
    fireEvent.change(screen.getByLabelText(`${I.pack}, ${I.unit}`), { target: { value: "unit" } });
    add(["ביצה", "12", "12", "1"]);
    expect(screen.getByTestId("pricing-item").textContent).toBe("ביצהיחידה אחת1\u00A0₪");
  });

  it("«הסרה» can be taken back, and what was typed since stays", () => {
    open();
    press(I.to_list);
    add(["קמח", "8", "1", "500"]);
    add(["סוכר", "5", "1", "200"]);
    fireEvent.click(screen.getAllByTestId("pricing-item")[0]);
    press(I.remove);
    expect(toast.success).toHaveBeenCalledWith(I.removed, expect.anything());
    add(["חמאה", "10", "1", "100"]);
    fireEvent.click(screen.getAllByTestId("pricing-item")[0]);
    return waitFor(async () => {
      await undo();
      expect(screen.getAllByTestId("pricing-item").map((r) => r.textContent?.slice(0, 4))).toContain("חמאה");
    });
  });

  it("back to one sum starts from the list, and the list is still there", () => {
    open();
    press(I.to_list);
    add(["קמח", "8", "1", "500"]);
    press(I.to_sum);
    expect(screen.getByLabelText(C.fields.ingredients.label)).toHaveValue("4");
    press(I.to_list);
    expect(screen.getAllByTestId("pricing-item")).toHaveLength(1);
  });

  it("litres are not used by the gram, and one unit is not a choice", () => {
    open();
    press(I.to_list);
    fireEvent.change(screen.getByLabelText(`${I.pack}, ${I.unit}`), { target: { value: "l" } });
    expect(screen.getByLabelText(`${I.used}, ${I.unit}`)).toHaveValue("ml");
    fireEvent.change(screen.getByLabelText(`${I.pack}, ${I.unit}`), { target: { value: "unit" } });
    expect(screen.queryByLabelText(`${I.used}, ${I.unit}`)).toBeNull();
  });

  const NONE = Object.fromEntries(["ingredients", "units", "waste_pct", "minutes", "hourly_rate", "packaging", "delivery", "quantity", "overhead_pct", "profit_pct", "fee_pct", "pack_size", "vat"].map((k) => [k, null]));
  async function tell(/** @type {Record<string, unknown>} */ draft) {
    apiMock.draft = { ...NONE, ...draft };
    fireEvent.change(screen.getByTestId("pricing-ai-text"), { target: { value: "טקסט ארוך מספיק עם כל המספרים" } });
    fireEvent.click(screen.getByTestId("pricing-ai-read"));
    await screen.findByTestId("pricing-ai-outcome");
  }
  it("«ספרו במילים»: a sum in the text shows as one sum and the list waits; without one the list stays, also at the example's 9₪", async () => {
    open();
    press(I.to_list);
    add(["תותים", "9", "", ""]);
    await tell({ units: 3 });
    expect(screen.getAllByTestId("pricing-item")).toHaveLength(1);
    expect(screen.queryByText(C.fields.ingredients.label, { selector: "li" })).toBeNull();
    expect(apiMock.post.mock.calls[0][1].now.ingredients).toBe(9);
    await tell({ ingredients: 40 });
    expect(screen.getByLabelText(C.fields.ingredients.label)).toHaveValue("40");
    press(I.to_list);
    expect(screen.getAllByTestId("pricing-item")).toHaveLength(1);
  });
});

describe("kept in this browser", () => {
  it("a visit stores nothing; a change is there on the next visit, and the top line says so", () => {
    const { unmount } = open();
    expect(localStorage).toHaveLength(0);
    expect(screen.queryByTestId("pricing-saved")).toBeNull();
    type(C.fields.profitPct.label, "40");
    expect(screen.getByTestId("pricing-saved").textContent).toBe(C.saved);
    unmount();
    open();
    expect(price()).toBe("42\u00A0₪");
    expect(screen.getByText(C.saved)).toBeInTheDocument();
    expect(screen.queryByText(C.intro)).toBeNull();
  });

  it("back to the example removes what was kept, and «ביטול» brings all of it back", async () => {
    open();
    press(I.to_list);
    add(["קמח", "8", "1", "500"]);
    press(C.reset);
    expect(price()).toBe("35\u00A0₪");
    expect(localStorage).toHaveLength(0);
    await waitFor(async () => {
      await undo();
      expect(price()).toBe("28.75\u00A0₪");
    });
    expect(localStorage).toHaveLength(1);
  });

  it("a kept page put back to the example opens anew, also when what was kept has no price", () => {
    const { unmount } = open();
    press(I.to_list);
    type(I.name, "חמאה");
    unmount();
    open();
    expect(price()).toBeNull();
    press(C.reset);
    expect(screen.getByText(C.intro)).toBeInTheDocument();
    expect(screen.queryByText(C.saved)).toBeNull();
  });

  it("with no price on screen there is still a way back to the example", () => {
    open();
    type(C.fields.units.label, "");
    press(C.reset);
    expect(price()).toBe("35\u00A0₪");
  });

  it("blocked storage: it works, and does not say «saved»", () => {
    const blocked = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    open();
    type(C.fields.profitPct.label, "40");
    expect(price()).toBe("42\u00A0₪");
    expect(screen.queryByTestId("pricing-saved")).toBeNull();
    blocked.mockRestore();
  });

  it("what was kept is checked, so a broken value never breaks the page", () => {
    for (const raw of [null, "", "{", "3", "null", '{"items":[]}']) expect(parseSheet(raw)).toBeNull();
    const odd = parseSheet(JSON.stringify({ values: { units: 5, minutes: "20", evil: "1" }, items: [{ id: 1 }, null], event: "yes", own: ["evil", "minutes"] }));
    expect(odd).toEqual({ ...exampleSheet(), values: { ...PRICING_EXAMPLE, minutes: "20" }, own: ["minutes"] });
  });

  it("her costs go when she signs out", () => expect(GOES_ON_SIGN_OUT).toContain(KEY));
});

describe("the price she charges today", () => {
  const label = (/** @type {string} */ sold) => `כמה אתם גובים היום ${sold}? ${he.common.optional_suffix}`;
  // The example costs 28, and 30.80 with the fixed costs.
  it.each([
    ["40", "במחיר הזה נשארים לכם 9.20\u00A0₪ רווח ליחידה, 23% מהמחיר."],
    ["25", "במחיר הזה חסרים לכם 5.80\u00A0₪ ליחידה כדי לכסות את ההוצאות ואת השכר שלכם."],
    ["30.8", "המחיר הזה מכסה בדיוק את ההוצאות ואת השכר שלכם, בלי רווח."],
    ["", ""],
  ])("%s", (charged, says) => {
    open();
    type(label("ליחידה"), charged);
    expect(screen.getByTestId("pricing-check").textContent).toBe(says);
    expect(price()).toBe("35\u00A0₪");
  });

  it("a typo there does not take the recommended price away", () => {
    open();
    type(label("ליחידה"), "ארבעים");
    expect(screen.getByText(C.invalid)).toBeInTheDocument();
    expect(price()).toBe("35\u00A0₪");
  });

  it("a pack, a kilo, and no question in an order", () => {
    open();
    type(`${C.fields.packSize.label} ${he.common.optional_suffix}`, "6");
    expect(screen.getByLabelText(label("למארז"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: C.sell.kg }));
    expect(screen.getByLabelText(label("לקילו"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: C.mode.event }));
    expect(screen.queryByLabelText(label("לקילו"))).toBeNull();
  });

  it("the recommended price leaves exactly the profit it was built with, for every mix of VAT, fee, waste, pack and kilo", () => {
    const options = { vat: [false, true], feePct: ["", "1.5", "30"], wastePct: ["", "7"], packSize: ["", "6"], byWeight: [false, true], profitPct: ["0", "15", "80"] };
    const mixes = Object.entries(options).reduce(
      (all, [name, choices]) => all.flatMap((mix) => choices.map((value) => ({ ...mix, [name]: value }))),
      [{ ...PRICING_EXAMPLE, ingredients: "37.4", units: "12" }],
    );
    const gaps = mixes.map((input) => {
      const { price: suggested, parts } = computeUnitPrice(input);
      return Math.abs(checkPrice(input, suggested).left - parts.profit);
    });
    expect(gaps).toHaveLength(144);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(0.031);
  });
});
