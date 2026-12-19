/**
 * MEH-4009 — order settings in steps. In view: on/off, the business number,
 * how far ahead, auto-confirm. The rest sits under «הגדרות מתקדמות», closed.
 * Also: the auto-confirm label says «עד 3» only when a cap is set, and until
 * ordering is set up the page opens on the settings tab (MEH-4375).
 *
 * States covered: «מתקדם» closed / open / closed again; a hidden-field error
 * opens it; the page with 0 / 1 / many hand-over windows.
 * REUSES: __tests__/OrderSetupAiFill.test.jsx (page mocks and reads).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { role: "producer", producer_id: "p-1" } }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/dashboard/orders/OrderCustomersCard", () => ({ default: () => <div data-testid="customers-card" /> }));

import OrderSettingsCard from "@/components/dashboard/orders/OrderSettingsCard";
import OrdersPage from "@/app/[locale]/producer/dashboard/orders/page";

const S = he.dashboard.producer.orders.settings;
const SETTINGS = {
  producer_id: "11111111-1111-4111-8111-111111111111",
  alcohol_licensed: false,
  enabled: true,
  business_id_number: "512345678",
  auto_confirm: false,
  auto_confirm_slot_cap: null,
  shabbat_observant: false,
  min_order_agorot: null,
  slot_minutes: 60,
  lead_time_hours: 24,
  cancel_cutoff_hours: 24,
};
const WINDOW = { weekday: 5, start_time: "08:00:00", end_time: "12:00:00", fulfilment: "pickup" };

const intl = (ui) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
    {ui}
  </NextIntlClientProvider>
);
const showCard = (settings = SETTINGS) => render(intl(<OrderSettingsCard settings={settings} onSaved={() => {}} />));
const toggle = () => screen.getByTestId("orders-advanced-toggle");
const panel = () => screen.getByTestId("orders-advanced-panel");

beforeEach(() => {
  apiMock.get.mockReset();
  apiMock.put.mockReset();
});

describe("MEH-4009 — the settings card", () => {
  it("closed: the four everyday fields are in view, the rest is hidden", () => {
    showCard();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(toggle().textContent).toContain(S.advanced_cta);
    expect(screen.getByText(S.advanced_hint)).toBeTruthy();
    expect(panel().hidden).toBe(true);
    for (const id of ["orders-enabled", "orders-business-id", "orders-auto"]) {
      expect(panel().contains(screen.getByTestId(id))).toBe(false);
    }
    expect(panel().contains(screen.getByLabelText(S.lead_time))).toBe(false);
    for (const id of ["orders-slot-cap", "orders-shabbat", "orders-min-order"]) {
      expect(panel().contains(screen.getByTestId(id))).toBe(true);
    }
    expect(panel().contains(screen.getByLabelText(S.cutoff_label))).toBe(true);
    expect(panel().contains(screen.getByLabelText(S.slot_minutes))).toBe(true);
  });

  it("open, then closed again", () => {
    showCard();
    fireEvent.click(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(panel().hidden).toBe(false);
    expect(screen.queryByText(S.advanced_hint)).toBeNull();
    fireEvent.click(toggle());
    expect(panel().hidden).toBe(true);
  });

  it("fields kept while closed still go out in the save", async () => {
    apiMock.put.mockResolvedValue({ data: SETTINGS });
    showCard({ ...SETTINGS, shabbat_observant: true, auto_confirm_slot_cap: 7 });
    fireEvent.click(screen.getByTestId("orders-settings-save"));
    await screen.findByText(S.saved);
    const body = apiMock.put.mock.calls[0][1];
    expect(body.shabbat_observant).toBe(true);
    expect(body.auto_confirm_slot_cap).toBe(7);
  });

  it("an error in a hidden field opens «הגדרות מתקדמות»", () => {
    showCard();
    fireEvent.click(toggle());
    fireEvent.change(screen.getByTestId("orders-min-order"), { target: { value: "abc" } });
    fireEvent.click(toggle());
    expect(panel().hidden).toBe(true);
    fireEvent.click(screen.getByTestId("orders-settings-save"));
    expect(screen.getByText(S.bad_amount)).toBeTruthy();
    expect(panel().hidden).toBe(false);
  });
});

describe("MEH-4009 — what opens «הגדרות מתקדמות» by itself", () => {
  it("auto-confirm with the cap emptied: the save opens it", () => {
    showCard({ ...SETTINGS, auto_confirm: true, auto_confirm_slot_cap: 4 });
    fireEvent.click(toggle());
    fireEvent.change(screen.getByTestId("orders-slot-cap"), { target: { value: "" } });
    fireEvent.click(toggle());
    fireEvent.click(screen.getByTestId("orders-settings-save"));
    expect(screen.getByText(S.cap_required)).toBeTruthy();
    expect(panel().hidden).toBe(false);
  });

  it("a draft that fills a field in there opens it; one that fills only the lead time does not", () => {
    const { rerender } = render(intl(<OrderSettingsCard settings={SETTINGS} onSaved={() => {}} draft={{ lead_time_hours: 72 }} />));
    expect(panel().hidden).toBe(true);
    rerender(intl(<OrderSettingsCard settings={SETTINGS} onSaved={() => {}} draft={{ slot_cap: 20 }} />));
    expect(panel().hidden).toBe(false);
    expect(screen.getByTestId("orders-slot-cap").value).toBe("20");
  });
});

describe("MEH-4009 — the auto-confirm label names a cap only when one is set", () => {
  const label = () => document.getElementById("orders-auto")?.textContent;

  it("no cap: no «עד 3»", () => {
    showCard();
    expect(label()).toBe(S.auto_confirm_any);
  });

  it("a cap of 0 or text names no cap", () => {
    showCard();
    fireEvent.click(toggle());
    for (const typed of ["0", "abc", " "]) {
      fireEvent.change(screen.getByTestId("orders-slot-cap"), { target: { value: typed } });
      expect(label()).toBe(S.auto_confirm_any);
    }
  });

  it("a cap of 5: «עד 5»", () => {
    showCard({ ...SETTINGS, auto_confirm_slot_cap: 5 });
    expect(label()).toBe(S.auto_confirm.replace("{count}", "5"));
  });

  it("switching auto-confirm on fills 3 and says so; off again gives the empty field back", () => {
    showCard();
    fireEvent.click(screen.getByTestId("orders-auto"));
    expect(label()).toBe(S.auto_confirm.replace("{count}", "3"));
    fireEvent.click(screen.getByTestId("orders-auto"));
    expect(label()).toBe(S.auto_confirm_any);
  });
});

// MEH-4375: the page is in tabs now. MEH-4009's intent (the setup comes
// first until ordering is set up) holds as the tab that opens first.
describe("MEH-4009 · MEH-4375 — the tab that opens first follows the setup", () => {
  function reads(windows) {
    apiMock.get.mockImplementation((url) => {
      if (url === "/producers/me/order-settings") return Promise.resolve({ data: SETTINGS });
      if (url === "/producers/me/order-windows") return Promise.resolve({ data: { windows } });
      if (url === "/producers/me/product-orders" || url === "/producers/me/product-orders/board") return Promise.resolve({ data: { orders: [], total: 0 } });
      if (url === "/producers/me/products/ordering") return Promise.resolve({ data: { products: [] } });
      return Promise.resolve({ data: null });
    });
  }

  it.each([
    ["0 windows (not set up)", [], "settings"],
    ["1 window (set up)", [WINDOW], "orders"],
    ["many windows (set up)", [WINDOW, { ...WINDOW, weekday: 4 }, { ...WINDOW, weekday: 3 }], "orders"],
  ])("%s", async (_name, windows, open) => {
    reads(windows);
    render(intl(<OrdersPage />));
    await screen.findByTestId("order-settings");
    for (const name of ["orders", "customers", "products", "settings", "messages"]) {
      expect(screen.getByTestId(`orders-panel-${name}`).hidden).toBe(name !== open);
    }
    expect(screen.getByTestId("order-settings").closest("[role=tabpanel]")).toBe(screen.getByTestId("orders-panel-settings"));
    expect(screen.getByTestId("customers-card").closest("[role=tabpanel]")).toBe(screen.getByTestId("orders-panel-customers"));
  });
});

// MEH-3216 follow-up: buyers waiting for a full time. 0 → no line; 1 → «לקוח
// אחד ביקש»; many → «# לקוחות ביקשו». In view with «מתקדם» closed.
describe("buyers waiting for a full time", () => {
  it("hides the waiting line for zero buyers", () => {
    showCard({ ...SETTINGS, slot_alerts_waiting: 0 });
    expect(screen.queryByTestId("orders-slot-alerts-waiting")).toBeNull();
  });

  it.each([
    [1, "לקוח אחד ביקש"],
    [4, "4 לקוחות ביקשו"],
  ])("%i waiting", (count, words) => {
    showCard({ ...SETTINGS, slot_alerts_waiting: count });
    const line = screen.queryByTestId("orders-slot-alerts-waiting");
    expect(line?.textContent).toContain(words);
    expect(panel().hidden).toBe(true);
  });
});
