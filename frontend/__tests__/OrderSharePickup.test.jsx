/**
 * MEH-4467 — «שיתוף פרטי האיסוף» on the buyer's order page: when the button
 * shows, and the exact message it sends (Sapir approved it 29/12/2026).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));

import { OrderStatusView } from "@/app/[locale]/order/[id]/OrderStatusClient";
import { markOrderRead } from "@/lib/order-read-age";

const base = {
  id: "0a000000-0000-4000-8000-00000000000a",
  status: "confirmed",
  fulfilment: "pickup",
  slot_start: "2026-12-31T14:00:00Z",
  slot_end: "2026-12-31T16:00:00Z",
  items: [],
  estimated_total_agorot: 9200,
  final_total_agorot: null,
  delivery_fee_agorot: 0,
  due_at_pickup_agorot: 9200,
  proposal: null,
  expires_at: null,
  producer_name: "מאפיית הדוגמה",
  pickup_address: "הרצל 12, רעננה",
  pickup_note: "הכניסה מהחצר",
  pickup_code: "4821",
  can_cancel: true,
};

const show = (over, props = {}, asked = Date.now()) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderStatusView order={markOrderRead({ ...base, ...over }, asked)} onChange={() => {}} refOf={() => ({})} {...props} />
    </NextIntlClientProvider>,
  );

/** What the phone's share sheet was given, without the direction marks and the no-break space before the ₪. */
const sentText = async (over) => {
  const share = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, "share", { configurable: true, value: share });
  show(over);
  fireEvent.click(screen.getByTestId("order-share-pickup"));
  await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
  expect(Object.keys(share.mock.calls[0][0])).toEqual(["text"]);
  return share.mock.calls[0][0].text.replace(/[\u2060-\u2069]/g, "").replace(/\u00a0/g, " ");
};

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
});

describe("«שיתוף פרטי האיסוף» on an order (MEH-4467)", () => {
  it.each(["confirmed", "ready"])("a %s pickup shows it right after the code", (status) => {
    show({ status });
    const button = screen.getByTestId("order-share-pickup");
    expect(button.textContent).toContain("שיתוף פרטי האיסוף");
    // One pair with «הוספה ליומן», right under the code (Sapir 29/12/2026).
    const row = screen.getByTestId("order-pickup-actions");
    expect(screen.getByTestId("order-code").nextElementSibling).toBe(row);
    expect(within(row).getAllByRole("button")).toEqual([screen.getByTestId("order-add-to-calendar"), button]);
  });

  it.each([
    ["pending", { status: "pending" }],
    ["handed", { status: "handed" }],
    ["cancelled", { status: "cancelled" }],
    ["no code", { pickup_code: null }],
    ["a delivery", { fulfilment: "delivery" }],
    ["a parcel", { fulfilment: "shipping" }],
    ["she wrote that she can't come", { cant_come: true }],
  ])("%s: no button", (_name, over) => {
    show(over);
    expect(screen.queryByTestId("order-share-pickup")).toBeNull();
  });

  it("sends the approved message, and no link", async () => {
    expect(await sentText({})).toBe(
      ["הקוד לאיסוף ההזמנה במאפיית הדוגמה: 4821", "יום חמישי 31.12, 16:00–18:00", "הרצל 12, רעננה", "הוראות איסוף: הכניסה מהחצר", "אומרים את הקוד באיסוף ומשלמים 92 ₪"].join("\n"),
    );
  });

  it("no sum the server is not sure of, no note without its address, no hour not agreed yet", async () => {
    expect(await sentText({ due_at_pickup_agorot: null, pickup_address: null, time_coordinated: true })).toBe(
      ["הקוד לאיסוף ההזמנה במאפיית הדוגמה: 4821", "יום חמישי 31.12", "אומרים את הקוד באיסוף"].join("\n"),
    );
  });

  // The business logged a payment or changed the price and the page could not
  // hear of it: an old sum must not go out.
  it("no sum when the server has not answered for over a minute since the page was drawn", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const share = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    show({});
    vi.setSystemTime(Date.now() + 61_000);
    // Another order answering now says nothing about this one.
    markOrderRead({ ...base, id: "0b000000-0000-4000-8000-00000000000b" });
    fireEvent.click(screen.getByTestId("order-share-pickup"));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const { text } = share.mock.calls[0][0];
    expect(text).toContain("4821");
    expect(text).not.toContain("₪");
    expect(text.split("\n").at(-1)).toBe("אומרים את הקוד באיסוף");
  });

  it("a day order sends the hour the business agreed to", async () => {
    const agreed = { time_coordinated: true, handover_start: "2026-12-31T08:00:00Z", handover_end: "2026-12-31T09:00:00Z" };
    expect(await sentText(agreed)).toContain("יום חמישי 31.12, 10:00–11:00");
  });

  it("the owner's practice has no button: its code is made up", () => {
    show({}, { practice: true });
    expect(screen.getByTestId("order-code")).toBeTruthy();
    expect(screen.queryByTestId("order-share-pickup")).toBeNull();
  });

  it("no share sheet on this device: WhatsApp opens with the text", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    show({});
    fireEvent.click(screen.getByTestId("order-share-pickup"));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(decodeURIComponent(String(open.mock.calls[0][0]))).toContain("4821");
    open.mockRestore();
  });
});
