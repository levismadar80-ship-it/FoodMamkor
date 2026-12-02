/**
 * MEH-4034 — «מה הלקוחות מקבלים» in the «הזמנות» tab.
 *
 * The matrix: card closed (no request, no rows) · card open × 0 / 1 / many
 * messages, each with its text closed · one message opened · many opened · a
 * failed read · a second tap while the first read is out · close then reopen
 * reads once only. Rendered with the real he.json, so a missing key is read.
 *
 * Discrimination: read on mount → the closed case sees a call; a label taken
 * from the server instead of he.json → the label case misses the approved
 * text; refetch on reopen → the reopen case counts 2 calls; no in-flight
 * guard → the double-tap case counts 2 calls.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
import api from "@/lib/api";
import OrderCustomerMessagesCard from "@/components/dashboard/orders/OrderCustomerMessagesCard";

const M = he.dashboard.producer.orders.customer_messages;
const URL = "/producers/me/product-orders/customer-messages";
const msg = (kind, channel = "whatsapp") => ({ kind, channel, text: `טקסט ${kind}` });
const ALL = [
  msg("received", "email"), // MEH-4066
  msg("confirmed"),
  msg("day_before"),
  msg("ready"), // MEH-4113
  msg("ready_email", "email"), // MEH-4113
  msg("change_proposed"),
  msg("closed"),
  msg("closed_email", "email"), // MEH-4066
  msg("review_request", "email"),
];

function renderIt() {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderCustomerMessagesCard />
    </NextIntlClientProvider>,
  );
}
const openMessage = (kind) => fireEvent.click(screen.getByRole("button", { name: new RegExp(M.rows[kind]) }));
const shown = (text) => !screen.getByText(text).closest("[hidden]");
const toggle = () => fireEvent.click(screen.getByRole("button", { name: new RegExp(M.title) }));

describe("OrderCustomerMessagesCard", () => {
  beforeEach(() => vi.mocked(api.get).mockReset());

  it("closed: shows the title only and reads nothing", () => {
    renderIt();
    expect(screen.getByRole("button", { name: new RegExp(M.title) })).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.queryByText(M.intro)).toBeNull();
  });

  it("open with every message: the intro and each approved label, every text closed", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { messages: ALL } });
    renderIt();
    toggle();
    expect(screen.getByText(M.intro)).toBeTruthy();
    await screen.findByTestId("customer-messages-rows");
    for (const kind of Object.keys(M.rows)) {
      expect(screen.getByText(M.rows[kind])).toBeTruthy();
      expect(shown(`טקסט ${kind}`)).toBe(false);
    }
    expect(api.get).toHaveBeenCalledWith(URL);
  });

  it("one message opened shows its text only", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { messages: ALL } });
    renderIt();
    toggle();
    await screen.findByTestId("customer-messages-rows");
    openMessage("day_before");
    expect(shown("טקסט day_before")).toBe(true);
    expect(shown("טקסט confirmed")).toBe(false);
    openMessage("day_before");
    expect(shown("טקסט day_before")).toBe(false);
  });

  it("many messages opened show each text", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { messages: ALL } });
    renderIt();
    toggle();
    await screen.findByTestId("customer-messages-rows");
    openMessage("confirmed");
    openMessage("review_request");
    expect(shown("טקסט confirmed")).toBe(true);
    expect(shown("טקסט review_request")).toBe(true);
    expect(shown("טקסט closed")).toBe(false);
  });

  it("open with one message: one row", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { messages: [msg("closed")] } });
    renderIt();
    toggle();
    const rows = await screen.findByTestId("customer-messages-rows");
    expect(rows.querySelectorAll("li")).toHaveLength(1);
    expect(screen.getByText(M.rows.closed)).toBeTruthy();
  });

  it("open with no messages: the intro and an empty list", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { messages: [] } });
    renderIt();
    toggle();
    const rows = await screen.findByTestId("customer-messages-rows");
    expect(rows.querySelectorAll("li")).toHaveLength(0);
  });

  it("a failed read says so", async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error("500"));
    renderIt();
    toggle();
    expect((await screen.findByRole("alert")).textContent).toBe(M.failed);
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

  it("close then reopen keeps the rows and reads once", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { messages: ALL } });
    renderIt();
    toggle();
    await screen.findByTestId("customer-messages-rows");
    toggle();
    expect(screen.queryByText(M.intro)).toBeNull();
    toggle();
    expect(screen.getByText(M.rows.confirmed)).toBeTruthy();
    expect(api.get).toHaveBeenCalledTimes(1);
  });
});
