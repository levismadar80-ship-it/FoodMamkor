/**
 * MEH-4035 — «מתעכבים?» beside the hour of a confirmed order.
 *
 * Cells: which orders offer it; ready choices 0 / some / all; the form
 * closed / open; the other hour earlier / later; saved with a phone /
 * without one; refused by the server. Rendered with the real he.json.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import api from "@/lib/api";
import { lateChoices } from "@/lib/order-late";
import OrderCard from "@/components/dashboard/orders/OrderCard";
import { orderMessagesOn } from "./helpers/order-messages-on";

const L = he.dashboard.producer.orders.late;
// 10:00–11:00 in Israel (winter), on a day the clock below is before.
const order = (over = {}) => ({
  id: "o-1", producer_id: "biz", status: "confirmed", fulfilment: "pickup",
  slot_start: "2030-01-07T08:00:00Z", slot_end: "2030-01-07T09:00:00Z",
  items: [], estimated_total_agorot: 6000, final_total_agorot: null, delivery_fee_agorot: 0,
  customer_name: "דנה לוי", customer_phone: "972501234567", note: null, expires_at: null, paid_at: null, ...over,
});
const LATER = { handover_start: "2030-01-07T08:30:00Z", handover_end: "2030-01-07T09:30:00Z" };
const plain = (/** @type {string} */ text) => text.replace(/[\u2060\u2066\u2069]/g, "");

function Held({ first }) {
  const [held, setHeld] = useState(first);
  return <ul><OrderCard order={held} onChanged={setHeld} /></ul>;
}
const show = (over) =>
  render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem"><Held first={order(over)} /></NextIntlClientProvider>);
const open = () => fireEvent.click(screen.getByTestId("order-late-open"));
const choose = (name) => fireEvent.click(screen.getByRole("radio", { name: (label) => label === name || label.startsWith(`${name}, `) }));
const save = () => screen.getByTestId("order-late-save");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2030-01-07T06:00:00Z") });
  api.post.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("which orders offer it", () => {
  it.each([
    ["confirmed", {}, true],
    ["ready", {}, false],
    ["pending", {}, false],
    ["handed", {}, false],
    ["confirmed", { fulfilment: "shipping" }, false],
    ["confirmed", { time_coordinated: true }, false],
    ["confirmed", { time_coordinated: true, ...LATER }, true],
    ["confirmed", { slot_start: "2030-01-06T08:00:00Z", slot_end: "2030-01-06T09:00:00Z" }, false],
  ])("%s %o: %s", (status, over, offered) => {
    show({ status, ...over });
    expect(Boolean(screen.queryByTestId("order-late-open"))).toBe(offered);
  });
});

describe("the ready choices", () => {
  const at = (iso, over = {}) => lateChoices(order(over), new Date(iso)).map((c) => c.starts);
  it("count from the hour that was set while it is ahead", () => {
    expect(at("2030-01-07T06:00:00Z")).toEqual(["10:15", "10:30", "11:00"]);
  });
  it("count from now once it has passed, rounded up to five minutes", () => {
    expect(at("2030-01-07T08:21:00Z")).toEqual(["10:40", "10:55", "11:25"]);
  });
  it("keep the hour that was set on another day, however late it is now", () => {
    expect(at("2030-01-06T18:00:00Z")).toEqual(["10:15", "10:30", "11:00"]);
  });
  it("leave out what would run past midnight, down to none", () => {
    const evening = { slot_start: "2030-01-07T20:30:00Z", slot_end: "2030-01-07T21:30:00Z" }; // 22:30–23:30
    expect(at("2030-01-07T06:00:00Z", evening)).toEqual(["22:45", "23:00"]);
    expect(at("2030-01-07T21:10:00Z", evening)).toEqual([]);
  });
});

describe("the form", () => {
  it("each ready choice says its hour, the picked one is ticked, and the X is the one way out", () => {
    show();
    open();
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["15 דקות10:15", "30 דקות10:30", "שעה11:00", "שעה אחרת"]);
    expect(screen.queryByTestId("pill-tick")).toBeNull();
    choose(L.in_15);
    expect(within(screen.getByRole("radio", { checked: true })).getByTestId("pill-tick")).toBeTruthy();
    expect(screen.queryByRole("button", { name: he.common.back })).toBeNull();
    fireEvent.click(screen.getByTestId("order-late-close"));
    expect(screen.queryByTestId("order-late-dialog")).toBeNull();
  });

  it("saves nothing until a choice is made, then shows both hours and sends the new one", async () => {
    api.post.mockResolvedValue({ data: order(LATER) });
    show();
    open();
    expect(save()).toBeDisabled();
    choose(L.in_30);
    expect(plain(screen.getByTestId("order-late-preview").textContent)).toBe("השעה החדשה: 10:30–11:30, במקום 10:00–11:00");
    fireEvent.click(save());
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/producers/me/product-orders/o-1/late", { starts: "10:30" }));
    const result = await screen.findByTestId("order-late-result");
    expect(plain(result.textContent)).toContain("השעה החדשה: 10:30–11:30, במקום 10:00–11:00");
    expect(screen.queryByTestId("order-late-dialog")).toBeNull();
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    fireEvent.click(screen.getByTestId("order-late-tell-whatsapp"));
    const url = new URL(String(opened.mock.calls[0][0]));
    expect(url.href).toContain("972501234567");
    expect(plain(url.searchParams.get("text"))).toBe(
      "שלום דנה, אנחנו מתעכבים עם ההזמנה שלכם. השעה החדשה: 10:30–11:30, במקום 10:00–11:00. מצטערים על העיכוב. אם השעה לא מתאימה, אפשר לענות לנו כאן.",
    );
    opened.mockRestore();
    fireEvent.click(screen.getByTestId("order-late-result-close"));
    expect(screen.queryByTestId("order-late-result")).toBeNull();
  });

  it("another hour opens on the longest ready choice; an earlier one shows no new window", () => {
    show();
    open();
    choose(L.other);
    expect(plain(screen.getByTestId("order-late-preview").textContent)).toContain("11:00–12:00");
    fireEvent.change(screen.getByTestId("order-late-time-hour"), { target: { value: "09" } });
    expect(screen.getByTestId("order-late-preview").textContent).toBe("");
    fireEvent.change(screen.getByTestId("order-late-time-hour"), { target: { value: "12" } });
    expect(save()).toBeEnabled();
    expect(plain(screen.getByTestId("order-late-preview").textContent)).toContain("12:00–13:00");
  });

  it("a second delay still names the first hour, as the order page and the email do", () => {
    show({ ...LATER, late_from: { start: "2030-01-07T08:00:00Z", end: "2030-01-07T09:00:00Z" } });
    open();
    choose(L.in_30);
    const text = plain(screen.getByTestId("order-late-preview").textContent);
    expect(text).toContain("11:00–12:00");
    expect(text).toContain("10:00–11:00");
  });

  describe("with the messages on (MEH-4467)", () => {
    orderMessagesOn();

    it.each([["site", false], ["owner", true]])("an order of the %s: hers to send, %s", async (source, hers) => {
      api.post.mockResolvedValue({ data: order({ ...LATER, source }) });
      show({ source });
      open();
      choose(L.in_30);
      fireEvent.click(save());
      const text = (await screen.findByTestId("order-late-result")).textContent;
      expect(text.includes(he.dashboard.producer.orders.site_tells)).toBe(!hers);
      expect(Boolean(screen.queryByTestId("order-late-tell-whatsapp"))).toBe(hers);
    });
  });

  it("no phone: the new hour, with no message to send", async () => {
    api.post.mockResolvedValue({ data: order({ ...LATER, customer_phone: null }) });
    show({ customer_phone: null });
    open();
    choose(L.in_30);
    fireEvent.click(save());
    await screen.findByTestId("order-late-result");
    expect(screen.queryByTestId("order-late-tell-whatsapp")).toBeNull();
  });

  it("a refusal stays in the form with the server's reason", async () => {
    api.post.mockRejectedValue({ response: { data: { detail: { code: "x", message: "השעה החדשה צריכה להיות באותו יום" } } } });
    show();
    open();
    choose(L.in_60);
    fireEvent.click(save());
    expect(await screen.findByText("השעה החדשה צריכה להיות באותו יום")).toBeTruthy();
    expect(screen.getByTestId("order-late-dialog")).toBeTruthy();
  });
});
