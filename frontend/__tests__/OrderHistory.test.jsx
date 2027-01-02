/**
 * MEH-4033 — «היסטוריית ההזמנה» at the foot of the order card.
 *
 * The matrix: closed (no request, no rows) · open × 0 / 1 / many rows · a
 * failed read · closing again hides the rows · reopening reads once only.
 * Rendered with the real he.json, so a missing key is read, not mocked.
 *
 * Discrimination: read on mount → the closed case sees a call; name a buyer
 * from actor_name → the customer row reads a name; drop the «בית העסק»
 * fallback → the unnamed-business row reads empty; refetch on reopen → the
 * reopen case counts 2 calls.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
import api from "@/lib/api";
import OrderHistory from "@/components/dashboard/orders/OrderHistory";

const H = he.dashboard.producer.orders.history;
const S = he.dashboard.producer.orders.status;
const ORDER = "4f6b1c1e-0000-4000-8000-000000000001";
const ev = (to_status, actor, actor_name = null) => ({
  to_status,
  actor,
  actor_name,
  at: "2026-11-29T12:30:00Z",
});

// MEH-4518: the toggle lives in the order card's footer bar; this stands in for it.
function Toggled({ label, children }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls="panel" onClick={() => setOpen(!open)}>{label}</button>
      {children(open, "panel")}
    </>
  );
}

function renderIt() {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <Toggled label={H.title}>{(open, id) => <OrderHistory orderId={ORDER} open={open} panelId={id} />}</Toggled>
    </NextIntlClientProvider>,
  );
}

const openIt = () => fireEvent.click(screen.getByRole("button", { name: H.title }));

describe("OrderHistory", () => {
  beforeEach(() => api.get.mockReset());

  it("a later hour is not called a change of the products", async () => {
    api.get.mockResolvedValue({ data: { events: [{ ...ev("confirmed", "business"), edit_note: "השעה החדשה: 10:30–11:30, במקום 10:00–11:00", late: true }] } });
    renderIt();
    openIt();
    expect(await screen.findByText(H.late)).toBeTruthy();
    expect(screen.queryByText(H.edited)).toBeNull();
  });

  it("a move the customer asked for is named as one (MEH-4467)", async () => {
    api.get.mockResolvedValue({ data: { events: [{ ...ev("confirmed", "business"), edit_note: "המועד החדש 10:00–11:00, במקום 8:00–9:00", moved: true }] } });
    renderIt();
    openIt();
    expect(await screen.findByText(H.moved)).toBeTruthy();
    expect(screen.queryByText(H.edited)).toBeNull();
  });

  it("a change of the products is named as one, with what changed", async () => {
    api.get.mockResolvedValue({ data: { events: [ev("confirmed", "business"), { ...ev("confirmed", "business"), edit_note: "חלה: כמות 3 במקום 1" }] } });
    renderIt();
    openIt();
    expect((await screen.findByTestId("order-history-edit")).textContent).toContain("כמות 3 במקום 1");
    expect(screen.getAllByText(S.confirmed)).toHaveLength(1);
    expect(screen.getByText(H.edited)).toBeTruthy();
  });

  it("closed: no request and no rows", () => {
    renderIt();
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.queryByTestId("order-history-rows")).toBeNull();
    expect(screen.getByRole("button", { name: H.title }).getAttribute("aria-expanded")).toBe("false");
  });

  it("open with 0 rows: the empty line", async () => {
    api.get.mockResolvedValueOnce({ data: { events: [] } });
    renderIt();
    openIt();
    expect((await screen.findByTestId("order-history-empty")).textContent).toBe(H.empty);
    expect(api.get).toHaveBeenCalledWith(`/producers/me/product-orders/${ORDER}/history`);
  });

  it("open with 1 row: «ההזמנה התקבלה · הלקוח», no buyer name even if sent", async () => {
    api.get.mockResolvedValueOnce({ data: { events: [ev("pending", "customer", "יוסי")] } });
    renderIt();
    openIt();
    const rows = await screen.findByTestId("order-history-rows");
    expect(rows.children).toHaveLength(1);
    expect(rows.children[0].querySelector("p")?.textContent).toBe(H.created);
    expect(rows.textContent).toContain(`${H.who_customer} · `);
    expect(rows.textContent).not.toContain("יוסי");
  });

  it("open with many rows: status labels, first name, fallbacks", async () => {
    api.get.mockResolvedValueOnce({
      data: {
        events: [
          ev("pending", "customer"),
          ev("confirmed", "business", "דנה"),
          ev("ready", "business"),
          ev("cancelled", "admin"),
          ev("expired", "system"),
        ],
      },
    });
    renderIt();
    openIt();
    // Each step: the status as its title, who · when under it (MEH-4034).
    const items = [...(await screen.findByTestId("order-history-rows")).children].map((li) => [
      li.querySelector("p")?.textContent,
      li.querySelector('[data-testid="order-history-meta"]')?.textContent ?? "",
    ]);
    expect(items).toHaveLength(5);
    expect(items.map(([title]) => title)).toEqual([H.created, S.confirmed, S.ready, S.cancelled, S.expired]);
    expect(items[1][1].startsWith("דנה · ")).toBe(true);
    expect(items[2][1].startsWith(`${H.who_business} · `)).toBe(true);
    expect(items[3][1].startsWith(`${H.who_admin} · `)).toBe(true);
    expect(items[4][1].startsWith(`${H.who_system} · `)).toBe(true);
    expect(items[1][1]).toMatch(/14:30\u2069$/); // isolated; 12:30Z in late November is 14:30 in Israel (UTC+2)
  });

  it("a failed read says so", async () => {
    api.get.mockRejectedValueOnce(new Error("boom"));
    renderIt();
    openIt();
    expect((await screen.findByRole("alert")).textContent).toContain(H.failed);
  });

  it("a failed read is tried again on the next open", async () => {
    api.get.mockRejectedValueOnce(new Error("boom"));
    api.get.mockResolvedValueOnce({ data: { events: [ev("pending", "customer")] } });
    renderIt();
    openIt();
    await screen.findByRole("alert");
    openIt();
    openIt();
    expect(await screen.findByTestId("order-history-rows")).toBeTruthy();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it("open, close, open before the answer: one request", async () => {
    let resolve;
    api.get.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    renderIt();
    openIt();
    openIt();
    openIt();
    resolve({ data: { events: [ev("pending", "customer")] } });
    expect(await screen.findByTestId("order-history-rows")).toBeTruthy();
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it("closing hides the rows, reopening does not read again", async () => {
    api.get.mockResolvedValueOnce({ data: { events: [ev("pending", "customer")] } });
    renderIt();
    openIt();
    await screen.findByTestId("order-history-rows");
    openIt();
    expect(screen.queryByTestId("order-history-rows")).toBeNull();
    openIt();
    expect(await screen.findByTestId("order-history-rows")).toBeTruthy();
    expect(api.get).toHaveBeenCalledTimes(1);
  });
});
