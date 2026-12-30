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
import { pricingCalculatorCopy } from "@/lib/pricing-calculator-copy";

const calculatorCopy = (messages) => pricingCalculatorCopy(messages.guides.pricing_calculator, messages.settings.products.form);

const AI = calculatorCopy(he).ai_fill;
const TEXT = "מבקשים 200-250 קינוחים לאירוע. קמח 20, חמאה 35.5, שוקולד 60, יוצא 40. שעתיים וחצי. קופסה 1.5, משלוח 80. עוסק פטור.";
const NONE = {
  ingredients: null, units: null, waste_pct: null, minutes: null, hourly_rate: null, packaging: null,
  delivery: null, quantity: null, overhead_pct: null, profit_pct: null, fee_pct: null, vat: null,
};
const DRAFT = { ...NONE, ingredients: 115.5, units: 40, minutes: 150, packaging: 1.5, delivery: 80, quantity: 250, vat: "exempt" };

const apiMock = vi.hoisted(() => ({ next: /** @type {any} */ (null), photo: /** @type {any} */ (null), post: vi.fn() }));
vi.mock("@/lib/menu-image", () => ({ shrinkMenuImage: (f) => Promise.resolve(f) }));
vi.mock("@/lib/api", () => ({ default: apiMock }));

beforeEach(() => {
  localStorage.clear();
  apiMock.post.mockReset();
  apiMock.post.mockImplementation((url) => {
    if (url === "/pricing/ai-fill-image") return apiMock.photo instanceof Error ? Promise.reject(apiMock.photo) : Promise.resolve({ data: { text: apiMock.photo } });
    return apiMock.next instanceof Error ? Promise.reject(apiMock.next) : Promise.resolve({ data: { draft: apiMock.next } });
  });
});

function renderCalc() {
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <PricingCalculator copy={calculatorCopy(he)} />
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
  it("a batch of 2.5 read from the text is kilos: the calculator switches to selling by weight", async () => {
    renderCalc();
    await fill({ ...NONE, ingredients: 60, units: 2.5 });
    await screen.findByTestId("pricing-ai-outcome");
    expect(screen.getByRole("radio", { name: calculatorCopy(he).sell.kg })).toBeChecked();
    expect(screen.getByLabelText(calculatorCopy(he).fields_kg.units.label)).toHaveValue("2.5");
  });

  it("says where a photo is sent above the button, since a picked photo is sent at once", () => {
    renderCalc();
    const notice = screen.getByTestId("pricing-ai-notice");
    expect(notice.compareDocumentPosition(screen.getByTestId("pricing-ai-photo")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("under 3 characters the button says so and sends nothing", () => {
    renderCalc();
    fireEvent.change(screen.getByTestId("pricing-ai-text"), { target: { value: "אב" } });
    fireEvent.click(screen.getByTestId("pricing-ai-read"));
    expect(screen.getByText(he.forms.missing.text.replace("{min}", "3"))).toBeInTheDocument();
    expect(apiMock.post).not.toHaveBeenCalled();
  });

  it("fills the calculator, switches to an event order, asks for the hourly rate and opens its step", async () => {
    renderCalc();
    expect(screen.getByTestId("pricing-step-labour")).not.toHaveAttribute("open");
    await fill(DRAFT);
    const outcome = await screen.findByTestId("pricing-ai-outcome");
    expect(apiMock.post).toHaveBeenCalledWith("/pricing/ai-fill", {
      text: TEXT,
      // The jam-jar example is not hers: the server must not read it as her numbers.
      now: expect.objectContaining({ ingredients: null, units: null, hourly_rate: null }),
    });
    expect(outcome).toHaveTextContent("מילאנו 7 פרטים מהטקסט");
    expect(within(screen.getByTestId("pricing-ai-missing")).getAllByRole("listitem").map((li) => li.textContent))
      .toEqual([calculatorCopy(he).fields.hourlyRate.label]);
    expect(screen.getByTestId("pricing-step-labour")).toHaveAttribute("open");
    expect(screen.getByRole("textbox", { name: calculatorCopy(he).fields.ingredients.label })).toHaveValue("115.5");
    expect(screen.getByRole("textbox", { name: calculatorCopy(he).fields.quantity.label })).toHaveValue("250");
    expect(screen.getByTestId("pricing-total")).toBeInTheDocument();
  });

  it("«חזרה לדוגמה» clears the fill box's lines with the numbers", async () => {
    renderCalc();
    await fill(DRAFT);
    await screen.findByTestId("pricing-ai-outcome");
    fireEvent.click(screen.getByRole("button", { name: calculatorCopy(he).reset }));
    expect(screen.queryByTestId("pricing-ai-outcome")).toBeNull();
  });

  it("a text with no numbers for the calculator says so and keeps the example", async () => {
    renderCalc();
    await fill(NONE);
    await screen.findByText(AI.empty);
    expect(screen.getByRole("textbox", { name: calculatorCopy(he).fields.ingredients.label })).toHaveValue(PRICING_EXAMPLE.ingredients);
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
    expect(await screen.findByText(AI.failed)).toBeInTheDocument();
  });

  it("a photo of the message: its text goes in the box and the calculator fills from it", async () => {
    renderCalc();
    apiMock.photo = TEXT;
    apiMock.next = DRAFT;
    const file = new File(["x"], "post.png", { type: "image/png" });
    fireEvent.change(screen.getByTestId("pricing-ai-photo-input"), { target: { files: [file] } });
    await screen.findByTestId("pricing-ai-outcome");
    expect(apiMock.post).toHaveBeenCalledWith("/pricing/ai-fill-image", expect.any(FormData));
    expect(apiMock.post).toHaveBeenCalledWith("/pricing/ai-fill", { text: TEXT, now: expect.any(Object) });
    // filled: the box is cleared for a question or a fix
    expect(screen.getByTestId("pricing-ai-text")).toHaveValue("");
    expect(screen.getByLabelText(AI.ask_label)).toBe(screen.getByTestId("pricing-ai-text"));
  });

  it("a photo that could not be read asks her to type, and nothing is filled", async () => {
    renderCalc();
    apiMock.photo = new Error("503");
    fireEvent.change(screen.getByTestId("pricing-ai-photo-input"), { target: { files: [new File(["x"], "p.png", { type: "image/png" })] } });
    await screen.findByText(AI.photo_failed);
    expect(apiMock.post).toHaveBeenCalledTimes(1);
  });

  it("after a fill the box takes a question: the answer shows, the numbers she has are sent, nothing changes", async () => {
    renderCalc();
    await fill(DRAFT);
    await screen.findByTestId("pricing-ai-outcome");
    expect(screen.getByLabelText(AI.ask_label)).toBe(screen.getByTestId("pricing-ai-text"));
    const answer = "בקינוחים לאירועים מקובל רווח של 30 עד 50 אחוז.";
    apiMock.next = { ...NONE, answer };
    fireEvent.change(screen.getByTestId("pricing-ai-text"), { target: { value: "כמה רווח מקובל?" } });
    fireEvent.click(screen.getByTestId("pricing-ai-read"));
    expect(await screen.findByTestId("pricing-ai-answer")).toHaveTextContent(answer);
    expect(apiMock.post).toHaveBeenLastCalledWith("/pricing/ai-fill", {
      text: "כמה רווח מקובל?",
      now: expect.objectContaining({ ingredients: 115.5, quantity: 250, hourly_rate: null }),
    });
    expect(screen.getByRole("textbox", { name: calculatorCopy(he).fields.ingredients.label })).toHaveValue("115.5");
    expect(screen.queryByText(AI.empty)).toBeNull();
  });

  it("a number she typed over the example is sent as hers, the untouched example is not", async () => {
    renderCalc();
    fireEvent.change(screen.getByRole("textbox", { name: calculatorCopy(he).fields.hourlyRate.label }), { target: { value: "70" } });
    await fill(DRAFT);
    await screen.findByTestId("pricing-ai-outcome");
    expect(apiMock.post).toHaveBeenCalledWith("/pricing/ai-fill", {
      text: TEXT,
      now: expect.objectContaining({ hourly_rate: 70, packaging: null, profit_pct: null }),
    });
  });

  it("with a pack in the text, a missing packaging cost is asked per pack", async () => {
    renderCalc();
    await fill({ ...DRAFT, pack_size: 6, packaging: null });
    const missing = await screen.findByTestId("pricing-ai-missing");
    expect(missing).toHaveTextContent(calculatorCopy(he).fields_pack.packaging.label);
  });

  it("a fix in the follow-up box changes only that field", async () => {
    renderCalc();
    await fill(DRAFT);
    await screen.findByTestId("pricing-ai-outcome");
    apiMock.next = { ...NONE, delivery: 100 };
    fireEvent.change(screen.getByTestId("pricing-ai-text"), { target: { value: "המשלוח בעצם 100" } });
    fireEvent.click(screen.getByTestId("pricing-ai-read"));
    await waitFor(() => expect(screen.getByRole("textbox", { name: `${calculatorCopy(he).fields.delivery.label} ${he.common.optional_suffix}` })).toHaveValue("100"));
    expect(screen.getByRole("textbox", { name: calculatorCopy(he).fields.ingredients.label })).toHaveValue("115.5");
  });

  it("a question that writes a number still changes no field, even if numbers come back", async () => {
    renderCalc();
    await fill(DRAFT);
    await screen.findByTestId("pricing-ai-outcome");
    apiMock.next = { ...NONE, profit_pct: 20, answer: "כן, זה בטווח המקובל." };
    fireEvent.change(screen.getByTestId("pricing-ai-text"), { target: { value: "האם רווח של 20 אחוז מקובל?" } });
    fireEvent.click(screen.getByTestId("pricing-ai-read"));
    await screen.findByTestId("pricing-ai-answer");
    expect(screen.getByRole("textbox", { name: calculatorCopy(he).fields.profitPct.label })).toHaveValue(PRICING_EXAMPLE.profitPct);
  });

  it("a fix that repeats a number she has does not move it to another field", async () => {
    renderCalc();
    await fill(DRAFT);
    await screen.findByTestId("pricing-ai-outcome");
    // «המשלוח 100 ולא 80»: the model also returns 80, here as packaging's old value
    apiMock.next = { ...NONE, delivery: 100, packaging: 1.5 };
    fireEvent.change(screen.getByTestId("pricing-ai-text"), { target: { value: "המשלוח 100 ולא 80" } });
    fireEvent.click(screen.getByTestId("pricing-ai-read"));
    await waitFor(() => expect(screen.getByRole("textbox", { name: `${calculatorCopy(he).fields.delivery.label} ${he.common.optional_suffix}` })).toHaveValue("100"));
    expect(await screen.findByTestId("pricing-ai-outcome")).toHaveTextContent(/מילאנו (פרט אחד|1)/);
  });
});
