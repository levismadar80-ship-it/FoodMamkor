import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor, act } from "@testing-library/react";

// MEH-3999 follow-up (Sapir 29/11) — the live contact preview in «ערוצי קשר»
// can show the page as it would look with site orders (MEH-4001's «להזמנה»),
// and links to the orders tab. Only for a business that does not take orders
// yet, on a server that has them; the switch only when there is a product.

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => (ns ? `${ns}.${key}` : key),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/contact-tracking", () => ({
  trackContactClick: vi.fn(),
  trackPrimaryCtaClick: vi.fn(),
}));
vi.mock("@/components/WhatsThis", () => ({ default: () => null }));
const loadSettings = vi.fn();
// A plain function, not the vi.fn, makes the failing read: measured 29/11, a
// rejection returned by the vi.fn failed the test although the component
// catches it.
let failRead = false;
vi.mock("@/lib/product-orders", () => ({
  loadSettings: () => {
    const answer = loadSettings();
    return failRead ? Promise.reject(new Error("network")) : answer;
  },
}));

import ContactPreview from "@/app/[locale]/producer/dashboard/edit/cards/ContactPreview";

const PRODUCT = { id: "p1", name: "עוגת גבינה" };
const producer = (extra = {}) => ({
  id: "b5c1f6f0-0000-4000-8000-000000000001",
  name: "מאפיית הבדיקה",
  status: "approved",
  phone: "0533032350",
  primary_contact_method: "whatsapp",
  products: [PRODUCT],
  takes_site_orders: false,
  ...extra,
});

const ORDERS_ON_SERVER = { enabled: false };
const orderCta = () => within(screen.getByTestId("contact-preview")).queryByTestId("site-order-cta");
const toggle = () => screen.queryByTestId("contact-preview-orders-switch");
const link = () => screen.queryByTestId("contact-preview-orders-link");

beforeEach(() => {
  loadSettings.mockReset();
  failRead = false;
});

describe("ContactPreview — see it with site orders", () => {
  it.each([
    ["one product", [PRODUCT]],
    ["many products", [PRODUCT, { id: "p2", name: "חלה" }, { id: "p3", name: "עוגיות" }]],
  ])("%s: switch closed → no order button; open → «להזמנה» leads", async (_label, products) => {
    loadSettings.mockResolvedValue(ORDERS_ON_SERVER);
    render(<ContactPreview producer={producer({ products })} />);
    await waitFor(() => expect(toggle()).not.toBeNull());
    expect(toggle()).toHaveAttribute("aria-checked", "false");
    expect(orderCta()).toBeNull();
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-checked", "true");
    expect(orderCta()).not.toBeNull();
    fireEvent.click(toggle());
    expect(orderCta()).toBeNull();
  });

  it("no products: no switch (nothing to order), the link to the orders tab stays", async () => {
    loadSettings.mockResolvedValue(ORDERS_ON_SERVER);
    render(<ContactPreview producer={producer({ products: [] })} />);
    await waitFor(() => expect(link()).not.toBeNull());
    expect(link()).toHaveAttribute("href", "/producer/dashboard/orders");
    expect(toggle()).toBeNull();
    expect(orderCta()).toBeNull();
  });

  it("already takes orders: the real state, no switch and no link", async () => {
    loadSettings.mockResolvedValue({ enabled: true });
    render(<ContactPreview producer={producer({ takes_site_orders: true, order_slot_open: true })} />);
    await waitFor(() => expect(loadSettings).toHaveBeenCalled());
    expect(orderCta()).not.toBeNull();
    expect(toggle()).toBeNull();
    expect(link()).toBeNull();
  });

  // MEH-4261: her public page shows no «להזמנה» while no time is open, and
  // the preview says the same.
  it("takes orders with no open time: the preview shows no «להזמנה», like her page", async () => {
    loadSettings.mockResolvedValue({ enabled: true });
    render(<ContactPreview producer={producer({ takes_site_orders: true, order_slot_open: false })} />);
    await waitFor(() => expect(loadSettings).toHaveBeenCalled());
    expect(orderCta()).toBeNull();
  });

  it.each([
    ["the server has no site orders (404 → null)", () => loadSettings.mockResolvedValue(null)],
    ["the read fails", () => {
      failRead = true;
    }],
  ])("%s: no switch and no link", async (_label, arrange) => {
    arrange();
    render(<ContactPreview producer={producer()} />);
    await waitFor(() => expect(loadSettings).toHaveBeenCalled());
    await act(async () => {});
    expect(toggle()).toBeNull();
    expect(link()).toBeNull();
    expect(orderCta()).toBeNull();
  });

  it("the switch and the link sit outside the inert preview", async () => {
    loadSettings.mockResolvedValue(ORDERS_ON_SERVER);
    render(<ContactPreview producer={producer()} />);
    await waitFor(() => expect(toggle()).not.toBeNull());
    expect(toggle().closest("[inert]")).toBeNull();
    expect(link().closest("[inert]")).toBeNull();
  });

  it("an organizer: no switch and no link (she has no orders tab)", async () => {
    loadSettings.mockResolvedValue(ORDERS_ON_SERVER);
    render(<ContactPreview producer={producer({ kind: "organizer" })} />);
    await waitFor(() => expect(loadSettings).toHaveBeenCalled());
    await act(async () => {});
    expect(toggle()).toBeNull();
    expect(link()).toBeNull();
  });

  it("a product added in this visit (live count ahead of the loaded list) shows the switch and the button", async () => {
    loadSettings.mockResolvedValue(ORDERS_ON_SERVER);
    render(<ContactPreview producer={producer({ products: [] })} productsCount={1} />);
    await waitFor(() => expect(toggle()).not.toBeNull());
    fireEvent.click(toggle());
    expect(orderCta()).not.toBeNull();
  });

  it("the last product deleted in this visit: no switch, and no order button even when she takes orders", async () => {
    loadSettings.mockResolvedValue({ enabled: true });
    render(<ContactPreview producer={producer({ takes_site_orders: true })} productsCount={0} />);
    await waitFor(() => expect(loadSettings).toHaveBeenCalled());
    await act(async () => {});
    expect(orderCta()).toBeNull();
    expect(toggle()).toBeNull();
  });
});
