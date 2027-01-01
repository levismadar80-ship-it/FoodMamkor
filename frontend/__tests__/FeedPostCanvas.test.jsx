import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import FeedPostCanvas from "@/components/producer/FeedPostCanvas";
import { itemsLine, priceLabel, trackedLink, weekItems, WEEK_ITEMS_MAX } from "@/lib/share-post";

// MEH-3330 — the 4:5 feed post in the owner's share kit.
// Products count states: 0 (empty state + link to the price list) / 1 / many
// (capped at WEEK_ITEMS_MAX). The holiday moment exists only while a holiday is
// near. The product picker is a reveal: closed on «מה יש השבוע», open on
// «מוצר חדש» with 2+ products, and absent with exactly 1.

const apiMock = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
const holidayMock = vi.hoisted(() => ({ value: null }));
vi.mock("@/lib/holidays", () => ({ getUpcomingHoliday: () => holidayMock.value }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, v) => `${ns}.${k}${v ? JSON.stringify(v) : ""}`,
}));

beforeAll(() => {
  const ctxStub = new Proxy(
    { measureText: () => ({ width: 0 }), createLinearGradient: () => ({ addColorStop: () => {} }) },
    { get: (o, k) => (k in o ? o[k] : () => {}) },
  );
  HTMLCanvasElement.prototype.getContext = () => ctxStub;
  HTMLCanvasElement.prototype.toDataURL = () => "data:image/jpeg;base64,AAAA";
});

const producer = { id: "p1", name: "מאפיית טסט", city: "חיפה", slug: "test-bakery", images: [], categories: [] };
const product = (id, name, price) => ({ id, name, price_min: price, price_max: price });

describe("lib/share-post", () => {
  it("lists at most WEEK_ITEMS_MAX products, in the order given", () => {
    const many = [1, 2, 3, 4, 5].map((n) => product(`id${n}`, `p${n}`, n));
    expect(weekItems(many).map((p) => p.name)).toEqual(["p1", "p2", "p3"]);
    expect(WEEK_ITEMS_MAX).toBe(3);
    expect(weekItems([])).toEqual([]);
  });
  it("reads a price from min/max, else from a price label with a digit, else nothing", () => {
    expect(priceLabel(product("a", "x", 28))).toBe("28\u00A0₪");
    expect(priceLabel({ name: "x", price_range: "₪₪" })).toBe("");
    expect(priceLabel({ name: "x", price_range: "45₪/ק״ג" })).toBe("45₪/ק״ג");
  });
  it("reads sizes at different prices as «from» the lowest, like the page", () => {
    const box = { id: "s", name: "קופסה 6-8", price_agorot: 5500, in_stock: true };
    const big = { id: "b", name: "קופסה 10-12", price_agorot: 7500, in_stock: true };
    const cake = product("a", "x", 55);
    expect(priceLabel({ ...cake, variants: [box, big] }, "from ")).toBe("from 55\u00A0₪");
    expect(priceLabel({ ...cake, variants: [{ ...box, in_stock: false }, big] }, "from ")).toBe("75\u00A0₪");
    expect(priceLabel({ ...cake, variants: [] }, "from ")).toBe("55\u00A0₪");
  });
  it("tags the link with from=share so the visit is counted, plus utm source/medium", () => {
    const url = new URL(trackedLink("test-bakery", "instagram"));
    expect(url.pathname).toBe("/p/test-bakery");
    expect(url.searchParams.get("from")).toBe("share");
    expect(url.searchParams.get("utm_source")).toBe("instagram");
    expect(url.searchParams.get("utm_medium")).toBe("owner_share");
  });
  it("writes a product without a price by name only", () => {
    expect(itemsLine([product("a", "לחם", 28), { name: "עוגה" }], "מ-")).toBe("לחם (28\u00A0₪), עוגה");
    const sizes = [{ id: "s", name: "קטן", price_agorot: 5500, in_stock: true }, { id: "l", name: "גדול", price_agorot: 7500, in_stock: true }];
    expect(itemsLine([{ ...product("b", "מארז", 55), variants: sizes }], "מ-")).toBe("מארז (מ-55\u00A0₪)");
  });
});

const off = () => Promise.reject(Object.assign(new Error("404"), { response: { status: 404 } }));
/** Her products, at a site with no ordering (its routes answer 404). @param {any[]} data */
const site = (data) => (/** @type {string} */ url) => (url === "/producers/me/products" ? Promise.resolve({ data }) : off());

describe("FeedPostCanvas", () => {
  beforeEach(() => {
    apiMock.get.mockReset();
    holidayMock.value = null;
  });

  it("0 products: empty state with a link to the price list, no canvas", async () => {
    apiMock.get.mockImplementation(site([]));
    render(<FeedPostCanvas producer={producer} />);
    const empty = await screen.findByTestId("feed-post-empty");
    expect(empty.querySelector("a").getAttribute("href")).toBe("/producer/dashboard/edit#products");
    expect(screen.queryByTestId("feed-post-canvas")).toBeNull();
    expect(apiMock.get).toHaveBeenCalledWith("/producers/me/products");
  });

  it("a failed load says so and offers a retry that fetches again", async () => {
    apiMock.get.mockImplementation(site([product("a", "לחם", 28)])).mockRejectedValueOnce(new Error("x"));
    render(<FeedPostCanvas producer={producer} />);
    fireEvent.click(await screen.findByRole("button", { name: /retry/ }));
    expect(await screen.findByTestId("feed-post-canvas")).toBeTruthy();
    expect(apiMock.get.mock.calls.filter(([url]) => url === "/producers/me/products")).toHaveLength(2);
  });

  it("1 product: week caption lists it; «מוצר חדש» shows no picker", async () => {
    apiMock.get.mockImplementation(site([product("a", "לחם", 28)]));
    render(<FeedPostCanvas producer={producer} />);
    const caption = await screen.findByTestId("feed-post-caption");
    expect(caption.textContent).toContain("caption_week");
    expect(caption.textContent).toContain("לחם (28\u00A0₪)");
    expect(caption.textContent).toContain("from=share");
    fireEvent.click(screen.getByTestId("feed-post-moments").querySelector('[data-value="new"]'));
    expect(screen.queryByTestId("feed-post-product")).toBeNull();
    expect(screen.getByTestId("feed-post-caption").textContent).toContain('caption_new{"item":"לחם"}');
  });

  it("the caption ends with the tag of Mehamakor's Instagram (Sapir 22/12)", async () => {
    apiMock.get.mockImplementation(site([product("a", "לחם", 28)]));
    render(<FeedPostCanvas producer={producer} />);
    const caption = await screen.findByTestId("feed-post-caption");
    expect(caption.textContent.trim().endsWith('story.canvas.owner.tag_line{"handle":"@mehamakor"}')).toBe(true);
    expect(caption.querySelector("bdi[dir=ltr]").textContent).toBe("@mehamakor"); // the @ stays before the name
  });

  it("many products: the week caption carries only the first three; the picker opens on «מוצר חדש»", async () => {
    apiMock.get.mockImplementation(site([1, 2, 3, 4].map((n) => product(`id${n}`, `מוצר${n}`, n))));
    render(<FeedPostCanvas producer={producer} />);
    const caption = await screen.findByTestId("feed-post-caption");
    expect(caption.textContent).toContain("מוצר3");
    expect(caption.textContent).not.toContain("מוצר4");
    expect(screen.queryByTestId("feed-post-product")).toBeNull();
    fireEvent.click(screen.getByTestId("feed-post-moments").querySelector('[data-value="new"]'));
    fireEvent.change(screen.getByTestId("feed-post-product"), { target: { value: "id4" } });
    expect(screen.getByTestId("feed-post-caption").textContent).toContain('"item":"מוצר4"');
  });

  // MEH-4467: the week post listed products marked sold out in «הזמנות».
  const ordering = (...rows) => ({ data: { products: rows.map(([id, in_stock]) => ({
    id, name: id, has_price: true, is_orderable: true, in_stock, price_unit: "unit", contains_alcohol: false,
    daily_limit: null, lead_days: null, ships: false, variants: [], restock_waiting: 0,
  })) } });
  const A = "11111111-1111-4111-8111-111111111111";
  const B = "22222222-2222-4222-8222-222222222222";
  // The order menu as the preview route answers it: one open day, three days off.
  const DAY = 86400000;
  const NOW = new Date("2026-11-23T08:00:00Z"); // Monday, Israel
  const at = (/** @type {number} */ days) => new Date(NOW.getTime() + days * DAY).toISOString();
  const row = (/** @type {string} */ id, over = {}) => ({
    id, name: id, image_url: null, price_min_agorot: 2800, price_max_agorot: 2800, price_unit: "unit", price_is_estimate: false,
    in_stock: true, contains_alcohol: false, available_weekdays: null, lead_days: null, serve_hours: null,
    variants: [], option_groups: [], ships: false, ...over,
  });
  const menuOf = (/** @type {any[]} */ products, slots = [{ start: at(3), end: at(3), fulfilment: "pickup", alcohol_ok: true, location_id: null, zone_name: null }]) => ({
    data: { producer_id: A, min_order_agorot: null, cancel_cutoff_hours: 24, lead_time_hours: 24, business_id_number: "1", products, slots },
  });
  /** @param {any} stock the answer of the ordering route, or an Error @param {any} [menu] the menu route's */
  const answer = (stock, menu = null) => (/** @type {string} */ url) => {
    if (url.endsWith("/ordering")) return stock instanceof Error ? Promise.reject(stock) : Promise.resolve(stock);
    if (url.endsWith("/order-menu/preview")) return menu ? Promise.resolve(menu) : off();
    return Promise.resolve({ data: [product(A, "לחם", 28), product(B, "עוגה", 90)] });
  };

  it("a product marked sold out is not in the week post", async () => {
    apiMock.get.mockImplementation(answer(ordering([A, false], [B, true])));
    render(<FeedPostCanvas producer={producer} />);
    const caption = await screen.findByTestId("feed-post-caption");
    expect(caption.textContent).toContain("עוגה");
    expect(caption.textContent).not.toContain("לחם");
  });

  // MEH-4467: with everything sold out, «מוצר חדש» still offered the first product.
  it("a product marked sold out is in no post: not in «מוצר חדש», its picker or the holiday", async () => {
    holidayMock.value = { key: "chanuka" };
    apiMock.get.mockImplementation(answer(ordering([A, false], [B, true])));
    render(<FeedPostCanvas producer={producer} />);
    fireEvent.click((await screen.findByTestId("feed-post-moments")).querySelector('[data-value="new"]'));
    expect(screen.getByTestId("feed-post-caption").textContent).toContain('caption_new{"item":"עוגה"}');
    expect(screen.queryByTestId("feed-post-product")).toBeNull(); // one product left: nothing to pick
    fireEvent.click(screen.getByTestId("feed-post-moments").querySelector('[data-value="holiday"]'));
    expect(screen.getByTestId("feed-post-caption").textContent).toContain("עוגה");
    expect(screen.getByTestId("feed-post-caption").textContent).not.toContain("לחם");
  });

  it("all marked sold out: no ready post on the page", async () => {
    apiMock.get.mockImplementation(answer(ordering([A, false], [B, false])));
    render(<FeedPostCanvas producer={producer} />);
    await waitFor(() => expect(screen.queryByTestId("feed-post")).toBeNull());
  });

  describe("with an order menu", () => {
    beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
    afterEach(() => void vi.useRealTimers());

    it("a product whose notice leaves no day this week is not in the week post", async () => {
      apiMock.get.mockImplementation(answer(ordering([A, true], [B, true]), menuOf([row(A), row(B, { lead_days: 5 })])));
      render(<FeedPostCanvas producer={producer} />);
      const caption = await screen.findByTestId("feed-post-caption");
      expect(caption.textContent).toContain("לחם");
      expect(caption.textContent).not.toContain("עוגה");
    });

    it("nothing left this week but nothing sold out: no week post, «מוצר חדש» stays", async () => {
      apiMock.get.mockImplementation(answer(ordering([A, true], [B, true]), menuOf([row(A, { lead_days: 5 }), row(B, { lead_days: 5 })])));
      render(<FeedPostCanvas producer={producer} />);
      expect((await screen.findByTestId("feed-post-caption")).textContent).toContain("caption_new");
      expect(screen.queryByTestId("feed-post-moments")?.querySelector('[data-value="week"]') ?? null).toBeNull();
    });

    it("a product sold off the site, and a menu with no open day, rule nothing out", async () => {
      apiMock.get.mockImplementation(answer(ordering([A, true], [B, true]), menuOf([row(A)])));
      const { unmount } = render(<FeedPostCanvas producer={producer} />);
      expect((await screen.findByTestId("feed-post-caption")).textContent).toContain("עוגה");
      unmount();
      apiMock.get.mockImplementation(answer(ordering([A, true], [B, true]), menuOf([row(A)], [])));
      render(<FeedPostCanvas producer={producer} />);
      expect((await screen.findByTestId("feed-post-caption")).textContent).toContain("לחם");
    });
  });

  it("a business with no ordering on the site (404) gets every product", async () => {
    apiMock.get.mockImplementation(site([product(A, "לחם", 28)]));
    render(<FeedPostCanvas producer={producer} />);
    expect((await screen.findByTestId("feed-post-caption")).textContent).toContain("לחם");
  });

  it("a failed stock read offers a retry, never a post that may list what is gone", async () => {
    apiMock.get.mockImplementation(answer(new Error("500")));
    render(<FeedPostCanvas producer={producer} />);
    expect(await screen.findByRole("button", { name: /retry/ })).toBeTruthy();
    expect(screen.queryByTestId("feed-post-caption")).toBeNull();
  });

  it("the holiday moment exists only while a holiday is near", async () => {
    apiMock.get.mockImplementation(site([product("a", "לחם", 28)]));
    const { unmount } = render(<FeedPostCanvas producer={producer} />);
    await screen.findByTestId("feed-post-caption");
    expect(screen.queryByTestId("feed-post-moments")?.querySelector('[data-value="holiday"]') ?? null).toBeNull();
    unmount();
    holidayMock.value = { key: "chanuka" };
    render(<FeedPostCanvas producer={producer} />);
    fireEvent.click((await screen.findByTestId("feed-post-moments")).querySelector('[data-value="holiday"]'));
    await waitFor(() => expect(screen.getByTestId("feed-post-caption").textContent).toContain("caption_holiday"));
  });
});

describe("drawPost — a superseded draw does not paint (MEH-3330 review)", () => {
  it("returns null and leaves the canvas untouched when isCurrent() turns false while loading", async () => {
    const { drawPost } = await import("@/components/producer/feed-post-draw");
    const canvas = document.createElement("canvas");
    canvas.width = 7;
    const content = { kind: "list", kicker: "k", items: [] };
    const stale = await drawPost(canvas, producer, content, { footer: "f", isCurrent: () => false });
    expect(stale).toBeNull();
    expect(canvas.width).toBe(7);
    const fresh = await drawPost(canvas, producer, content, { footer: "f", isCurrent: () => true });
    expect(fresh).toBe(true);
    expect(canvas.width).toBe(1080);
  });
});
