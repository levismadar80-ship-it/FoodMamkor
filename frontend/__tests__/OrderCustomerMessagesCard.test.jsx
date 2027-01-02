/**
 * MEH-4034 — «מה הלקוחות מקבלים» in the «הזמנות» tab, as a timeline (04/12).
 *
 * The matrix: card closed (no request, no steps) · card open × 0 / 1 / many
 * messages, every step's text closed · one step opened · many opened · a
 * failed read · a second tap while the first read is out · close then reopen
 * reads once only. Steps × side: main only, side only, both. Rendered with
 * the real he.json, so a missing key is read.
 *
 * Discrimination: read on mount → the closed case sees a call; the old flat
 * rows → the order case sees 9 rows, not 7; a WhatsApp and its email in two
 * steps → the «ready» case misses the second text inside the opened step; a
 * kind no step names → the coverage case counts fewer than 9 texts.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
import api from "@/lib/api";
import OrderCustomerMessagesCard from "@/components/dashboard/orders/OrderCustomerMessagesCard";
import { orderMessagesOn } from "./helpers/order-messages-on";

const M = he.dashboard.producer.orders.customer_messages;
const URL = "/producers/me/product-orders/customer-messages";
const msg = (kind, channel = "whatsapp") => ({ kind, channel, text: `טקסט ${kind}` });
const ALL = [
  msg("received", "email"), // MEH-4066
  msg("confirmed"),
  msg("day_before"),
  msg("day_of"), // MEH-4772
  msg("ready"), // MEH-4113
  msg("ready_email", "email"), // MEH-4113
  msg("confirmed_email", "email"), // MEH-4467
  msg("change_proposed"),
  msg("closed"),
  msg("closed_email", "email"), // MEH-4066
  msg("review_request", "email"),
  // MEH-4467
  msg("shipped"),
  msg("late"),
  msg("items_removed"),
  msg("edited"),
];

function renderIt() {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderCustomerMessagesCard />
    </NextIntlClientProvider>,
  );
}
const stepButton = (key) => screen.getByRole("button", { name: new RegExp(M.steps[key].title) });
const openStep = (key) => fireEvent.click(stepButton(key));
const isShown = (el) => !el.closest("[hidden]");
const shown = (text) => isShown(screen.getByText(text));
const toggle = () => fireEvent.click(screen.getByRole("button", { name: new RegExp(M.title) }));
const openWith = async (messages) => {
  vi.mocked(api.get).mockResolvedValue({ data: { messages } });
  renderIt();
  toggle();
  return screen.findByTestId("customer-messages-rows");
};
const stepKeys = (root) => [...root.querySelectorAll("[data-step]")].map((li) => li.getAttribute("data-step"));

describe("OrderCustomerMessagesCard", () => {
  beforeEach(() => vi.mocked(api.get).mockReset());

  it("closed: shows the title only and reads nothing", () => {
    renderIt();
    expect(screen.getByRole("button", { name: new RegExp(M.title) })).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.queryByText(M.intro)).toBeNull();
  });

  describe("with the guest's review request on (MEH-4467)", () => {
    orderMessagesOn();

    it("the line under the steps says who gets it by WhatsApp", async () => {
      await openWith(ALL);
      expect(screen.getByText(M.footnote_review_whatsapp)).toBeTruthy();
    });
  });

  it("open with every message: 6 steps in order, then the side steps, each text closed", async () => {
    const rows = await openWith(ALL);
    expect(screen.getByText(M.intro)).toBeTruthy();
    expect(stepKeys(rows)).toEqual(["received", "confirmed", "day_before", "ready", "shipped", "review_request", "day_of", "change_proposed", "changed", "closed"]);
    expect(screen.getByTestId("customer-messages-side").textContent).toBe(M.side_heading);
    expect(screen.getByText(M.footnote)).toBeTruthy();
    for (const m of ALL) expect(shown(`טקסט ${m.kind}`)).toBe(false);
    expect(api.get).toHaveBeenCalledWith(URL);
  });

  it("every kind the server sends lands in a step", async () => {
    const rows = await openWith(ALL);
    const texts = [...rows.querySelectorAll("p")].filter((p) => p.textContent.startsWith("טקסט "));
    expect(texts).toHaveLength(ALL.length);
  });

  it("a step with a WhatsApp and an email shows both chips and both texts", async () => {
    await openWith(ALL);
    const ready = screen.getByTestId("customer-messages-rows").querySelector('[data-step="ready"]');
    const chips = () => within(ready).getAllByTestId("customer-messages-chip").filter(isShown);
    const both = [M.channels.whatsapp, M.channels.email];
    expect(chips().map((c) => c.textContent)).toEqual(both);
    openStep("ready");
    expect(shown("טקסט ready")).toBe(true);
    expect(shown("טקסט ready_email")).toBe(true);
    // Opened: each text stands under its own channel, and no channel is named twice.
    expect(chips().map((c) => c.textContent)).toEqual(both);
    expect(ready).toHaveTextContent(`${both[0]}טקסט ready${both[1]}טקסט ready_email`);
    expect(shown("טקסט confirmed")).toBe(false);
  });

  it("«נשלחה» by email and by WhatsApp: both texts, and React keeps them apart (MEH-4467)", async () => {
    const complaints = vi.spyOn(console, "error").mockImplementation(() => {});
    await openWith([{ ...msg("received", "email"), text: "במייל" }, { ...msg("received"), text: "בוואטסאפ" }]);
    openStep("received");
    expect(shown("במייל")).toBe(true);
    expect(shown("בוואטסאפ")).toBe(true);
    expect(complaints).not.toHaveBeenCalled();
    complaints.mockRestore();
  });

  it("one step opened shows its text only, and closes again", async () => {
    await openWith(ALL);
    openStep("day_before");
    expect(shown("טקסט day_before")).toBe(true);
    expect(shown("טקסט confirmed")).toBe(false);
    openStep("day_before");
    expect(shown("טקסט day_before")).toBe(false);
  });

  it("many steps opened show each text", async () => {
    await openWith(ALL);
    openStep("confirmed");
    openStep("review_request");
    expect(shown("טקסט confirmed")).toBe(true);
    expect(shown("טקסט review_request")).toBe(true);
    expect(shown("טקסט closed")).toBe(false);
  });

  it("main steps only: no side heading", async () => {
    const rows = await openWith([msg("confirmed"), msg("day_before")]);
    expect(stepKeys(rows)).toEqual(["confirmed", "day_before"]);
    expect(screen.queryByTestId("customer-messages-side")).toBeNull();
  });

  it("one message, a side step: the side heading and one step", async () => {
    const rows = await openWith([msg("closed")]);
    expect(stepKeys(rows)).toEqual(["closed"]);
    expect(screen.getByTestId("customer-messages-side")).toBeTruthy();
    expect(screen.getByText(M.steps.closed.title)).toBeTruthy();
  });

  it("open with no messages: no steps and no side heading", async () => {
    const rows = await openWith([]);
    expect(stepKeys(rows)).toHaveLength(0);
    expect(screen.queryByTestId("customer-messages-side")).toBeNull();
  });

  it("a failed read says so", async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error("500"));
    renderIt();
    toggle();
    expect((await screen.findByRole("alert")).textContent).toContain(M.failed);
  });

  it("a failed read is tried again on the next open", async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error("500"));
    vi.mocked(api.get).mockResolvedValueOnce({ data: { messages: ALL } });
    renderIt();
    toggle();
    await screen.findByRole("alert");
    toggle();
    toggle();
    await screen.findByTestId("customer-messages-rows");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it("a second tap while the read is out does not read twice", async () => {
    let resolve;
    vi.mocked(api.get).mockReturnValue(new Promise((r) => (resolve = r)));
    renderIt();
    toggle();
    toggle();
    toggle();
    resolve({ data: { messages: ALL } });
    await screen.findByTestId("customer-messages-rows");
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it("close then reopen keeps the steps and reads once", async () => {
    await openWith(ALL);
    toggle();
    expect(screen.queryByText(M.intro)).toBeNull();
    toggle();
    expect(stepButton("confirmed")).toBeTruthy();
    expect(api.get).toHaveBeenCalledTimes(1);
  });
});
