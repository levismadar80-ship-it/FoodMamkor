/**
 * MEH-3022 — when the per-business product cap answers 409, the owner sees the
 * server's Hebrew sentence, not the generic "save failed". A server error says
 * that it is not clear whether the product was saved.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { defaultCodeResolver, registerApiErrorResolver } from "@/lib/errors";
import ProductsSection from "@/components/ProductsSection";

// MEH-4281: the reach line reads its own API under AuthProvider; its own test is AlertReachLine.test.jsx.
vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const errorWord = (key) => key.split(".").reduce((at, part) => at?.[part], he.error);
const errorWords = Object.assign(errorWord, { has: (key) => Boolean(errorWord(key)) });
const P = he.settings.products;
const CAP = "אפשר להוסיף עד 100 מוצרים. כדי להוסיף מוצר חדש, צריך קודם למחוק אחד קיים.";

async function submitNewProduct() {
  api.get.mockResolvedValue({ data: [] });
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProductsSection />
    </NextIntlClientProvider>,
  );
  fireEvent.click(await screen.findByText(P.empty.cta));
  fireEvent.change(document.getElementById("new-product-name"), { target: { value: "לחם" } });
  fireEvent.change(document.getElementById("new-product-price-min"), { target: { value: "32" } });
  fireEvent.click(screen.getByText(P.add_submit_cta));
}

beforeEach(() => vi.clearAllMocks());

describe("product cap error", () => {
  it("409 shows the server's cap sentence", async () => {
    api.post.mockRejectedValue({ response: { status: 409, data: { detail: CAP } } });
    await submitNewProduct();
    expect(await screen.findByText(CAP)).toBeInTheDocument();
  });

  it("500 says it is not clear whether the product was saved", async () => {
    registerApiErrorResolver(defaultCodeResolver(errorWords));
    api.post.mockRejectedValue({ response: { status: 500, data: { detail: "boom" } } });
    await submitNewProduct();
    expect(await screen.findByText(he.error.mapper.create_unclear)).toBeInTheDocument();
    registerApiErrorResolver();
    expect(screen.queryByText("boom")).toBeNull();
  });
});

// MEH-3261: an approved business's product text refused by the AI check
// answers 422 with a Hebrew sentence — shown as-is on create and on edit.
const REJECTED = "הטקסט אינו עומד בהנחיות הקהילה שלנו. אפשר לנסח מחדש ולשמור שוב.";

describe("AI-rejected product text (MEH-3261)", () => {
  it("422 on create shows the server's sentence", async () => {
    api.post.mockRejectedValue({ response: { status: 422, data: { detail: REJECTED } } });
    await submitNewProduct();
    expect(await screen.findByText(REJECTED)).toBeInTheDocument();
  });

  it("422 on edit shows the server's sentence", async () => {
    api.get.mockResolvedValue({
      data: [{ id: "p1", name: "לחם", price_min: 32, price_max: null }],
    });
    api.put.mockRejectedValue({ response: { status: 422, data: { detail: REJECTED } } });
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <ProductsSection />
      </NextIntlClientProvider>,
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: P.card.edit_aria_template.replace("{name}", "לחם"),
      }),
    );
    fireEvent.click(await screen.findByText(P.save_edit_cta));
    expect(await screen.findByText(REJECTED)).toBeInTheDocument();
  });
});

// With many products the forms are a long way from the top of the list, and the
// page moved the owner there, away from the photo or the button she had pressed.
describe("the error is written beside what failed", () => {
  const badFile = () => new File(["x"], "menu.txt", { type: "text/plain" });
  const pick = () => fireEvent.change(screen.getByTestId("product-image-input"), { target: { files: [badFile()] } });
  const inOrder = (...nodes) =>
    nodes.slice(1).every((node, i) => nodes[i].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("a new product: the photo's error is by the photo, the save's by the button", async () => {
    api.post.mockRejectedValue({ response: { status: 500, data: {} } });
    await submitNewProduct();
    const saveError = await screen.findByText(P.errors.save_failed);
    expect(inOrder(screen.getByLabelText(P.form.name_label, { exact: false }), saveError, screen.getByText(P.add_submit_cta))).toBe(true);

    pick();
    const photoError = await screen.findByText(P.errors.upload_type);
    expect(inOrder(screen.getByTestId("product-image-input"), photoError, screen.getByLabelText(P.form.name_label, { exact: false }))).toBe(true);
    expect(screen.queryByText(P.errors.save_failed)).toBeNull();
  });

  it("an open product: the same, inside its own form", async () => {
    api.get.mockResolvedValue({ data: [{ id: "p1", name: "לחם", price_min: 32, price_max: null }] });
    api.put.mockRejectedValue({ response: { status: 500, data: {} } });
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <ProductsSection />
      </NextIntlClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: P.card.edit_aria_template.replace("{name}", "לחם") }));
    pick();
    expect(inOrder(screen.getByTestId("product-image-input"), await screen.findByText(P.errors.upload_type), screen.getByLabelText(P.form.name_label, { exact: false }))).toBe(true);
    fireEvent.click(screen.getByText(P.save_edit_cta));
    const saveError = await screen.findByText(P.errors.save_failed);
    expect(inOrder(screen.getByLabelText(P.form.name_label, { exact: false }), saveError, screen.getByText(P.save_edit_cta))).toBe(true);
  });
});
