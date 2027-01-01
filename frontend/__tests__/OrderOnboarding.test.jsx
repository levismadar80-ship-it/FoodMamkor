/**
 * MEH-3216 — telling a business that on-site ordering exists and what it
 * still needs (copy approved by Sapir 19/11).
 *
 * The checklist is a matrix (CLAUDE.md 5-state rule): steps missing 0 / 1 /
 * many × arrived-done or done-here. The home card: ordering off on the server
 * (404), off for the business, on for the business, closed before. Rendered
 * with the real he.json.
 */
import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import SHARED from "@/lib/server-constants.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import OrderSetupChecklist, { setupSteps } from "@/components/dashboard/orders/OrderSetupChecklist";
import OrdersIntroCard, { ORDERS_INTRO_KEY } from "@/components/producer/OrdersIntroCard";
import OrderSettingsCard from "@/components/dashboard/orders/OrderSettingsCard";
import OrderProductsCard from "@/components/dashboard/orders/OrderProductsCard";
import OrderWindowsCard from "@/components/dashboard/orders/OrderWindowsCard";
import api from "@/lib/api";

const wrap = (ui) => (
  <NextIntlClientProvider locale="he" messages={he}>
    {ui}
  </NextIntlClientProvider>
);
const PHASE = SHARED.billing_phase;
const t = he.dashboard.producer.orders;
const SET = { enabled: true, business_id_number: "512345679" };

function settings(over = {}) {
  return {
    producer_id: "11111111-1111-4111-8111-111111111111",
    alcohol_licensed: false,
    enabled: false,
    business_id_number: null,
    auto_confirm: false,
    auto_confirm_slot_cap: null,
    shabbat_observant: false,
    min_order_agorot: null,
    slot_minutes: 60,
    lead_time_hours: 0,
    cancel_cutoff_hours: 24,
    ...over,
  };
}

describe("setupSteps", () => {
  it("names the four steps in the order the cards ask for them", () => {
    expect(setupSteps({ settings: {}, windowsCount: 0, orderableCount: 0 }).map((s) => s.key)).toEqual([
      "business_id",
      "windows",
      "product",
      "enabled",
    ]);
  });
  it("sends the product step to «עריכה» when the business has no products", () => {
    const step = (hasProducts) =>
      setupSteps({ settings: {}, windowsCount: 0, orderableCount: 0, hasProducts }).find((s) => s.key === "product");
    expect(step(true).href).toBe("#order-products");
    expect(step(false).href).toBe("/producer/dashboard/edit");
  });
});

describe("OrderSetupChecklist", () => {
  it("many missing: all four lines, none done", () => {
    render(wrap(<OrderSetupChecklist settings={settings()} windowsCount={0} orderableCount={0} />));
    expect(screen.getByRole("heading", { name: t.checklist.title })).toBeTruthy();
    for (const key of ["business_id", "windows", "product", "enabled"]) {
      expect(screen.getByTestId(`order-setup-${key}`).dataset.done).toBe("false");
    }
  });

  it("one missing: three done, «להדליק» still open", () => {
    render(wrap(<OrderSetupChecklist settings={settings({ business_id_number: "512345679" })} windowsCount={2} orderableCount={3} />));
    expect(screen.getByTestId("order-setup-business_id").dataset.done).toBe("true");
    expect(screen.getByTestId("order-setup-windows").dataset.done).toBe("true");
    expect(screen.getByTestId("order-setup-product").dataset.done).toBe("true");
    expect(screen.getByTestId("order-setup-enabled").dataset.done).toBe("false");
    expect(screen.getByText(t.checklist.enabled)).toBeTruthy();
  });

  // MEH-3745: a row read as a radio button (Sapir 23/11). Each line is a
  // link with a caret at its end, and the missing ones are in the link colour.
  it("every line is a link with a caret; a missing line is green", () => {
    render(wrap(<OrderSetupChecklist settings={settings({ business_id_number: "512345679" })} windowsCount={0} orderableCount={0} />));
    for (const key of ["business_id", "windows", "product", "enabled"]) {
      const row = screen.getByTestId(`order-setup-${key}`);
      expect(row.querySelector("a [data-testid='row-caret']")).not.toBeNull();
    }
    expect(screen.getByText(t.checklist.windows).className).toMatch(/\btext-primary\b/);
    expect(screen.getByText(t.checklist.business_id).className).not.toMatch(/\btext-primary\b/);
    // A done line's caret is grey too, so green means "still to do" only.
    const caret = (key) => screen.getByTestId(`order-setup-${key}`).querySelector("[data-testid='row-caret']");
    expect(caret("business_id").getAttribute("class")).toMatch(/\btext-fg-muted\b/);
    expect(caret("windows").getAttribute("class")).toMatch(/\btext-primary\b/);
  });

  it("0 missing on arrival: renders nothing", () => {
    const { container } = render(wrap(<OrderSetupChecklist settings={settings(SET)} windowsCount={1} orderableCount={1} />));
    expect(container.textContent).toBe("");
  });

  it("0 missing after finishing here: says «הכל מוכן»", () => {
    const { rerender } = render(wrap(<OrderSetupChecklist settings={settings({ business_id_number: "512345679" })} windowsCount={1} orderableCount={1} />));
    expect(screen.queryByTestId("order-setup-done")).toBeNull();
    rerender(wrap(<OrderSetupChecklist settings={settings(SET)} windowsCount={1} orderableCount={1} />));
    expect(screen.getByTestId("order-setup-done").textContent).toBe(t.checklist.done);
    expect(screen.queryByTestId("order-setup")).toBeNull();
  });

  it("products not known yet: renders nothing", () => {
    const { container } = render(wrap(<OrderSetupChecklist settings={settings()} windowsCount={0} orderableCount={null} />));
    expect(container.textContent).toBe("");
  });
});

describe("OrdersIntroCard", () => {
  beforeEach(() => {
    window.localStorage.clear();
    api.get.mockReset();
  });
  const fallback = <p data-testid="fallback">fallback</p>;

  it("ordering off for the business: the card, with the approved copy", async () => {
    api.get.mockResolvedValue({ data: settings() });
    render(wrap(<OrdersIntroCard fallback={fallback} />));
    expect(await screen.findByTestId("orders-intro-card")).toBeTruthy();
    expect(screen.getByRole("heading", { name: t.intro.title })).toBeTruthy();
    expect(screen.getByText(t.intro.body)).toBeTruthy();
    expect(screen.getByTestId("orders-intro-cta").getAttribute("href")).toBe("/producer/dashboard/orders");
    // MEH-3981: the explainer page, beside the CTA.
    expect(screen.getByTestId("orders-intro-guide").getAttribute("href")).toBe("/join/orders");
    expect(screen.getByTestId("orders-intro-guide").textContent).toBe(he.hub_faq.list_link);
    expect(screen.queryByTestId("fallback")).toBeNull();
  });

  it("«לא עכשיו» closes it for good and gives the slot back", async () => {
    api.get.mockResolvedValue({ data: settings() });
    render(wrap(<OrdersIntroCard fallback={fallback} />));
    fireEvent.click(await screen.findByText(t.intro.later));
    expect(screen.getByTestId("fallback")).toBeTruthy();
    expect(window.localStorage.getItem(ORDERS_INTRO_KEY)).toBe("1");
  });

  it("closed before: the fallback, without asking the server", async () => {
    window.localStorage.setItem(ORDERS_INTRO_KEY, "1");
    render(wrap(<OrdersIntroCard fallback={fallback} />));
    expect(await screen.findByTestId("fallback")).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();
  });

  it("ordering already on for the business: the fallback", async () => {
    api.get.mockResolvedValue({ data: settings(SET) });
    render(wrap(<OrdersIntroCard fallback={fallback} />));
    expect(await screen.findByTestId("fallback")).toBeTruthy();
    expect(screen.queryByTestId("orders-intro-card")).toBeNull();
  });

  it("ordering off on the server (404): the fallback", async () => {
    api.get.mockRejectedValue({ response: { status: 404 } });
    render(wrap(<OrdersIntroCard fallback={fallback} />));
    expect(await screen.findByTestId("fallback")).toBeTruthy();
  });
});

// MEH-4467: while the site charges nothing, the line says so (the same words as
// /join/orders). The mock holds the phase, so the day billing starts is tested too.
describe("OrderSettingsCard cost line", () => {
  afterEach(() => { SHARED.billing_phase = PHASE; });
  const line = (messages = he, locale = "he") => {
    render(<NextIntlClientProvider locale={locale} messages={messages}><OrderSettingsCard settings={settings()} onSaved={() => {}} /></NextIntlClientProvider>);
    return screen.getByTestId("orders-commission");
  };

  it("in the launch period: free, and how long before a charge we write", () => {
    SHARED.billing_phase = "launch";
    const el = line();
    expect(el.textContent).toBe("בתקופת ההשקה כל הכלים חינם, גם הזמנות. לפני שנתחיל לחייב נודיע 60 יום מראש, בכתב. המחירון המלא.");
    expect(within(el).getByRole("link")).toHaveAttribute("href", "/join/pricing");
  });

  it("once billing is on: a commission applies, linked to the terms", () => {
    SHARED.billing_phase = "billing";
    const el = line();
    expect(el.textContent).toBe("עמלה על הזמנות דרך האתר חלה רק אחרי שאישרתם את תנאי התשלום, ולפי המסלול שלכם. הפרטים בתנאי השימוש.");
    expect(within(el).getByRole("link")).toHaveAttribute("href", "/terms/business#pricing");
  });

  it.each([["he", he], ["en", en]])("%s: the same sentence as /join/orders", (_l, m) => {
    expect(m.dashboard.producer.orders.settings.commission_launch).toBe(m.orders_guide.cost_body);
  });
});

describe("OrderSetupChecklist jump", () => {
  it("opens a folded card before jumping to it", () => {
    render(
      wrap(
        <>
          <OrderSetupChecklist settings={settings()} windowsCount={0} orderableCount={0} />
          <details id="order-windows" data-testid="folded">
            <summary>x</summary>
          </details>
        </>,
      ),
    );
    expect(screen.getByTestId("folded").open).toBe(false);
    fireEvent.click(screen.getByText(t.checklist.windows));
    expect(screen.getByTestId("folded").open).toBe(true);
  });
});

describe("the cards tell the page what changed (checklist wiring)", () => {
  it("OrderProductsCard reports its rows, and a failed read", async () => {
    const onChange = vi.fn();
    render(wrap(<OrderProductsCard initial={[{ id: "a", name: "חלה", is_orderable: true, in_stock: true }]} onChange={onChange} />));
    expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ id: "a", is_orderable: true })]);
    const onError = vi.fn();
    api.get.mockRejectedValueOnce(new Error("down"));
    render(wrap(<OrderProductsCard onChange={() => {}} onError={onError} />));
    await waitFor(() => expect(onError).toHaveBeenCalled());
  });

  it("OrderWindowsCard hands the saved week to the page", async () => {
    const onSaved = vi.fn();
    const win = { weekday: 0, start_time: "09:00", end_time: "12:00", fulfilment: "pickup" };
    api.put.mockResolvedValueOnce({ data: { windows: [win] } });
    render(wrap(<OrderWindowsCard windows={[win]} orderWindow={null} onSaved={onSaved} />));
    fireEvent.click(screen.getByTestId("order-windows-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith([expect.objectContaining({ weekday: 0 })]));
  });
});
