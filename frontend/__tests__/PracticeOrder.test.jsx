// MEH-4882: «הזמנת ניסיון», from the empty board to the hand-over.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

const push = vi.fn();
const replace = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/use-api", () => ({ useApi: () => ({ data: null, error: null, loading: false }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
  useRouter: () => ({ push, replace }),
  usePathname: () => "/",
}));

import api from "@/lib/api";
import PracticeOrderClient from "@/app/[locale]/producer/dashboard/orders/practice/PracticeOrderClient";
import OrdersBoard from "@/components/dashboard/orders/OrdersBoard";
import OrderSheet from "@/components/public/OrderSheet";
import { PreviewModeProvider } from "@/lib/preview-mode";
import { showToast } from "@/lib/toast";
import { sendPractice } from "@/lib/practice-order";

const BUSINESS = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const URL = "/producers/me/product-orders/practice";
const text = he.dashboard.producer;
const SLOT = { start: "2030-11-20T08:00:00Z", end: "2030-11-20T09:00:00Z" };

const wrap = (ui) =>
  render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>);

/** What the server answers after `steps`. */
function answer(steps) {
  const last = steps.at(-1)?.action;
  const status = { confirm: "confirmed", decline: "declined", ready: "ready", handed: "handed" }[last] ?? "pending";
  const common = {
    id: "9b000000-0000-4000-8000-000000000001", producer_id: BUSINESS, status, fulfilment: "pickup",
    slot_start: SLOT.start, slot_end: SLOT.end, time_coordinated: false,
    items: [{ product_id: BREAD, name: "חלה", qty: 1, unit_price_agorot: 2800, price_is_estimate: false, options: [] }],
    estimated_total_agorot: 2800, final_total_agorot: null, delivery_fee_agorot: 0,
    customer_name: "דנה", created_at: SLOT.start, expires_at: SLOT.start, proposal: null, is_custom: false,
  };
  return {
    business: { ...common, customer_phone: "972501234567", source: "site", payments: [], paid_agorot: 0, owed: true, customer_orders: 0, customer_no_shows: 0 },
    buyer: { ...common, producer_name: "המאפייה", can_cancel: status === "confirmed", pickup_code: "1234", review_url: null, prepay_link: null },
  };
}

beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  vi.mocked(api.post).mockReset().mockImplementation(async (url, body) => {
    if (url !== URL) throw new Error(`a real route was called: ${url}`);
    return { data: answer(body.steps) };
  });
});

describe("the way in", () => {
  it("the empty board offers it only when ordering is set up", () => {
    const { rerender } = wrap(<OrdersBoard orders={[]} onChanged={() => {}} />);
    expect(screen.queryByTestId("orders-practice")).toBeNull();
    rerender(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrdersBoard orders={[]} onChanged={() => {}} canPractice />
      </NextIntlClientProvider>,
    );
    const link = screen.getByTestId("orders-practice");
    expect(link.textContent).toBe(text.orders.practice_try);
    expect(link.getAttribute("href")).toBe("/producer/dashboard/orders/preview");
  });

  it("a board with an order does not offer it", () => {
    wrap(<OrdersBoard orders={[answer([]).business]} onChanged={() => {}} canPractice />);
    expect(screen.queryByTestId("orders-practice")).toBeNull();
  });
});

describe("the order form in the preview", () => {
  const menu = {
    producer_id: BUSINESS, min_order_agorot: null, cancel_cutoff_hours: 12, lead_time_hours: 24, business_id_number: "",
    products: [{ id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false }],
    slots: [{ ...SLOT, fulfilment: "pickup", alcohol_ok: true }],
  };

  it("sends to the practice route, asks no WhatsApp code, and opens the practice screen", async () => {
    vi.mocked(api.post).mockImplementation(async (url, body) => {
      if (url === `${URL}/quote`) return { data: { subtotal_agorot: 2800, delivery_fee_agorot: 0, total_agorot: 2800, has_estimate: false } };
      if (url === URL) return { data: answer(body.steps) };
      throw new Error(`a real route was called: ${url}`);
    });
    wrap(
      <PreviewModeProvider ownerOrderMenu practiceOrder>
        <OrderSheet producer={{ id: BUSINESS, name: "המאפייה" }} menu={menu} picks={{ [BREAD]: 1 }} onChange={() => {}} onClose={() => {}} onStale={() => {}} />
      </PreviewModeProvider>,
    );
    fireEvent.change(screen.getByTestId("order-sheet-name"), { target: { value: "דנה" } });
    fireEvent.change(screen.getByTestId("order-sheet-phone"), { target: { value: "0501234567" } });
    expect(screen.queryByTestId("order-sheet-send-code")).toBeNull();
    const send = screen.getByTestId("order-sheet-send");
    expect(send.textContent).toBe(he.producer.detail.order_sheet.practice_send);
    expect(screen.queryByTestId("order-sheet-after-send")).toBeNull();
    await waitFor(() => expect(send.disabled).toBe(false), { timeout: 3000 });
    fireEvent.click(send);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/producer/dashboard/orders/practice"));
    const sent = vi.mocked(api.post).mock.calls.find(([url]) => url === URL)[1];
    expect(sent.steps).toEqual([]);
    expect(sent.order.producer_id).toBe(BUSINESS);
  });
});

describe("the practice screen", () => {
  it("shows no toast: the card itself says where the order is", async () => {
    const toast = vi.spyOn(showToast, "success");
    await sendPractice(order);
    wrap(<PracticeOrderClient />);
    fireEvent.click(screen.getByTestId("order-action-confirm"));
    await screen.findByTestId("order-action-ready");
    expect(toast).not.toHaveBeenCalled();
  });

  const order = { producer_id: BUSINESS, idempotency_key: "k" };

  it("walks confirm, ready, handed; each tap sends all the steps again", async () => {
    await sendPractice(order);
    wrap(<PracticeOrderClient />);
    expect(screen.getByTestId("practice-banner").textContent).toBe(text.practice.banner);
    expect(screen.queryByTestId("practice-next")).toBeNull();

    fireEvent.click(screen.getByTestId("order-action-confirm"));
    fireEvent.click(await screen.findByTestId("order-action-ready"));
    fireEvent.click(await screen.findByTestId("order-action-handed"));
    const dialog = await screen.findByTestId("order-handed-dialog");
    fireEvent.submit(dialog.closest("form") ?? dialog);

    expect((await screen.findByTestId("practice-ending")).textContent).toBe(text.practice.done);
    expect(screen.getByTestId("practice-again").textContent).toBe(text.practice.again);
    const steps = vi.mocked(api.post).mock.calls.at(-1)[1].steps.map((s) => s.action);
    expect(steps).toEqual(["confirm", "ready", "handed"]);
  });

  it("is never reported as seen: that route marks real orders", async () => {
    const watched = vi.fn();
    vi.stubGlobal("IntersectionObserver", class { constructor() { watched(); } observe() {} disconnect() {} });
    await sendPractice(order);
    wrap(<PracticeOrderClient />);
    expect(screen.getByTestId("order-actions")).toBeTruthy();
    expect(watched).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("offers nothing that belongs to a real order", async () => {
    await sendPractice(order);
    wrap(<PracticeOrderClient />);
    expect(within(screen.getByTestId("order-actions")).getAllByRole("button").map((b) => b.dataset.testid)).toEqual([
      "order-action-confirm", "order-action-decline",
    ]);
    for (const id of ["order-phone", "order-whatsapp", "order-card-footer", "order-unpaid-badge"]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
  });

  it("the customer's side shows the same order, and its cancel does nothing", async () => {
    await sendPractice(order);
    wrap(<PracticeOrderClient />);
    fireEvent.click(screen.getByTestId("order-action-confirm"));
    await screen.findByTestId("order-action-ready");
    fireEvent.click(screen.getByRole("tab", { name: text.practice.buyer }));
    expect(screen.getByTestId("order-status").dataset.status).toBe("confirmed");
    const calls = vi.mocked(api.post).mock.calls.length;
    const told = vi.spyOn(showToast, "info");
    fireEvent.click(screen.getByTestId("order-cancel"));
    expect(told).toHaveBeenCalledWith(text.practice.banner, expect.anything());
    expect(screen.queryByTestId("order-cancel-dialog")).toBeNull();
    expect(vi.mocked(api.post).mock.calls.length).toBe(calls);
  });

  it("a slot that passed meanwhile: the server's words, and a way to start again", async () => {
    await sendPractice(order);
    wrap(<PracticeOrderClient />);
    vi.mocked(api.post).mockRejectedValue({ response: { status: 409, data: { detail: "המועד כבר לא פנוי" } } });
    fireEvent.click(screen.getByTestId("order-action-confirm"));
    expect(await screen.findByText("המועד כבר לא פנוי")).toBeTruthy();
    expect(screen.getByTestId("practice-again")).toBeTruthy();
    expect(screen.queryByTestId("practice-ending")).toBeNull();
  });

  it("a wrong pickup code can be typed again: no «start over»", async () => {
    await sendPractice(order);
    wrap(<PracticeOrderClient />);
    fireEvent.click(screen.getByTestId("order-action-confirm"));
    fireEvent.click(await screen.findByTestId("order-action-ready"));
    fireEvent.click(await screen.findByTestId("order-action-handed"));
    const dialog = await screen.findByTestId("order-handed-dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "9999" } });
    vi.mocked(api.post).mockRejectedValueOnce({ response: { status: 409, data: { detail: "הקוד לא תואם" } } });
    fireEvent.submit(dialog.closest("form") ?? dialog.querySelector("form") ?? dialog);
    expect(await screen.findByText("הקוד לא תואם")).toBeTruthy();
    expect(screen.queryByTestId("practice-again")).toBeNull();
  });

  it("a double tap sends one step", async () => {
    await sendPractice(order);
    wrap(<PracticeOrderClient />);
    const before = vi.mocked(api.post).mock.calls.length;
    const confirm = screen.getByTestId("order-action-confirm");
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await screen.findByTestId("order-action-ready");
    expect(vi.mocked(api.post).mock.calls.length).toBe(before + 1);
  });

  it("with no order in memory (a reload) the form opens again", async () => {
    vi.resetModules();
    const { default: Fresh } = await import("@/app/[locale]/producer/dashboard/orders/practice/PracticeOrderClient");
    wrap(<Fresh />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/producer/dashboard/orders/preview"));
  });
});
