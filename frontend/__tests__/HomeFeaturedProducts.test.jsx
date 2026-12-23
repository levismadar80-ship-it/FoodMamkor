import { createElement } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";

/**
 * Home «היכרות» band, 22/12/2026 (Sapir's decision card): three of the
 * business's products with photo and price, its logo, and a filled button.
 *
 * Cells (5-state rule): products 0 → no row · 1 → one tile · many → at most
 * three, photo-less ones left out · read on its way → a reserved
 * slot · a payload off the contract → no row. Logo: none → no badge · one →
 * badge.
 */
const apiState = vi.hoisted(() => ({ data: undefined, error: undefined, calls: [] }));
vi.mock("@/lib/use-api", () => ({
  useApi: (path, options) => {
    apiState.calls.push({ path, options });
    return { data: apiState.data === undefined ? undefined : options.transform(apiState.data), error: apiState.error };
  },
}));
const serverFirstJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server-first-json", () => ({ serverFirstJson }));
vi.mock("@/hooks/useNearViewport", () => ({ default: () => [{ current: null }, true] }));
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
import { FeaturedBusinessSchema } from "@/lib/api-responses";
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
  it("reads the business by id and shows one tile per product, each opening its page", () => {
    apiState.data = business([product("עגבניות"), product("חסה")]);
    render(<HomeFeaturedProducts id={ID} href="/the-garden" />);
    expect(apiState.calls.at(-1).path).toBe(`/producers/${ID}`);
    const tiles = screen.getAllByTestId("home-featured-product");
    expect(tiles).toHaveLength(2);
    expect(tiles[0]).toHaveAttribute("href", "/the-garden");
    expect(within(tiles[0]).getByText("עגבניות")).toBeInTheDocument();
  });

  it("one product: one tile", () => {
    apiState.data = business([product("חסה")]);
    render(<HomeFeaturedProducts id={ID} href="/the-garden" />);
    expect(screen.getAllByTestId("home-featured-product")).toHaveLength(1);
  });

  it("a free-text price shows as the business page shows it", () => {
    apiState.data = business([product("עוגה", { price_min: null, price_max: null, price_range: "מ-250 ₪" })]);
    render(<HomeFeaturedProducts id={ID} href="/the-garden" />);
    expect(within(screen.getByTestId("home-featured-product")).getByText("מ-250 ₪")).toBeInTheDocument();
  });

  it("no product with a photo: no row at all", () => {
    apiState.data = business([product("a", { image_url: null })]);
    render(<HomeFeaturedProducts id={ID} href="/the-garden" />);
    expect(screen.queryByTestId("home-featured-products")).not.toBeInTheDocument();
    expect(screen.queryByTestId("home-featured-products-slot")).not.toBeInTheDocument();
  });

  it("while the read is on its way, a reserved slot holds the row's place", () => {
    apiState.data = undefined;
    render(<HomeFeaturedProducts id={ID} href="/the-garden" />);
    expect(screen.getByTestId("home-featured-products-slot")).toBeInTheDocument();
  });
});

describe("the products come with the page (207px jump, 23/12/2026)", () => {
  const read = (path) => apiState.calls.filter((c) => c.path === path).length;

  it("none with a photo: no reserved place from the first frame, and no read", () => {
    apiState.data = undefined;
    apiState.calls.length = 0;
    render(<HomeFeaturedProducer featured={{ id: ID, name: "הגינה", quote: "ירקות", href: "/the-garden", products: [] }} />);
    expect(screen.getByTestId("home-featured-cta")).toBeInTheDocument();
    expect(screen.queryByTestId("home-featured-products-slot")).not.toBeInTheDocument();
    expect(read(`/producers/${ID}`)).toBe(0);
  });

  it("with photos: the tiles are there from the first frame, and no read", () => {
    apiState.data = undefined;
    apiState.calls.length = 0;
    render(<HomeFeaturedProducts id={ID} href="/the-garden" initial={[product("חסה"), product("גזר")]} />);
    expect(screen.getAllByTestId("home-featured-product")).toHaveLength(2);
    expect(read(`/producers/${ID}`)).toBe(0);
  });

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

describe("HomeFeaturedProducer band (22/12/2026)", () => {
  const FEATURED = {
    id: ID,
    name: "הגינה של רותם",
    quote: "ירקות העונה מהגינה",
    photo: "https://res.cloudinary.com/demo/image/upload/v1/garden.jpg",
    href: "/the-garden",
  };

  it("shows the logo badge when the business has one, and none without", () => {
    apiState.data = business([]);
    const { unmount } = render(<HomeFeaturedProducer featured={{ ...FEATURED, logo: "https://res.cloudinary.com/demo/image/upload/v1/logo.png" }} />);
    expect(screen.getByTestId("home-featured-logo")).toBeInTheDocument();
    unmount();
    render(<HomeFeaturedProducer featured={{ ...FEATURED, logo: null }} />);
    expect(screen.queryByTestId("home-featured-logo")).not.toBeInTheDocument();
  });

  it("a logo that fails to load is taken away, never a broken glyph", () => {
    apiState.data = business([]);
    render(<HomeFeaturedProducer featured={{ ...FEATURED, logo: "https://res.cloudinary.com/demo/image/upload/v1/gone.png" }} />);
    fireEvent.error(screen.getByTestId("home-featured-logo"));
    expect(screen.queryByTestId("home-featured-logo")).not.toBeInTheDocument();
  });

  it("the meet link is a filled pill, full width on a phone", () => {
    apiState.data = business([]);
    render(<HomeFeaturedProducer featured={FEATURED} />);
    const cta = screen.getByTestId("home-featured-cta");
    expect(cta).toHaveAttribute("href", "/the-garden");
    expect(cta.className.split(/\s+/)).toEqual(expect.arrayContaining(["rounded-full", "bg-background", "w-full"]));
  });
});
