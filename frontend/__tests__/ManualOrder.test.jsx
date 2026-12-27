// MEH-4200 — the owner adds an order she took by phone or WhatsApp, through
// the order form a buyer uses.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

const push = vi.fn();
const who = vi.hoisted(() => ({ staff: /** @type {any} */ (null) }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push }), Link: ({ children, href, ...rest }) => <a href={String(href)} {...rest}>{children}</a> }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(async () => ({ data: { events: [] } })), post: vi.fn(), put: vi.fn() } }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/lib/auth-context", () => {
  // The owner is signed in, with her own verified phone: none of it may
  // reach an order she adds for someone else. One object, as the real
  // context gives: a new one per render would loop the sheet's fill effect.
  const auth = { user: { name: "ספיר הבעלים", phone: "0509999999", phone_verified: true } };
  return { useOptionalAuth: () => who.staff ?? auth };
});

import { takeOrderSent } from "@/lib/order-sent-mark";
import api from "@/lib/api";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import ManualOrderAdded from "@/components/dashboard/orders/ManualOrderAdded";
import { peekAddedOrder, rememberAddedOrder } from "@/lib/added-order";
import { PreviewModeProvider } from "@/lib/preview-mode";
import { CancelDialog, NoShowDialog } from "@/components/dashboard/orders/OrderDialogs";
import OrdersBoard from "@/components/dashboard/orders/OrdersBoard";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const ORDER = "0b000000-0000-4000-8000-00000000000b";
const TOKEN = "t".repeat(40);
const MENU = {
  producer_id: PRODUCER,
  min_order_agorot: 10000,
  cancel_cutoff_hours: 12,
  lead_time_hours: 0,
  business_id_number: "512345678",
  products: [
    {
      id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800,
      price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false,
    },
  ],
  slots: [{ start: "2026-11-20T08:00:00Z", end: "2026-11-20T09:00:00Z", fulfilment: "pickup", alcohol_ok: true }],
};
const t = he.producer.detail.order_sheet;
const QUOTE = { subtotal_agorot: 2800, delivery_fee_agorot: 0, total_agorot: 2800, has_estimate: false };

function sheet({ manual, menu = MENU }) {
  const tree = <OrderSheet producer={{ id: PRODUCER, name: "מאפייה" }} menu={menu} picks={{ [BREAD]: 1 }} onClose={() => {}} />;
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <PreviewModeProvider ownerOrderMenu manualOrder={manual}>{tree}</PreviewModeProvider>
    </NextIntlClientProvider>,
  );
}

describe("OrderSheet when the owner adds an order", () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    push.mockReset();
    forgetOrderDrafts();
  });

  it("starts empty: the owner's own name and phone are not the customer's", () => {
    sheet({ manual: true });
    expect(screen.getByTestId("order-sheet-name")).toHaveValue("");
    expect(screen.getByTestId("order-sheet-phone")).toHaveValue("");
    // No WhatsApp code to ask for.
    expect(screen.queryByTestId("order-sheet-send-code")).toBeNull();
    // The returns line is for a buyer, not for the owner typing an order in.
    expect(screen.queryByTestId("order-sheet-refund")).toBeNull();
    expect(screen.queryByTestId("order-sheet-privacy")).toBeNull();
  });

  it.each(["0501234567", "00972501234567"])("quotes and sends %s on the business's own routes without a phone error", async (phone) => {
    vi.mocked(api.post).mockImplementation(async (path) => {
      if (path.endsWith("/quote")) return { data: QUOTE };
      return { data: { id: ORDER, status_token: TOKEN } };
    });
    sheet({ manual: true });
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toHaveTextContent(t.manual_send_total.replace("{total}", "28").replace(/\s+/g, " ")));
    // toHaveTextContent folds the rendered no-break space before ₪ into a plain
    // space, so the expected copy is folded the same way (MEH-3816 price form).
    expect(api.post).toHaveBeenCalledWith("/producers/me/product-orders/manual/quote", expect.anything());
    // The whole line: «לא משלמים עכשיו.» is for a buyer (MEH-4864).
    expect(screen.getByTestId("order-sheet-after-send").textContent).toBe(t.manual_after_send);
    expect(screen.queryByTestId("order-sheet-allergy")).toBeNull(); // MEH-4467: she is the business
    fireEvent.change(screen.getByTestId("order-sheet-name"), { target: { value: "יוסי" } });
    const field = screen.getByTestId("order-sheet-phone");
    fireEvent.change(field, { target: { value: phone } });
    fireEvent.blur(field);
    expect(field).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByText(he.error.api.order_destination_bad_phone)).toBeNull();
    expect(screen.queryByTestId("order-sheet-send-code")).toBeNull();
    await act(async () => {
      fireEvent.submit(screen.getByTestId("order-sheet-send").closest("form"));
    });
    const [path, body] = vi.mocked(api.post).mock.calls.at(-1);
    expect(path).toBe("/producers/me/product-orders/manual");
    expect(body).toMatchObject({ customer_name: "יוסי", phone, producer_id: PRODUCER });
    expect(body).not.toHaveProperty("code");
    expect(body).not.toHaveProperty("repeat_weekly");
    // The token goes to the tab in memory, never into the address bar.
    expect(push).toHaveBeenCalledWith("/producer/dashboard/orders");
    expect(takeOrderSent("orders")).toBe(false); // the flower is the buyer's
    expect(peekAddedOrder()).toEqual({ id: ORDER, token: TOKEN });
  });

  it("asks the hour of a day order, which is born confirmed, and sends it", async () => {
    vi.mocked(api.post).mockImplementation(async (path) =>
      path.endsWith("/quote") ? { data: QUOTE } : { data: { id: ORDER, status_token: TOKEN } });
    sheet({ manual: true, menu: { ...MENU, time_mode: "day" } });
    expect(screen.getByText(t.handover_time)).toBeInTheDocument();
    const hour = screen.getByTestId("order-sheet-handover-time-hour");
    // Untouched it is empty and the browser refuses the form: never a «00:00»
    // on the screen that is not sent.
    expect(hour).toHaveValue("");
    expect(hour).toBeInvalid();
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.change(hour, { target: { value: "17" } });
    await act(async () => {
      fireEvent.submit(screen.getByTestId("order-sheet-send").closest("form"));
    });
    const [path, body] = vi.mocked(api.post).mock.calls.at(-1);
    expect(path).toBe("/producers/me/product-orders/manual");
    expect(body).toMatchObject({ handover_from: "17:00" });
  });

  it("asks no hour where the slot is the hour, nor in the buyer's form (control)", () => {
    sheet({ manual: true });
    expect(screen.queryByTestId("order-sheet-handover-time")).toBeNull();
    cleanup();
    sheet({ manual: false, menu: { ...MENU, time_mode: "day" } });
    expect(screen.queryByTestId("order-sheet-handover-time")).toBeNull();
  });

  it("the plain preview still sends nothing (control)", async () => {
    sheet({ manual: false });
    expect(screen.getByTestId("order-sheet-send")).toHaveTextContent(t.preview_send);
    expect(screen.getByTestId("order-sheet-refund")).toBeInTheDocument();
    expect(screen.getByTestId("order-sheet-privacy")).toHaveTextContent("ולמי שמוסר אותה"); // MEH-4232
    await new Promise((r) => setTimeout(r, 700));
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe("ManualOrderAdded", () => {
  // The last test's unmount forgets its order on the next tick.
  beforeEach(() => act(() => new Promise((r) => setTimeout(r, 5))));
  const orders = [{ id: ORDER, customer_name: "יוסי", customer_phone: "972501234567" }];
  const show = () =>
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <ManualOrderAdded orders={orders} />
      </NextIntlClientProvider>,
    );

  it("says it was added and sends the order page to that customer", () => {
    rememberAddedOrder({ id: ORDER, token: TOKEN });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    show();
    expect(screen.getByTestId("manual-order-added")).toHaveTextContent(he.dashboard.producer.orders.manual_added);
    fireEvent.click(screen.getByTestId("manual-order-whatsapp"));
    const url = new URL(open.mock.calls[0][0]);
    expect(url.pathname).toBe("/972501234567");
    const text = url.searchParams.get("text");
    expect(text).toContain("שלום יוסי");
    expect(text).toContain(`/he/order/${ORDER}#t=${TOKEN}`);
    open.mockRestore();
  });

  it("shows an order added after it mounted (a kept page shown again)", () => {
    show();
    expect(screen.queryByTestId("manual-order-added")).toBeNull();
    act(() => rememberAddedOrder({ id: ORDER, token: TOKEN }));
    expect(screen.getByTestId("manual-order-added")).toBeInTheDocument();
  });

  it("forgets the order once the notice leaves the screen", async () => {
    rememberAddedOrder({ id: ORDER, token: TOKEN });
    const { unmount } = show();
    unmount();
    await act(() => new Promise((r) => setTimeout(r, 5)));
    expect(peekAddedOrder()).toBeNull();
    show();
    expect(screen.queryByTestId("manual-order-added")).toBeNull();
  });
});

describe("order dialogs on an added order", () => {
  const a = he.dashboard.producer.orders.actions;
  const open = (Dialog, source) =>
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <Dialog order={{ id: ORDER, status: "confirmed", source }} onClose={() => {}} onDone={() => {}} />
      </NextIntlClientProvider>,
    );

  it("cancelling promises the customer a message only on a site order", () => {
    open(CancelDialog, "site");
    expect(screen.getByText(a.cancel_lead)).toBeInTheDocument();
    cleanup();
    open(CancelDialog, "owner");
    expect(screen.queryByText(a.cancel_lead)).toBeNull();
  });

  it("a no-show on an added order does not warn about blocking the phone", () => {
    open(NoShowDialog, "site");
    expect(screen.getByText(a.no_show_lead)).toBeInTheDocument();
    cleanup();
    open(NoShowDialog, "owner");
    expect(screen.getByText(a.no_show_lead_manual)).toBeInTheDocument();
    expect(screen.queryByText(a.no_show_lead)).toBeNull();
  });

  it("the order staff read only that the order closes: their mark does not count (MEH-4467)", () => {
    who.staff = { user: { role: "consumer", staff_of: { producer_id: PRODUCER, name: "מאפייה" } } };
    open(NoShowDialog, "site");
    who.staff = null;
    expect(screen.getByText(a.no_show_lead_manual)).toBeInTheDocument();
    expect(screen.queryByText(a.no_show_lead)).toBeNull();
  });
});

describe("the board after an add", () => {
  const row = (id, status, source) => ({
    id, producer_id: PRODUCER, status, source, fulfilment: "pickup",
    slot_start: "2026-11-30T07:00:00Z", slot_end: "2026-11-30T08:00:00Z",
    items: [{ name: "חלה", qty: 1, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    estimated_total_agorot: 2800, final_total_agorot: 2800, delivery_fee_agorot: 0, delivery_city: null,
    customer_name: "יוסי", customer_phone: "972501234567", delivery_address: null, note: null, proposal: null,
    created_at: "2026-11-27T10:00:00Z", expires_at: null, age_declared: false, has_estimate: false, repeat: null, paid_at: null,
  });
  beforeEach(() => act(() => new Promise((r) => setTimeout(r, 5))));

  it("opens the list that holds the order just added", () => {
    const proposed = row("0c000000-0000-4000-8000-00000000000c", "change_proposed", "site");
    const { rerender } = render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrdersBoard orders={[proposed]} onChanged={() => {}} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("orders-tab-proposed")).toHaveAttribute("aria-selected", "true");
    act(() => rememberAddedOrder({ id: ORDER, token: TOKEN }));
    rerender(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrdersBoard orders={[proposed, row(ORDER, "confirmed", "owner")]} onChanged={() => {}} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("orders-tab-confirmed")).toHaveAttribute("aria-selected", "true");
    // She may move on: picking another list is not undone.
    fireEvent.click(screen.getByTestId("orders-tab-proposed"));
    expect(screen.getByTestId("orders-tab-proposed")).toHaveAttribute("aria-selected", "true");
  });
});
