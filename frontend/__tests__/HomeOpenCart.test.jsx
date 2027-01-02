// Refs MEH-4069 — the home page's row about a cart she started and did not
// send: 0 / 1 / many carts, a cart with nothing left to order, a business that
// can't be read or stopped taking orders, English, and the room before React.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import en from "../messages/en.json";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/lib/analytics", async (original) => ({ ...(await original()), trackEvent: vi.fn() }));
vi.mock("@/i18n/navigation", async () => {
  const { default: NextLink } = await import("next/link");
  return { Link: ({ prefetch: _p, ...rest }) => <NextLink prefetch={false} {...rest} />, useRouter: () => ({ prefetch: vi.fn() }) };
});

import HomeOpenCart from "@/app/[locale]/home/HomeOpenCart";
import { trackEvent } from "@/lib/analytics";
import api from "@/lib/api";
import { GetProducerProducersProducerIdGetResponse as BusinessSchema } from "@/lib/generated/api.zod";
import { noteUnavailable, saveCart } from "@/lib/order-cart-saved";
import { contractRow, uuidFor } from "./helpers/contract-row";

const BAKERY = uuidFor("bakery");
const DAIRY = uuidFor("dairy");
const RESTING = uuidFor("resting");
const AWAY = uuidFor("away");
const BACK_SOON = uuidFor("back-soon");
const BREAD = uuidFor("bread");

const business = (id, name, slug, orders = true) => contractRow(BusinessSchema, { id, name, slug, takes_site_orders: orders });
const READS = {
  [`/producers/${BAKERY}`]: business(BAKERY, "המאפייה של רותי", "rutis-bakery"),
  [`/producers/${DAIRY}`]: business(DAIRY, "המחלבה בגליל", "galil-dairy"),
  [`/producers/${RESTING}`]: business(RESTING, "משק סגור", "closed-farm", false),
  [`/producers/${AWAY}`]: { ...business(AWAY, "מאפייה בחופשה", "away-bakery"), availability_state: "on_vacation", vacation_until: null },
  [`/producers/${BACK_SOON}`]: { ...business(BACK_SOON, "חוזרים מחר", "back-soon"), availability_state: "on_vacation", vacation_until: "2027-01-06" },
};

const tree = (locale = "he") => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <NextIntlClientProvider locale={locale} messages={locale === "he" ? he : en} timeZone="Asia/Jerusalem">
      <HomeOpenCart />
    </NextIntlClientProvider>
  </SWRConfig>
);
const nothing = () => {
  expect(screen.queryByTestId("home-open-cart")).toBeNull();
  expect(screen.queryByTestId("home-open-cart-room")).toBeNull();
};

afterEach(() => { vi.useRealTimers(); });
// The row is loaded when a cart is found. Loaded here once, so the first test
// waits for the business and not for a cold file.
beforeAll(async () => {
  await import("@/app/[locale]/home/HomeOpenCartRow");
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-05T10:00:00Z") });
  localStorage.clear();
  vi.mocked(trackEvent).mockClear();
  vi.mocked(api.get).mockReset().mockImplementation(async (path) => {
    if (path in READS) return { data: READS[path] };
    throw Object.assign(new Error("404"), { response: { status: 404 } });
  });
});

describe("HomeOpenCart", () => {
  it("0 carts: nothing, and no read", () => {
    render(tree());
    nothing();
    expect(api.get).not.toHaveBeenCalled();
  });

  it("the server's page carries only the hidden room", () => {
    const html = renderToString(tree());
    expect(html).toContain("home-open-cart-room");
    expect(html).not.toContain(he.common.continue_order);
  });

  it("1 cart: the room while the name loads, then the row, its link and both events", async () => {
    saveCart(BAKERY, { [BREAD]: 2 });
    render(tree());
    expect(screen.getByTestId("home-open-cart-room")).toBeInTheDocument();
    const link = await screen.findByTestId("home-open-cart-link");
    expect(screen.getByTestId("home-open-cart")).toHaveTextContent(/יש לכם מוצרים בעגלה אצל .*המאפייה של רותי/);
    expect(link).toHaveAttribute("href", expect.stringMatching(/rutis-bakery\?order=open$/));
    expect(vi.mocked(trackEvent).mock.calls).toEqual([["home_cart_shown"]]);
    fireEvent.click(link);
    expect(trackEvent).toHaveBeenLastCalledWith("home_cart_clicked");
  });

  it("many carts: only the one changed last", async () => {
    const now = Date.now();
    saveCart(BAKERY, { [BREAD]: 1 }, now - 5000);
    saveCart(DAIRY, { [BREAD]: 1 }, now);
    render(tree());
    await screen.findByText(/המחלבה בגליל/);
    expect(screen.getAllByTestId("home-open-cart-link")).toHaveLength(1);
    expect(screen.queryByText(/המאפייה של רותי/)).toBeNull();
  });

  it("a cart whose every line left the menu is passed over", async () => {
    const now = Date.now();
    saveCart(BAKERY, { [BREAD]: 1 }, now - 5000);
    saveCart(DAIRY, { [BREAD]: 1 }, now);
    noteUnavailable(DAIRY, {});
    render(tree());
    expect(await screen.findByText(/המאפייה של רותי/)).toBeInTheDocument();
  });

  it.each([["stopped taking orders here", RESTING], ["can't be read", uuidFor("gone")], ["is away with no return date", AWAY]])("a business that %s: nothing", async (_why, id) => {
    saveCart(id, { [BREAD]: 1 });
    render(tree());
    await waitFor(() => expect(screen.queryByTestId("home-open-cart-room")).toBeNull());
    nothing();
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it("a business that can't take an order is passed over for the cart before it", async () => {
    const now = Date.now();
    saveCart(BAKERY, { [BREAD]: 1 }, now - 5000);
    saveCart(AWAY, { [BREAD]: 1 }, now - 1000);
    saveCart(RESTING, { [BREAD]: 1 }, now);
    render(tree());
    expect(await screen.findByText(/המאפייה של רותי/)).toBeInTheDocument();
    expect(vi.mocked(trackEvent).mock.calls).toEqual([["home_cart_shown"]]);
  });

  it("a vacation with a return date still takes orders for after it", async () => {
    saveCart(BACK_SOON, { [BREAD]: 1 });
    render(tree());
    expect(await screen.findByText(/חוזרים מחר/)).toBeInTheDocument();
  });

  it("leaves when the cart is emptied", async () => {
    saveCart(BAKERY, { [BREAD]: 1 });
    render(tree());
    await screen.findByTestId("home-open-cart");
    act(() => { saveCart(BAKERY, {}); });
    expect(screen.queryByTestId("home-open-cart")).toBeNull();
    nothing();
  });

  it("speaks English", async () => {
    saveCart(BAKERY, { [BREAD]: 1 });
    render(tree("en"));
    expect(await screen.findByText(en.common.continue_order)).toBeInTheDocument();
  });
});
