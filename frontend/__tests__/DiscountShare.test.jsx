// Refs MEH-4896 (27/12/2026): the ready message under a discount that applies.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

vi.mock("@/lib/api", () => ({ default: { put: vi.fn(), delete: vi.fn() } }));
import he from "@/messages/he.json";
import ProductDiscountField from "@/components/dashboard/ProductDiscountField";
import { discountSharePage, sharePageFor } from "@/lib/discount-share";

const PAGE = { name: "מאפיית הכפר", url: "https://mehamakor.co.il/kfar?src=wa" };
const LINK = `בחנות של ${PAGE.name}: ${PAGE.url}`;
const SALE = { price_agorot: 2200, regular_agorot: 3000, ends_at: "2099-01-03T21:59:00Z" };
const STEPS = [{ min_qty: 5, percent: 10 }, { min_qty: 10, percent: 15 }];
const SET = { multi_buy_qty: 3, multi_buy_price_agorot: 7500 };
const base = { id: "p1", name: "לחם כוסמין", price_min: 30, price_max: null, price_unit: "unit", variants: [], sale: null };
const field = (over = {}, sharePage = PAGE) => render(
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    <ProductDiscountField product={{ ...base, ...over }} cost={null} onAddCost={vi.fn()} onSaved={vi.fn()} sharePage={sharePage} />
  </NextIntlClientProvider>,
);
// Without the marks that keep a name's direction and the fixed spaces.
const message = () => screen.getByTestId("discount-share-text").textContent.replace(/[\u2066-\u2069]/g, "").replaceAll("\u00A0", " ");

describe("a message about the discount", () => {
  it("closed at first; the button opens the text with both ways to send it", () => {
    field({ sale: SALE });
    expect(screen.getByTestId("discount-share-text")).not.toBeVisible();
    fireEvent.click(screen.getByTestId("discount-share-open"));
    expect(screen.getByTestId("discount-share-open")).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("discount-share-text")).toBeVisible();
    expect(screen.getByTestId("discount-share-whatsapp")).toBeVisible();
    expect(screen.getByTestId("discount-share-copy")).toBeVisible();
  });

  it.each([
    ["a sale", { sale: SALE }, /^לחם כוסמין ב-22 ?₪ במקום 30 ?₪, עד .+$/],
    ["a sale by weight", { sale: SALE, price_unit: "kg" }, /ב-22 ?₪ לק״ג במקום 30 ?₪/],
    ["a percent sale", { sale: { ...SALE, percent: 10 } }, /^לחם כוסמין ב-10% הנחה, עד .+$/],
    ["a set", { ...SET, multi_buy: { qty: 3, price_agorot: 7500 } }, /^לחם כוסמין: 3 יחידות ב-75 ?₪$/],
    ["percent steps", { set_qty_discounts: STEPS, qty_discounts: STEPS }, /^לחם כוסמין: 10% הנחה על 5 יחידות ומעלה, 15% הנחה על 10 יחידות ומעלה$/],
  ])("%s: what it is, then the page", (_, over, line) => {
    field(over);
    const [first, link] = message().split("\n");
    expect(first).toMatch(line);
    expect(link).toBe(LINK);
  });

  it.each([
    ["no discount", {}, PAGE],
    ["a set that does not apply now", { ...SET, multi_buy: null }, PAGE],
    ["a sale that ended while the form was open", { sale: { ...SALE, ends_at: "2020-01-01T00:00:00Z" } }, PAGE],
    ["a page customers can't open", { sale: SALE }, null],
  ])("%s: no message", (_, over, page) => {
    field(over, page);
    expect(screen.queryByTestId("discount-share")).toBeNull();
  });
});

describe("the page the message links to", () => {
  it("only a live page with a name", () => {
    const live = { status: "approved", name: "מאפיית הכפר", slug: "kfar" };
    expect(discountSharePage(live)?.url).toMatch(/\/kfar\?src=wa$/);
    expect(discountSharePage({ ...live, status: "pending" })).toBeNull();
    expect(discountSharePage({ ...live, name: "" })).toBeNull();
  });
});

describe("a product customers can't buy now gets no message", () => {
  const sizes = (/** @type {boolean[]} */ ...stock) => ({ ...base, in_stock: true, variants: stock.map((in_stock) => ({ in_stock })) });
  it.each([
    ["in stock, no sizes", { ...base, in_stock: true }, true],
    ["one size left", sizes(false, true), true],
    ["every size is out", sizes(false, false), false],
    ["out of stock", { ...base, in_stock: false }, false],
    ["hidden by the admin", { ...base, in_stock: true, hidden_by_admin_at: "2026-12-01T00:00:00Z" }, false],
  ])("%s", (_, product, shown) => expect(sharePageFor(product, "page")).toBe(shown ? "page" : null));
});
