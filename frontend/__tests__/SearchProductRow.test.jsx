// Product results on the search page (14/12/2026): the row above the
// businesses on /producers?q=, and «הוספה» then a − n + counter on the business's saved cart.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, renderHook, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import SearchProductRow, { useSearchProducts } from "@/components/SearchProductRow";
import { MAX_LINES, MAX_QTY_PER_ITEM } from "@/lib/order-cart";
import { saveCart, clearSavedCart } from "@/lib/order-cart-saved";

vi.mock("@/i18n/navigation", async () => {
  const { default: NextLink } = await import("next/link");
  return { Link: (props) => <NextLink {...props} prefetch={false} />, useRouter: () => ({ prefetch: () => {} }) };
});
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const T = he.producers.product_results;
const FARM = "11111111-1111-4111-8111-111111111111";
const DAIRY = "22222222-2222-4222-8222-222222222222";

// The saved cart as stored, raw: the tests check the shape that was written,
// not what the sanitising reader (lib/order-cart-saved.js) makes of it.
const storedCart = (producerId) => JSON.parse(localStorage[`meh_cart_${producerId}`] ?? "null");
const linkNamed = (text) => screen.getByRole("link", { name: (name) => name.includes(text) });

function card(overrides) {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    name: "גבינת עיזים רכה",
    image_url: null,
    price_min: "42.00",
    price_max: null,
    price_unit: "unit",
    producer_id: FARM,
    producer_name: "חוות הגדי",
    producer_slug: "havat-hagdi",
    producer_city: "מצפה רמון",
    can_add: true,
    ...overrides,
  };
}

function renderRow(rows) {
  api.get.mockResolvedValue({ data: rows });
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <SearchProductRow query="גבינת עיזים" />
      </NextIntlClientProvider>
    </SWRConfig>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("SearchProductRow", () => {
  it("asks the server for the query's products", async () => {
    renderRow([card()]);
    await screen.findByTestId("search-product-row");
    expect(api.get).toHaveBeenCalledWith("/search/products", { params: { q: "גבינת עיזים" } });
  });

  it("an order by price is the server's: it is asked for, and the cards stay until it comes", async () => {
    const [cheap, dear] = [card({ id: "44444444-4444-4444-8444-444444444444", name: "גבינה זולה" }), card()];
    api.get.mockResolvedValueOnce({ data: [dear] });
    const { result, rerender } = renderHook(({ by }) => useSearchProducts("גבינת עיזים", false, by), {
      initialProps: { by: {} },
      wrapper: ({ children }) => <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>,
    });
    await waitFor(() => expect(result.current.cards).toHaveLength(1));
    let answer = (/** @type {any} */ _value) => {};
    api.get.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    rerender({ by: { sort: "price_asc", upTo: 50 } });
    expect(result.current.cards.map((c) => c.name)).toEqual([dear.name]);
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith("/search/products", { params: { q: "גבינת עיזים", sort: "price_asc", price_up_to: 50 } }));
    act(() => answer({ data: [cheap, dear] }));
    await waitFor(() => expect(result.current.cards.map((c) => c.name)).toEqual([cheap.name, dear.name]));
  });

  it("0 products: renders nothing", async () => {
    renderRow([]);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByTestId("search-product-row")).toBeNull();
  });

  it("1 product: one card with the business, its city and the price", async () => {
    renderRow([card()]);
    expect(await screen.findByRole("heading", { name: T.heading })).toBeTruthy();
    expect(screen.getAllByTestId("search-product-card")).toHaveLength(1);
    // The photo flies to the bag from this card (lib/fly-to-cart.js).
    const flyRow = within(screen.getByTestId("search-product-card"));
    expect(screen.getByTestId("search-product-card").dataset.cartFly).toBe("");
    expect(flyRow.getByTestId("order-add")).toBeTruthy();
    // No photo: a text card, never a square with the product's first letter.
    expect(flyRow.queryByTestId("product-thumb")).toBeNull();
    expect(screen.getByTestId("search-product-business").textContent).toBe("חוות הגדי · מצפה רמון");
    expect(linkNamed("גבינת עיזים רכה").getAttribute("href")).toBe("/havat-hagdi");
  });

  it("a sold-out product says so, with no add button", async () => {
    renderRow([card({ can_add: false, in_stock: false })]);
    const one = within(await screen.findByTestId("search-product-card"));
    expect(one.getByTestId("order-sold-out").textContent).toBe(he.producer.detail.order_cart.sold_out);
    expect(one.queryByTestId("order-add")).toBeNull();
  });

  it("some photos: text cards, a small photo only where there is one", async () => {
    renderRow([
      card(),
      card({ id: "55555555-5555-4555-8555-555555555555", image_url: "https://res.cloudinary.com/demo/image/upload/a.jpg" }),
    ]);
    const cards = await screen.findAllByTestId("search-product-card");
    // Only the card with a photo draws one; no letter square for the others.
    expect(cards.map((one) => Boolean(within(one).queryByTestId("product-thumb")))).toEqual([false, true]);
  });

  it("many products from several businesses: one card each", async () => {
    renderRow([
      card(),
      card({ id: "44444444-4444-4444-8444-444444444444", name: "גבינת עיזים בשמן", producer_id: DAIRY, producer_name: "מחלבת הגליל", producer_slug: null }),
    ]);
    const cards = await screen.findAllByTestId("search-product-card");
    expect(cards).toHaveLength(2);
    // No slug: the card opens the business by id.
    expect(linkNamed("גבינת עיזים בשמן").getAttribute("href")).toBe(`/producer/${DAIRY}`);
  });

  it("«הוספה» adds one to that business's saved cart, then the counter changes it in place, no pop-up", async () => {
    renderRow([card()]);
    const add = await screen.findByTestId("order-add");
    fireEvent.click(add);
    expect(storedCart(FARM).picks).toEqual({ [card().id]: 1 });
    expect(screen.getByTestId("order-qty").textContent).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "עוד אחד: גבינת עיזים רכה" }));
    expect(storedCart(FARM).picks).toEqual({ [card().id]: 2 });
    expect(screen.getByTestId("order-qty").textContent).toBe("2");
    fireEvent.click(screen.getByRole("button", { name: "אחד פחות: גבינת עיזים רכה" }));
    fireEvent.click(screen.getByRole("button", { name: "הסרה מהעגלה: גבינת עיזים רכה" }));
    expect(storedCart(FARM)?.picks ?? {}).toEqual({}); // the last one out clears the saved cart
    expect(screen.getByTestId("order-add")).toBeTruthy();
    expect(showToast.success).not.toHaveBeenCalled();
    expect(showToast.info).not.toHaveBeenCalled();
  });

  it("does not count an item that browser storage could not save", async () => {
    renderRow([card()]);
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new DOMException("Test storage quota", "QuotaExceededError");
    });
    try {
      fireEvent.click(await screen.findByTestId("order-add"));
      expect(storedCart(FARM)).toBeNull();
      expect(showToast.info).not.toHaveBeenCalled();
      expect(showToast.error).toHaveBeenCalledWith(he.error.generic, {
        action: { label: T.to_cart, href: "/havat-hagdi" },
      });
      expect(screen.getByTestId("order-add")).toBeTruthy();

      fireEvent.click(screen.getByTestId("order-add"));
      expect(storedCart(FARM).picks).toEqual({ [card().id]: 1 });
      expect(screen.getByTestId("order-qty").textContent).toBe("1");
    } finally {
      write.mockRestore();
    }
  });

  it("shows what is already in the cart, and keeps the business's other lines", async () => {
    localStorage.setItem(`meh_cart_${FARM}`, JSON.stringify({ picks: { other: 3, [card().id]: 2 }, at: Date.now() }));
    renderRow([card()]);
    expect((await screen.findByTestId("order-qty")).textContent).toBe("2");
    fireEvent.click(screen.getByTestId("order-plus"));
    expect(storedCart(FARM).picks).toEqual({ other: 3, [card().id]: 3 });
  });

  it("follows the cart when it changes elsewhere (the cart page, another tab, Back)", async () => {
    renderRow([card()]);
    await screen.findByTestId("order-add");
    act(() => saveCart(FARM, { [card().id]: 4 }));
    expect(screen.getByTestId("order-qty").textContent).toBe("4");
    act(() => clearSavedCart(FARM));
    expect(screen.getByTestId("order-add")).toBeTruthy();
  });

  it("at the per-item cap «+» is off and says why; nothing pops up", async () => {
    const full = { picks: { [card().id]: MAX_QTY_PER_ITEM }, at: Date.now() };
    localStorage.setItem(`meh_cart_${FARM}`, JSON.stringify(full));
    renderRow([card()]);
    const plus = await screen.findByTestId("order-plus");
    expect(plus.disabled).toBe(true);
    expect(screen.getByTestId("order-max-each").textContent).toBe(`עד ${MAX_QTY_PER_ITEM} מכל מוצר`);
    fireEvent.click(plus);
    expect(storedCart(FARM).picks).toEqual(full.picks);
    expect(showToast.info).not.toHaveBeenCalled();
    expect(screen.getByTestId("order-qty").textContent).toBe(String(MAX_QTY_PER_ITEM));
  });

  it("a cart with no free line refuses a new product, and says so", async () => {
    const picks = Object.fromEntries(Array.from({ length: MAX_LINES }, (_, i) => [`line-${i}`, 1]));
    localStorage.setItem(`meh_cart_${FARM}`, JSON.stringify({ picks, at: Date.now() }));
    renderRow([card()]);
    fireEvent.click(await screen.findByTestId("order-add"));
    expect(storedCart(FARM).picks).toEqual(picks);
    expect(showToast.info).toHaveBeenCalledWith(`אפשר להזמין עד ${MAX_LINES} מוצרים שונים מחוות הגדי בהזמנה אחת. כדי להוסיף מוצר, הסירו אחר בעמוד בית העסק.`, {
      action: { label: T.to_cart, href: "/havat-hagdi" },
    });
    expect(screen.getByTestId("order-add")).toBeTruthy();
  });

  it("a product that needs a choice has no add button, only the link to the business", async () => {
    renderRow([card({ can_add: false })]);
    await screen.findByTestId("search-product-card");
    expect(screen.queryByTestId("search-product-add")).toBeNull();
  });
});
