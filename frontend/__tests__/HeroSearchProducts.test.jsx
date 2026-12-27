// 24/12/2026: the header search dropdown offers products under the businesses,
// and a tap opens that product on its business's page.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, act, fireEvent } from "@testing-library/react";
import he from "../messages/he.json";
import HeroSearch from "@/components/HeroSearch";

vi.mock("next-intl", async () => {
  const he = (await import("../messages/he.json")).default;
  const lookup = (path) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), he);
  return {
    useTranslations: (ns) => {
      const fn = (key) => lookup(`${ns}.${key}`) ?? `${ns}.${key}`;
      fn.rich = fn;
      return fn;
    },
    useLocale: () => "he",
  };
});

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, prefetch: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push, prefetch: vi.fn() }),
  Link: ({ href: _href, children, ...rest }) => <span {...rest}>{children}</span>,
}));

const products = [1, 2, 3, 4].map((n) => ({ id: `p${n}`, name: `שמן זית ${n}`, producer_id: "farm", producer_name: "בית הבד", producer_slug: "beit-habad", in_stock: n !== 2 }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: { producers: [], products, categories: [], cities: [] } })) },
}));

describe("header search: product suggestions", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("shows up to 3 products with their business, and opens the one tapped", async () => {
    render(<HeroSearch placeholder="חיפוש" srLabel="חיפוש" />);
    const input = screen.queryByRole("combobox", { hidden: true }) ?? screen.getByRole("textbox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "שמן" } });
    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
    });
    const section = screen.getByTestId("hero-search-products");
    const rows = within(section).getAllByRole("option");
    expect(rows).toHaveLength(3);
    expect(section.textContent).toContain(`${he.search.smart.product_by_prefix} בית הבד`);
    expect(rows.map((row) => row.textContent.includes(he.producer.detail.order_cart.sold_out))).toEqual([false, true, false]);
    fireEvent.mouseDown(rows[0]);
    expect(push).toHaveBeenCalledWith("/beit-habad?product=p1");
  });

  it("on that business's own page, loads it again instead of a same-path push", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, pathname: "/beit-habad", assign });
    render(<HeroSearch placeholder="חיפוש" srLabel="חיפוש" />);
    const input = screen.queryByRole("combobox", { hidden: true }) ?? screen.getByRole("textbox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "שמן" } });
    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
    });
    fireEvent.mouseDown(within(screen.getByTestId("hero-search-products")).getAllByRole("option")[0]);
    expect(assign).toHaveBeenCalledWith("/beit-habad?product=p1");
    expect(push).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
