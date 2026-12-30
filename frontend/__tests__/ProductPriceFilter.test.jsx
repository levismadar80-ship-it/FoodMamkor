// A shop's products by price (Sapir 30/12/2026): the panel behind the header's
// own «סינון», from 12 products, and what the list under it does.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { showReal } from "./helpers/real-dynamic";
import { renderHe } from "./helpers/render-with-he";

const toolbar = vi.hoisted(() => ({ last: /** @type {any} */ (null) }));
vi.mock("@/lib/mobile-discovery-toolbar", async (importOriginal) => ({
  ...(await importOriginal()),
  useMobileDiscoveryToolbar: (data) => { toolbar.last = data; return true; },
}));
vi.mock("@/lib/optional-chunk", () => ({ optionalChunk: (load) => load }));
vi.mock("@/components/ui/window-chunk", () => ({ windowChunk: (load) => load, WindowLoading: () => null }));
vi.mock("next/dynamic", async () => ({ default: (await import("./helpers/real-dynamic")).realDynamic() }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal()), usePathname: () => "/shop" }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href }) => <a href={href}>{children}</a>,
  usePathname: () => "/shop",
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => new Promise(() => {})) } }));
vi.mock("@/app/[locale]/producer/[id]/components/ProducerActivities", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/BusinessInfo", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/OwnerCard", () => ({ default: () => null }));
vi.mock("@/components/OwnerSectionEditLink", () => ({ default: () => null }));
vi.mock("@/components/ReportButton", () => ({ default: () => null }));
vi.mock("@/components/ReviewsSection", () => ({ default: () => null }));

import ProducerSections from "@/app/[locale]/producer/[id]/components/ProducerSections";
import FilterSheet from "@/components/FilterSheet";
import ProductSheet from "@/components/public/ProductSheet";

showReal({ FilterSheet, ProductSheet });

const CAKES = "g-cakes";
const BREADS = "g-breads";
const NO_PRICE = 5;
// 12 products; the shop's own order is not by price. Cakes 40–90, breads 15–25.
const PRICES = [60, 90, 40, 75, 55, null, 15, 25, 20, 18, 22, 24];
const products = (n = PRICES.length) => PRICES.slice(0, n).map((price_min, i) => ({
  id: `p${i}`, name: `מוצר ${i}.`, price_min, price_unit: "unit", image_url: null, position: i,
  group_id: i <= NO_PRICE ? CAKES : BREADS,
}));

const show = (over = {}) => renderHe(
  <ProducerSections events={[]} experiences={[]} groupBuys={[]} producer={{
    id: "shop", name: "מאפייה", status: "approved", products: products(),
    product_groups: [{ id: CAKES, name: "עוגות" }, { id: BREADS, name: "לחמים" }], ...over,
  }} />,
);
// The leading product is a row of the list with a mark and a name of its own.
const rows = () => screen.queryAllByTestId(/^(product-row|signature-product-trigger)$/).map((row) => /מוצר \d+(?=\.)/.exec(row.textContent)?.[0]);
const openPanel = () => act(() => toolbar.last.onOpen());
const pick = (name) => fireEvent.click(screen.getByRole("radio", { name }));
const expand = () => fireEvent.click(screen.getByTestId("products-toggle"));
const numbers = (...ids) => ids.map((i) => `מוצר ${i}`);

beforeEach(() => {
  toolbar.last = null;
  Element.prototype.scrollIntoView = vi.fn();
});

describe("when a shop gets the filter", () => {
  it("12 products: the header gets it; 11: it does not", () => {
    const { unmount } = show();
    expect(toolbar.last).toMatchObject({ filterLabel: "סינון", open: false, count: 0 });
    expect(toolbar.last.onOpen).toBeTypeOf("function");
    unmount();
    show({ products: products(PRICES.length - 1) });
    expect(toolbar.last.onOpen).toBeUndefined();
  });

  it("closed, the list is in the shop's own order", () => {
    show();
    expect(rows().slice(0, 4)).toEqual(numbers(0, 1, 2, 3));
  });
});

describe("sorting", () => {
  it("cheapest first, no price last, and back to the shop's order", () => {
    show();
    expand();
    openPanel();
    pick("מחיר: מהנמוך לגבוה");
    expect(rows()).toEqual(numbers(6, 9, 8, 10, 11, 7, 2, 4, 0, 3, 1, NO_PRICE));
    pick("הסדר של בית העסק");
    expect(rows().slice(0, 3)).toEqual(numbers(0, 1, 2));
  });

  it("the leading product takes its own place by price, once", () => {
    show({ top_product_id: "p1", top_product_name: "מוצר 1." });
    expect(rows()[0]).toBe("מוצר 1");
    expand();
    openPanel();
    pick("מחיר: מהנמוך לגבוה");
    expect(rows().filter((name) => name === "מוצר 1")).toHaveLength(1);
    expect(rows()).toHaveLength(PRICES.length);
    expect(rows().at(-2)).toBe("מוצר 1");
  });

  it("inside a group it orders that group alone", () => {
    show();
    openPanel();
    pick("מחיר: מהגבוה לנמוך");
    fireEvent.click(screen.getByRole("button", { name: /לחמים/ }));
    expect(rows()).toEqual(numbers(7, 11, 10, 8, 9, 6));
  });
});

describe("a ceiling", () => {
  it("keeps what is priced under it, marks the button and counts on «הצגה»", () => {
    show();
    openPanel();
    pick(/עד 30/);
    expect(rows()).toEqual(numbers(6, 7, 8, 9, 10, 11));
    expect(toolbar.last.count).toBe(1);
    expect(within(screen.getByRole("dialog")).getByText("הצגת 6 מוצרים")).toBeInTheDocument();
  });

  it("a group with nothing under it says so, and one tap clears", () => {
    show();
    openPanel();
    pick(/עד 30/);
    fireEvent.click(screen.getByRole("button", { name: /עוגות/ }));
    expect(rows()).toEqual([]);
    fireEvent.click(within(screen.getByTestId("product-price-empty")).getByRole("button", { name: "ניקוי הסינון" }));
    expect(rows()).toEqual(numbers(0, 1, 2, 3, 4, NO_PRICE));
    expect(toolbar.last.count).toBe(0);
  });
});
