// The sale price «במקום X ₪» (26/12): on the page and in the owner's editor.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/lib/api", () => ({ default: { put: vi.fn(), delete: vi.fn() } }));

import api from "@/lib/api";
import ProductPrice from "@/components/ProductPrice";
import ProductDiscountField from "@/components/dashboard/ProductDiscountField";
import ProductVariantsBlock from "@/components/public/ProductVariantsBlock";
import { salePriceAfter } from "@/lib/discount-margin";
import { pickDiscount } from "./helpers/discount-choice";

const ID = "0a000000-0000-4000-8000-00000000000a";
const SALE = { price_agorot: 2200, regular_agorot: 2800, ends_at: "2026-12-29T21:59:00Z" };
const product = (over = {}) => ({ id: ID, price_min: 28, price_max: null, price_unit: "unit", variants: [], sale: null, sale_opens_at: null, ...over });
const wrap = (node) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{node}</NextIntlClientProvider>);
const text = (el) => el.textContent.replaceAll("\u00A0", " ");

beforeEach(() => {
  api.put.mockReset();
  api.delete.mockReset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-26T08:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("ProductPrice with a sale", () => {
  it("shows the sale price and the regular one struck, with «במקום»", () => {
    const { container } = wrap(<ProductPrice product={product({ sale: SALE })} />);
    expect(text(container)).toBe("22 ₪ במקום 28 ₪ המבצע עד 29.12");
    const sale = screen.getByTestId("product-price-sale");
    // Only the regular price is struck; the word «במקום» is not.
    const struck = within(sale).getByText(/28/);
    expect(struck.tagName).toBe("S");
    expect(struck).not.toHaveAttribute("aria-hidden");
  });

  it("the last day is the day in Israel, not in UTC", () => {
    // 00:30 on 30.12 in Israel is still 29.12 in UTC.
    wrap(<ProductPrice product={product({ sale: { ...SALE, ends_at: "2026-12-29T22:30:00Z" } })} />);
    expect(screen.getByTestId("product-price-sale-until")).toHaveTextContent("המבצע עד 30.12");
  });

  it("a sale past its end (a page cached before it ended) shows the regular price", () => {
    const ended = { ...SALE, ends_at: new Date(Date.now() - 60_000).toISOString() };
    const { container } = wrap(<ProductPrice product={product({ sale: ended })} />);
    expect(text(container)).toBe("28 ₪");
  });

  it("without a sale shows the price alone, as before", () => {
    const { container } = wrap(<ProductPrice product={product()} />);
    expect(text(container)).toBe("28 ₪");
    expect(screen.queryByTestId("product-price-sale")).toBeNull();
  });
});

describe("the owner's sale", () => {
  it("a sale past its end, on a page left open, no longer shows as running", () => {
    const ended = { ...SALE, ends_at: new Date(Date.now() - 60_000).toISOString() };
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product({ sale: ended, sale_opens_at: new Date(Date.now() + 29 * 86_400_000).toISOString() })} onSaved={vi.fn()} />);
    expect(screen.queryByTestId("product-sale-running")).toBeNull();
    expect(screen.getByTestId("product-discount-open")).toBeInTheDocument();
  });

  it("a running sale: the line, and the button ends it", async () => {
    const saved = product();
    api.delete.mockResolvedValue({ data: saved });
    const onSaved = vi.fn();
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product({ sale: { ...SALE, ends_at: "2099-01-03T21:59:00Z" } })} onSaved={onSaved} />);
    expect(text(screen.getByTestId("product-sale-running"))).toContain("מבצע: 22 ₪ במקום 28 ₪ עד 3.1");
    fireEvent.click(screen.getByTestId("product-sale-end"));
    // It can't be taken back for 30 days, so it asks first.
    expect(api.delete).not.toHaveBeenCalled();
    expect(text(screen.getByTestId("ask-first"))).toContain("המחיר יחזור ל-28 ₪");
    fireEvent.click(screen.getByTestId("ask-first-confirm"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    expect(api.delete).toHaveBeenCalledWith(`/producers/me/products/${ID}/sale`);
  });

  it.each([
    ["a price range", { price_max: 40 }],
    ["an option with no exact price", { price_max: 40, variants: [{ id: "a", name: "קטנה", price_agorot: 3000 }, { id: "b", name: "גדולה", price_agorot: null }] }],
    ["no price", { price_min: null }],
  ])("%s: only the line that says why", (_, over) => {
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product(over)} onSaved={() => {}} />);
    expect(screen.getByTestId("product-discount-note").textContent).toBe(he.settings.products.discount.not_eligible);
    expect(screen.queryByTestId("product-discount-open")).toBeNull();
  });

  it("before sale_opens_at: the date it can open from", () => {
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product({ sale_opens_at: "2027-01-10T08:00:00Z" })} onSaved={() => {}} />);
    fireEvent.click(screen.getByTestId("product-discount-open"));
    expect(screen.getByLabelText(/מחיר מבצע/)).toBeDisabled();
    expect(screen.getByText(/מ-10\.1/)).toBeInTheDocument();
  });

  it("sends agorot and the end of the day in Israel, 7 days ahead", async () => {
    api.put.mockResolvedValue({ data: product({ sale: SALE }) });
    const onSaved = vi.fn();
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product()} onSaved={onSaved} />);
    pickDiscount("sale");
    fireEvent.change(screen.getByTestId("product-sale-price-input"), { target: { value: "22" } });
    fireEvent.click(screen.getByTestId("product-sale-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.put).toHaveBeenCalledWith(`/producers/me/products/${ID}/sale`, {
      price_agorot: 2200,
      ends_at: "2027-01-02T21:59:00.000Z",
    });
  });

  it("shows the server's sentence on a 409, and sends nothing for a non-number", async () => {
    api.put.mockRejectedValue({ response: { status: 409, data: { detail: "מחיר המבצע צריך להיות נמוך מהמחיר הרגיל" } } });
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product()} onSaved={() => {}} />);
    pickDiscount("sale");
    fireEvent.click(screen.getByTestId("product-sale-save"));
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("product-sale-price-input"), { target: { value: "30" } });
    fireEvent.click(screen.getByTestId("product-sale-save"));
    expect(await screen.findByText("מחיר המבצע צריך להיות נמוך מהמחיר הרגיל")).toBeTruthy();
  });
});

describe("a percent sale on options with prices of their own", () => {
  const variants = [
    { id: "s", name: "קטנה", price_agorot: 2000, in_stock: true },
    { id: "b", name: "גדולה", price_agorot: 3500, in_stock: true },
  ];
  const sizes = [
    { id: "s", price_agorot: 1800, regular_agorot: 2000 },
    { id: "b", price_agorot: 3150, regular_agorot: 3500 },
  ];
  const sale = { ...SALE, price_agorot: 1800, regular_agorot: 2000, percent: 10, sizes };
  const sized = (over = {}) => product({ price_min: 20, variants, ...over });
  const field = (over, onSaved = () => {}) => wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={sized(over)} onSaved={onSaved} />);

  // The same cases as the server's test_a_percent_rounds_down_to_ten_agorot.
  it.each([[2000, 10, 1800], [3500, 15, 2970], [1990, 10, 1790], [100, 1, 90], [55, 90, 0]])("%i less %i%% is %i, as the server counts", (regular, percent, after) => {
    expect(salePriceAfter(regular, percent)).toBe(after);
  });

  it("asks for a percent, shows each option's price after it, and sends the percent", async () => {
    api.put.mockResolvedValue({ data: {} });
    const onSaved = vi.fn();
    field({}, onSaved);
    pickDiscount("sale");
    fireEvent.change(screen.getByTestId("product-sale-price-input"), { target: { value: "15" } });
    const list = await screen.findByTestId("discount-sizes");
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(text(list)).toContain("29.70 ₪");
    fireEvent.click(screen.getByTestId("product-sale-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.put).toHaveBeenCalledWith(`/producers/me/products/${ID}/sale`, { percent: 15, ends_at: "2027-01-02T21:59:00.000Z" });
  });

  it.each(["", "0", "91", "10.5"])("«%s» is not a percent: says so and sends nothing", (value) => {
    field();
    pickDiscount("sale");
    fireEvent.change(screen.getByTestId("product-sale-price-input"), { target: { value } });
    fireEvent.click(screen.getByTestId("product-sale-save"));
    expect(screen.getByText(he.settings.products.sale.percent_invalid)).toBeTruthy();
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("product-sale-price-input"), { target: { value: "20" } });
    expect(screen.queryByText(he.settings.products.sale.percent_invalid)).toBeNull();
  });

  it("while it runs the owner reads the percent", () => {
    field({ sale });
    expect(text(screen.getByTestId("product-sale-running"))).toContain("10% הנחה על כל האפשרויות");
  });

  it("the page: «מ-» the cheapest, and both prices on every option", () => {
    const { container } = wrap(<ProductPrice product={sized({ sale })} />);
    expect(screen.getByTestId("product-price-from")).toBeTruthy();
    expect(text(container)).toContain("18 ₪ במקום 20 ₪");
    wrap(<ProductVariantsBlock product={sized({ sale })} />);
    expect(screen.getAllByTestId("product-variant-was").map(text)).toEqual(["במקום 20 ₪", "במקום 35 ₪"]);
  });

  it("a sale past its end leaves the regular price on every option", () => {
    wrap(<ProductVariantsBlock product={sized({ sale: { ...sale, ends_at: new Date(Date.now() - 60_000).toISOString() } })} />);
    expect(screen.queryByTestId("product-variant-was")).toBeNull();
    expect(text(screen.getAllByTestId("product-variant-row")[1])).toContain("35 ₪");
  });

  it("options at the product's own price show its sale price, not the regular one", () => {
    const plain = variants.map((v) => ({ ...v, price_agorot: null }));
    wrap(<ProductVariantsBlock product={product({ variants: plain, sale: SALE })} />);
    expect(screen.getAllByTestId("product-variant-row").map((r) => /22 ₪/.test(text(r)))).toEqual([true, true]);
  });

  it("only one option in stock: no «מ-»", () => {
    wrap(<ProductPrice product={sized({ sale, variants: [variants[0], { ...variants[1], in_stock: false }] })} />);
    expect(screen.queryByTestId("product-price-from")).toBeNull();
  });
});
