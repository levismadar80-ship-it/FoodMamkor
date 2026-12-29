// 22/12/2026 (Sapir's decision card): the home «היכרות» band shows a business
// the visitor can get food from when her place is known, and the weekly pick
// for everyone when it is not.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";

// Two reads: the list of businesses, then one business's products.
const { get, getOne } = vi.hoisted(() => ({ get: vi.fn(), getOne: vi.fn() }));
vi.mock("@/lib/api", () => ({
  default: { get: (path, options) => (path === "/producers" ? get(path, options) : getOne(path)) },
}));
// The products' choice has its own test; here: whose, and when.
vi.mock("@/lib/featured-products", () => ({ pickFeaturedProducts: (data) => data?.products ?? [] }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...p }) => <span data-href={href} {...p}>{children}</span>,
  useRouter: () => ({ prefetch: () => {} }),
}));
vi.mock("@/components/FadeInSection", () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock("@/app/[locale]/home/HomeFeaturedProducts", () => ({
  default: ({ products }) => <i data-testid="products">{(products ?? []).map((p) => p.name).join()}</i>,
}));

import he from "@/messages/he.json";
import HomeFeaturedForPlace from "@/app/[locale]/home/HomeFeaturedForPlace";
import { ProducersFeedSchema } from "@/lib/schemas";

const SEED = { id: "seed", name: "הבחירה השבועית", quote: "q", href: "/seed" };
const row = (n, over) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  name: `עסק ${n}`,
  city: "חיפה",
  short_description: "שורה",
  images: ["https://res.cloudinary.com/demo/image/upload/a.jpg"],
  categories: [],
  ...over,
});
const cache = { current: new Map() };
const provider = () => cache.current;
const tree = (props) => (
  <SWRConfig value={{ provider }}>
    <NextIntlClientProvider locale="he" messages={he}>
      <HomeFeaturedForPlace featured={SEED} {...props} />
    </NextIntlClientProvider>
  </SWRConfig>
);
const show = (props) => render(tree(props));
const heading = () => screen.getByRole("heading", { level: 3 });

describe("HomeFeaturedForPlace", () => {
  beforeEach(() => {
    get.mockReset();
    getOne.mockReset().mockResolvedValue({ data: {} });
    cache.current = new Map();
  });

  it("the fixture rows pass the feed schema", () => {
    expect(ProducersFeedSchema.parse([row(1, { delivers: true })])).toHaveLength(1);
  });

  it("no known place: the pick for everyone, and no request", () => {
    show({});
    expect(heading()).toHaveTextContent(SEED.name);
    expect(get).not.toHaveBeenCalled();
  });

  it("a city: a business she can get food from, never one with no delivery or pickup", async () => {
    get.mockResolvedValue({ data: [row(1, {}), row(2, { delivers: true, delivery_nationwide: true })] });
    show({ city: "חיפה" });
    await waitFor(() => expect(heading()).toHaveTextContent("עסק 2"));
    expect(get).toHaveBeenCalledWith("/producers", { params: { delivery_city: "חיפה", pickup_points: true } });
    expect(screen.getByTestId("home-featured-handover")).toHaveTextContent("משלוחים לכל הארץ");
  });

  it("the server's own pick keeps the products it came with, and is not read again", async () => {
    get.mockResolvedValue({ data: [row(1, { delivers: true })] });
    show({ city: "חיפה", featured: { ...SEED, id: row(1).id, products: [{ name: "חלה" }] } });
    await waitFor(() => expect(heading()).toHaveTextContent("עסק 1"));
    expect(screen.getByTestId("products")).toHaveTextContent("חלה");
    expect(getOne).not.toHaveBeenCalled();
  });

  it("the server's read of its own pick failed: no row is added under the painted band", async () => {
    get.mockResolvedValue({ data: [row(1, { delivers: true })] });
    getOne.mockResolvedValue({ data: { products: [{ name: "חלה" }] } });
    show({ city: "חיפה", featured: { ...SEED, id: row(1).id } });
    await waitFor(() => expect(heading()).toHaveTextContent("עסק 1"));
    expect(screen.getByTestId("products")).toBeEmptyDOMElement();
  });

  it("another business is shown only together with its products, never before them", async () => {
    let answer = (/** @type {any} */ _v) => {};
    get.mockResolvedValue({ data: [row(2, { delivers: true })] });
    getOne.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    show({ city: "חיפה" });
    await waitFor(() => expect(getOne).toHaveBeenCalledWith(`/producers/${row(2).id}`));
    expect(heading()).toHaveTextContent(SEED.name);
    answer({ data: { products: [{ name: "גבינה" }] } });
    await waitFor(() => expect(heading()).toHaveTextContent("עסק 2"));
    expect(screen.getByTestId("products")).toHaveTextContent("גבינה");
  });

  it("the products' read fails: the business shows without the row", async () => {
    get.mockResolvedValue({ data: [row(2, { delivers: true })] });
    getOne.mockRejectedValueOnce(new Error("down"));
    show({ city: "חיפה" });
    await waitFor(() => expect(heading()).toHaveTextContent("עסק 2"));
    expect(screen.getByTestId("products")).toBeEmptyDOMElement();
  });

  it("keeps the excluded cities through the feed schema: not «לכל הארץ»", async () => {
    get.mockResolvedValue({ data: [row(1, { delivers: true, delivery_nationwide: true, delivery_excluded_cities: ["אילת"] })] });
    show({ city: "חיפה" });
    await waitFor(() => expect(heading()).toHaveTextContent("עסק 1"));
    expect(screen.getByTestId("home-featured-handover")).toHaveTextContent("משלוחים לאזורים נבחרים");
  });

  it("near me wins over a saved city", async () => {
    get.mockResolvedValue({ data: [row(1, { offers_pickup: true, locations: [{ kind: "pickup", city: "עכו", lat: 32.92, lng: 35.07 }] })] });
    show({ city: "חיפה", geo: { lat: 32.8, lng: 35 } });
    await waitFor(() => expect(heading()).toHaveTextContent("עסק 1"));
    expect(get).toHaveBeenCalledWith("/producers", { params: { lat: 32.8, lng: 35, radius_km: 30 } });
    expect(screen.getByTestId("home-featured-handover")).toHaveTextContent("איסוף מעכו");
  });

  it("near me: a branch near her does not count when the pickup is far away", async () => {
    const far = [{ kind: "branch", city: "חיפה", lat: 32.8, lng: 35 }, { kind: "pickup", city: "באר שבע", lat: 31.25, lng: 34.8 }];
    get.mockResolvedValue({ data: [row(1, { offers_pickup: true, delivers: true, locations: far }), row(2, { delivers: true, delivery_nationwide: true })] });
    show({ geo: { lat: 32.8, lng: 35 } });
    await waitFor(() => expect(heading()).toHaveTextContent("עסק 2"));
  });

  it("a shop in her city that hands over only elsewhere is not shown to her", async () => {
    const shop = { offers_pickup: true, locations: [{ kind: "branch", city: "חיפה" }, { kind: "pickup", city: "באר שבע" }] };
    get.mockResolvedValue({ data: [row(1, shop), row(2, { offers_pickup: true, locations: [{ kind: "pickup", city: "חיפה" }] })] });
    show({ city: "חיפה" });
    await waitFor(() => expect(heading()).toHaveTextContent("עסק 2"));
    expect(screen.getByTestId("home-featured-handover")).toHaveTextContent("איסוף מחיפה");
  });

  it("another city: the last business stays until the answer; a cleared place: the pick for everyone", async () => {
    let answer = (/** @type {any} */ _v) => {};
    get.mockResolvedValueOnce({ data: [row(1, { delivers: true })] });
    get.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const { rerender } = show({ city: "חיפה" });
    await waitFor(() => expect(heading()).toHaveTextContent("עסק 1"));
    rerender(tree({ city: "אילת" }));
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(heading()).toHaveTextContent("עסק 1");
    answer({ data: [row(2, { delivers: true })] });
    await waitFor(() => expect(heading()).toHaveTextContent("עסק 2"));
    rerender(tree({}));
    expect(heading()).toHaveTextContent(SEED.name);
  });

  it("nobody reaches her, or the read fails: the pick for everyone", async () => {
    get.mockResolvedValueOnce({ data: [row(1, { delivers: true })] });
    get.mockResolvedValueOnce({ data: [] });
    get.mockResolvedValueOnce({ data: [row(1, { delivers: true })] });
    get.mockRejectedValueOnce(new Error("down"));
    // From a shown business back to the pick: proves the empty or failed
    // answer was applied, not only requested.
    const { rerender } = show({ city: "חיפה" });
    for (const [near, none] of [["חיפה", "אילת"], ["חולון", "מטולה"]]) {
      rerender(tree({ city: near }));
      await waitFor(() => expect(heading()).toHaveTextContent("עסק 1"));
      rerender(tree({ city: none }));
      await waitFor(() => expect(heading()).toHaveTextContent(SEED.name));
    }
    expect(screen.queryByTestId("home-featured-handover")).not.toBeInTheDocument();
  });
});
