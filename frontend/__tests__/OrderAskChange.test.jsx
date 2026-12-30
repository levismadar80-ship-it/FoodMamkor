/**
 * MEH-4467: the customer asks to move an approved order, and the business
 * answers. Cells: slots 0 / 1 / many × dialog closed / open; pickup / delivery
 * / parcel; loading failed; sent empty, half filled, right, refused; the page
 * while it waits, accepted, declined; the owner's two answers and a refusal.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import api from "@/lib/api";
import { AskChangeDialog, ChangeRequestNote } from "@/app/[locale]/order/[id]/OrderAskChange";
import OrderChangeRequest from "@/components/dashboard/orders/OrderChangeRequest";
import { askableParts, requestedTime } from "@/lib/order-ask-change";
import { showToast } from "@/lib/toast";
import { forgetKeptDrafts } from "@/lib/use-kept-draft";

const T = he.order_status.ask_change;
const O = he.dashboard.producer.orders.change_request;
const SLOTS = [
  { start: "2030-01-08T08:00:00Z", end: "2030-01-08T09:00:00Z" },
  { start: "2030-01-09T08:00:00Z", end: "2030-01-09T09:00:00Z" },
];
const order = (over = {}) => ({
  id: "0a000000-0000-4000-8000-00000000000a", status: "confirmed", fulfilment: "delivery", is_custom: false,
  slot_start: "2030-01-07T08:00:00Z", slot_end: "2030-01-07T09:00:00Z", time_coordinated: false, handover_start: null,
  delivery_city: "חיפה", change_request: null, ...over,
});
const wrap = (node) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{node}</NextIntlClientProvider>);
const plain = (text) => (text ?? "").replace(/[\u2060\u2066-\u2069]/g, "");
const answers = (options, sent) =>
  api.post.mockImplementation((url) => (url.endsWith("change-options") ? Promise.resolve({ data: options }) : sent()));
const refusal = (detail) => () => Promise.reject({ response: { data: { detail } } });
const open = (over = {}, props = {}) => wrap(<AskChangeDialog order={order(over)} refOf={() => ({ token: "t" })} onDone={() => {}} onClose={() => {}} {...props} />);
const send = () => screen.getByTestId("order-ask-send");
const sentBody = () => api.post.mock.calls.find(([url]) => url.endsWith("ask-change"))?.[1];

beforeEach(() => {
  forgetKeptDrafts();
  api.post.mockReset();
});

describe("what an order can ask for", () => {
  it.each([
    ["pickup", {}, { time: true, address: false }],
    ["delivery", {}, { time: true, address: true }],
    ["shipping", {}, { time: false, address: true }],
    ["delivery", { is_custom: true }, { time: false, address: true }],
  ])("%s %o", (fulfilment, over, parts) => {
    expect(askableParts(order({ fulfilment, ...over }))).toEqual(parts);
  });
});

describe("the dialog", () => {
  it("a pickup shows the times at once, no address, and sends the picked one", async () => {
    answers({ slots: SLOTS, address: false }, () => Promise.reject({}));
    open({ fulfilment: "pickup" });
    // Two days, and the first day's one hour.
    const radios = await screen.findAllByRole("radio");
    expect(radios).toHaveLength(3);
    expect(screen.queryByTestId("order-ask-street")).toBeNull();
    expect(screen.queryByTestId("order-ask-time")).toBeNull();
    fireEvent.click(send());
    expect(screen.getByRole("alert")).toHaveTextContent(he.error.api.order_ask_nothing);
    expect(sentBody()).toBeUndefined();
    fireEvent.click(radios[2]);
    fireEvent.click(send());
    expect(await screen.findByRole("alert")).toHaveTextContent(he.order_status.failed);
    expect(sentBody()).toEqual({ token: "t", slot_start: SLOTS[0].start });
  });

  it("a delivery opens each part by its own box, and an open part must be filled", async () => {
    answers({ slots: SLOTS, address: true });
    open();
    fireEvent.click(await screen.findByTestId("order-ask-address"));
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    fireEvent.change(screen.getByTestId("order-ask-street"), { target: { value: "הרצל 5" } });
    fireEvent.click(screen.getByTestId("order-ask-time"));
    fireEvent.click(send());
    expect(screen.getByRole("alert")).toHaveTextContent(he.error.api.order_ask_nothing);
    expect(sentBody()).toBeUndefined();
  });

  it("a time picked and its box closed again: only the address is sent", async () => {
    answers({ slots: SLOTS, address: true }, () => Promise.reject({}));
    open();
    fireEvent.click(await screen.findByTestId("order-ask-time"));
    fireEvent.click(screen.getAllByRole("radio").at(-1));
    fireEvent.click(screen.getByTestId("order-ask-time"));
    fireEvent.click(screen.getByTestId("order-ask-address"));
    fireEvent.change(screen.getByTestId("order-ask-street"), { target: { value: "הרצל 5" } });
    fireEvent.click(send());
    await screen.findByRole("alert");
    expect(sentBody()).toEqual({ token: "t", delivery_address: "הרצל 5" });
  });

  it("closed before sending: the address she typed is there when it opens again", async () => {
    answers({ slots: [], address: true });
    const first = open({ fulfilment: "shipping" });
    fireEvent.change(await screen.findByTestId("order-ask-street"), { target: { value: "ביאליק 9" } });
    first.unmount();
    open({ fulfilment: "shipping" });
    expect(await screen.findByTestId("order-ask-street")).toHaveValue("ביאליק 9");
  });

  it("a delivery with no open time: says so, and the address alone is asked for", async () => {
    answers({ slots: [], address: true });
    open();
    expect(await screen.findByTestId("order-ask-street")).toBeInTheDocument();
    expect(screen.getByTestId("order-ask-no-slots")).toBeInTheDocument();
    expect(screen.queryByTestId("order-ask-time")).toBeNull();
  });

  it("a time taken meanwhile leaves the list, and the reason stays", async () => {
    let left = SLOTS;
    api.post.mockImplementation((url) =>
      url.endsWith("change-options") ? Promise.resolve({ data: { slots: left, address: false } }) : refusal({ code: "order_slot_gone", message: he.error.api.order_slot_gone })(),
    );
    open({ fulfilment: "pickup" });
    fireEvent.click((await screen.findAllByRole("radio"))[2]);
    left = SLOTS.slice(1);
    fireEvent.click(send());
    expect(await screen.findByRole("alert")).toHaveTextContent(he.error.api.order_slot_gone);
    expect(screen.getAllByRole("radio")).toHaveLength(1);
  });

  it("a day order whose hour is set says that the hour stays", async () => {
    answers({ slots: SLOTS, address: false });
    open({ fulfilment: "pickup", time_coordinated: true, handover_start: "2030-01-07T08:00:00Z" });
    expect(await screen.findByText(T.hour_kept)).toBeInTheDocument();
  });

  it("no open times: says so and offers nothing to send", async () => {
    answers({ slots: [], address: false });
    open({ fulfilment: "pickup" });
    expect(await screen.findByTestId("order-ask-no-slots")).toBeInTheDocument();
    expect(screen.queryByTestId("order-ask-send")).toBeNull();
  });

  it("the options did not load: the reason and a retry that works", async () => {
    api.post.mockImplementationOnce(refusal({ code: "order_ask_not_possible", message: he.error.api.order_ask_not_possible }));
    open({ fulfilment: "pickup" });
    await screen.findByTestId("order-ask-load-error");
    answers({ slots: SLOTS.slice(0, 1), address: false });
    fireEvent.click(screen.getByRole("button", { name: /לנסות שוב|נסו שוב|ניסיון/ }));
    expect(await screen.findAllByRole("radio")).toHaveLength(1);
  });

  it("a refusal keeps the dialog and what was written", async () => {
    answers({ slots: SLOTS, address: true }, refusal({ code: "order_ask_not_possible", message: he.error.api.order_ask_not_possible }));
    const onDone = vi.fn();
    open({ fulfilment: "shipping" }, { onDone });
    fireEvent.change(await screen.findByTestId("order-ask-street"), { target: { value: "הרצל 5" } });
    fireEvent.click(send());
    expect(await screen.findByRole("alert")).toHaveTextContent(he.error.api.order_ask_not_possible);
    expect(sentBody()).toEqual({ token: "t", delivery_address: "הרצל 5" });
    expect(screen.getByTestId("order-ask-street")).toHaveValue("הרצל 5");
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe("the request on the order page", () => {
  const asked = { status: "waiting", slot_start: SLOTS[0].start, slot_end: SLOTS[0].end, address: true };
  it("none: nothing", () => {
    wrap(<ChangeRequestNote order={order()} />);
    expect(screen.queryByTestId("order-change-request")).toBeNull();
  });
  it("waiting: the order stays, and what was asked", () => {
    wrap(<ChangeRequestNote order={order({ change_request: asked })} />);
    const note = screen.getByTestId("order-change-request");
    expect(note).toHaveTextContent(T.waiting);
    expect(plain(note.textContent)).toContain("10:00–11:00");
    expect(note).toHaveTextContent(T.asked_address);
  });
  it("just sent: the focus lands on it, the pressed button being gone", () => {
    wrap(<ChangeRequestNote order={order({ change_request: asked })} sentNow />);
    expect(screen.getByTestId("order-change-request")).toHaveFocus();
  });
  it.each(["accepted", "declined"])("%s: the answer alone", (status) => {
    wrap(<ChangeRequestNote order={order({ change_request: { ...asked, status } })} />);
    expect(screen.getByTestId("order-change-request")).toHaveTextContent(new RegExp(`^${T[status]}$`));
  });
  it("a day order with no hour yet names the day only", () => {
    expect(requestedTime(order({ time_coordinated: true }), asked, "he")).not.toContain("10:00");
  });
});

describe("the business answers", () => {
  const change_request = { asked_at: "2030-01-05T08:00:00Z", slot_start: SLOTS[0].start, slot_end: SLOTS[0].end, address: "הרצל 5" };
  function Held() {
    const [held, setHeld] = useState(order({ change_request }));
    return <OrderChangeRequest order={held} onChanged={setHeld} />;
  }
  it.each([["yes", true], ["no", false]])("%s: sent with the request it answers, and the block goes", async (which, accept) => {
    api.post.mockResolvedValue({ data: order() });
    wrap(<Held />);
    expect(plain(screen.getByTestId("order-change-request").textContent)).toContain("הרצל 5");
    fireEvent.click(screen.getByTestId(`order-change-request-${which}`));
    await waitFor(() => expect(screen.queryByTestId("order-change-request")).toBeNull());
    expect(showToast.success).toHaveBeenLastCalledWith(accept ? O.accepted : O.declined);
    expect(api.post.mock.calls[0][1]).toEqual({ accept, asked_at: change_request.asked_at });
  });
  it("refused: the reason, and both answers stay", async () => {
    api.post.mockImplementation(refusal("המועד כבר נתפס"));
    wrap(<Held />);
    fireEvent.click(screen.getByTestId("order-change-request-yes"));
    expect(await screen.findByRole("alert")).toHaveTextContent("המועד כבר נתפס");
    expect(screen.getByRole("button", { name: O.decline })).toBeEnabled();
  });
});
