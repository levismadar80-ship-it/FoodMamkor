// MEH-4821: the product form and the discount forms show the product as it will
// stand on the page, drawn by the page's own row or photo card.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import api from "@/lib/api";
import ProductsSection from "@/components/ProductsSection";
import ProductDiscountField from "@/components/dashboard/ProductDiscountField";
import { previewProduct, withDeal, withSale, withSizesSale } from "@/lib/product-preview";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={String(href)} {...rest}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));

const P = he.settings.products;
const IMG = "https://res.cloudinary.com/demo/image/upload/a.jpg";
const HALLA = { id: "p1", name: "חלה", price_min: 30, price_max: null, price_unit: "unit", image_url: null, variants: [] };
const show = (ui) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>{ui}</NextIntlClientProvider>);
const text = (el) => el.textContent.replace(/\u00a0/g, " ");
const preview = (id = "product-preview") => screen.queryByTestId(id);
const type = (el, value) => fireEvent.change(el, { target: { value } });
const field = (id) => document.getElementById(id);

async function openAdd(products) {
  api.get.mockImplementation((url) => Promise.resolve({ data: url === "/producers/me/products" ? products : [] }));
  show(<ProductsSection />);
  fireEvent.click((await screen.findAllByText(products.length ? P.add_cta : P.empty.cta))[0]);
}

beforeEach(() => vi.clearAllMocks());

describe("the product form", () => {
  it("shows nothing before there is a name, then name, price and description as they are typed", async () => {
    await openAdd([]);
    expect(preview()).toBeNull();
    type(field("new-product-name"), "עוגת שמרים");
    expect(text(preview())).toContain("כך זה ייראה ללקוחות");
    expect(text(preview())).toContain("עוגת שמרים");
    expect(text(preview())).toContain(he.product_price.varies);
    type(field("new-product-price-min"), "45");
    expect(text(preview())).toContain("45 ₪");
    expect(text(preview())).not.toContain(he.product_price.varies);
  });

  it("is a look only: nothing in it can be pressed", async () => {
    await openAdd([HALLA]);
    type(field("new-product-name"), "פיתה");
    expect(within(preview()).getByTestId("product-preview-row").closest("[inert]")).not.toBeNull();
  });

  it("an edit starts from the saved product and follows the form", async () => {
    api.get.mockImplementation((url) => Promise.resolve({ data: url === "/producers/me/products" ? [{ ...HALLA, description: "קלועה" }] : [] }));
    show(<ProductsSection />);
    fireEvent.click(within(await screen.findByTestId("product-row")).getAllByRole("button")[0]);
    if (!preview()) fireEvent.click(await screen.findByRole("menuitem", { name: he.dashboard.producer.nav.edit }));
    expect(text(preview())).toContain("קלועה");
    type(field("edit-product-p1-price-min"), "36");
    expect(text(preview())).toContain("36 ₪");
  });
});

describe("the discount forms", () => {
  const open = (product, kind) => {
    show(<ProductDiscountField product={product} cost={null} onAddCost={() => {}} onSaved={() => {}} />);
    fireEvent.click(screen.getByTestId("product-discount-open"));
    fireEvent.click(document.getElementById(`discount-${product.id}-${kind}`));
  };

  it("a sale: the new price, and the regular one struck, only while it is lower", () => {
    open(HALLA, "sale");
    expect(preview("discount-preview")).toBeNull();
    type(screen.getByTestId("product-sale-price-input"), "24");
    expect(text(preview("discount-preview"))).toMatch(/24 ₪.*30 ₪/);
    type(screen.getByTestId("product-sale-price-input"), "30");
    expect(preview("discount-preview")).toBeNull();
  });

  it("a set: «3 ב-» as the page writes it", () => {
    open(HALLA, "set");
    type(screen.getByTestId("product-multi-buy-qty-input"), "3");
    type(screen.getByTestId("product-multi-buy-price-input"), "80");
    expect(within(preview("discount-preview")).getByTestId("product-price-multi-buy")).toHaveTextContent(/3.*80/);
  });

  it("percent by quantity: a line for every step, nothing while a step is wrong", () => {
    open(HALLA, "percent");
    const steps = () => within(preview("discount-preview")).getAllByTestId("product-price-qty-discount");
    expect(steps()).toHaveLength(1);
    fireEvent.click(screen.getByTestId("product-percent-add"));
    expect(preview("discount-preview")).toBeNull();
    type(screen.getAllByTestId("product-percent-qty")[1], "10");
    type(screen.getAllByTestId("product-percent-value")[1], "15");
    expect(steps()).toHaveLength(2);
  });
});

describe("previewProduct", () => {
  const sale = { price_agorot: 2400, regular_agorot: 3000, ends_at: "2099-01-01T00:00:00Z" };
  const body = (over) => ({ name: "חלה", price_min: 30, price_max: null, ...over });

  it("a changed price keeps a sale that is still lower, beside the new price", () => {
    expect(previewProduct(body({ price_min: 36 }), { ...HALLA, sale }).sale).toMatchObject({ price_agorot: 2400, regular_agorot: 3600 });
    expect(previewProduct(body({ price_min: 20 }), { ...HALLA, sale }).sale).toBeNull();
    expect(previewProduct(body(), { ...HALLA, sale }).sale).toBe(sale);
  });

  it("a deal that no longer saves anything goes", () => {
    const multi_buy = { qty: 3, price_agorot: 8000 };
    expect(previewProduct(body({ price_min: 28 }), { ...HALLA, multi_buy }).multi_buy).toBe(multi_buy);
    expect(previewProduct(body({ price_min: 20 }), { ...HALLA, multi_buy }).multi_buy).toBeNull();
  });

  it("the old price in words shows only while there is no number", () => {
    expect(previewProduct(body({ price_min: null }), { ...HALLA, price_range: "30-40" }).price_range).toBe("30-40");
    expect(previewProduct(body(), { ...HALLA, price_range: "30-40" }).price_range).toBeUndefined();
  });

  it("a percent off sizes shows the cheapest one in stock", () => {
    const sizes = [{ id: "s", price_agorot: 1000, in_stock: false }, { id: "m", price_agorot: 2000, in_stock: true }, { id: "l", price_agorot: 3000, in_stock: true }];
    expect(withSizesSale({ ...HALLA, variants: sizes }, 10, "2099-01-01T00:00:00Z").sale).toMatchObject({ price_agorot: 1800, regular_agorot: 2000, percent: 10 });
    expect(withSizesSale({ ...HALLA, variants: sizes }, null, "x")).toBeNull();
  });

  it("nothing for a price that saves nothing, or a product with a range", () => {
    expect(withSale(HALLA, 3000, "x")).toBeNull();
    expect(withSale({ ...HALLA, price_max: 40 }, 2000, "x")).toBeNull();
    expect(withDeal(HALLA, 3, 9000)).toBeNull();
    expect(withDeal(HALLA, null, 5000)).toBeNull();
  });
});

describe("rows or photos", () => {
  it("the photo card only when every product has a photo", async () => {
    const { default: ProductPreview, ShopProducts } = await import("@/components/dashboard/ProductPreview");
    const draft = { ...HALLA, image_url: IMG };
    const at = (shop) => <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem"><ShopProducts.Provider value={shop}><ProductPreview product={draft} /></ShopProducts.Provider></NextIntlClientProvider>;
    const { rerender } = render(at([HALLA, { ...HALLA, id: "p2", image_url: IMG }]));
    expect(screen.getByTestId("product-photo-grid")).toBeInTheDocument();
    rerender(at([HALLA, { ...HALLA, id: "p2" }]));
    expect(screen.queryByTestId("product-photo-grid")).toBeNull();
    expect(screen.getByTestId("product-preview-row")).toBeInTheDocument();
  });
});
