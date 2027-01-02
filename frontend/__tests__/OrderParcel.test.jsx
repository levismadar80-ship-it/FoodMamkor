/**
 * MEH-4467 — a parcel the business sent: it left, it did not arrive. Every
 * screen says so instead of «נמסרה. בתיאבון.», with the tracking number when
 * there is one. Rendered with the real he.json.
 *
 * Cells: the buyer's page (number / none / a pickup and a delivery unchanged),
 * «ההזמנות שלי», the owner's button, form and card (number / none / refused).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => null }));

vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn() } }));

import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { OrderStatusView } from "@/app/[locale]/order/[id]/OrderStatusClient";
import MyOrdersRow from "@/app/[locale]/my-orders/MyOrdersRow";
import OrderCard from "@/components/dashboard/orders/OrderCard";
import { mergeMyOrders } from "@/lib/my-orders-merge";
import { orderMessagesOn } from "./helpers/order-messages-on";

const O = he.dashboard.producer.orders;
const LEFT = O.status.parcel_left;
const NUMBER = "RR123456789IL";
const order = (over = {}) => ({
  id: "o-1", producer_id: "biz", producer_name: "המאפייה של רותי", status: "handed", fulfilment: "shipping", source: "site",
  slot_start: "2026-11-20T07:00:00Z", slot_end: "2026-11-20T08:00:00Z", created_at: "2026-11-18T10:00:00Z", expires_at: null,
  items: [{ id: "l", name: "עוגיות", qty: 1, unit_price_agorot: 5000, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
  estimated_total_agorot: 5000, final_total_agorot: null, delivery_fee_agorot: 0, delivery_city: "חיפה", customer_name: "דנה לוי",
  customer_phone: "972501234567", note: null, proposal: null, pickup_address: null, pickup_code: null, can_cancel: false, paid_at: null,
  tracking_number: null, ...over,
});
const draw = (node) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{node}</NextIntlClientProvider>);

beforeEach(() => vi.clearAllMocks());

describe("the buyer's page", () => {
  const show = (over) => draw(<OrderStatusView order={order(over)} onChange={() => {}} refOf={() => ({ order_id: "o-1" })} />);
  const headline = () => screen.getByTestId("order-headline").textContent;

  it("a number: on its way, with the number under it", () => {
    show({ tracking_number: NUMBER });
    expect(headline()).toBe("החבילה יצאה לדרך");
    expect(screen.getByTestId("order-tracking").textContent).toBe(`מספר מעקב: \u2068${NUMBER}\u2069`);
    expect(within(screen.getByTestId("order-progress-handed")).getByText("יצאה לדרך")).toBeTruthy();
    expect(document.body.textContent).not.toContain("נמסרה");
  });

  it("no number: on its way, and no empty line", () => {
    show();
    expect(headline()).toBe("החבילה יצאה לדרך");
    expect(screen.queryByTestId("order-tracking")).toBeNull();
  });

  // docs/page-skeletons/order.md: what is happening, what she needs now, what she ordered, the business, what next.
  const isBefore = (first, second) => Boolean(screen.getByTestId(first).compareDocumentPosition(screen.getByTestId(second)) & Node.DOCUMENT_POSITION_FOLLOWING);
  const real = [{ product_id: "p", name: "עוגיות", qty: 1, unit_price_agorot: 5000, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }];

  it("on its way: the number can be copied, and ordering again waits under the business", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    show({ tracking_number: NUMBER, items: real });
    expect(isBefore("order-progress-handed", "order-parcel")).toBe(true);
    expect(isBefore("order-parcel", "order-summary")).toBe(true);
    expect(isBefore("order-summary", "order-again")).toBe(true);
    fireEvent.click(screen.getByTestId("order-tracking-copy"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(NUMBER));
    vi.unstubAllGlobals();
  });

  it.each([["a parcel that arrived", { review_url: "https://mehamakor.co.il/r" }], ["a pickup", { fulfilment: "pickup" }]])("%s: ordering again is at the top", (_, over) => {
    show({ items: real, ...over });
    expect(isBefore("order-again", "order-summary")).toBe(true);
  });

  it.each(["pickup", "delivery"])("a %s that was handed over reads as before", (fulfilment) => {
    show({ fulfilment });
    expect(headline()).toBe(he.order_status.handed);
    expect(within(screen.getByTestId("order-progress-handed")).getByText("נמסרה")).toBeTruthy();
  });

  it("a parcel that did not leave yet says so nowhere", () => {
    show({ status: "confirmed" });
    expect(headline()).toBe(he.order_status.confirmed);
  });
});

it.each([["shipping", "יצאה לדרך"], ["delivery", "נמסרה"]])("«ההזמנות שלי», %s: %s", (fulfilment, word) => {
  const { past: [row] } = mergeMyOrders({ orders: [order({ fulfilment })] }, { now: new Date("2026-11-21T07:00:00Z"), today: "2026-11-21" });
  draw(<ul><MyOrdersRow row={row} /></ul>);
  expect(screen.getByTestId("my-orders-row-state").textContent).toContain(word);
});

describe("the owner's card", () => {
  function Held({ first }) {
    const [held, setHeld] = useState(first);
    return <ul><OrderCard order={held} onChanged={setHeld} /></ul>;
  }
  const show = (over) => draw(<Held first={order(over)} />);
  const field = (dialog) => within(dialog).getByRole("textbox");
  const submit = (dialog) => fireEvent.submit(field(dialog).form);

  it.each([
    ["with a number", ` ${NUMBER} `, { tracking_number: NUMBER }],
    ["without one", "", {}],
  ])("sent %s", async (_, typed, body) => {
    api.post.mockResolvedValue({ data: order({ ...body }) });
    show({ status: "confirmed" });
    const button = screen.getByTestId("order-action-handed");
    expect(button.textContent).toBe(LEFT);
    fireEvent.click(button);
    const dialog = screen.getByTestId("order-parcel-sent-dialog");
    expect(dialog.textContent).not.toContain(O.tracking.lead); // no message goes out yet
    fireEvent.change(field(dialog), { target: { value: typed } });
    submit(dialog);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/producers/me/product-orders/o-1/handed", body));
    expect((await screen.findByTestId("order-status")).textContent).toBe(LEFT);
    expect(showToast.success).toHaveBeenCalledWith(`דנה לוי: ${LEFT}`);
    expect(screen.getByTestId("order-tracking").textContent.includes(NUMBER)).toBe(Boolean(typed));
  });

  it("its history says the parcel left", async () => {
    api.get.mockResolvedValue({ data: { events: [{ at: "2026-11-20T07:00:00Z", actor: "business", actor_name: null, from_status: "confirmed", to_status: "handed", edit_note: null, late: false }] } });
    show();
    fireEvent.click(screen.getByTestId("order-history"));
    expect((await screen.findByTestId("order-history-rows")).textContent).toContain(LEFT);
  });

  describe("with the message on", () => {
    orderMessagesOn();

    it.each([["site", true], ["owner", false]])("an order of the %s: the form promises it, %s", (source, promised) => {
      show({ status: "confirmed", source });
      fireEvent.click(screen.getByTestId("order-action-handed"));
      expect(screen.getByTestId("order-parcel-sent-dialog").textContent.includes(O.tracking.lead)).toBe(promised);
    });
  });

  it("adds a number later; one the server refuses stays in the form with its words", async () => {
    show();
    fireEvent.click(screen.getByTestId("order-tracking-open"));
    const dialog = screen.getByTestId("order-tracking-dialog");
    api.put.mockRejectedValueOnce({ response: { data: { detail: "סירוב מהשרת" } } });
    fireEvent.change(field(dialog), { target: { value: "12" } });
    submit(dialog);
    expect(await screen.findByText("סירוב מהשרת")).toBeTruthy();
    api.put.mockResolvedValue({ data: order({ tracking_number: NUMBER }) });
    fireEvent.change(field(dialog), { target: { value: NUMBER } });
    submit(dialog);
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith("/producers/me/product-orders/o-1/tracking", { tracking_number: NUMBER }));
    await waitFor(() => expect(screen.queryByTestId("order-tracking-dialog")).toBeNull());
    expect(screen.getByTestId("order-tracking").textContent).toContain(NUMBER);
  });

  it("an emptied field takes the number off", async () => {
    api.put.mockResolvedValue({ data: order() });
    show({ tracking_number: NUMBER });
    fireEvent.click(screen.getByTestId("order-tracking-open"));
    const dialog = screen.getByTestId("order-tracking-dialog");
    fireEvent.change(field(dialog), { target: { value: " " } });
    submit(dialog);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/producers/me/product-orders/o-1/tracking", { tracking_number: null }));
    await waitFor(() => expect(screen.getByTestId("order-tracking").textContent).toBe(O.tracking.add));
  });

  it.each([{ fulfilment: "pickup" }, { fulfilment: "delivery" }, { status: "confirmed" }])("no number to keep: %o", (over) => {
    show(over);
    expect(screen.queryByTestId("order-tracking")).toBeNull();
  });
});
