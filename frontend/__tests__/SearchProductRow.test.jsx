// Product results on the search page (14/12/2026): the row above the
// businesses on /producers?q=, and «הוספה לעגלה» into the business's saved cart.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import SearchProductRow from "@/components/SearchProductRow";
import { MAX_LINES, MAX_QTY_PER_ITEM } from "@/lib/order-cart";

vi.mock("@/i18n/navigation", async () => {
  const { default: NextLink } = await import("next/link");
  return { Link: (props) => <NextLink prefetch={false} {...props} /> };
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

  it("0 products: renders nothing", async () => {
    renderRow([]);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByTestId("search-product-row")).toBeNull();
  });

  it("1 product: one card with the business, its city and the price", async () => {
    renderRow([card()]);
    expect(await screen.findByRole("heading", { name: T.heading })).toBeTruthy();
    expect(screen.getAllByTestId("search-product-card")).toHaveLength(1);
    expect(screen.getByTestId("search-product-business").textContent).toBe("חוות הגדי · מצפה רמון");
    expect(linkNamed("גבינת עיזים רכה").getAttribute("href")).toBe("/havat-hagdi");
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

  it("«הוספה לעגלה» adds one to that business's saved cart, then a second tap adds another", async () => {
    renderRow([card()]);
    const add = await screen.findByRole("button", { name: "הוספה לעגלה, גבינת עיזים רכה" });
    fireEvent.click(add);
    const saved = storedCart(FARM);
    expect(saved.picks).toEqual({ [card().id]: 1 });
    expect(add.textContent).toContain("בעגלה: 1");
    // The visible words start the name (WCAG 2.5.3, axe label-content-name-mismatch).
    expect(add.textContent).toBe("בעגלה: 1, הוספת עוד גבינת עיזים רכה");
    expect(showToast.success).toHaveBeenCalledWith("נוסף לעגלה של חוות הגדי", {
      action: { label: he.cart.title, href: "/cart" },
    });
    fireEvent.click(add);
    expect(storedCart(FARM).picks).toEqual({ [card().id]: 2 });
    expect(add.textContent).toContain("בעגלה: 2");
  });

  it("does not report an added item when browser storage cannot save it", async () => {
    renderRow([card()]);
    const add = await screen.findByTestId("search-product-add");
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new DOMException("Test storage quota", "QuotaExceededError");
    });
    try {
      fireEvent.click(add);
      expect(storedCart(FARM)).toBeNull();
      expect(showToast.success).not.toHaveBeenCalled();
      expect(showToast.info).not.toHaveBeenCalled();
      expect(showToast.error).toHaveBeenCalledWith(he.error.generic, {
        action: { label: T.to_cart, href: "/havat-hagdi" },
      });
      expect(add).toHaveTextContent(T.add);

      fireEvent.click(add);
      expect(storedCart(FARM).picks).toEqual({ [card().id]: 1 });
      expect(showToast.success).toHaveBeenCalledTimes(1);
    } finally {
      write.mockRestore();
    }
  });

  it("keeps what was already in the business's cart", async () => {
    localStorage.setItem(`meh_cart_${FARM}`, JSON.stringify({ picks: { other: 3 }, at: Date.now() }));
    renderRow([card()]);
    fireEvent.click(await screen.findByTestId("search-product-add"));
    expect(storedCart(FARM).picks).toEqual({ other: 3, [card().id]: 1 });
  });

  it("a full cart is left as it was, and the toast names the business", async () => {
    const full = { picks: { [card().id]: MAX_QTY_PER_ITEM }, at: Date.now() };
    localStorage.setItem(`meh_cart_${FARM}`, JSON.stringify(full));
    renderRow([card()]);
    fireEvent.click(await screen.findByTestId("search-product-add"));
    expect(storedCart(FARM).picks).toEqual(full.picks);
    expect(showToast.info).toHaveBeenCalledWith("העגלה של חוות הגדי כבר מלאה. אפשר לעדכן אותה בעמוד העסק.", {
      action: { label: T.to_cart, href: "/havat-hagdi" },
    });
    expect(screen.getByTestId("search-product-add").textContent).toContain(T.add);
  });

  it("a cart with no free line refuses a new product, and says so", async () => {
    const picks = Object.fromEntries(Array.from({ length: MAX_LINES }, (_, i) => [`line-${i}`, 1]));
    localStorage.setItem(`meh_cart_${FARM}`, JSON.stringify({ picks, at: Date.now() }));
    renderRow([card()]);
    fireEvent.click(await screen.findByTestId("search-product-add"));
    expect(storedCart(FARM).picks).toEqual(picks);
    expect(showToast.success).not.toHaveBeenCalled();
    expect(showToast.info).toHaveBeenCalledWith("העגלה של חוות הגדי כבר מלאה. אפשר לעדכן אותה בעמוד העסק.", {
      action: { label: T.to_cart, href: "/havat-hagdi" },
    });
  });

  it("a product that needs a choice has no add button, only the link to the business", async () => {
    renderRow([card({ can_add: false })]);
    await screen.findByTestId("search-product-card");
    expect(screen.queryByTestId("search-product-add")).toBeNull();
  });
});
