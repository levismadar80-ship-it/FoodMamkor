/**
 * MEH-4375 — the owner orders page in tabs: הזמנות · מוצרים · הגדרות ·
 * הודעות ללקוחות · לקוחות (MEH-4464).
 *
 * States covered: set up / not set up (which tab opens first is in
 * OrderSettingsSetupSteps.test.jsx); a tab click (panel + URL); `?tab=` in
 * the URL; a `#order-windows` link into a closed tab; a checklist step into a
 * closed tab; the keyboard; staff (no tab row).
 * REUSES: __tests__/OrderSettingsSetupSteps.test.jsx (page mocks and reads).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
const auth = vi.hoisted(() => ({ user: { role: "producer", producer_id: "p-1" } }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: auth.user }) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/dashboard/orders/OrderCustomersCard", () => ({ default: () => <div data-testid="customers-card" /> }));

import OrdersPage from "@/app/[locale]/producer/dashboard/orders/page";

const O = he.dashboard.producer.orders;
const SETTINGS = {
  producer_id: "11111111-1111-4111-8111-111111111111",
  alcohol_licensed: false,
  enabled: true,
  business_id_number: "512345679",
  auto_confirm: false,
  auto_confirm_slot_cap: null,
  shabbat_observant: false,
  min_order_agorot: null,
  slot_minutes: 60,
  lead_time_hours: 24,
  cancel_cutoff_hours: 24,
};
const WINDOW = { weekday: 5, start_time: "08:00:00", end_time: "12:00:00", fulfilment: "pickup" };
const PRODUCT = { id: "22222222-2222-4222-8222-222222222222", name: "לחם", has_price: true, is_orderable: false, in_stock: true, price_unit: "unit", contains_alcohol: false };

const ORDER = {
  id: "0a000000-0000-4000-8000-000000000001", producer_id: "7e57a6f0-0000-4000-8000-000000000007", status: "confirmed", fulfilment: "pickup",
  slot_start: "2026-12-10T08:00:00Z", slot_end: "2026-12-10T09:00:00Z", estimated_total_agorot: 22000, final_total_agorot: null, delivery_fee_agorot: 0,
  items: [{ name: "לחם", qty: 1, unit_price_agorot: 22000, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
  delivery_city: null, customer_name: "שירן כהן", customer_phone: "972501234567", delivery_address: null, note: null, proposal: null,
  created_at: "2026-12-01T10:00:00Z", expires_at: null, age_declared: false, has_estimate: false, repeat: null, paid_at: null, owed: true,
};

function reads({ windows = [WINDOW], products = [PRODUCT], groupBuys = [], orders = [] } = {}) {
  apiMock.get.mockImplementation((url) => {
    if (url === "/producers/me/order-settings") return Promise.resolve({ data: SETTINGS });
    if (url === "/producers/me/order-windows") return Promise.resolve({ data: { windows } });
    if (url === "/producers/me/product-orders" || url === "/producers/me/product-orders/board") return Promise.resolve({ data: { orders, total: orders.length } });
    if (url === "/producers/me/products/ordering") return Promise.resolve({ data: { products } });
    if (url === "/producers/me/group-buys") return Promise.resolve({ data: groupBuys });
    return Promise.resolve({ data: null });
  });
}

const intl = (ui) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
    {ui}
  </NextIntlClientProvider>
);
const panel = (name) => screen.getByTestId(`orders-panel-${name}`);
const tab = (name) => screen.getByTestId(`orders-section-tab-${name}`);
const shown = () => ["orders", "customers", "products", "settings", "messages"].filter((name) => !panel(name).hidden);

async function renderPage(url = "/he/producer/dashboard/orders") {
  window.history.replaceState(null, "", url);
  render(intl(<OrdersPage />));
  await screen.findByTestId("orders-panel-orders");
}

beforeEach(() => {
  apiMock.get.mockReset();
  auth.user = { role: "producer", producer_id: "p-1" };
  reads();
});
afterEach(() => window.history.replaceState(null, "", "/"));

describe("MEH-4375 — the orders page tabs", () => {
  it("MEH-4464: «הלקוחות שלכם» is in its own tab, not under the orders list", async () => {
    await renderPage();
    expect(panel("orders").querySelector('[data-testid="customers-card"]')).toBeNull();
    expect(panel("customers").querySelector('[data-testid="customers-card"]')).not.toBeNull();
  });

  it("MEH-4464: not set up for site orders, but selling through a group buy → the orders open", async () => {
    reads({ windows: [], groupBuys: [{ id: "g1", status: "funded", pickup_starts_at: "2026-12-08T14:00:00", deadline: "2026-12-07T20:00:00" }] });
    await renderPage();
    await waitFor(() => expect(shown()).toEqual(["orders"]));
  });

  it("MEH-3962: selling only group buys → the orders file is there, without the month's sums", async () => {
    reads({ windows: [], groupBuys: [{ id: "g1", status: "funded", pickup_starts_at: "2026-12-08T14:00:00", deadline: "2026-12-07T20:00:00" }] });
    const others = apiMock.get.getMockImplementation();
    const month = { month: "2026-12", orders: 0, total_agorot: 0, received_agorot: 0, cost_agorot: null, left_agorot: null, without_cost: 0, payments: [], top_products: [], channels: {}, has_reservations: true };
    apiMock.get.mockImplementation((url) => (url === "/producers/me/product-orders/month" ? Promise.resolve({ data: month }) : others(url)));
    await renderPage();
    fireEvent.click(await screen.findByTestId("orders-month-open"));
    expect(screen.getByTestId("orders-files-orders")).toBeVisible();
    expect(screen.queryByTestId("orders-files-payments")).toBeNull();
  });

  it("«צפייה בטופס ההזמנה» and «איך זה עובד?» open the settings tab", async () => {
    await renderPage();
    const links = screen.getByTestId("orders-settings-links");
    expect(links.compareDocumentPosition(within(panel("settings")).getByTestId("orders-rows-taking"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(within(links).getAllByRole("link", { hidden: true }).map((a) => a.getAttribute("href"))).toEqual(["/producer/dashboard/orders/preview", "/join/orders"]);
  });

  it("MEH-4464: not set up and no group buy or bag → the settings open first", async () => {
    reads({ windows: [] });
    await renderPage();
    expect(shown()).toEqual(["settings"]);
  });

  it.each([
    ["no order yet: the list without the sort and the search", [], []],
    ["one order: the sort, and nothing to search yet", [ORDER], ["orders-mode"]],
    ["five orders: with both", [1, 2, 3, 4, 5].map((n) => ({ ...ORDER, id: `${ORDER.id.slice(0, -1)}${n}` })), ["orders-mode", "orders-search"]],
  ])("MEH-4467: %s", async (_name, orders, extras) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-08T07:00:00Z") });
    reads({ groupBuys: [{ id: "g1", status: "funded", pickup_starts_at: "2026-12-08T10:00:00", deadline: "2026-12-07T20:00:00" }], orders });
    await renderPage();
    await screen.findByTestId("orders-board");
    expect(["orders-mode", "orders-search"].filter((id) => panel("orders").querySelector(`[data-testid="${id}"]`))).toEqual(extras);
    vi.useRealTimers();
  });

  it("five tabs in order, named as Sapir chose, the orders open", async () => {
    await renderPage();
    const names = screen.getAllByRole("tab").filter((el) => el.id.startsWith("orders-section"));
    expect(names.map((el) => el.textContent)).toEqual([O.title, O.sections.customers, O.products.title, he.account.menu.settings, O.card.foot_messages]);
    expect(screen.getByRole("tablist", { name: O.sections.aria })).toBeInTheDocument();
    expect(shown()).toEqual(["orders"]);
    expect(tab("orders").getAttribute("aria-selected")).toBe("true");
  });

  it("a tab click shows its panel alone and writes ?tab= into the URL", async () => {
    await renderPage();
    fireEvent.click(tab("messages"));
    expect(shown()).toEqual(["messages"]);
    expect(screen.getByTestId("customer-messages")).toBeVisible();
    expect(new URLSearchParams(window.location.search).get("tab")).toBe("messages");
  });

  it("a card opened in one tab is still open after a trip to another tab", async () => {
    await renderPage("/he/producer/dashboard/orders?tab=settings");
    const card = screen.getByTestId("order-windows");
    card.open = !card.open;
    const opened = card.open;
    fireEvent.click(tab("messages"));
    fireEvent.click(tab("settings"));
    expect(screen.getByTestId("order-windows")).toBe(card);
    expect(card.open).toBe(opened);
  });

  it("?tab=products opens the products", async () => {
    await renderPage("/he/producer/dashboard/orders?tab=products");
    expect(shown()).toEqual(["products"]);
  });

  it("an unknown ?tab= falls back to the orders", async () => {
    await renderPage("/he/producer/dashboard/orders?tab=nope");
    expect(shown()).toEqual(["orders"]);
  });

  it("#order-windows (the link from «עריכה») opens the settings tab with the card open", async () => {
    await renderPage("/he/producer/dashboard/orders#order-windows");
    expect(shown()).toEqual(["settings"]);
    expect(screen.getByTestId("order-windows").open).toBe(true);
  });

  it("a «מה חסר» step opens the tab its card is in", async () => {
    // Set up but no product open: the products step is missing.
    await renderPage();
    const step = await screen.findByTestId("order-setup-product");
    await waitFor(() => expect(step.querySelector("a").getAttribute("href")).toBe("#order-products"));
    const link = step.querySelector("a");
    fireEvent.click(link);
    expect(shown()).toEqual(["products"]);
  });

  it("«מה חסר» is there with the tabs, not a read later (MEH-4451 CLS), and the products are read once", async () => {
    await renderPage();
    // Same render as the tabs: no wait. Before the fix the checklist waited
    // for the products card's own read and pushed the tabs down on arrival.
    expect(screen.getByTestId("order-setup-product")).toBeTruthy();
    const productReads = () => apiMock.get.mock.calls.filter(([url]) => url === "/producers/me/products/ordering").length;
    expect(await screen.findByTestId("orders-panel-products")).toBeTruthy();
    expect(productReads()).toBe(1);
  });

  it("arrows move between the tabs (RTL: ArrowLeft is next)", async () => {
    await renderPage();
    fireEvent.keyDown(tab("orders"), { key: "ArrowLeft" });
    expect(shown()).toEqual(["customers"]);
    expect(tab("customers")).toHaveFocus();
    fireEvent.keyDown(tab("customers"), { key: "End" });
    expect(shown()).toEqual(["messages"]);
  });

  it("MEH-3816 (#27): the owner's sound and push switches are in «הגדרות», not above the tabs", async () => {
    await renderPage();
    const ring = screen.getByTestId("orders-ring-row");
    expect(panel("settings").contains(ring)).toBe(true);
    expect(within(panel("settings")).getByTestId("orders-push-row")).toBeInTheDocument();
    expect(panel("orders").contains(ring)).toBe(false);
  });

  it("staff see the orders and no tab row", async () => {
    auth.user = { role: "consumer", producer_id: null, staff_of: { producer_id: "p-1", name: "מאפיית הגבעה" } };
    window.history.replaceState(null, "", "/he/producer/dashboard/orders");
    render(intl(<OrdersPage />));
    await screen.findByTestId("orders-staff-note");
    await waitFor(() => expect(apiMock.get).toHaveBeenCalledWith("/producers/me/product-orders/board")); // MEH-4518: one read
    expect(screen.queryByRole("tablist", { name: O.sections.aria })).toBeNull();
    expect(screen.queryByTestId("orders-panel-orders")).toBeNull();
    // MEH-3816 (#27): staff have no «הגדרות» tab, so their switches stay on the page.
    expect(screen.getByTestId("orders-ring-row")).toBeInTheDocument();
  });
});
