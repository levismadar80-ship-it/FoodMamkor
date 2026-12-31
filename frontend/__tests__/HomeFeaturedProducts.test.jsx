import { createElement } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";

/**
 * Home «היכרות», 22/12/2026 (Sapir's decision card): three of the
 * business's products with photo and price, its logo, and a filled button.
 *
 * Cells (5-state rule): products 0 → no row · 1 → one row · many → at most
 * three, photo-less ones left out · a payload off the contract → no row. Logo: none → no badge · one →
 * badge.
 */
const serverFirstJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server-first-json", () => ({ serverFirstJson }));
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, v) => `${ns ? `${ns}.${k}` : k}${v?.name ? `:${v.name}` : ""}`,
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...p }) => createElement("a", { href, ...p }, children),
}));
vi.mock("next/image", () => ({
  default: ({ alt, src, className, onError, ...p }) =>
    createElement("img", { alt, src, className, onError, "data-testid": p["data-testid"] }),
}));
vi.mock("@/components/FadeInSection", () => ({
  default: ({ children, className }) => <div className={className}>{children}</div>,
}));

import HomeFeaturedProducts from "@/app/[locale]/home/HomeFeaturedProducts";
import { pickFeaturedProducts } from "@/lib/featured-products";
import { withFeaturedProducts } from "@/lib/featured-products-ssr";
import { HomeFeaturedProducer } from "@/app/[locale]/home/HomeStaticBlocks";
import { FeaturedBusinessSchema } from "@/lib/api-responses-business";
import { contractRow, uuidFor } from "./helpers/contract-row";

function productSchema() {
  let s = FeaturedBusinessSchema._zod.def.shape.products;
  while (s._zod.def.type !== "array") s = s._zod.def.innerType;
  return s._zod.def.element;
}

const product = (name, extra = {}) =>
  contractRow(productSchema(), {
    id: uuidFor(name),
    name,
    image_url: `https://res.cloudinary.com/demo/image/upload/v1/${name}.jpg`,
    price_min: "18",
    price_max: "18",
    ...extra,
  });

const business = (products) =>
  contractRow(FeaturedBusinessSchema, { id: uuidFor("garden"), name: "הגינה", products });

const ID = uuidFor("garden");

describe("pickFeaturedProducts", () => {
  it("keeps the first three with a photo, in the owner's order", () => {
    const rows = [product("a"), product("no-photo", { image_url: null }), product("b"), product("c"), product("d")];
    expect(pickFeaturedProducts(business(rows)).map((p) => p.name)).toEqual(["a", "b", "c"]);
  });

  it("follows the business page's order: the owner's groups first (PR 7174 review)", () => {
    const rows = [product("loose"), product("in-bread", { group_id: "g-bread" })];
    const data = contractRow(FeaturedBusinessSchema, {
      id: uuidFor("garden"),
      name: "הגינה",
      products: rows,
      product_groups: [{ id: "g-bread", name: "לחמים" }],
    });
    expect(pickFeaturedProducts(data).map((p) => p.name)).toEqual(["in-bread", "loose"]);
  });

  it("returns nothing for a payload off the contract", () => {
    expect(pickFeaturedProducts({ products: "nope" })).toEqual([]);
  });
});

describe("HomeFeaturedProducts", () => {
  const row = (products) => render(<HomeFeaturedProducts href="/the-garden" products={products} />);

  it("one row per product, each opening the business page", () => {
    row([product("עגבניות"), product("חסה")]);
    const tiles = screen.getAllByTestId("home-featured-product");
    expect(tiles).toHaveLength(2);
    expect(tiles[0]).toHaveAttribute("href", "/the-garden");
    expect(within(tiles[0]).getByText("עגבניות")).toBeInTheDocument();
  });

  it("one product: one row", () => {
    row([product("חסה")]);
    expect(screen.getAllByTestId("home-featured-product")).toHaveLength(1);
  });

  it("a free-text price shows as the business page shows it", () => {
    row([product("עוגה", { price_min: null, price_max: null, price_range: "מ-250 ₪" })]);
    expect(within(screen.getByTestId("home-featured-product")).getByText("מ-250 ₪")).toBeInTheDocument();
  });

  it.each([["an empty list", []], ["no list", undefined]])("%s: no row and no reserved place (207px jump, 23/12/2026)", (_name, products) => {
    const { container } = row(products);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("the products come with the page (207px jump, 23/12/2026)", () => {
  it("the server read: the tiles' fields only, and an empty list when no product has a photo", async () => {
    serverFirstJson.mockResolvedValueOnce(business([product("חסה", { description: "ארוך" }), product("b", { image_url: null })]));
    const { products } = await withFeaturedProducts({ id: ID, name: "הגינה" });
    expect(products.map((p) => p.name)).toEqual(["חסה"]);
    expect(products[0]).not.toHaveProperty("description");
    serverFirstJson.mockResolvedValueOnce(business([product("b", { image_url: null })]));
    expect((await withFeaturedProducts({ id: ID })).products).toEqual([]);
  });

  it("the server read failed, or no business: handed on as it was", async () => {
    serverFirstJson.mockResolvedValueOnce(null);
    expect(await withFeaturedProducts({ id: ID })).toEqual({ id: ID });
    expect(await withFeaturedProducts(null)).toBeNull();
  });
});

describe("HomeFeaturedProducer (22/12/2026)", () => {
  const FEATURED = {
    id: ID,
    name: "הגינה של רותם",
    quote: "ירקות העונה מהגינה",
    photo: "https://res.cloudinary.com/demo/image/upload/v1/garden.jpg",
    href: "/the-garden",
  };

  it("shows the logo beside the name when the business has one, and none without", () => {
    const { unmount } = render(<HomeFeaturedProducer featured={{ ...FEATURED, logo: "https://res.cloudinary.com/demo/image/upload/v1/logo.png" }} />);
    expect(screen.getByTestId("home-featured-logo")).toBeInTheDocument();
    unmount();
    render(<HomeFeaturedProducer featured={{ ...FEATURED, logo: null }} />);
    expect(screen.queryByTestId("home-featured-logo")).not.toBeInTheDocument();
  });

  it("a logo that fails to load is taken away, never a broken glyph", () => {
    render(<HomeFeaturedProducer featured={{ ...FEATURED, logo: "https://res.cloudinary.com/demo/image/upload/v1/gone.png" }} />);
    fireEvent.error(screen.getByTestId("home-featured-logo"));
    expect(screen.queryByTestId("home-featured-logo")).not.toBeInTheDocument();
  });

  it("the meet link is a filled pill, full width on a phone", () => {
    render(<HomeFeaturedProducer featured={FEATURED} />);
    const cta = screen.getByTestId("home-featured-cta");
    expect(cta).toHaveAttribute("href", "/the-garden");
    expect(cta.className.split(/\s+/)).toEqual(expect.arrayContaining(["rounded-full", "bg-action-primary", "w-full"]));
  });
});

describe("HomeFeaturedProducts layout (30/12/2026, Sapir)", () => {
  // jsdom has no layout: the classes stand for «full-width rows under each
  // other», so a lone product never leaves an empty place beside it.
  it.each([1, 2, 3])("%i product(s): full-width rows, photo first, never columns", (n) => {
    render(<HomeFeaturedProducts href="/b" products={["a", "b", "c"].slice(0, n).map((x) => product(x))} />);
    expect(screen.getByTestId("home-featured-products").className).not.toMatch(/grid-cols/);
    const rows = screen.getAllByTestId("home-featured-product");
    expect(rows).toHaveLength(n);
    rows.forEach((row, index) => {
      const photo = within(row).getByTestId("product-thumb");
      const name = within(row).getByText(["a", "b", "c"][index], { exact: false });
      expect(photo.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });
});
